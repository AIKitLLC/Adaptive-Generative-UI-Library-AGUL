import { describe, it, expect } from 'vite-plus/test';
import { findListRows, getListItemSchema, isPrimitiveSchema } from './schema.js';
import type { SchemaObject } from './types.js';

const rowSchema: SchemaObject = { type: 'object', properties: { id: { type: 'string' } } };
const rowArray: SchemaObject = { type: 'array', items: rowSchema };

describe('findListRows', () => {
  it('returns the array items directly when schema is an array', () => {
    const result = findListRows(rowArray);
    expect(result).toEqual({ path: [], schema: rowSchema });
  });

  it('finds array under conventional envelope keys (data, items, results, etc.)', () => {
    for (const key of ['data', 'items', 'results', 'content', 'entries', 'records', 'values', 'nodes', 'edges']) {
      const result = findListRows({
        type: 'object',
        properties: { [key]: rowArray },
      });
      expect(result).toEqual({ path: [key], schema: rowSchema });
    }
  });

  it('prefers the earlier envelope key when both items and data are present', () => {
    const schema: SchemaObject = {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'string' } }, data: rowArray },
    };
    expect(findListRows(schema)).toEqual({ path: ['data'], schema: rowSchema });
  });

  it('returns undefined when two non-envelope properties are arrays of objects', () => {
    expect(
      findListRows({
        type: 'object',
        properties: { calls: rowArray, meetings: rowArray },
      }),
    ).toBeUndefined();
  });

  it('finds the only array-of-objects property when no envelope key matches', () => {
    const result = findListRows({
      type: 'object',
      properties: { calls: rowArray, page: { type: 'number' } },
    });
    expect(result).toEqual({ path: ['calls'], schema: rowSchema });
  });

  it('returns undefined when no array-of-objects is found', () => {
    const result = findListRows({
      type: 'object',
      properties: { name: { type: 'string' }, count: { type: 'number' } },
    });
    expect(result).toBeUndefined();
  });

  it('handles one level of nested object wrapping the array', () => {
    const result = findListRows({
      type: 'object',
      properties: { topic_list: { type: 'object', properties: { topics: rowArray } } },
    });
    expect(result).toEqual({ path: ['topic_list', 'topics'], schema: rowSchema });
  });

  it('does not follow a single wrapper when nesting is disabled', () => {
    const schema: SchemaObject = {
      type: 'object',
      properties: { topic_list: { type: 'object', properties: { topics: rowArray } } },
    };
    expect(findListRows(schema, false)).toBeUndefined();
  });

  it('does not recurse beyond one wrapper', () => {
    const result = findListRows({
      type: 'object',
      properties: {
        outer: { type: 'object', properties: { inner: { type: 'object', properties: { items: rowArray } } } },
      },
    });
    expect(result).toBeUndefined();
  });

  it('returns undefined for empty schema', () => {
    expect(findListRows({})).toBeUndefined();
  });

  it('returns undefined for an absent schema', () => {
    expect(findListRows(undefined)).toBeUndefined();
  });
});

describe('getListItemSchema', () => {
  it('returns the item schema when findListRows succeeds', () => {
    expect(getListItemSchema(rowArray)).toEqual(rowSchema);
  });

  it('returns undefined when findListRows fails', () => {
    const result = getListItemSchema({ type: 'object', properties: { name: { type: 'string' } } });
    expect(result).toBeUndefined();
  });
});

describe('isPrimitiveSchema', () => {
  it.each(['string', 'number', 'integer', 'boolean'])('accepts %s', (type) => {
    expect(isPrimitiveSchema({ type })).toBe(true);
  });

  it.each(['object', 'array', 'null', 'date'])('rejects %s', (type) => {
    expect(isPrimitiveSchema({ type })).toBe(false);
  });

  it('rejects absent and untyped schemas', () => {
    expect(isPrimitiveSchema(undefined)).toBe(false);
    expect(isPrimitiveSchema({})).toBe(false);
  });
});
