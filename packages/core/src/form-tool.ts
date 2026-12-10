/**
 * The "ask the user with a form" tool contract, shared by every agent-framework adapter.
 *
 * Why it lives in core: the model writes a JSON Schema, and AGUL turns it into a form. That works the
 * same in the Vercel AI SDK, CopilotKit, assistant-ui or a plain chat. Each adapter only maps its own
 * tool-call shape to this input and sends the answers back. So the contract is defined once, with no React.
 */
import { cleanFormSchema } from './form-tool-schema.js';
import { formFitsBudget } from './form-values-budget.js';
import type { SchemaObject } from './types.js';

/** Default tool name. Hosts may register the tool under another name and pass it to the adapter. */
export const AGUL_FORM_TOOL_NAME = 'agul_form';

/** Tool description for the model: when to call it and what to put in `schema`. */
export const AGUL_FORM_TOOL_DESCRIPTION =
  'Ask the user for structured input with a form. Put a JSON Schema of type "object" in `schema`: ' +
  'one property per field, with `title`, `description`, `enum`, `format` ("date", "email"...) and ' +
  '`required` where they help. The tool result is the object the user submitted.';

/** What the model sends when it calls the form tool. */
export interface AgulFormToolInput {
  /** JSON Schema of the form, `type: "object"` with `properties`. */
  schema: SchemaObject;
  /** Heading above the form. */
  title?: string;
  /** One line under the heading. */
  description?: string;
  /** Text of the submit button. Default "Submit". */
  submitLabel?: string;
}

/**
 * JSON Schema of {@link AgulFormToolInput}, to use as the tool's input schema
 * (for example `jsonSchema(agulFormToolInputSchema)` in the AI SDK).
 */
export const agulFormToolInputSchema = {
  type: 'object',
  properties: {
    schema: {
      type: 'object',
      description: 'JSON Schema of the form: type "object" with one property per field.',
    },
    title: { type: 'string', description: 'Heading above the form.' },
    description: { type: 'string', description: 'One line under the heading.' },
    submitLabel: { type: 'string', description: 'Text of the submit button.' },
  },
  required: ['schema'],
  additionalProperties: false,
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/**
 * Reads a form-tool input coming from a model. Returns `undefined` when it cannot be drawn as a form:
 * no `schema`, or a schema that is not an object with at least one well-formed field. Keywords with the
 * wrong type are dropped (see `cleanFormSchema`). Models sometimes send the schema as a JSON string, so a
 * string that parses to an object is accepted too.
 */
export function readFormToolInput(input: unknown): AgulFormToolInput | undefined {
  if (!isRecord(input)) return undefined;
  let schema: unknown = input.schema;
  if (typeof schema === 'string') {
    try {
      schema = JSON.parse(schema);
    } catch {
      return undefined;
    }
  }
  const cleaned = cleanFormSchema(schema);
  if (!cleaned || !isRecord(schema)) return undefined;
  // a schema that alone draws too much (such as many choice-card fields) would freeze the page
  if (!formFitsBudget(cleaned, {})) return undefined;
  return {
    schema: cleaned,
    title: optionalText(input.title) ?? optionalText(schema.title),
    description: optionalText(input.description) ?? optionalText(schema.description),
    submitLabel: optionalText(input.submitLabel),
  };
}
