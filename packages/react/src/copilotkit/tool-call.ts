/**
 * Reads the props CopilotKit passes to a human-in-the-loop `render` as something AGUL can draw.
 *
 * Why structural types and no CopilotKit import: `@copilotkit/react-core` is large and pins its own
 * versions, and agul-react must not force them on anyone. The shape below was checked against the
 * `ReactHumanInTheLoop` type of `@copilotkit/react-core` 1.92.0 (`/v2` entry). Only the fields AGUL
 * reads are listed, and they are typed wide enough that CopilotKit's own props fit.
 */
import { FORM_MAX_DRAWN_FIELDS, readFormToolInput, type AgulFormToolInput } from '@aikitstudio/agul-core';

/** CopilotKit's tool call status values (`ToolCallStatus` in `@copilotkit/core`). */
export const COPILOTKIT_STATUS = { inProgress: 'inProgress', executing: 'executing', complete: 'complete' } as const;

/** The render props of a CopilotKit `useHumanInTheLoop` tool that AGUL reads. CopilotKit's props fit. */
export interface CopilotKitToolRenderProps {
  name: string;
  toolCallId: string;
  /** `inProgress` while the model writes the arguments, `executing` while it waits for the user, then `complete`. */
  status: string;
  /** The parsed tool arguments; partial while `inProgress`. */
  args: unknown;
  /** The tool result as text, once `complete`. */
  result?: unknown;
  /** Sends the tool result back to the agent. Set only while `executing`. */
  respond?: (result: unknown) => Promise<void>;
  description?: string;
  agentId?: string;
}

/** What to draw for a CopilotKit form-tool call. */
export type AgulCopilotView =
  /** The model is still writing the arguments. */
  | { kind: 'streaming' }
  /** The arguments are complete: show the form and wait for the user. */
  | { kind: 'form'; toolCallId: string; input: AgulFormToolInput }
  /** The user answered: show the form read-only with their values. */
  | { kind: 'answered'; toolCallId: string; input: AgulFormToolInput; values: Record<string, unknown> }
  /**
   * The call failed, or the arguments were not a form AGUL can draw. `report` is set while the call
   * still waits: send {@link agulCopilotError} back once with `respond` so the model can try again.
   */
  | { kind: 'error'; message: string; report?: { toolCallId: string } };

/** Prefix of an error result. CopilotKit writes failed frontend tools the same way (`Error: ...`). */
const ERROR_PREFIX = 'Error: ';

/** The text to `respond` with when the form cannot be drawn, so the model sees a failed call. */
export function agulCopilotError(message: string): string {
  return `${ERROR_PREFIX}${message}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The submitted values from a `complete` result: CopilotKit sends an object result back as JSON text. */
function readResult(result: unknown): { values: Record<string, unknown> } | { error: string } {
  if (isRecord(result)) return { values: result };
  if (typeof result !== 'string') return { values: {} };
  if (result.startsWith(ERROR_PREFIX)) return { error: result.slice(ERROR_PREFIX.length) || 'The form tool failed.' };
  try {
    const parsed: unknown = JSON.parse(result);
    return { values: isRecord(parsed) ? parsed : {} };
  } catch {
    return { values: {} };
  }
}

const CANNOT_DRAW = `The model sent a form AGUL cannot draw: \`schema\` needs an object with well-formed properties, drawing at most ${FORM_MAX_DRAWN_FIELDS} fields, list rows and options.`;

/** The view for one CopilotKit render of the form tool. Never throws on bad input. */
export function readAgulCopilotToolCall(props: CopilotKitToolRenderProps): AgulCopilotView {
  if (props.status === COPILOTKIT_STATUS.inProgress) return { kind: 'streaming' };
  const waiting = props.status === COPILOTKIT_STATUS.executing;
  if (!waiting) {
    const result = readResult(props.result);
    if ('error' in result) return { kind: 'error', message: result.error };
    const input = readFormToolInput(props.args);
    if (!input) return { kind: 'error', message: CANNOT_DRAW };
    return { kind: 'answered', toolCallId: props.toolCallId, input, values: result.values };
  }
  const input = readFormToolInput(props.args);
  if (!input) return { kind: 'error', message: CANNOT_DRAW, report: { toolCallId: props.toolCallId } };
  return { kind: 'form', toolCallId: props.toolCallId, input };
}
