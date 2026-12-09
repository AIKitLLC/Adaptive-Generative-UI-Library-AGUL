/**
 * Cleans a form schema that a model wrote, before AGUL draws it.
 *
 * Why: a tool call is untrusted input, and the form renderer trusts its schema (it calls `.trim()` on
 * `title`, iterates `required`, maps `enum`). One wrong type would throw during render, and because the
 * part stays in the chat history, the page would crash again on every reload. So every keyword the
 * renderer reads is copied only when its type is right, nesting and field count are capped, and the
 * rest is dropped.
 */
import type { SchemaObject } from './types.js';
import { FORM_PATTERN_MAX_INPUT, isSafePattern } from './safe-pattern.js';

/** Deepest nesting of objects and arrays a model form may use. */
export const FORM_SCHEMA_MAX_DEPTH = 6;
/** Most fields, at all levels together, a model form may have. */
export const FORM_SCHEMA_MAX_FIELDS = 200;

const TYPES = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array']);
const TEXT_KEYS = ['title', 'description', 'format'] as const;
const NUMBER_KEYS = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'] as const;
const FLAG_KEYS = ['readOnly', 'writeOnly'] as const;
const MAX_ENUM = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPrimitive = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));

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
  // a pattern runs on every keystroke, so one that can backtrack forever is dropped (see safe-pattern),
  // and a field that keeps one is capped at FORM_PATTERN_MAX_INPUT characters, so even an allowed
  // pattern stays fast. This runs after the number keys so the model's own maxLength can't undo it.
  if (typeof value.pattern === 'string' && isSafePattern(value.pattern)) {
    out.pattern = value.pattern;
    // the form tests patterns on text only, so only a text field needs the cap
    if (out.type === undefined || out.type === 'string') {
      out.maxLength = Math.min(out.maxLength ?? FORM_PATTERN_MAX_INPUT, FORM_PATTERN_MAX_INPUT);
    }
  }
  if (Array.isArray(value.enum)) {
    const values = value.enum.filter(isPrimitive).slice(0, MAX_ENUM);
    if (values.length > 0) out.enum = values;
  }
  if (isPrimitive(value.default) || (Array.isArray(value.default) && value.default.every(isPrimitive))) {
    out.default = value.default;
  }
  for (const [key, extension] of Object.entries(value)) {
    if (key.startsWith('x-agul-')) out[key as `x-${string}`] = extension;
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
