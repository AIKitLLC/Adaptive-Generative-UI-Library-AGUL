import { describe, expect, it } from 'vite-plus/test';
import { parsePartialJson } from './tools.js';

describe('parsePartialJson regression suite (#183 / P3 UTF-8 maxBytes)', () => {
  it('enforces options.maxBytes by exact UTF-8 byte length (incl. 4-byte astral emoji and 3-byte CJK)', () => {
    // '{"a":"🚀"}' -> UTF-16 length is 10, UTF-8 byte length is 12 (6 ASCII + 4 emoji + 2 ASCII)
    const astral = '{"a":"🚀"}';
    expect(astral.length).toBe(10);
    expect(new TextEncoder().encode(astral).length).toBe(12);
    expect(parsePartialJson(astral, { maxBytes: 12 })).toEqual({ a: '🚀' });
    expect(parsePartialJson(astral, { maxBytes: 11 })).toBeUndefined();
    expect(parsePartialJson(astral, { maxBytes: 10 })).toBeUndefined();

    // 3-byte CJK: '{"k":"中中"}' -> UTF-16 length is 10, UTF-8 byte length is 14
    const cjk = '{"k":"中中"}';
    expect(new TextEncoder().encode(cjk).length).toBe(14);
    expect(parsePartialJson(cjk, { maxBytes: 14 })).toEqual({ k: '中中' });
    expect(parsePartialJson(cjk, { maxBytes: 13 })).toBeUndefined();

    // 2-byte Latin: '{"k":"éé"}' -> UTF-16 length is 10, UTF-8 byte length is 12
    const latin = '{"k":"éé"}';
    expect(new TextEncoder().encode(latin).length).toBe(12);
    expect(parsePartialJson(latin, { maxBytes: 12 })).toEqual({ k: 'éé' });
    expect(parsePartialJson(latin, { maxBytes: 11 })).toBeUndefined();

    // Lone high surrogate encodes to 3 UTF-8 bytes (U+FFFD)
    const lone = '{"a":"\ud800"}';
    expect(new TextEncoder().encode(lone).length).toBe(11);
    expect(parsePartialJson(lone, { maxBytes: 10 })).toBeUndefined();
    expect(parsePartialJson(lone, { maxBytes: 11 })).toEqual({ a: '\ud800' });

    // Non-positive maxBytes always rejects
    expect(parsePartialJson('{}', { maxBytes: 0 })).toBeUndefined();
    expect(parsePartialJson('{}', { maxBytes: -1 })).toBeUndefined();
  });

  it('enforces default maxDepth=32 boundary (accepts 32, rejects 33)', () => {
    const depth32 = '['.repeat(32) + '1' + ']'.repeat(32);
    const depth33 = '['.repeat(33) + '1' + ']'.repeat(33);
    expect(parsePartialJson(depth32)).toBeDefined();
    expect(parsePartialJson(depth33)).toBeUndefined();

    const partialDepth32 = '{"a":'.repeat(32) + '1';
    const partialDepth33 = '{"a":'.repeat(33) + '1';
    expect(parsePartialJson(partialDepth32)).toBeDefined();
    expect(parsePartialJson(partialDepth33)).toBeUndefined();
  });

  it('recovers truncated strings, escapes, primitives (tr/fa/nu/1e-/1.), and keeps __proto__ safe', () => {
    expect(parsePartialJson('{"s":"hello\\')).toEqual({ s: 'hello' });
    expect(parsePartialJson('{"s":"quote\\"inside')).toEqual({ s: 'quote"inside' });
    expect(parsePartialJson('{"a":1,"b":tr')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"b":fa')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"b":nu')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"b":1e-')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a": 1.')).toEqual({});
    expect(parsePartialJson('[1, 2, 3.')).toEqual([1, 2]);
    expect(parsePartialJson('[true, nu')).toEqual([true]);

    // Prototype pollution safety: JSON.parse must never mutate Object.prototype
    const protoPayload = parsePartialJson('{"__proto__":{"polluted":true},"ok":1}') as Record<string, unknown>;
    expect(protoPayload.ok).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const partialProto = parsePartialJson('{"__proto__":{"polluted":true') as Record<string, unknown>;
    expect(partialProto).toBeDefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
