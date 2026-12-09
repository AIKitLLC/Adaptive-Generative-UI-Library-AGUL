/**
 * Cleans a form schema that a model wrote, before AGUL draws it.
 *
 * Why: a tool call is untrusted input, and the form renderer trusts its schema (it calls `.trim()` on
 * `title`, iterates `required`, maps `enum`). One wrong type would throw during render, and because the
 * part stays in the chat history, the page would crash again on every reload. So every keyword the
 * renderer reads is copied only when its type is right, nesting and field count are capped, and the
 * rest is dropped, `pattern` included.
 */
import type { SchemaObject } from './types.js';

/** Deepest nesting of objects and arrays a model form may use. */
export const FORM_SCHEMA_MAX_DEPTH = 6;
/** Most fields, at all levels together, a model form may have. */
export const FORM_SCHEMA_MAX_FIELDS = 200;

const TYPES = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array']);
// `pattern` is left out on purpose. The form tests it on every keystroke with JavaScript's
// backtracking regex engine, and a model-written pattern such as `^(a+)+$` can freeze the tab; four
// rounds of review kept finding new shapes that slip past a static safety check. `format` (email,
// uri, date...) is checked by safe built-in validators, and the server still validates the values.
const TEXT_KEYS = ['title', 'description', 'format'] as const;
const NUMBER_KEYS = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'] as const;
const FLAG_KEYS = ['readOnly', 'writeOnly'] as const;
const MAX_ENUM = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPrimitive = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));

/**
 * A list default the form can draw. Why: a list of objects draws one row of inputs per element, so a
 * model's `[0,0,0,...]` there drew thousands of rows and froze the page; primitives cannot fill an
 * object row anyway, so that default is dropped. A list of plain values is cut to `maxItems` and to
 * the enum limit.
 */
function cleanListDefault(value: unknown, schema: SchemaObject): Array<string | number | boolean> | undefined {
  if (!Array.isArray(value) || !value.every(isPrimitive)) return undefined;
  if (schema.items && (schema.items.type === 'object' || schema.items.properties)) return undefined;
  const max = typeof schema.maxItems === 'number' && schema.maxItems >= 0 ? Math.min(schema.maxItems, MAX_ENUM) : MAX_ENUM;
  return value.slice(0, max);
}

interface Budget {
  fields: number;
}

function cleanSchema(value: unknown, depth: number, budget: Budget): SchemaObject | undefined {
  if (!isRecord(value) || depth > FORM_SCHEMA_MAX_DEPTH) return undefined;
  const out: SchemaObject = {};

  if (typeof value.type === 'string' && TYPES.has(value.type)) out.type = value.type;
  for (const key of TEXT_KEYS) if (typeof value[key] === 'string') out[key] = value[key];
  for (const key of NUMBER_KEYS) {
    const n = value[key];
    if (typeof n === 'number' && Number.isFinite(n)) out[key] = n;
  }
  for (const key of FLAG_KEYS) if (typeof value[key] === 'boolean') out[key] = value[key];
  if (Array.isArray(value.enum)) {
    const values = value.enum.filter(isPrimitive).slice(0, MAX_ENUM);
    if (values.length > 0) out.enum = values;
  }
  if (isPrimitive(value.default)) out.default = value.default;
  for (const [key, extension] of Object.entries(value)) {
    // a list such as `x-agul-choices` draws one card per entry, so it gets the enum limit
    if (key.startsWith('x-agul-')) out[key as `x-${string}`] = Array.isArray(extension) ? extension.slice(0, MAX_ENUM) : extension;
  }

  if (isRecord(value.properties)) {
    const properties: Record<string, SchemaObject> = {};
    for (const [name, child] of Object.entries(value.properties)) {
      if (budget.fields >= FORM_SCHEMA_MAX_FIELDS) break;
      const cleaned = cleanSchema(child, depth + 1, budget);
      if (!cleaned) continue;
      budget.fields += 1;
      Object.defineProperty(properties, name, { value: cleaned, enumerable: true, writable: true, configurable: true });
    }
    out.properties = properties;
    if (Array.isArray(value.required)) {
      out.required = value.required.filter((name): name is string => typeof name === 'string' && Object.hasOwn(properties, name));
    }
  }
  if (value.items !== undefined) {
    const items = cleanSchema(value.items, depth + 1, budget);
    if (items) out.items = items;
  }
  const listDefault = cleanListDefault(value.default, out);
  if (listDefault) out.default = listDefault;
  return out;
}

/**
 * The model's object schema with only well-typed keywords kept, or `undefined` when no drawable
 * field is left. `type` is set to `object`.
 */
export function cleanFormSchema(value: unknown): SchemaObject | undefined {
  if (!isRecord(value) || (value.type !== undefined && value.type !== 'object')) return undefined;
  const schema = cleanSchema(value, 0, { fields: 0 });
  if (!schema?.properties || Object.keys(schema.properties).length === 0) return undefined;
  return { ...schema, type: 'object' };
}
