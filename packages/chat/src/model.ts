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
  /** Unset until the user answers. */
  approved?: boolean;
  reason?: string;
}

export interface ToolPart {
  type: 'tool';
  toolCallId: string;
  toolName: string;
  state: ToolState;
  /** Arguments as streamed so far (raw JSON text). */
  inputText: string;
  /** Parsed arguments, once complete. */
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: ToolApproval;
}

/** Anything else a backend streams for the UI, by name (AI SDK `data-*` parts, AG-UI custom events). */
export interface DataPart {
  type: 'data';
  name: string;
  /** With an id, a later part of the same name and id replaces this one (AI SDK `data-*` parts work this way). */
  id?: string;
  data: unknown;
}

export type ChatPart = TextPart | ReasoningPart | ToolPart | DataPart;

export interface ChatMessage {
  id: string;
  role: ChatRole;
  parts: ChatPart[];
}

export type ChatStatus = 'idle' | 'streaming' | 'error';

export interface ChatState {
  messages: ChatMessage[];
  status: ChatStatus;
  error?: string;
  runId?: string;
}

export const initialChatState: ChatState = { messages: [], status: 'idle' };

/** Plain text of a message, e.g. to send prior turns as `[{ role, content }]` history. */
export function messageText(message: ChatMessage): string {
  return message.parts
    .filter((part): part is TextPart => part.type === 'text')
    .map((part) => part.text)
    .join('');
}
