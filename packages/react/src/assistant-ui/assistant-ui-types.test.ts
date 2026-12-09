/**
 * Type check against assistant-ui's own types, without installing assistant-ui.
 *
 * Why: the adapter is written against the structural shape of a toolkit's human tool. The types below are
 * copied, trimmed, from `@assistant-ui/core` 0.3.38 (`dist/types/message.d.ts`,
 * `dist/react/types/MessagePartComponentTypes.d.ts`, `dist/react/model-context/toolbox.d.ts`),
 * `assistant-stream` 0.3.59 (`dist/core/tool/tool-types.d.ts`, `HumanTool`) and `@types/json-schema` 7
 * (`JSONSchema7`, only the keywords AGUL's schema uses). If AGUL's tool stops fitting them,
 * `npm run typecheck` fails here. Update the copy when moving to a new assistant-ui version.
 */
import type React from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { agulFormToolkit } from './agul-form-tool.js';

// ---- copied, trimmed, from @types/json-schema 7 ----
type JSONSchema7TypeName = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';
interface JSONSchema7 {
  type?: JSONSchema7TypeName | JSONSchema7TypeName[] | undefined;
  description?: string | undefined;
  properties?: { [key: string]: JSONSchema7 | boolean } | undefined;
  required?: string[] | undefined;
  additionalProperties?: JSONSchema7 | boolean | undefined;
}

// ---- copied, trimmed, from @assistant-ui/core 0.3.38 ----
type MessagePartStatus =
  | { readonly type: 'running' }
  | { readonly type: 'complete' }
  | { readonly type: 'incomplete'; readonly reason: 'cancelled' | 'length' | 'content-filter' | 'other' | 'error'; readonly error?: unknown };
type ToolCallMessagePartStatus =
  | { readonly type: 'requires-action'; readonly reason: 'tool-calls' | 'interrupt' }
  | { readonly type: 'incomplete'; readonly reason: 'tool-calls'; readonly error?: unknown }
  | MessagePartStatus;
type ToolCallMessagePart<TArgs = Record<string, unknown>, TResult = unknown> = {
  readonly type: 'tool-call';
  readonly toolCallId: string;
  readonly toolName: string;
  readonly args: TArgs;
  readonly result?: TResult | undefined;
  readonly isError?: boolean | undefined;
  readonly isPreliminary?: boolean | undefined;
  readonly argsText: string;
};
interface ToolResponseLike<TResult> {
  readonly result: TResult;
  readonly isError: boolean;
}
type ToolCallMessagePartProps<TArgs = any, TResult = unknown> = ToolCallMessagePart<TArgs, TResult> & {
  readonly status: MessagePartStatus | ToolCallMessagePartStatus;
  addResult: (result: TResult | ToolResponseLike<TResult>) => void;
  resume: (payload: unknown) => void;
  respondToApproval: (response: unknown) => Promise<void>;
};
type ToolCallMessagePartComponent<TArgs = any, TResult = any> = React.ComponentType<ToolCallMessagePartProps<TArgs, TResult>>;

// ---- copied, trimmed, from assistant-stream 0.3.59 (HumanTool) and @assistant-ui/core (toolbox) ----
type HumanTool = {
  type: 'human';
  description?: string | undefined;
  parameters: JSONSchema7;
  disabled?: boolean;
  display?: 'standalone';
  execute?: undefined;
};
type ToolDefinition<TArgs extends Record<string, unknown> = Record<string, unknown>, TResult = unknown> = HumanTool & {
  render: ToolCallMessagePartComponent<TArgs, TResult>;
};
type Toolkit = Record<string, ToolDefinition<any, any>>;
declare function Tools(config: { toolkit: Toolkit }): unknown;

describe('assistant-ui 0.15 types', () => {
  it('accepts agulFormToolkit() as a toolkit', () => {
    const toolkit: Toolkit = agulFormToolkit({ name: 'ask_form', disabled: false });
    // only checked by the compiler: `Tools` is declared, not defined
    const register = () => Tools({ toolkit: { ...agulFormToolkit(), ...toolkit } });
    expect(typeof register).toBe('function');
    expect(Object.keys(toolkit)).toEqual(['ask_form']);
    expect(toolkit.ask_form?.type).toBe('human');
  });
});
