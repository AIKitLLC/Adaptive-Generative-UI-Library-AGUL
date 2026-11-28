// The AI SDK UI message stream chunks this package reads, typed by hand so agul-chat needs no runtime dependency.
// Checked against `ai` 7.0.184 (UIMessageChunk): test fixtures are validated with its own schema and replayed
// through its own readUIMessageStream (see ai-sdk.test.ts).

export type AiSdkChunk =
  | { type: 'start'; messageId?: string }
  | { type: 'finish' }
  | { type: 'abort'; reason?: string }
  | { type: 'error'; errorText: string }
  | { type: 'text-start' | 'text-end' | 'reasoning-start' | 'reasoning-end'; id: string }
  | { type: 'text-delta' | 'reasoning-delta'; id: string; delta: string }
  | { type: 'tool-input-start'; toolCallId: string; toolName: string; title?: string }
  | { type: 'tool-input-delta'; toolCallId: string; inputTextDelta: string }
  | { type: 'tool-input-available'; toolCallId: string; toolName: string; input: unknown; title?: string }
  | { type: 'tool-input-error'; toolCallId: string; toolName: string; input: unknown; errorText: string; title?: string }
  | { type: 'tool-approval-request'; approvalId: string; toolCallId: string; reason?: string; approvalDescriptor?: unknown; inputSchemaInput?: unknown; isAutomatic?: boolean; signature?: string }
  | { type: 'tool-approval-response'; approvalId: string; approved: boolean; reason?: string }
  | { type: 'tool-output-available'; toolCallId: string; output: unknown; preliminary?: boolean }
  | { type: 'tool-output-error'; toolCallId: string; errorText: string }
  | { type: 'tool-output-denied'; toolCallId: string }
  | { type: 'source-url'; sourceId: string; url: string; title?: string }
  | { type: 'source-document'; sourceId: string; mediaType: string; title: string; filename?: string }
  | { type: 'file'; url: string; mediaType: string }
  | { type: `data-${string}`; id?: string; data: unknown; transient?: boolean };
