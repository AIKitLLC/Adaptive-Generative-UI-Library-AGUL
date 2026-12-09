/**
 * Reads the props assistant-ui passes to a tool-call renderer as something AGUL can draw.
 *
 * Why structural types and no assistant-ui import: `@assistant-ui/react` pins its own runtime, store and
 * zod versions, and agul-react must not force them on anyone. The shape below was checked against
 * `ToolCallMessagePartProps` of `@assistant-ui/core` 0.3.38 (`@assistant-ui/react` 0.15.38). Only the
 * fields AGUL reads are listed, typed wide enough that assistant-ui's own props fit.
 */
import { FORM_MAX_DRAWN_FIELDS, readFormToolInput, type AgulFormToolInput } from '@aikitstudio/agul-core';

/** The tool-call renderer props AGUL reads. assistant-ui's `ToolCallMessagePartProps` fit. */
export interface AssistantUiToolCallProps {
  toolCallId: string;
  toolName: string;
  /** The parsed arguments; partial while the model is still writing them. */
  args: unknown;
  /** The tool result, once someone answered. */
  result?: unknown;
  /** Whether `result` is a partial result that the tool may still replace. */
  isPreliminary?: boolean | undefined;
  /** Whether `result` is an error. */
  isError?: boolean | undefined;
  /**
   * `running` while the model writes the arguments, `requires-action` while the call waits for the
   * user, then `complete`, or `incomplete` when the run stopped first.
   */
  status: { readonly type: string; readonly reason?: string | undefined };
  /** Sets the result of this call: the answer, or an error for the model. */
  addResult: (result: never) => void;
}

/** What to draw for an assistant-ui form-tool call. */
export type AgulAssistantView =
  /** The model is still writing the arguments. */
  | { kind: 'streaming' }
  /** The arguments are complete: show the form and wait for the user. */
  | { kind: 'form'; toolCallId: string; input: AgulFormToolInput }
  /** The user answered: show the form read-only with their values. */
  | { kind: 'answered'; toolCallId: string; input: AgulFormToolInput; values: Record<string, unknown> }
  /**
   * The call failed, or the arguments were not a form AGUL can draw. `report` is set while the call
   * still waits: answer it once with {@link agulAssistantError} so the model can try again.
   */
  | { kind: 'error'; message: string; report?: { toolCallId: string } };

// assistant-ui recognises a tool response by this registered symbol (`ToolResponse` in assistant-stream)
const TOOL_RESPONSE = Symbol.for('aui.tool-response');

/** An error result for `addResult`, in assistant-ui's `ToolResponse` shape, so the model sees a failed call. */
export function agulAssistantError(message: string): { readonly result: string; readonly isError: true } {
  return { [TOOL_RESPONSE]: true, result: message, isError: true } as { readonly result: string; readonly isError: true };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const CANNOT_DRAW = `The model sent a form AGUL cannot draw: \`schema\` needs an object with well-formed properties, and at most ${FORM_MAX_DRAWN_FIELDS} fields, list rows and options.`;

const errorText = (result: unknown): string =>
  typeof result === 'string' && result.trim() !== '' ? result : 'The form tool failed.';

/** The view for one assistant-ui render of the form tool. Never throws on bad input. */
export function readAgulAssistantToolCall(props: AssistantUiToolCallProps): AgulAssistantView {
  const status = props.status?.type;
  if (props.isError) return { kind: 'error', message: errorText(props.result) };
  if (props.result !== undefined && !props.isPreliminary) {
    const input = readFormToolInput(props.args);
    if (!input) return { kind: 'error', message: CANNOT_DRAW };
    return { kind: 'answered', toolCallId: props.toolCallId, input, values: isRecord(props.result) ? props.result : {} };
  }
  if (status === 'running') return { kind: 'streaming' };
  if (status !== 'requires-action') return { kind: 'error', message: 'The form was not answered.' };
  const input = readFormToolInput(props.args);
  if (!input) return { kind: 'error', message: CANNOT_DRAW, report: { toolCallId: props.toolCallId } };
  return { kind: 'form', toolCallId: props.toolCallId, input };
}
