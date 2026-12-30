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

const refCache = new WeakMap<Record<string, SchemaObject>, Array<Map<string, SchemaObject> | undefined>>();
const inlineCache = new WeakMap<Record<string, SchemaObject>, WeakMap<SchemaObject, Map<number, SchemaObject>>>();

function hasRefSiblings(schema: SchemaObject): boolean {
  for (const key in schema) {
    if (key !== '$ref') return true;
  }
  return false;
}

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

    let byDepth = refCache.get(schemas);
    if (!byDepth) {
      byDepth = [];
      refCache.set(schemas, byDepth);
    }
    let cache = byDepth[depth];
    if (!cache) {
      cache = new Map();
      byDepth[depth] = cache;
    }
    let resolved = cache.get(name);
    if (!resolved) {
      resolved = { title: name, ...dereferenceSchema(target, schemas, depth - 1)! };
      cache.set(name, resolved);
    }

    if (!hasRefSiblings(schema)) return resolved;
    const { $ref: _ref, ...siblings } = schema;
    return { ...resolved, ...siblings };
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

function hasPrimitiveProperty(schema: SchemaObject | undefined): boolean {
  const props = schema?.properties;
  if (!props) return false;
  for (const key in props) {
    if (isPrimitiveSchema(props[key])) return true;
  }
  return false;
}

/**
 * Returns a concrete object schema carrying primitive properties if `schema` is either an object with
 * primitive fields or a `oneOf`/`anyOf` union containing one (e.g. Stripe `Customer | DeletedCustomer`).
 */
export function unwrapRecordVariant(schema: SchemaObject | undefined): SchemaObject | undefined {
  if (!schema) return undefined;
  if (hasPrimitiveProperty(schema)) return schema;
  const variants = schema.anyOf ?? schema.oneOf;
  if (variants?.length) {
    for (const variant of variants) {
      if (hasPrimitiveProperty(variant)) return variant;
    }
    for (const variant of variants) {
      if (variant?.properties) return variant;
    }
  }
  return schema;
}

export interface ResolveListRowOptions {
  /** Max `$ref` hops followed along the single envelope/array chain (default `6`). */
  maxEnvelopeHops?: number;
  /** Dereference depth applied only to the discovered row item schema (default `1`). */
  maxItemDepth?: number;
}

function followSingleRef(
  schema: SchemaObject | undefined,
  schemas: Record<string, SchemaObject>,
  visited: Set<string>,
  remainingHops: { count: number },
): SchemaObject | undefined {
  let current = schema;
  while (current?.$ref && remainingHops.count > 0) {
    const name = refName(current.$ref);
    if (visited.has(name)) return { type: 'object', title: name };
    const target = schemas[name];
    if (!target) return { type: 'object', title: name };
    visited.add(name);
    remainingHops.count -= 1;
    current = target;
  }
  if (current?.allOf?.length) {
    const mergedProps: Record<string, SchemaObject> = {};
    let merged: SchemaObject = { ...current };
    for (const part of current.allOf) {
      const resolved = followSingleRef(part, schemas, visited, remainingHops);
      if (resolved?.properties) Object.assign(mergedProps, resolved.properties);
      if (resolved?.type && !merged.type) merged.type = resolved.type;
      if (resolved?.items && !merged.items) merged.items = resolved.items;
    }
    if (current.properties) Object.assign(mergedProps, current.properties);
    if (Object.keys(mergedProps).length > 0) merged = { ...merged, type: 'object', properties: mergedProps };
    return merged;
  }
  return current;
}

/**
 * Bounded envelope-walk list row resolver (Issue #64): walks ONLY the single response -> envelope ->
 * array -> item `$ref` chain (cycle-guarded, O(hops) memory, zero recursive sibling expansion) and
 * dereferences only the discovered row schema at `maxItemDepth` (default 1) so deeply nested list
 * responses (> `MAX_REF_DEPTH`) still yield table columns without unbounded `$ref` inlining.
 */
export function resolveListRowSchema(
  rawResponse: SchemaObject | undefined,
  schemas: Record<string, SchemaObject>,
  options: ResolveListRowOptions = {},
): { path: string[]; schema: SchemaObject | undefined } | undefined {
  if (!rawResponse) return undefined;
  const maxEnvelopeHops = options.maxEnvelopeHops ?? 6;
  const maxItemDepth = options.maxItemDepth ?? 0;
  const visited = new Set<string>();
  const hops = { count: maxEnvelopeHops };

  const walk = (
    node: SchemaObject | undefined,
    allowNestedObject: boolean,
  ): { path: string[]; rawItem: SchemaObject | undefined } | undefined => {
    const resolved = followSingleRef(node, schemas, visited, hops);
    if (!resolved) return undefined;
    if (resolved.type === 'array') return { path: [], rawItem: resolved.items };

    const props = resolved.properties;
    if (!props) return undefined;

    for (const key of ROW_KEYS) {
      const prop = followSingleRef(props[key], schemas, visited, hops);
      if (prop?.type === 'array') return { path: [key], rawItem: prop.items };
    }

    let singleArrayKey: string | undefined;
    let singleArrayItem: SchemaObject | undefined;
    let arrayCount = 0;
    let singleObjectKey: string | undefined;
    let singleObjectProp: SchemaObject | undefined;
    let objectCount = 0;

    for (const key in props) {
      const prop = followSingleRef(props[key], schemas, visited, hops);
      if (!prop) continue;
      if (prop.type === 'array') {
        const item = followSingleRef(prop.items, schemas, visited, hops);
        if (item && (item.type === 'object' || !!item.properties || !!item.title || !!item.allOf || !!item.anyOf || !!item.oneOf)) {
          arrayCount += 1;
          singleArrayKey = key;
          singleArrayItem = prop.items;
        }
      } else if (prop.type === 'object' || !!prop.properties || !!prop.title) {
        objectCount += 1;
        singleObjectKey = key;
        singleObjectProp = prop;
      }
    }

    if (arrayCount === 1 && singleArrayKey) {
      return { path: [singleArrayKey], rawItem: singleArrayItem };
    }
    if (allowNestedObject && arrayCount === 0 && objectCount === 1 && singleObjectKey && singleObjectProp) {
      const inner = walk(singleObjectProp, false);
      if (inner && inner.path.length > 0) {
        return { path: [singleObjectKey, ...inner.path], rawItem: inner.rawItem };
      }
    }
    return undefined;
  };

  const found = walk(rawResponse, true);
  if (!found) return undefined;
  if (!found.rawItem) return { path: found.path, schema: undefined };

  // Follow any remaining wrapper `$ref` hops on the row item itself, then dereference at shallow depth
  const itemVisited = new Set<string>();
  const itemTarget = followSingleRef(found.rawItem, schemas, itemVisited, { count: maxEnvelopeHops });
  const itemTitle = found.rawItem.$ref ? refName(found.rawItem.$ref) : itemTarget?.title;
  const dereferenced = dereferenceSchema(itemTarget, schemas, maxItemDepth);
  const schema = dereferenced
    ? unwrapRecordVariant(itemTitle && !dereferenced.title ? { title: itemTitle, ...dereferenced } : dereferenced)
    : undefined;
  return { path: found.path, schema };
}
