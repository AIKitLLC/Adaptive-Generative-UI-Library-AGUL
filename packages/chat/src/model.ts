/**
 * Chat state that every transport fills in the same way. The part shapes follow the AI SDK's
 * `UIMessage` parts closely, so a host that also uses the AI SDK (AI Kit Studio does) maps them 1:1,
 * without this package depending on `ai`.
 */

export type ChatRole = 'user' | 'assistant' | 'system';

/**
 * Lifecycle of one tool call. Same names as the AI SDK tool part states:
 * `input-streaming -> input-available -> [approval-requested -> approval-responded] -> output-*`.
 */
export type ToolState =
  | 'input-streaming'
  | 'input-available'
  | 'approval-requested'
  | 'approval-responded'
  | 'output-available'
  | 'output-error'
  | 'output-denied';

export const TERMINAL_TOOL_STATES: readonly ToolState[] = ['output-available', 'output-error', 'output-denied'];

export interface TextPart {
  type: 'text';
  id: string;
  text: string;
  done: boolean;
}

export interface ReasoningPart {
  type: 'reasoning';
  id: string;
  text: string;
  done: boolean;
}

export interface ToolApproval {
  id: string;
  /** Why the server asks, to show on the approval card. Same name as the AI SDK's `approval.requestReason`. */
  requestReason?: string;
  /** Unset until the user answers. */
  approved?: boolean;
  /** The user's reason for the answer. */
  reason?: string;
  /** The answer reached the server. An answer that is given but not sent yet is still the user's to resend. */
  sent?: boolean;
  /** ISO time after which an answer no longer counts (AG-UI `Interrupt.expiresAt`), so a UI can disable the card. */
  expiresAt?: string;
  /**
   * The server already decided (AI SDK `isAutomatic`): show the outcome, never Approve and Deny buttons.
   */
  isAutomatic?: boolean;
  /** Server data that must go back unchanged with the answer (AI SDK `signature`, `descriptor`, `inputSchemaInput`). */
  signature?: string;
  descriptor?: unknown;
  inputSchemaInput?: unknown;
}

/** The approval fields a server sets and expects back as they came. */
export type ServerApprovalFields = Pick<ToolApproval, 'isAutomatic' | 'signature' | 'descriptor' | 'inputSchemaInput'>;

export interface ToolPart {
  type: 'tool';
  toolCallId: string;
  toolName: string;
  /** A display name the server gives the call, when it gives one (AI SDK `title`). */
  title?: string;
  state: ToolState;
  /** Arguments as streamed so far (raw JSON text). */
  inputText: string;
  /** Parsed arguments, once complete. */
  input?: unknown;
  output?: unknown;
  errorText?: string;
  /**
   * Why a call that never finished was closed, so a UI picks its own words instead of showing `errorText`:
   * `stopped` by the user, `run-failed`, or `expired`: an approval nobody answered, so the step never ran.
   */
  endReason?: ToolEndReason;
  approval?: ToolApproval;
}

export type ToolEndReason = 'stopped' | 'run-failed' | 'expired';

/** Anything else a backend streams for the UI, by name (AI SDK `data-*` parts, AG-UI custom events). */
export interface DataPart {
  type: 'data';
  name: string;
  /** With an id, a later part of the same name and id replaces this one (AI SDK `data-*` parts work this way). */
  id?: string;
  data: unknown;
}

/** Typed attachment part (image, PDF, code file, audio) attached to a user or assistant message. */
export interface FilePart {
  type: 'file';
  id: string;
  name: string;
  mediaType: string;
  url?: string;
  sizeBytes?: number;
}

/** Grounded citation / source part (AI SDK `source-url` / `source-document` parity). */
export interface SourcePart {
  type: 'source';
  id: string;
  sourceType: 'url' | 'document';
  url?: string;
  title?: string;
  mediaType?: string;
}

export type ChatPart = TextPart | ReasoningPart | ToolPart | DataPart | FilePart | SourcePart;

export interface ChatMessage {
  id: string;
  role: ChatRole;
  parts: ChatPart[];
  /** The user stopped this reply, so it may be cut short. */
  stopped?: boolean;
}

/**
 * Same names as the AI SDK `ChatStatus`, so hosts map 1:1: `submitted` = sent, nothing back yet;
 * `streaming` = the reply is arriving; `ready` = nothing running; `error` = the last run failed.
 */
export type ChatStatus = 'submitted' | 'streaming' | 'ready' | 'error';

export interface ChatError {
  message: string;
  /** Machine-readable code when the server gives one (AG-UI `RUN_ERROR.code`), to pick copy like "sign in again". */
  code?: string;
  /** The message the error belongs to, when known, so a UI can show it there. */
  messageId?: string;
}

export interface ChatState {
  messages: ChatMessage[];
  status: ChatStatus;
  error?: ChatError;
  runId?: string;
  /** Synchronized shared agent state updated by AG-UI `STATE_SNAPSHOT` and RFC 6902 `STATE_DELTA`. */
  agentState?: unknown;
}

export const initialChatState: ChatState = { messages: [], status: 'ready' };

/** `errorText` on tool calls that were still open when the user stopped the reply. */
export const TOOL_STOPPED_TEXT = 'Stopped before it finished';
/** `errorText` on tool calls that were still open when the run failed. */
export const TOOL_RUN_FAILED_TEXT = 'The run failed before it finished';
/** `errorText` on an approval that was never answered: the step did not run, so it never reads as failed. */
export const TOOL_EXPIRED_TEXT = 'Not run: the approval was not answered';

/** Plain text of a message, e.g. to send prior turns as `[{ role, content }]` history. */
export function messageText(message: ChatMessage): string {
  const parts = message.parts;
  const len = parts.length;
  if (len === 0) return '';
  if (len === 1) {
    const p0 = parts[0]!;
    return p0.type === 'text' ? p0.text : '';
  }
  let out = '';
  for (const part of parts) {
    if (part.type === 'text' && part.text) out += part.text;
  }
  return out;
}
