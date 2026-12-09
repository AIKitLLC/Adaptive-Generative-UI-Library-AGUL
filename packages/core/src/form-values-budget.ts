/**
 * How many inputs a schema form would draw for given values, so a renderer can refuse a form that
 * would freeze the page.
 *
 * Why: a list of objects draws one row of inputs for every element of its value array. A model or
 * an agent controls that array (a tool call's `default`, an A2UI data model, a stored tool result),
 * so a few kilobytes of `[0,0,0,...]` under a 20-field row drew 45,000 inputs and froze the tab for
 * half a minute, again on every reload. Counting first and drawing an alert instead keeps the page
 * alive without silently dropping rows the user would then send back short.
 */
import type { SchemaObject } from './types.js';

/** Most inputs, list rows and fieldsets together, a form drawn from untrusted values may have. */
export const FORM_MAX_DRAWN_FIELDS = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isObjectSchema = (schema: SchemaObject | undefined): boolean =>
  !!schema && (schema.type === 'object' || !!schema.properties);

function countObject(schema: SchemaObject, value: unknown, limit: number, topLevel = false): number {
  let total = 0;
  const values = isRecord(value) ? value : {};
  for (const [key, property] of Object.entries(schema.properties ?? {})) {
    total += countField(property, Object.hasOwn(values, key) ? values[key] : undefined, limit - total, topLevel);
    if (total > limit) return total;
  }
  return total;
}

function countField(schema: SchemaObject, value: unknown, limit: number, topLevel: boolean): number {
  // a nested object draws its own fieldset and legend, even with no fields inside
  if (isObjectSchema(schema)) return schema.properties ? 1 + countObject(schema, value, limit - 1) : 0;
  if (schema.type === 'array' && isObjectSchema(schema.items)) {
    const items = schema.items as SchemaObject;
    if (!items.properties || !Array.isArray(value)) return 1;
    // every row costs at least its own row (label and Remove button), even with no inputs
    let total = 1;
    for (const row of value) {
      total += 1 + countObject(items, row, limit - total);
      if (total > limit) return total;
    }
    return total;
  }
  // a list of plain values draws one tag per value
  const options = topLevel ? widgetOptions(schema) : 0;
  if (schema.type === 'array' && Array.isArray(value)) return Math.max(1, value.length, options);
  return Math.max(1, options);
}

/**
 * A widget such as choice cards draws every option at once, where a plain select draws them only when
 * opened. Field plugins draw top-level fields only, so nested fields are not counted this way.
 */
function widgetOptions(schema: SchemaObject): number {
  if (schema['x-agul-widget'] === undefined) return 0;
  const length = (list: unknown) => (Array.isArray(list) ? list.length : 0);
  return Math.max(length(schema.enum), length(schema.items?.enum), length(schema['x-agul-choices']), length(schema.items?.['x-agul-choices']));
}

/**
 * Whether drawing `schema` with `values` stays within `limit` inputs. Stops counting as soon as it
 * goes over, so a huge array costs no more than the limit to check.
 */
export function formFitsBudget(schema: SchemaObject, values: unknown, limit = FORM_MAX_DRAWN_FIELDS): boolean {
  return countObject(schema, values, limit, true) <= limit;
}
