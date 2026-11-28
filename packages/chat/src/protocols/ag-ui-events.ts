// The AG-UI event fields this package reads, written out by hand so agul-chat needs no runtime dependency.
// Checked against @ag-ui/core 1.0.5: test fixtures are validated with its own schemas (see ag-ui.test.ts).

export interface AgUiInterrupt {
  id: string;
  reason: string;
  message?: string;
  /** Set when the interrupt asks to approve this tool call. */
  toolCallId?: string;
  /** ISO time after which the interrupt can no longer be answered. */
  expiresAt?: string;
}

export type AgUiEvent =
  | { type: 'RUN_STARTED'; threadId: string; runId: string }
  | { type: 'RUN_FINISHED'; threadId: string; runId: string; outcome?: { type: 'success' } | { type: 'cancelled' } | { type: 'interrupt'; interrupts: AgUiInterrupt[] } }
  | { type: 'RUN_ERROR'; message: string; code?: string }
  | { type: 'TEXT_MESSAGE_START'; messageId: string; role?: 'developer' | 'system' | 'assistant' | 'user' }
  | { type: 'TEXT_MESSAGE_CONTENT'; messageId: string; delta: string }
  | { type: 'TEXT_MESSAGE_END'; messageId: string }
  | { type: 'TEXT_MESSAGE_CHUNK'; messageId?: string; role?: 'developer' | 'system' | 'assistant' | 'user'; delta?: string }
  | { type: 'TOOL_CALL_START'; toolCallId: string; toolCallName: string; parentMessageId?: string }
  | { type: 'TOOL_CALL_ARGS'; toolCallId: string; delta: string }
  | { type: 'TOOL_CALL_END'; toolCallId: string }
  | { type: 'TOOL_CALL_CHUNK'; toolCallId?: string; toolCallName?: string; parentMessageId?: string; delta?: string }
  | { type: 'TOOL_CALL_RESULT'; messageId: string; toolCallId: string; content: unknown }
  | { type: 'REASONING_MESSAGE_START'; messageId: string }
  | { type: 'REASONING_MESSAGE_CONTENT'; messageId: string; delta: string }
  | { type: 'REASONING_MESSAGE_END'; messageId: string }
  | { type: 'REASONING_MESSAGE_CHUNK'; messageId?: string; delta?: string }
  | { type: 'CUSTOM'; name: string; value: unknown };

/** An answer to one interrupt, sent in `RunAgentInput.resume` on the run that continues. */
export interface AgUiResumeEntry {
  interruptId: string;
  status: 'resolved' | 'cancelled';
  payload?: unknown;
}
