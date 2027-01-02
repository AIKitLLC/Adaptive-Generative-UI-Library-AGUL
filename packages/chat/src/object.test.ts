import { describe, expect, it } from 'vite-plus/test';
import { createPartialObjectStream, sanitizePartialObject, type DeepPartial, type PartialObjectSchema } from './object.js';

interface Recipe {
  title: string;
  servings: number;
  tags: string[];
  meta: { verified: boolean; notes: string };
}

const recipeSchema: PartialObjectSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    servings: { type: 'number' },
    tags: { type: 'array', items: { type: 'string' } },
    meta: {
      type: 'object',
      properties: {
        verified: { type: 'boolean' },
        notes: { type: 'string' },
      },
    },
  },
};

describe('@aikitstudio/agul-chat/object (S27 createPartialObjectStream)', () => {
  it('streams progressive DeepPartial<T> snapshots and strips undeclared & prototype-pollution keys', () => {
    const snapshots: Array<DeepPartial<Recipe>> = [];
    const stream = createPartialObjectStream<Recipe>({
      schema: recipeSchema,
      onUpdate: (val) => snapshots.push(val),
    });

    const deltas = [
      '{"title":"Pho',
      ' Bo","injected":"evil","__proto__":{"polluted":true},',
      '"servings":4,"tags":["broth","her',
      'bs"],"meta":{"verified":tr',
      'ue,"notes":"simmer","constructor":{"x":1}}}',
    ];

    for (const d of deltas) stream.push(d);
    const finalVal = stream.complete();

    expect(snapshots.length).toBeGreaterThanOrEqual(4);
    expect(snapshots[0]).toEqual({ title: 'Pho' });
    expect(finalVal).toEqual({
      title: 'Pho Bo',
      servings: 4,
      tags: ['broth', 'herbs'],
      meta: { verified: true, notes: 'simmer' },
    });
    expect(Object.hasOwn(finalVal as object, 'injected')).toBe(false);
    expect(Object.hasOwn(finalVal as object, '__proto__')).toBe(false);
    expect(Object.hasOwn((finalVal?.meta ?? {}) as object, 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(stream.getSnapshot().done).toBe(true);
    expect(stream.getSnapshot().overflowed).toBe(false);

    stream.dispose();
    expect(stream.getValue()).toBeUndefined();
    expect(stream.getSnapshot().disposed).toBe(true);
    expect(stream.push('{"title":"after"}')).toBeUndefined();
    // Idempotent dispose
    expect(() => stream.dispose()).not.toThrow();
  });

  it('enforces UTF-8 byte cap, delta cap, and maxDepth fail-closed without throwing', () => {
    // UTF-8 4-byte emoji exceeds byte cap even though UTF-16 length is smaller
    const byteStream = createPartialObjectStream<{ s: string }>({ maxBytes: 12 });
    byteStream.push('{"s":"🚀'); // 10 UTF-8 bytes
    expect(byteStream.getSnapshot().overflowed).toBe(false);
    byteStream.push('🚀"}'); // +6 UTF-8 bytes -> 16 > 12 -> overflow
    expect(byteStream.getSnapshot().overflowed).toBe(true);
    byteStream.dispose();

    // Delta cap
    const deltaStream = createPartialObjectStream<{ a: string }>({ maxDeltas: 3 });
    deltaStream.push('{"a":"1');
    deltaStream.push('2');
    deltaStream.push('3');
    expect(deltaStream.getSnapshot().overflowed).toBe(false);
    deltaStream.push('4"}');
    expect(deltaStream.getSnapshot().overflowed).toBe(true);
    deltaStream.dispose();

    // Depth cap & non-finite sanitization
    expect(sanitizePartialObject({ a: { b: { c: 1 } } }, undefined, 1)).toEqual({ a: {} });
    expect(sanitizePartialObject({ n: Number.NaN, inf: Number.POSITIVE_INFINITY, ok: 42 })).toEqual({ ok: 42 });
  });

  it('stress: 50,000 streaming object chunks across n=3 sequential runs with bounded latency & flat post-GC heap', () => {
    const gcFn = (globalThis as { gc?: () => void }).gc;
    const runBatch = () => {
      const t0 = performance.now();
      let totalChunks = 0;
      // 1,000 objects × 50 streaming chunks = 50,000 chunks per sequential run
      for (let obj = 0; obj < 1000; obj += 1) {
        const stream = createPartialObjectStream<{ id: number; text: string; ok: boolean }>({
          schema: {
            type: 'object',
            properties: { id: { type: 'number' }, text: { type: 'string' }, ok: { type: 'boolean' } },
          },
          maxBytes: 4096,
        });
        stream.push(`{"id":${obj},"text":"`);
        totalChunks += 1;
        for (let c = 0; c < 48; c += 1) {
          stream.push('ab');
          totalChunks += 1;
        }
        stream.push('","ok":true}');
        totalChunks += 1;
        const done = stream.complete();
        if (done?.id !== obj || done.ok !== true) {
          throw new Error(`mismatch on object ${obj}`);
        }
        stream.dispose();
      }
      return { totalChunks, elapsedMs: performance.now() - t0 };
    };

    // Warmup
    runBatch();
    gcFn?.();
    const baseHeapMb = process.memoryUsage().heapUsed / (1024 * 1024);

    const timesMs: number[] = [];
    for (let sample = 0; sample < 3; sample += 1) {
      const r = runBatch();
      expect(r.totalChunks).toBe(50_000);
      timesMs.push(r.elapsedMs);
    }

    gcFn?.();
    const endHeapMb = process.memoryUsage().heapUsed / (1024 * 1024);
    expect(timesMs).toHaveLength(3);
    for (const ms of timesMs) expect(ms).toBeLessThan(5000);
    // Flat post-GC retained heap (generous ceiling when --expose-gc is not passed, tight when gc is present)
    expect(endHeapMb - baseHeapMb).toBeLessThan(gcFn ? 4 : 32);
  });
});
