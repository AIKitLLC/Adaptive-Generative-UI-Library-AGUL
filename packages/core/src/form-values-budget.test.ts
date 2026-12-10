import { describe, it, expect } from 'vite-plus/test';
import { FORM_MAX_DRAWN_FIELDS, formFitsBudget } from './form-values-budget.js';
import type { SchemaObject } from './types.js';

const row: SchemaObject = { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } };
const schema: SchemaObject = {
  type: 'object',
  properties: { name: { type: 'string' }, rows: { type: 'array', items: row }, tags: { type: 'array', items: { type: 'string' } } },
};

describe('formFitsBudget', () => {
  it('accepts an ordinary form', () => {
    expect(formFitsBudget(schema, { rows: [{ a: 'x' }, {}], tags: ['a', 'b'] })).toBe(true);
    expect(formFitsBudget(schema, undefined)).toBe(true);
  });

  it('counts list rows of objects, primitives included, and refuses too many', () => {
    // each row: itself + 2 inputs
    expect(formFitsBudget(schema, { rows: Array.from({ length: 150 }, () => 0) })).toBe(true);
    expect(formFitsBudget(schema, { rows: Array.from({ length: 200 }, () => 0) })).toBe(false);
  });

  it('counts nested lists', () => {
    const nested: SchemaObject = {
      type: 'object',
      properties: { outer: { type: 'array', items: { type: 'object', properties: { inner: { type: 'array', items: row } } } } },
    };
    const rows = Array.from({ length: 40 }, () => ({ inner: Array.from({ length: 40 }, () => ({})) }));
    expect(formFitsBudget(nested, { outer: rows })).toBe(false);
  });

  it('does not walk a huge array past the limit', () => {
    const huge = Array.from({ length: 1_000_000 }, () => 0);
    const started = Date.now();
    expect(formFitsBudget(schema, { rows: huge })).toBe(false);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('counts a list of plain values as one tag per value', () => {
    expect(formFitsBudget(schema, { tags: Array.from({ length: 400 }, () => 'a') })).toBe(true);
    expect(formFitsBudget(schema, { tags: Array.from({ length: FORM_MAX_DRAWN_FIELDS }, () => 'a') })).toBe(false);
  });

  it('counts the fieldset of every nested object, empty ones included', () => {
    const empties = Object.fromEntries(Array.from({ length: 199 }, (_, i) => [`o${i}`, { type: 'object', properties: {} }]));
    const wide: SchemaObject = { type: 'object', properties: { rows: { type: 'array', items: { type: 'object', properties: empties } } } };
    expect(formFitsBudget(wide, { rows: Array.from({ length: 998 }, () => ({})) })).toBe(false);
    expect(formFitsBudget(wide, { rows: [{}, {}] })).toBe(true);
  });

  it('counts every option of a widget that draws them all, such as choice cards', () => {
    const cards = (n: number): SchemaObject => ({ type: 'string', 'x-agul-widget': 'choice-cards', enum: Array.from({ length: n }, (_, i) => `c${i}`) });
    const many: SchemaObject = { type: 'object', properties: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`f${i}`, cards(500)])) };
    expect(formFitsBudget(many, {})).toBe(false);
    expect(formFitsBudget({ type: 'object', properties: { pick: cards(4) } }, {})).toBe(true);
    // plugins draw top-level fields only: a nested select is one input
    const nested: SchemaObject = { type: 'object', properties: { box: { type: 'object', properties: { pick: cards(600) } } } };
    expect(formFitsBudget(nested, {})).toBe(true);
  });
});
