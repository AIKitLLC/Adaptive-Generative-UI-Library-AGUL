/**
 * Type check against CopilotKit's own types, without installing CopilotKit.
 *
 * Why: the adapter is written against the structural shape of `useHumanInTheLoop`'s argument. The types
 * below are copied, trimmed, from `@copilotkit/react-core` 1.92.0 (`dist/copilotkit-kwpfvpGk.d.mts`,
 * `ReactHumanInTheLoop`), `@copilotkit/core` 1.92.0 (`dist/index-Dg9z4JNj.d.mts`, `FrontendTool`,
 * `ToolCallStatus`) and `@standard-schema/spec` 1.1.0 (`StandardSchemaV1`). If AGUL's tool stops fitting
 * them, `npm run typecheck` fails here. Update the copy when moving to a new CopilotKit version.
 */
import type React from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { agulFormTool } from './agul-form-tool.js';

// ---- copied from @copilotkit/core 1.92.0 ----
declare enum ToolCallStatus {
  InProgress = 'inProgress',
  Executing = 'executing',
  Complete = 'complete',
}

// ---- copied from @standard-schema/spec 1.1.0 ----
interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1.Props<Input, Output>;
}
declare namespace StandardSchemaV1 {
  interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
    readonly validate: (value: unknown, options?: { readonly libraryOptions?: Record<string, unknown> | undefined }) => Result<Output> | Promise<Result<Output>>;
  }
  type Result<Output> = { readonly value: Output; readonly issues?: undefined } | { readonly issues: ReadonlyArray<{ readonly message: string }> };
}

// ---- copied from @copilotkit/core 1.92.0 (FrontendTool, without handler) ----
type FrontendTool<T extends Record<string, unknown> = Record<string, unknown>> = {
  type?: 'frontend' | 'human-in-the-loop';
  name: string;
  description?: string;
  parameters?: StandardSchemaV1<any, T>;
  followUp?: boolean;
  reconnectBehavior?: 'passive' | 'resume-pending';
  agentId?: string;
  available?: boolean;
  webmcp?: boolean | { annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean } };
};

// ---- copied from @copilotkit/react-core 1.92.0 ----
type ReactHumanInTheLoop<T extends Record<string, unknown> = Record<string, unknown>> = FrontendTool<T> & {
  render: React.ComponentType<
    | { name: string; description: string; toolCallId: string; agentId?: string; args: Partial<T>; status: ToolCallStatus.InProgress; result: undefined; respond: undefined }
    | { name: string; description: string; toolCallId: string; agentId?: string; args: T; status: ToolCallStatus.Executing; result: undefined; respond: (result: unknown) => Promise<void> }
    | { name: string; description: string; toolCallId: string; agentId?: string; args: T; status: ToolCallStatus.Complete; result: string; respond: undefined }
  >;
};
declare function useHumanInTheLoop<T extends Record<string, unknown> = Record<string, unknown>>(tool: ReactHumanInTheLoop<T>, deps?: ReadonlyArray<unknown>): void;

describe('CopilotKit 1.92 types', () => {
  it('accepts agulFormTool() as a useHumanInTheLoop argument', () => {
    const tool: ReactHumanInTheLoop = agulFormTool({ agentId: 'support', followUp: true });
    // only checked by the compiler: `useHumanInTheLoop` is declared, not defined
    const useAgulForm = () => useHumanInTheLoop(agulFormTool());
    expect(typeof useAgulForm).toBe('function');
    expect(tool.name).toBe('agul_form');
  });
});
