import { afterEach, describe, expect, it } from 'vite-plus/test';
import { dequeueSharedFrame, enqueueSharedFrame, isMultiStreamActive, trackActiveStream } from './frame-scheduler.js';

function installManualRaf() {
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  const scheduled = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let rafCalls = 0;
  let cancelCalls = 0;

  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    rafCalls += 1;
    const id = nextId++;
    scheduled.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id: number) => {
    if (scheduled.delete(id)) cancelCalls += 1;
  };

  return {
    get rafCalls() {
      return rafCalls;
    },
    get cancelCalls() {
      return cancelCalls;
    },
    get pendingFrames() {
      return scheduled.size;
    },
    runFrame() {
      const entries = [...scheduled.entries()];
      scheduled.clear();
      for (const [, cb] of entries) cb(0);
    },
    restore() {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    },
  };
}

describe('shared frame scheduler', () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => {
    while (cleanup.length > 0) dequeueSharedFrame(cleanup.pop()!);
  });

  it('defers re-entrant enqueue to the next frame and skips dequeued siblings immediately', () => {
    const raf = installManualRaf();
    try {
      const log: string[] = [];
      let selfRuns = 0;
      const fnA = () => {
        selfRuns += 1;
        log.push(`A${selfRuns}`);
        if (selfRuns === 1) {
          enqueueSharedFrame(fnA);
          dequeueSharedFrame(fnB);
        }
      };
      const fnB = () => log.push('B');
      const fnC = () => log.push('C');
      cleanup.push(fnA, fnB, fnC);

      enqueueSharedFrame(fnA);
      enqueueSharedFrame(fnB);
      enqueueSharedFrame(fnC);
      expect(raf.rafCalls).toBe(1);

      raf.runFrame();
      expect(log).toEqual(['A1', 'C']);
      expect(raf.pendingFrames).toBe(1);

      raf.runFrame();
      expect(log).toEqual(['A1', 'C', 'A2']);
      expect(raf.pendingFrames).toBe(0);
    } finally {
      raf.restore();
    }
  });

  it('keeps FIFO priority for budget-deferred callbacks ahead of newly enqueued ones', () => {
    const raf = installManualRaf();
    try {
      const order: string[] = [];
      let reEnqueued = false;
      const fns = Array.from({ length: 6 }, (_, i) => {
        const fn = () => {
          order.push(`c${i}`);
          if (i === 0 && !reEnqueued) {
            reEnqueued = true;
            enqueueSharedFrame(fn);
          }
        };
        cleanup.push(fn);
        return fn;
      });
      for (const fn of fns) enqueueSharedFrame(fn);

      raf.runFrame();
      expect(order).toEqual(['c0', 'c1', 'c2', 'c3']);
      expect(raf.pendingFrames).toBe(1);

      raf.runFrame();
      expect(order).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c0']);
      expect(raf.pendingFrames).toBe(0);
    } finally {
      raf.restore();
    }
  });

  it('recovers cleanly if a callback throws and cancels the tick when drained externally', () => {
    const raf = installManualRaf();
    try {
      const seen: string[] = [];
      const boom = () => {
        throw new Error('listener boom');
      };
      const after = () => seen.push('after');
      cleanup.push(boom, after);

      enqueueSharedFrame(boom);
      enqueueSharedFrame(after);
      expect(() => raf.runFrame()).toThrow('listener boom');
      expect(raf.pendingFrames).toBe(1);

      raf.runFrame();
      expect(seen).toEqual(['after']);
      expect(raf.pendingFrames).toBe(0);

      enqueueSharedFrame(after);
      expect(raf.pendingFrames).toBe(1);
      dequeueSharedFrame(after);
      expect(raf.pendingFrames).toBe(0);
      expect(raf.cancelCalls).toBe(1);
    } finally {
      raf.restore();
    }
  });

  it('falls back to setTimeout when requestAnimationFrame is unavailable', async () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    // @ts-expect-error simulating SSR/Node worker environment without rAF
    globalThis.requestAnimationFrame = undefined;
    // @ts-expect-error simulating SSR/Node worker environment without cancelAnimationFrame
    globalThis.cancelAnimationFrame = undefined;
    try {
      const ran = await new Promise<boolean>((resolve) => {
        const fn = () => resolve(true);
        cleanup.push(fn);
        enqueueSharedFrame(fn);
      });
      expect(ran).toBe(true);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });

  it('paces to 1 task per frame under multi-stream concurrency (>=6 active streams) and clamps on decrement', () => {
    const raf = installManualRaf();
    try {
      expect(isMultiStreamActive()).toBe(false);
      for (let i = 0; i < 6; i += 1) trackActiveStream(1);
      expect(isMultiStreamActive()).toBe(true);

      const seen: number[] = [];
      const fns = Array.from({ length: 3 }, (_, i) => {
        const fn = () => seen.push(i);
        cleanup.push(fn);
        return fn;
      });
      for (const fn of fns) enqueueSharedFrame(fn);

      raf.runFrame();
      expect(seen).toEqual([0]);
      raf.runFrame();
      expect(seen).toEqual([0, 1]);
      raf.runFrame();
      expect(seen).toEqual([0, 1, 2]);
      expect(raf.pendingFrames).toBe(0);
    } finally {
      for (let i = 0; i < 8; i += 1) trackActiveStream(-1);
      expect(isMultiStreamActive()).toBe(false);
      raf.restore();
    }
  });
});
