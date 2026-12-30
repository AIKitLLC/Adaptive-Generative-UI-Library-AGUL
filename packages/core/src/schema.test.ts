import { describe, it, expect } from 'vite-plus/test';
import {
  findListRows,
  getListItemSchema,
  isPrimitiveSchema,
  MAX_REF_DEPTH,
  resolveListRowSchema,
  unwrapRecordVariant,
} from './schema.js';
import { parseOpenAPISync } from './parser.js';
import { buildResources } from './resources.js';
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

describe('resolveListRowSchema & Issue #64 deeply nested schemas', () => {
  it('resolves list table columns across 5-hop $ref chains without raising MAX_REF_DEPTH', () => {
    expect(MAX_REF_DEPTH).toBe(3);
    const spec = {
      openapi: '3.0.2',
      info: { title: 'Deep Nesting', version: '1.0.0' },
      paths: {
        '/realms': {
          get: {
            operationId: 'listRealms',
            responses: {
              '2XX': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/Hop1Envelope' },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Hop1Envelope: { $ref: '#/components/schemas/Hop2Page' },
          Hop2Page: {
            type: 'object',
            properties: {
              items: { $ref: '#/components/schemas/Hop3Array' },
            },
          },
          Hop3Array: {
            type: 'array',
            items: { $ref: '#/components/schemas/Hop4ItemAlias' },
          },
          Hop4ItemAlias: { $ref: '#/components/schemas/RealmRepresentation' },
          RealmRepresentation: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              realm: { type: 'string' },
              enabled: { type: 'boolean' },
              parent: { $ref: '#/components/schemas/RealmRepresentation' },
            },
          },
        },
      },
    };

    const parsed = parseOpenAPISync(spec);
    const [resource] = buildResources(parsed);
    expect(resource).toBeDefined();
    expect(resource!.list?.rowsPath).toEqual(['items']);
    expect(resource!.recordSchema?.properties?.id).toEqual({ type: 'string' });
    expect(resource!.recordSchema?.properties?.realm).toEqual({ type: 'string' });
    expect(resource!.recordSchema?.properties?.enabled).toEqual({ type: 'boolean' });
    // Self-referential child stays bounded (never infinitely expanded)
    expect(resource!.recordSchema?.properties?.parent).toEqual({ type: 'object', title: 'RealmRepresentation' });
  });

  it('terminates safely on circular $ref chains inside envelopes and items', () => {
    const schemas: Record<string, SchemaObject> = {
      LoopA: { $ref: '#/components/schemas/LoopB' },
      LoopB: { $ref: '#/components/schemas/LoopA' },
    };
    expect(resolveListRowSchema({ $ref: '#/components/schemas/LoopA' }, schemas)).toBeUndefined();
  });

  it('unwraps anyOf/oneOf record variants (Stripe Customer | DeletedCustomer pattern) so columns survive', () => {
    const customer: SchemaObject = {
      type: 'object',
      title: 'Customer',
      properties: { id: { type: 'string' }, email: { type: 'string' } },
    };
    const deleted: SchemaObject = {
      type: 'object',
      title: 'DeletedCustomer',
      properties: { id: { type: 'string' }, deleted: { type: 'boolean' } },
    };
    const union: SchemaObject = { anyOf: [customer, deleted] };
    expect(unwrapRecordVariant(union)).toEqual(customer);

    const spec = {
      openapi: '3.0.0',
      info: { title: 'Stripe-like', version: '1.0.0' },
      paths: {
        '/v1/customers': {
          get: {
            operationId: 'listCustomers',
            responses: {
              '200': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Customer' } } },
                    },
                  },
                },
              },
            },
          },
        },
        '/v1/customers/{id}': {
          get: {
            operationId: 'getCustomer',
            responses: {
              '200': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: {
                      anyOf: [
                        { $ref: '#/components/schemas/Customer' },
                        { $ref: '#/components/schemas/DeletedCustomer' },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
      components: { schemas: { Customer: customer, DeletedCustomer: deleted } },
    };

    const [resource] = buildResources(parseOpenAPISync(spec));
    expect(Object.keys(resource!.recordSchema?.properties ?? {})).toEqual(['id', 'email']);
  });
});
