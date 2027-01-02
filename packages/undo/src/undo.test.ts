import { describe, expect, it } from 'vite-plus/test';
import {
  createUndoableQueue,
  isForbiddenProtoKey,
  UNDO_MAX_CAPACITY,
  UNDO_MAX_TTL_TICKS,
} from './index';

describe('@aikitstudio/agul-undo (S28 bounded undoable mutation queue)', () => {
  it('enqueues, commits, and rolls back mutations with immutable snapshots', () => {
    const events: string[] = [];
    const q = createUndoableQueue<{ key: string }>({ capacity: 4, defaultTtlTicks: 10 });

    const e1 = q.enqueue({
      label: 'update-title',
      payload: { key: 'a' },
      onCommit: (s) => events.push(`commit:${s.id}:${s.status}`),
      onRollback: (s) => events.push(`rollback:${s.id}:${s.status}`),
    });
    const e2 = q.enqueue({
      label: 'delete-row',
      payload: { key: 'b' },
      onCommit: (s) => events.push(`commit:${s.id}:${s.status}`),
      onRollback: (s) => events.push(`rollback:${s.id}:${s.status}`),
    });

    expect(Object.isFrozen(e1)).toBe(true);
    expect(e1.createdTick).toBe(0);
    expect(e1.expiresTick).toBe(10);
    expect(q.getPending().map((x) => x.id)).toEqual([1, 2]);

    expect(q.undo(e1.id)).toBe(true);
    expect(q.undo(e1.id)).toBe(false);
    expect(q.commit(e2.id)).toBe(true);
    expect(q.commit(e2.id)).toBe(false);

    expect(events).toEqual(['rollback:1:undone', 'commit:2:committed']);
    expect(q.getPending()).toEqual([]);
    expect(q.getStats()).toEqual({
      capacity: 4,
      pending: 0,
      committed: 1,
      undone: 1,
      evicted: 0,
      totalEnqueued: 2,
      clock: 0,
    });
  });

  it('auto-commits expired entries deterministically via logical clock tick() (zero Date.now)', () => {
    const committed: number[] = [];
    const rolledBack: number[] = [];
    const q = createUndoableQueue({ capacity: 8, initialTick: 100 });

    const a = q.enqueue({
      label: 'short-ttl',
      ttlTicks: 5,
      onCommit: (s) => committed.push(s.id),
      onRollback: (s) => rolledBack.push(s.id),
    });
    const b = q.enqueue({
      label: 'long-ttl',
      ttlTicks: 15,
      onCommit: (s) => committed.push(s.id),
      onRollback: (s) => rolledBack.push(s.id),
    });
    const c = q.enqueue({
      label: 'no-ttl',
      ttlTicks: 0,
      onCommit: (s) => committed.push(s.id),
      onRollback: (s) => rolledBack.push(s.id),
    });

    expect(q.tick(4)).toBe(0);
    expect(q.getClock()).toBe(104);
    expect(committed).toEqual([]);

    expect(q.tick(1)).toBe(1);
    expect(q.getClock()).toBe(105);
    expect(committed).toEqual([a.id]);
    expect(q.undo(a.id)).toBe(false);

    expect(q.undo(b.id)).toBe(true);
    expect(rolledBack).toEqual([b.id]);

    expect(q.tick(1000)).toBe(0);
    expect(q.getPending().map((x) => x.id)).toEqual([c.id]);
    expect(q.commitAll()).toBe(1);
    expect(committed).toEqual([a.id, c.id]);
  });

  it('enforces bounded ring eviction when capacity is exceeded', () => {
    const evictedIds: number[] = [];
    const q = createUndoableQueue({ capacity: 2 });

    q.enqueue({
      label: 'm1',
      onCommit: () => {},
      onRollback: () => {},
      onEvict: (s) => evictedIds.push(s.id),
    });
    q.enqueue({
      label: 'm2',
      onCommit: () => {},
      onRollback: () => {},
      onEvict: (s) => evictedIds.push(s.id),
    });
    q.enqueue({
      label: 'm3',
      onCommit: () => {},
      onRollback: () => {},
      onEvict: (s) => evictedIds.push(s.id),
    });

    expect(evictedIds).toEqual([1]);
    expect(q.getPending().map((x) => x.label)).toEqual(['m2', 'm3']);
    expect(q.getStats().evicted).toBe(1);
  });

  it('supports batch() atomic LIFO rollback on throw and undoBatch()', () => {
    const order: string[] = [];
    const q = createUndoableQueue({ capacity: 8 });

    expect(() =>
      q.batch('tx-fail', () => {
        q.enqueue({ label: 'step-1', onCommit: () => {}, onRollback: () => order.push('r1') });
        q.enqueue({ label: 'step-2', onCommit: () => {}, onRollback: () => order.push('r2') });
        throw new Error('boom');
      }),
    ).toThrow('boom');

    expect(order).toEqual(['r2', 'r1']);
    expect(q.getPending()).toHaveLength(0);

    q.batch('tx-ok', () => {
      q.enqueue({ label: 'a', onCommit: () => {}, onRollback: () => order.push('ra') });
      q.enqueue({ label: 'b', onCommit: () => {}, onRollback: () => order.push('rb') });
    });
    q.enqueue({ label: 'standalone', onCommit: () => {}, onRollback: () => order.push('rs') });

    expect(q.undoBatch('tx-ok')).toBe(2);
    expect(order).toEqual(['r2', 'r1', 'rb', 'ra']);
    expect(q.getPending().map((x) => x.label)).toEqual(['standalone']);
  });

  it('rejects prototype-pollution keys, control chars, and invalid bounds fail-closed', () => {
    expect(isForbiddenProtoKey('__proto__')).toBe(true);
    expect(isForbiddenProtoKey('constructor')).toBe(true);
    expect(isForbiddenProtoKey('prototype')).toBe(true);
    expect(isForbiddenProtoKey('normal')).toBe(false);

    expect(() => createUndoableQueue({ capacity: 0 })).toThrow(RangeError);
    expect(() => createUndoableQueue({ capacity: UNDO_MAX_CAPACITY + 1 })).toThrow(RangeError);
    expect(() => createUndoableQueue({ capacity: 1.5 })).toThrow(RangeError);
    expect(() => createUndoableQueue({ defaultTtlTicks: -1 })).toThrow(RangeError);
    expect(() => createUndoableQueue({ defaultTtlTicks: UNDO_MAX_TTL_TICKS + 1 })).toThrow(RangeError);

    const q = createUndoableQueue({ capacity: 4 });
    expect(() => q.enqueue({ label: '__proto__', onCommit: () => {}, onRollback: () => {} })).toThrow(RangeError);
    expect(() => q.enqueue({ label: 'constructor', onCommit: () => {}, onRollback: () => {} })).toThrow(RangeError);
    expect(() => q.enqueue({ label: 'bad\nlabel', onCommit: () => {}, onRollback: () => {} })).toThrow(RangeError);
    expect(() => q.batch('prototype', () => {})).toThrow(RangeError);
    expect(() => q.tick(-1)).toThrow(RangeError);
    expect(() => q.tick(Number.NaN)).toThrow(RangeError);
  });

  it('stress: 100k enqueue/undo/commit across n=3 sequential runs keeps flat post-GC heap (<= 0.1 MB)', () => {
    const noop = () => {};
    const gcFn = (globalThis as { gc?: () => void }).gc;
    const samplesMs: number[] = [];

    // Warmup
    const warm = createUndoableQueue<{ idx: number }>({ capacity: 64, defaultTtlTicks: 16 });
    for (let i = 0; i < 5_000; i++) {
      const s = warm.enqueue({ label: 'warm', payload: { idx: i }, onCommit: noop, onRollback: noop });
      if ((i & 1) === 0) warm.undo(s.id);
      else warm.commit(s.id);
    }
    warm.clear();

    if (gcFn) {
      gcFn();
      gcFn();
    }
    const baseHeap = process.memoryUsage().heapUsed;

    for (let run = 0; run < 3; run++) {
      const q = createUndoableQueue<{ idx: number }>({ capacity: 64, defaultTtlTicks: 8 });
      const t0 = performance.now();
      for (let i = 0; i < 100_000; i++) {
        const snap = q.enqueue({
          label: 'op',
          payload: { idx: i },
          onCommit: noop,
          onRollback: noop,
        });
        const mod = i % 4;
        if (mod === 0) q.undo(snap.id);
        else if (mod === 1) q.commit(snap.id);
        else if (mod === 2) q.tick(4);
      }
      q.commitAll();
      expect(q.getStats().pending).toBe(0);
      expect(q.getStats().totalEnqueued).toBe(100_000);
      q.clear();
      samplesMs.push(performance.now() - t0);
    }

    expect(samplesMs.length).toBe(3);
    expect(Math.max(...samplesMs)).toBeLessThan(2_000);

    if (gcFn) {
      gcFn();
      gcFn();
      const retainedDeltaMb = (process.memoryUsage().heapUsed - baseHeap) / (1024 * 1024);
      expect(retainedDeltaMb).toBeLessThanOrEqual(0.1);
    }
  });
});
