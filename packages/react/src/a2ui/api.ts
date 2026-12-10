/**
 * The `AgulForm` component API for A2UI 1.0: the props an agent may write, as a Zod schema.
 *
 * Why `zod/v3`: `@a2ui/web_core` 0.17 builds its schemas with the Zod 3 API, and a component schema
 * must use that API too. Both zod 3.25 and zod 4 ship `zod/v3`, so a host on either line can use
 * this entry point. Names follow the basic catalog: `value` is the two-way binding (as on
 * `TextField`), `action` fires on submit (as on `Button`).
 */
import { z } from 'zod/v3';
import { CommonSchemas } from '@a2ui/web_core/v1_0';

/** Component name an agent writes in `component`. */
export const AGUL_FORM_COMPONENT = 'AgulForm';

/** Id of the catalog that holds `AgulForm`. An agent puts it in `createSurface.catalogId`. */
export const AGUL_CATALOG_ID = 'https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/a2ui/v1_0/catalog.json';

export const AgulFormApi = {
  name: AGUL_FORM_COMPONENT,
  schema: z
    .object({
      schema: z
        .record(z.string(), z.unknown())
        .describe(
          'JSON Schema of the whole form: type "object" with one property per field. Use title, description, enum, ' +
            'format ("date", "email"...), default and required where they help. Nested objects and arrays are allowed.',
        ),
      title: CommonSchemas.DynamicString.describe('REF:#/$defs/DynamicString|Heading above the form.').optional(),
      description: CommonSchemas.DynamicString.describe('REF:#/$defs/DynamicString|One line under the heading.').optional(),
      value: CommonSchemas.DataBinding.describe(
        'REF:#/$defs/DataBinding|Where the form values live in the data model, e.g. {"@path": "/order"}. The form ' +
          'starts from the object there and writes the values back on every change and on submit.',
      ),
      submitLabel: CommonSchemas.DynamicString.describe('REF:#/$defs/DynamicString|Text of the submit button. Default "Submit".').optional(),
      action: CommonSchemas.Action.describe(
        'REF:#/$defs/Action|Fired on submit, after the values are written to `value`. Bind its event context to ' +
          'the same path, e.g. {"values": {"@path": "/order"}}, to receive the submitted object.',
      ),
      weight: z.number().describe('Relative weight inside a Row or Column, like CSS flex-grow.').optional(),
    })
    .strict(),
};
