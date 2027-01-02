import { describe, expect, it } from 'vite-plus/test';
import { createFrameLoop, dequeueSharedFrame, enqueueSharedFrame, sharedFrameLoop } from './index.js';

function createMockScheduler() {
  let nextId = 1;
  let clock = 0;
  const scheduled = new Map<number, () => void>();
  let requests = 0;
  let cancels = 0;

  return {
    now: () => clock,
    advance(ms: number) {
      clock += ms;
    },
    requestFrame: (cb: () => void): number => {
      requests += 1;
      const id = nextId++;
      scheduled.set(id, cb);
      return id;
    },
    cancelFrame: (id: number): void => {
      if (scheduled.delete(id)) cancels += 1;
    },
    flushNext(): boolean {
      const first = scheduled.entries().next().value as [number, () => void] | undefined;
      if (!first) return false;
      scheduled.delete(first[0]);
      first[1]();
      return true;
    },
    get requestCount() {
      return requests;
    },
    get cancelCount() {
      return cancels;
    },
    get pendingFrames() {
      return scheduled.size;
    },
  };
}

describe('@aikitstudio/agul-frame-loop', () => {
  it('coalesces multiple tasks into a single frame request and deduplicates identical callbacks', () => {
    const mock = createMockScheduler();
    const loop = createFrameLoop({ requestFrame: mock.requestFrame, cancelFrame: mock.cancelFrame });
    const order: string[] = [];
    const a = () => order.push('a');
    const b = () => order.push('b');

    loop.enqueue(a);
    loop.enqueue(a);
    loop.enqueue(b);

    expect(mock.requestCount).toBe(1);
    expect(loop.pendingCount()).toBe(2);
    mock.flushNext();
    expect(order).toEqual(['a', 'b']);
    expect(loop.pendingCount()).toBe(0);
    expect(mock.pendingFrames).toBe(0);
  });

  it('defers tasks enqueued during an active tick to the next frame (re-entrancy safe)', () => {
    const mock = createMockScheduler();
    const loop = createFrameLoop({ requestFrame: mock.requestFrame, cancelFrame: mock.cancelFrame });
    let runs = 0;
    const selfRequeue = () => {
      runs += 1;
      expect(loop.isTicking()).toBe(true);
      if (runs < 2) loop.enqueue(selfRequeue);
    };

    loop.enqueue(selfRequeue);
    mock.flushNext();
    expect(runs).toBe(1);
    expect(loop.isTicking()).toBe(false);
    expect(mock.pendingFrames).toBe(1);

    mock.flushNext();
    expect(runs).toBe(2);
    expect(mock.pendingFrames).toBe(0);
  });

  it('skips siblings dequeued during an active tick and cancels rAF when emptied before tick', () => {
    const mock = createMockScheduler();
    const loop = createFrameLoop({ requestFrame: mock.requestFrame, cancelFrame: mock.cancelFrame });
    const ran: string[] = [];
    const b = () => ran.push('b');
    const a = () => {
      ran.push('a');
      loop.dequeue(b);
    };

    loop.enqueue(a);
    loop.enqueue(b);
    mock.flushNext();
    expect(ran).toEqual(['a']);

    // Cancelling before tick cancels scheduled frame
    const c = () => ran.push('c');
    loop.enqueue(c);
    expect(mock.pendingFrames).toBe(1);
    loop.dequeue(c);
    expect(mock.cancelCount).toBe(1);
    expect(mock.pendingFrames).toBe(0);
  });

  it('preserves FIFO fairness across maxTasksPerFrame and budgetMs cutoffs', () => {
    const mock = createMockScheduler();
    const loop = createFrameLoop({
      maxTasksPerFrame: 2,
      budgetMs: 2.5,
      now: mock.now,
      requestFrame: mock.requestFrame,
      cancelFrame: mock.cancelFrame,
    });
    const order: string[] = [];
    const t1 = () => {
      order.push('1');
      mock.advance(1);
    };
    const t2 = () => {
      order.push('2');
      mock.advance(1);
    };
    const t3 = () => {
      order.push('3');
      mock.advance(3); // exceeds 2.5ms budget on frame 2 -> t4 yields to frame 3
    };
    const t4 = () => order.push('4');
    const late = () => order.push('late');

    loop.enqueue(t1);
    loop.enqueue(t2);
    loop.enqueue(t3);
    loop.enqueue(t4);

    mock.flushNext();
    expect(order).toEqual(['1', '2']);

    // Late arrival queued before frame 2 runs AFTER remaining active items (t3, t4)
    loop.enqueue(late);
    mock.flushNext();
    expect(order).toEqual(['1', '2', '3']);

    mock.flushNext();
    expect(order).toEqual(['1', '2', '3', '4', 'late']);
  });

  it('supports dynamic maxTasksPerFrame functions for adaptive concurrency pacing', () => {
    const mock = createMockScheduler();
    let limit = 1;
    const loop = createFrameLoop({
      maxTasksPerFrame: () => limit,
      requestFrame: mock.requestFrame,
      cancelFrame: mock.cancelFrame,
    });
    const ran: string[] = [];
    loop.enqueue(() => ran.push('a'));
    loop.enqueue(() => ran.push('b'));
    loop.enqueue(() => ran.push('c'));

    mock.flushNext();
    expect(ran).toEqual(['a']);

    limit = 2;
    mock.flushNext();
    expect(ran).toEqual(['a', 'b', 'c']);
  });

  it('recovers cleanly when a callback throws without deadlocking subsequent frames', () => {
    const mock = createMockScheduler();
    const loop = createFrameLoop({ requestFrame: mock.requestFrame, cancelFrame: mock.cancelFrame });
    const ran: string[] = [];

    loop.enqueue(() => {
      throw new Error('boom');
    });
    loop.enqueue(() => ran.push('survivor'));

    expect(() => mock.flushNext()).toThrow('boom');
    expect(loop.isTicking()).toBe(false);
    expect(mock.pendingFrames).toBe(1);

    mock.flushNext();
    expect(ran).toEqual(['survivor']);
    expect(mock.pendingFrames).toBe(0);
  });

  it('supports synchronous flushNow, clear, and Node setTimeout fallback when rAF is absent', async () => {
    const ran: string[] = [];
    const loop = createFrameLoop({ fallbackDelayMs: 1 });
    loop.enqueue(() => ran.push('sync'));
    loop.flushNow();
    expect(ran).toEqual(['sync']);

    loop.enqueue(() => ran.push('dropped'));
    loop.clear();
    expect(loop.pendingCount()).toBe(0);

    await new Promise<void>((resolve) => {
      enqueueSharedFrame(() => {
        ran.push('shared');
        resolve();
      });
    });
    expect(ran).toEqual(['sync', 'shared']);
    const noop = () => {};
    enqueueSharedFrame(noop);
    dequeueSharedFrame(noop);
    expect(sharedFrameLoop.pendingCount()).toBe(0);
  });
});
