/**
 * Reads the raw `AgulForm` properties an agent wrote, without trusting them.
 *
 * Why raw: the generic binder would walk the whole JSON Schema as if it held bindings, and a key
 * such as `@path` inside it would be read as one. So the schema is taken as plain data and cleaned
 * with core's `cleanFormSchema` (the same sanitizer as the `agul_form` tool); only `value` and
 * `action` are read as A2UI values.
 */
import { cleanFormSchema, type SchemaObject } from '@aikitstudio/agul-core';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What the form needs from the raw properties, or why it cannot be drawn. */
export type AgulFormProps =
  | { ok: true; schema: SchemaObject; valuePath: string; action: Record<string, unknown> }
  | { ok: false; message: string };

/** JSON Pointer of a data binding: `@path` from A2UI 1.0, `path` from 0.9. */
export function bindingPath(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const path = value['@path'] ?? value.path;
  return typeof path === 'string' && path !== '' ? path : undefined;
}

export function readAgulFormProps(properties: unknown): AgulFormProps {
  if (!isRecord(properties)) return { ok: false, message: 'The form has no properties.' };
  const schema = cleanFormSchema(properties.schema);
  if (!schema) {
    return { ok: false, message: 'The agent sent a form AGUL cannot draw: `schema` needs an object with well-formed properties.' };
  }
  const valuePath = bindingPath(properties.value);
  if (!valuePath) return { ok: false, message: 'The form needs `value`, a data binding such as {"@path": "/form"}.' };
  if (!isRecord(properties.action)) return { ok: false, message: 'The form needs an `action` to send its values.' };
  return { ok: true, schema, valuePath, action: properties.action };
}

/**
 * The submitted values as plain JSON: what the data model and the agent can hold. Drops
 * `undefined`, functions and anything that does not survive `JSON.stringify`.
 */
export function plainValues(values: unknown): Record<string, unknown> {
  try {
    const plain: unknown = JSON.parse(JSON.stringify(values ?? {}));
    return isRecord(plain) ? plain : {};
  } catch {
    return {};
  }
}

/** The object at the form's path, used as the form's starting values. Anything else starts empty. */
export function initialValues(value: unknown): Record<string, unknown> {
  return isRecord(value) ? plainValues(value) : {};
}
