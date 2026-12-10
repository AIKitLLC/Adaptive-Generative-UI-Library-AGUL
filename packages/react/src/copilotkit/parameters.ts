/**
 * The `parameters` of the CopilotKit form tool, written as a plain Standard Schema object.
 *
 * Why not zod: CopilotKit 1.92 takes any Standard Schema V1 as `parameters` and turns it into the
 * JSON Schema the model sees by calling `~standard.jsonSchema.input()` (Standard JSON Schema V1) before
 * it tries zod. AGUL already has that JSON Schema (`agulFormToolInputSchema` in core), so a small object
 * that hands it over is enough. No zod and no CopilotKit import, so this entry adds no dependency.
 *
 * `validate` is kept loose on purpose: CopilotKit 1.92 does not call it for tool arguments, and the
 * real check (`readFormToolInput`, which cleans the model's schema) runs in the render component, where
 * a bad form can be shown as an alert and reported back to the model.
 */
import { agulFormToolInputSchema } from '@aikitstudio/agul-core';

/** The tool arguments as CopilotKit types them. The form component reads them with `readFormToolInput`. */
export type AgulFormToolArgs = Record<string, unknown>;

/** The Standard Schema V1 + Standard JSON Schema V1 shape that CopilotKit's `parameters` accepts. */
export interface AgulFormParameters {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => { readonly value: AgulFormToolArgs } | { readonly issues: ReadonlyArray<{ readonly message: string }> };
    readonly jsonSchema: {
      readonly input: (options: { readonly target: string }) => Record<string, unknown>;
      readonly output: (options: { readonly target: string }) => Record<string, unknown>;
    };
    readonly types?: { readonly input: AgulFormToolArgs; readonly output: AgulFormToolArgs } | undefined;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// a fresh copy each time: CopilotKit deletes `additionalProperties` from the schema it gets, in place
const inputJsonSchema = (): Record<string, unknown> => JSON.parse(JSON.stringify(agulFormToolInputSchema));

/** `parameters` for the `agul_form` tool in CopilotKit: the model sees `agulFormToolInputSchema`. */
export const agulFormParameters: AgulFormParameters = {
  '~standard': {
    version: 1,
    vendor: 'agul',
    validate: (value) => (isRecord(value) ? { value } : { issues: [{ message: 'The form tool input must be an object.' }] }),
    jsonSchema: { input: inputJsonSchema, output: inputJsonSchema },
  },
};
