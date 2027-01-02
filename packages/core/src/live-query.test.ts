import { describe, expect, it } from 'vite-plus/test';
import { createLiveChannel, decodeTableQuery, encodeTableQuery, type LiveEvent, type TableQueryState } from './live-query.js';

describe('@aikitstudio/agul-core/live-query (S30 URL codec & pub/sub channel)', () => {
  it('round-trips complex TableQueryState losslessly across special delimiters and Unicode', () => {
    const state: TableQueryState = {
      page: 3,
      limit: 50,
      search: 'a&b=c:d,e|f?g#h%20 🚀 中',
      sort: [
        { field: 'created_at', dir: 'desc' },
        { field: 'priority', dir: 'asc' },
      ],
      filters: [
        { field: 'status', op: 'in', value: ['open', 'in:progress', 'a,b', '100%'] },
        { field: 'title', op: 'contains', value: 'foo:bar&baz=1' },
        { field: 'score', op: 'gte', value: '90' },
      ],
    };

    const qs = encodeTableQuery(state);
    expect(qs.startsWith('?')).toBe(false);
    expect(decodeTableQuery(qs)).toEqual(state);
    expect(decodeTableQuery(`?${qs}`)).toEqual(state);
    expect(decodeTableQuery(new URLSearchParams(qs))).toEqual(state);
  });

  it('rejects prototype keys, control characters, malformed encodings, out-of-range ints, and oversized URLs fail-closed', () => {
    const hostile: TableQueryState = {
      page: -5,
      limit: Number.NaN,
      search: 'ok\x00\x07\x1b\x7f!',
      sort: [
        { field: '__proto__', dir: 'asc' },
        { field: 'constructor', dir: 'desc' },
        { field: 'prototype', dir: 'asc' },
        { field: 'bad\nfield', dir: 'asc' },
        { field: 'id', dir: 'asc' },
      ],
      filters: [
        { field: '__proto__', op: 'eq', value: 'polluted' },
        { field: 'name', op: 'eq', value: 'hi\r\nthere' },
      ],
    };

    const encoded = encodeTableQuery(hostile);
    const decoded = decodeTableQuery(encoded);
    expect(decoded).toEqual({
      search: 'ok!',
      sort: [{ field: 'id', dir: 'asc' }],
      filters: [{ field: 'name', op: 'eq', value: 'hithere' }],
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Direct hostile query strings: bad percent encoding, 2^32 wraparound, proto keys, oversized payload
    const rawHostile =
      '?page=4294967297&limit=1.5&q=%ZZbad&sort=__proto__:asc,name:asc&f=__proto__:eq:1&f=status:eq:ok%00x';
    expect(decodeTableQuery(rawHostile)).toEqual({
      sort: [{ field: 'name', dir: 'asc' }],
      filters: [{ field: 'status', op: 'eq', value: 'okx' }],
    });

    // Strict allowedFields filter
    expect(
      decodeTableQuery('sort=secret:asc,name:desc&f=secret:eq:1&f=name:eq:ada', { allowedFields: ['name'] }),
    ).toEqual({
      sort: [{ field: 'name', dir: 'desc' }],
      filters: [{ field: 'name', op: 'eq', value: 'ada' }],
    });

    // Oversized URL fails closed
    expect(decodeTableQuery(`q=${'a'.repeat(5000)}`, { maxUrlLength: 256 })).toEqual({});
    expect(() =>
      encodeTableQuery({ search: 'a'.repeat(200) }, { maxUrlLength: 64, maxSearchLength: 200 }),
    ).toThrow(RangeError);
  });

  it('createLiveChannel enforces subscriber caps, isolates errors, supports microtask batching, and disposes cleanly', async () => {
    const errors: unknown[] = [];
    const ch = createLiveChannel<{ count: number }>({
      maxSubscribers: 3,
      onError: (e) => errors.push(e),
    });

    const gotPets: Array<LiveEvent<{ count: number }>> = [];
    const gotAll: Array<LiveEvent<{ count: number }>> = [];

    const unsubPets = ch.subscribe((ev) => gotPets.push(ev), { resource: 'pets' });
    const unsubThrow = ch.subscribe(() => {
      throw new Error('bad subscriber');
    });
    const sameFn = (ev: LiveEvent<{ count: number }>) => {
      gotAll.push(ev);
    };
    const unsubSame = ch.subscribe(sameFn);
    // Re-registering identical function + filter deduplicates cleanly without double-counting
    ch.subscribe(sameFn);
    expect(ch.subscriberCount()).toBe(3);

    // 4th distinct subscriber exceeds maxSubscribers=3
    expect(() => ch.subscribe(() => {})).toThrow(RangeError);

    const seq1 = ch.publish({ channel: 'ws', resource: 'pets', action: 'updated', ids: ['1'], payload: { count: 1 } });
    const seq2 = ch.publish({ channel: 'ws', resource: 'orders', action: 'created', ids: ['9'] });
    expect(seq1).toBe(1);
    expect(seq2).toBe(2);
    expect(gotPets).toHaveLength(1);
    expect(gotPets[0]!.ids).toEqual(['1']);
    expect(gotAll).toHaveLength(2);
    expect(errors).toHaveLength(2);

    unsubPets();
    unsubThrow();
    unsubSame();
    expect(ch.subscriberCount()).toBe(0);

    // Batched microtask mode
    const batched = createLiveChannel({ batch: true });
    const seen: number[] = [];
    batched.subscribe((e) => seen.push(e.seq));
    batched.publish({ channel: 'sse', resource: 'pets', action: 'invalidated' });
    batched.publish({ channel: 'sse', resource: 'pets', action: 'invalidated' });
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual([1, 2]);

    batched.dispose();
    expect(batched.isDisposed()).toBe(true);
    expect(batched.subscriberCount()).toBe(0);
    expect(batched.publish({ channel: 'sse', resource: 'pets', action: 'invalidated' })).toBe(0);
    expect(() => batched.dispose()).not.toThrow();
    ch.dispose();
  });

  it('stress: 100,000 encode/decode/publish cycles across n=3 sequential runs with bounded latency & flat post-GC heap', () => {
    const gcFn = (globalThis as { gc?: () => void }).gc;
    const sampleState: TableQueryState = {
      page: 2,
      limit: 25,
      search: 'agent',
      sort: [{ field: 'updated_at', dir: 'desc' }],
      filters: [{ field: 'status', op: 'eq', value: 'active' }],
    };

    const runStress = () => {
      const t0 = performance.now();
      const ch = createLiveChannel<number>({ maxSubscribers: 8 });
      let received = 0;
      const unsub = ch.subscribe(() => {
        received += 1;
      });
      // 33,334 encode + 33,333 decode + 33,333 publish = 100,000 ops per run
      let lastQs = '';
      for (let i = 0; i < 33_334; i += 1) {
        lastQs = encodeTableQuery(sampleState);
      }
      for (let i = 0; i < 33_333; i += 1) {
        const dec = decodeTableQuery(lastQs);
        if (dec.page !== 2) throw new Error('decode mismatch');
      }
      for (let i = 0; i < 33_333; i += 1) {
        ch.publish({ channel: 'live', resource: 'tasks', action: 'updated', payload: i });
      }
      unsub();
      ch.dispose();
      expect(received).toBe(33_333);
      return performance.now() - t0;
    };

    const heapMb = () => {
      const proc = (globalThis as { process?: { memoryUsage?: () => { heapUsed: number } } }).process;
      return proc?.memoryUsage ? proc.memoryUsage().heapUsed / (1024 * 1024) : 0;
    };

    // Warmup
    runStress();
    gcFn?.();
    const baseHeapMb = heapMb();

    const timesMs: number[] = [];
    for (let s = 0; s < 3; s += 1) {
      timesMs.push(runStress());
    }

    gcFn?.();
    const endHeapMb = heapMb();
    expect(timesMs).toHaveLength(3);
    for (const ms of timesMs) expect(ms).toBeLessThan(5000);
    expect(endHeapMb - baseHeapMb).toBeLessThan(gcFn ? 4 : 32);
  });
});
