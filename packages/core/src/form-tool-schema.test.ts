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

  it('drops pattern, which could freeze the tab, and keeps format', () => {
    const cleaned = cleanFormSchema({
      properties: { code: { type: 'string', pattern: '^(a+)+$', format: 'email', maxLength: 40 } },
    });
    expect(cleaned?.properties?.code).toEqual({ type: 'string', format: 'email', maxLength: 40 });
  });

  it('drops a list default under a list of objects, which would draw one row per element', () => {
    const cleaned = cleanFormSchema({
      properties: {
        rows: { type: 'array', items: { type: 'object', properties: { a: { type: 'string' } } }, default: Array.from({ length: 5000 }, () => 0) },
      },
    });
    expect(cleaned?.properties?.rows?.default).toBeUndefined();
  });

  it('cuts a list default of plain values to maxItems and the enum limit', () => {
    const cleaned = cleanFormSchema({
      properties: {
        few: { type: 'array', items: { type: 'string' }, maxItems: 2, default: ['a', 'b', 'c'] },
        many: { type: 'array', items: { type: 'number' }, default: Array.from({ length: 5000 }, () => 1) },
      },
    });
    expect(cleaned?.properties?.few?.default).toEqual(['a', 'b']);
    expect(cleaned?.properties?.many?.default).toHaveLength(500);
  });

  it('cuts an x-agul list such as x-agul-choices to the enum limit', () => {
    const choices = Array.from({ length: 5000 }, (_, i) => ({ value: `c${i}`, label: `Choice ${i}` }));
    const cleaned = cleanFormSchema({ properties: { pick: { type: 'string', 'x-agul-choices': choices, 'x-agul-widget': 'cards' } } });
    expect(cleaned?.properties?.pick?.['x-agul-choices']).toHaveLength(500);
    expect(cleaned?.properties?.pick?.['x-agul-widget']).toBe('cards');
  });
});
