import { describe, it, expect } from 'vite-plus/test';
import { cleanFormSchema, FORM_SCHEMA_MAX_DEPTH, FORM_SCHEMA_MAX_FIELDS } from './form-tool-schema.js';

describe('cleanFormSchema', () => {
  it('keeps the keywords the form renderer reads', () => {
    const schema = {
      type: 'object',
      required: ['day'],
      properties: {
        day: { type: 'string', format: 'date', title: 'Day', description: 'Which day', default: '2026-12-09' },
        kind: { type: 'string', enum: ['sick', 'personal'], 'x-agul-widget': 'radio' },
        hours: { type: 'integer', minimum: 1, maximum: 8 },
        tags: { type: 'array', items: { type: 'string', enum: ['a', 'b'] }, minItems: 1 },
      },
    };
    expect(cleanFormSchema(schema)).toEqual(schema);
  });

  it('drops keywords with the wrong type instead of failing later in render', () => {
    const cleaned = cleanFormSchema({
      required: 5,
      properties: { a: { title: 5, enum: 'abc', minimum: 'x', type: 'weird', default: { nested: true } }, b: null },
    });
    expect(cleaned).toEqual({ type: 'object', properties: { a: {} } });
  });

  it('keeps only required names that are fields', () => {
    expect(cleanFormSchema({ properties: { a: {} }, required: ['a', 'b', 3] })?.required).toEqual(['a']);
  });

  it('returns undefined when no field is left or the type is not object', () => {
    expect(cleanFormSchema({ properties: { a: null } })).toBeUndefined();
    expect(cleanFormSchema({ type: 'string', properties: { a: {} } })).toBeUndefined();
    expect(cleanFormSchema([])).toBeUndefined();
  });

  it('caps nesting depth', () => {
    let deep: Record<string, unknown> = { type: 'string' };
    for (let i = 0; i < 5000; i++) deep = { type: 'object', properties: { n: deep } };
    let depth = 0;
    let node = cleanFormSchema(deep)?.properties?.n;
    while (node?.properties?.n) {
      node = node.properties.n;
      depth += 1;
    }
    expect(depth).toBeLessThan(FORM_SCHEMA_MAX_DEPTH);
  });

  it('caps the number of fields', () => {
    const properties = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`f${i}`, { type: 'string' }]));
    expect(Object.keys(cleanFormSchema({ properties })?.properties ?? {})).toHaveLength(FORM_SCHEMA_MAX_FIELDS);
  });

  it('keeps a __proto__ field as a plain field without touching Object.prototype', () => {
    const cleaned = cleanFormSchema(JSON.parse('{"properties":{"__proto__":{"type":"string","title":"x"}}}'));
    expect(Object.keys(cleaned?.properties ?? {})).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).title).toBeUndefined();
  });

  it('drops a pattern that could freeze the tab, and keeps a safe one', () => {
    const cleaned = cleanFormSchema({
      properties: { slow: { type: 'string', pattern: '^(a+)+$' }, ok: { type: 'string', pattern: '^[A-Z]{3}$' } },
    });
    expect(cleaned?.properties?.slow).toEqual({ type: 'string' });
    expect(cleaned?.properties?.ok).toEqual({ type: 'string', pattern: '^[A-Z]{3}$', maxLength: 128 });
  });

  it("caps a patterned field at 128 characters even when the model asks for more", () => {
    const cleaned = cleanFormSchema({ properties: { a: { type: 'string', pattern: '^\\d+$', maxLength: 100000 }, b: { type: 'string', pattern: '^\\d+$', maxLength: 10 } } });
    expect(cleaned?.properties?.a?.maxLength).toBe(128);
    expect(cleaned?.properties?.b?.maxLength).toBe(10);
  });
});
