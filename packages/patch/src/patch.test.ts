import { describe, expect, it } from 'vite-plus/test';
import {
  JsonPatchError,
  applyJsonPatch,
  deepEqual,
  escapeJsonPointerToken,
  formatJsonPointer,
  getByPointer,
  parseJsonPointer,
  validateJsonPatch,
  type JsonPatchOp,
} from './index.js';

describe('@aikitstudio/agul-patch (RFC 6902 / RFC 6901)', () => {
  it('applies all 6 RFC 6902 ops with structural sharing (untouched siblings keep === identity)', () => {
    const untouched = { deep: [10, 20] };
    const doc = {
      user: { name: 'Ada', role: 'eng' },
      items: ['a', 'b'],
      meta: { tag: 'v1' },
      untouched,
    };

    const ops: JsonPatchOp[] = [
      { op: 'test', path: '/user/name', value: 'Ada' },
      { op: 'replace', path: '/user/name', value: 'Grace' },
      { op: 'add', path: '/items/-', value: 'c' },
      { op: 'add', path: '/items/1', value: 'x' },
      { op: 'copy', from: '/meta', path: '/metaCopy' },
      { op: 'move', from: '/meta/tag', path: '/user/tag' },
      { op: 'remove', path: '/user/role' },
    ];

    const next = applyJsonPatch(doc, ops) as Record<string, unknown>;
    expect(next).toEqual({
      user: { name: 'Grace', tag: 'v1' },
      items: ['a', 'x', 'b', 'c'],
      meta: {},
      metaCopy: { tag: 'v1' },
      untouched: { deep: [10, 20] },
    });
    // Structural sharing: untouched sibling retains exact reference identity
    expect(next.untouched).toBe(untouched);
    // Input document was never mutated
    expect(doc.user.name).toBe('Ada');
    expect(doc.items).toEqual(['a', 'b']);
  });

  it('handles RFC 6901 escaping (~0 / ~1) and rejects malformed escapes', () => {
    expect(escapeJsonPointerToken('a/b~c')).toBe('a~1b~0c');
    expect(formatJsonPointer(['a/b', 'm~n'])).toBe('/a~1b/m~0n');
    expect(parseJsonPointer('/a~1b/m~0n')).toEqual(['a/b', 'm~n']);
    expect(() => parseJsonPointer('/bad~2escape')).toThrow(JsonPatchError);
    expect(() => parseJsonPointer('missing-leading-slash')).toThrow(JsonPatchError);

    const doc = { 'a/b': { 'm~n': 42 } };
    expect(getByPointer(doc, '/a~1b/m~0n')).toBe(42);
    expect(getByPointer(doc, '/missing/key')).toBeUndefined();
  });

  it('rolls back atomically when a later op or test fails', () => {
    const doc = { count: 1, label: 'orig' };
    expect(() =>
      applyJsonPatch(doc, [
        { op: 'replace', path: '/count', value: 2 },
        { op: 'test', path: '/label', value: 'wrong' },
      ]),
    ).toThrow(JsonPatchError);
    expect(doc).toEqual({ count: 1, label: 'orig' });
  });

  it('blocks prototype pollution in pointers, from-paths, and nested patch values', () => {
    const doc = { ok: true };
    const hostileOps: JsonPatchOp[] = [
      { op: 'add', path: '/__proto__/polluted', value: true },
      { op: 'add', path: '/constructor/prototype/polluted', value: true },
      { op: 'add', path: '/prototype/x', value: 1 },
      { op: 'add', path: '/safe', value: JSON.parse('{"__proto__":{"pwn":1}}') },
      { op: 'move', from: '/__proto__', path: '/x' },
    ];
    for (const op of hostileOps) {
      expect(() => applyJsonPatch(doc, [op])).toThrow(JsonPatchError);
      expect(validateJsonPatch([op]).ok).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).pwn).toBeUndefined();
    expect(() => getByPointer(doc, '/__proto__/toString')).toThrow(JsonPatchError);
    expect(getByPointer(doc, '/toString')).toBeUndefined();
  });

  it('enforces maxOps, maxDepth, maxPointerLength, and rejects move into own descendant', () => {
    const manyOps: JsonPatchOp[] = Array.from({ length: 10 }, (_, i) => ({
      op: 'add',
      path: `/k${i}`,
      value: i,
    }));
    expect(() => applyJsonPatch({}, manyOps, { maxOps: 5 })).toThrow(JsonPatchError);
    expect(() => parseJsonPointer('/a'.repeat(40), 32)).toThrow(JsonPatchError);
    expect(() => parseJsonPointer('/' + 'a'.repeat(100), 32, 64)).toThrow(JsonPatchError);
    expect(() =>
      applyJsonPatch({ a: { b: { c: 1 } } }, [{ op: 'move', from: '/a/b', path: '/a/b/c/d' }]),
    ).toThrow(JsonPatchError);
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
  });

  it('CoW batching (#183) prevents single-clone aliasing, rolls back cleanly, handles copy/move & wide 10k-key objects', () => {
    // 1. Copy followed by mutating copied subtree must never alias source or original doc
    const orig = {
      src: { nested: { count: 1, list: [10, 20] } },
      keep: { untouched: true },
    };
    const next = applyJsonPatch(orig, [
      { op: 'copy', from: '/src', path: '/dup' },
      { op: 'replace', path: '/dup/nested/count', value: 99 },
      { op: 'add', path: '/dup/nested/list/-', value: 30 },
      { op: 'move', from: '/src/nested/list/0', path: '/dup/moved' },
    ]) as typeof orig & { dup: { nested: { count: number; list: number[] }; moved: number } };

    expect(next.dup.nested.count).toBe(99);
    expect(next.dup.nested.list).toEqual([10, 20, 30]);
    expect(next.dup.moved).toBe(10);
    expect(next.src.nested.count).toBe(1);
    expect(next.src.nested.list).toEqual([20]);
    expect(next.keep).toBe(orig.keep);
    // Original document untouched
    expect(orig.src.nested.count).toBe(1);
    expect(orig.src.nested.list).toEqual([10, 20]);

    // 2. Atomic rollback after multiple CoW mutations on the same container
    const base = { a: { x: 1, y: 2 }, arr: [1, 2, 3] };
    expect(() =>
      applyJsonPatch(base, [
        { op: 'replace', path: '/a/x', value: 10 },
        { op: 'replace', path: '/a/y', value: 20 },
        { op: 'add', path: '/arr/-', value: 4 },
        { op: 'test', path: '/a/x', value: 999 }, // forces rollback
      ]),
    ).toThrow(JsonPatchError);
    expect(base).toEqual({ a: { x: 1, y: 2 }, arr: [1, 2, 3] });

    // 3. Nested __proto__ inside copy/replace value is rejected
    expect(() =>
      applyJsonPatch({ a: {} }, [
        { op: 'replace', path: '/a', value: JSON.parse('{"ok":1,"nested":{"__proto__":{"pwn":1}}}') },
      ]),
    ).toThrow(JsonPatchError);
    expect(({} as Record<string, unknown>).pwn).toBeUndefined();

    // 4. Wide 10,000-key object: single-clone CoW batch applies 100 ops without mutating source
    const wide: Record<string, number> = {};
    for (let i = 0; i < 10_000; i += 1) wide[`k${i}`] = i;
    const batchOps: JsonPatchOp[] = [];
    for (let i = 0; i < 100; i += 1) {
      batchOps.push({ op: 'replace', path: `/k${i * 100}`, value: -i - 1 });
    }
    const patchedWide = applyJsonPatch(wide, batchOps) as Record<string, number>;
    expect(patchedWide).not.toBe(wide);
    expect(patchedWide.k0).toBe(-1);
    expect(patchedWide.k9900).toBe(-100);
    expect(patchedWide.k1).toBe(1);
    expect(wide.k0).toBe(0);
    expect(wide.k9900).toBe(9900);
  });
});
