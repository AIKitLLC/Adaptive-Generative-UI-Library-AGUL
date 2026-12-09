/**
 * Reads a Vercel AI SDK tool part (`message.parts[i]` from `useChat`) as something AGUL can draw.
 *
 * Why structural types and no `ai` import: agul-react must not force an AI SDK version on its users.
 * The shape below was checked against `ai` 7.1.3 (`ToolUIPart` / `DynamicToolUIPart`); only the
 * fields AGUL reads are listed, so newer optional fields don't break it.
 */
import { AGUL_FORM_TOOL_NAME, FORM_MAX_DRAWN_FIELDS, readFormToolInput, type AgulFormToolInput } from '@aikitstudio/agul-core';

/** The fields of an AI SDK tool part that AGUL reads. A real `ToolUIPart` or `DynamicToolUIPart` fits. */
export interface AiSdkToolPart {
  /** `tool-<name>` for a static tool, `dynamic-tool` for a dynamic one. */
  type: string;
  /** Set on `dynamic-tool` parts. */
  toolName?: string;
  toolCallId: string;
  /** `input-streaming`, `input-available`, `approval-requested`, `approval-responded`, `output-available`, `output-error`, `output-denied`. */
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  /** Set on approval states, when the host's tool has `needsApproval`. */
  approval?: { approved?: boolean };
}

/** What to draw for a form-tool part. */
export type AgulToolPartView =
  /** The model is still writing the tool input. */
  | { kind: 'streaming' }
  /** The input is complete: show the form and wait for the user. */
  | { kind: 'form'; toolName: string; toolCallId: string; input: AgulFormToolInput }
  /** The user answered: show the form read-only with their values. */
  | { kind: 'answered'; toolName: string; toolCallId: string; input: AgulFormToolInput; values: Record<string, unknown> }
  /**
   * The tool failed, or the input was not a form AGUL can draw. `report` is set when nobody told the
   * model yet: send it back as an `output-error` so the model can try again.
   */
  | { kind: 'error'; message: string; report?: { toolName: string; toolCallId: string } }
  /** Waiting for approval, or the call was denied: nothing for AGUL to draw. */
  | { kind: 'none' };

/** Tool name of a part: `tool-<name>` → `<name>`, `dynamic-tool` → its `toolName`. */
export function toolNameOf(part: AiSdkToolPart): string | undefined {
  if (part.type === 'dynamic-tool') return part.toolName;
  return part.type.startsWith('tool-') ? part.type.slice('tool-'.length) : undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The view for a form-tool part, or `undefined` when the part belongs to another tool.
 * `toolNames` lists the names the host registered the form tool under (default `agul_form`).
 */
export function readAgulToolPart(
  part: AiSdkToolPart,
  toolNames: readonly string[] = [AGUL_FORM_TOOL_NAME],
): AgulToolPartView | undefined {
  const toolName = toolNameOf(part);
  if (!toolName || !toolNames.includes(toolName)) return undefined;

  if (part.state === 'input-streaming') return { kind: 'streaming' };
  if (part.state === 'output-error') return { kind: 'error', message: part.errorText || 'The form tool failed.' };

  // An approved call still needs the user's answer: the AI SDK keeps the approval when output is added.
  const waiting = part.state === 'input-available' || (part.state === 'approval-responded' && part.approval?.approved === true);
  if (!waiting && part.state !== 'output-available') return { kind: 'none' };

  const input = readFormToolInput(part.input);
  if (!input) {
    const message = `The model sent a form AGUL cannot draw: \`schema\` needs an object with well-formed properties, drawing at most ${FORM_MAX_DRAWN_FIELDS} fields, list rows and options.`;
    return waiting ? { kind: 'error', message, report: { toolName, toolCallId: part.toolCallId } } : { kind: 'error', message };
  }
  if (waiting) return { kind: 'form', toolName, toolCallId: part.toolCallId, input };
  return { kind: 'answered', toolName, toolCallId: part.toolCallId, input, values: isRecord(part.output) ? part.output : {} };
}

/** The argument `useChat().addToolOutput` takes for a successful output. */
export interface AgulToolOutput {
  // `any` so the AI SDK's generic `addToolOutput` (typed by tool name) can be passed as is.
  tool: any;
  toolCallId: string;
  output: Record<string, unknown>;
}

/** The argument `useChat().addToolOutput` takes to report a failed call back to the model. */
export interface AgulToolError {
  tool: any;
  toolCallId: string;
  state: 'output-error';
  errorText: string;
}

/** The `addToolOutput` argument that tells the model its form could not be drawn. */
export function agulToolError(report: { toolName: string; toolCallId: string }, errorText: string): AgulToolError {
  return { tool: report.toolName, toolCallId: report.toolCallId, state: 'output-error', errorText };
}

/** The `addToolOutput` argument for a submitted form: same tool name and call id, the values as output. */
export function agulToolOutput(
  view: { toolName: string; toolCallId: string },
  values: Record<string, unknown>,
): AgulToolOutput {
  return { tool: view.toolName, toolCallId: view.toolCallId, output: values };
}
