import type { SchemaObject } from './types.js';

function refName(ref: string): string {
  return ref.split('/').pop() ?? ref;
}

function mergeAllOf(parts: SchemaObject[]): SchemaObject {
  const merged: SchemaObject = { type: 'object', properties: {}, required: [] };

  for (const part of parts) {
    const { properties, required, allOf: _allOf, ...rest } = part;
    Object.assign(merged, rest);
    Object.assign(merged.properties!, properties);
    merged.required!.push(...(required ?? []));
  }

  merged.required = [...new Set(merged.required)];
  return merged;
}

/** How many `$ref` hops are inlined below a schema; UI never renders deeper than this. */
export const MAX_REF_DEPTH = 3;

const refCache = new WeakMap<Record<string, SchemaObject>, Map<string, SchemaObject>>();
const inlineCache = new WeakMap<Record<string, SchemaObject>, WeakMap<SchemaObject, Map<number, SchemaObject>>>();

/**
 * Inline `$ref`s (up to `depth` hops) and flatten `allOf`, so UI code never needs the schema registry.
 * Deeper and recursive references become a `{ type: 'object', title }` stub. Results are cached per
 * registry (both `$ref` targets and inline compound schemas) with a zero-copy fast path for leaf
 * schemas, so shared sub-schemas are resolved once and allocations stay minimal.
 */
export function dereferenceSchema(
  schema: SchemaObject | undefined,
  schemas: Record<string, SchemaObject>,
  depth: number = MAX_REF_DEPTH,
): SchemaObject | undefined {
  if (!schema) return undefined;

  if (schema.$ref) {
    const name = refName(schema.$ref);
    const target = schemas[name];
    if (!target || depth <= 0) {
      return { type: 'object', title: name };
    }

    let cache = refCache.get(schemas);
    if (!cache) {
      cache = new Map();
      refCache.set(schemas, cache);
    }
    const key = `${depth}:${name}`;
    let resolved = cache.get(key);
    if (!resolved) {
      resolved = { title: name, ...dereferenceSchema(target, schemas, depth - 1)! };
      cache.set(key, resolved);
    }

    const { $ref: _ref, ...siblings } = schema;
    return Object.keys(siblings).length > 0 ? { ...resolved, ...siblings } : resolved;
  }

  // Zero-copy fast path for leaf/primitive schemas that have no nested `$ref` or combinators.
  if (!schema.allOf?.length && !schema.properties && !schema.items && !schema.oneOf && !schema.anyOf) {
    return schema;
  }

  let registryInline = inlineCache.get(schemas);
  if (!registryInline) {
    registryInline = new WeakMap();
    inlineCache.set(schemas, registryInline);
  }
  let byDepth = registryInline.get(schema);
  const cached = byDepth?.get(depth);
  if (cached) return cached;

  let result: SchemaObject = schema;
  let cloned = false;
  const ensureClone = () => {
    if (!cloned) {
      result = { ...result };
      cloned = true;
    }
  };

  if (schema.allOf?.length) {
    const { allOf, ...own } = schema;
    const parts = allOf.map((part) => dereferenceSchema(part, schemas, depth)!);
    result = mergeAllOf([...parts, own]);
    cloned = true;
  }

  if (result.properties) {
    const props = result.properties;
    let nextProps: Record<string, SchemaObject> | undefined;
    for (const [key, value] of Object.entries(props)) {
      const nextVal = dereferenceSchema(value, schemas, depth)!;
      if (nextVal !== value) {
        if (!nextProps) nextProps = { ...props };
        nextProps[key] = nextVal;
      }
    }
    if (nextProps) {
      ensureClone();
      result.properties = nextProps;
    }
  }

  if (result.items) {
    const nextItems = dereferenceSchema(result.items, schemas, depth);
    if (nextItems !== result.items) {
      ensureClone();
      result.items = nextItems;
    }
  }

  for (const key of ['oneOf', 'anyOf'] as const) {
    const list = result[key];
    if (list) {
      let changed = false;
      const mapped = list.map((part) => {
        const nextPart = dereferenceSchema(part, schemas, depth)!;
        if (nextPart !== part) changed = true;
        return nextPart;
      });
      if (changed) {
        ensureClone();
        result[key] = mapped;
      }
    }
  }

  if (!byDepth) {
    byDepth = new Map();
    registryInline.set(schema, byDepth);
  }
  byDepth.set(depth, result);
  return result;
}

const ROW_KEYS = ['data', 'items', 'results', 'content', 'entries', 'records', 'values', 'nodes', 'edges'];

function isRecordSchema(schema: SchemaObject | undefined): boolean {
  return !!schema && (schema.type === 'object' || !!schema.properties || !!schema.title);
}

/**
 * Locate the rows of a list response. Recognises `T[]`, a conventional envelope key
 * (`{ data | items | results | entries ...: T[] }`), the only array-of-objects property
 * (`{ calls: T[], page, ... }`), and one level of single-object nesting (`{ topic_list: { topics: T[] } }`).
 */
export function findListRows(
  schema: SchemaObject | undefined,
  nested = true,
): { path: string[]; schema: SchemaObject | undefined } | undefined {
  if (!schema) return undefined;
  if (schema.type === 'array') return { path: [], schema: schema.items };

  const properties = schema.properties ?? {};
  for (const key of ROW_KEYS) {
    if (properties[key]?.type === 'array') return { path: [key], schema: properties[key].items };
  }

  const arrays = Object.entries(properties).filter(
    ([, property]) => property.type === 'array' && isRecordSchema(property.items),
  );
  if (arrays.length === 1) return { path: [arrays[0][0]], schema: arrays[0][1].items };

  if (nested && arrays.length === 0) {
    const objects = Object.entries(properties).filter(([, property]) => isRecordSchema(property));
    if (objects.length === 1) {
      const inner = findListRows(objects[0][1], false);
      if (inner && inner.path.length > 0) return { path: [objects[0][0], ...inner.path], schema: inner.schema };
    }
  }

  return undefined;
}

/** Row schema of a list response, see {@link findListRows}. */
export function getListItemSchema(schema: SchemaObject | undefined): SchemaObject | undefined {
  return findListRows(schema)?.schema;
}

const PRIMITIVE_TYPES = new Set(['string', 'number', 'integer', 'boolean']);

export function isPrimitiveSchema(schema: SchemaObject | undefined): boolean {
  return !!schema && PRIMITIVE_TYPES.has(schema.type ?? '');
}
