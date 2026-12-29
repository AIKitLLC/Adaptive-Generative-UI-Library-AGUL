/**
 * Protocol-agnostic synthetic stream events that compile on-the-fly into either:
 *  - AI SDK UI message stream chunks (`ai-sdk`)
 *  - AG-UI protocol events (`ag-ui`)
 */

export type ProtocolVariant = 'ai-sdk' | 'ag-ui';

export type SyntheticEvent =
  | { kind: 'user-turn'; text: string }
  | { kind: 'run-start'; runId: string; messageId: string }
  | { kind: 'text-start'; messageId: string; partId: string }
  | { kind: 'text-delta'; messageId: string; partId: string; delta: string; tokens?: number }
  | { kind: 'text-end'; messageId: string; partId: string }
  | { kind: 'tool-start'; messageId: string; toolCallId: string; toolName: string; title?: string }
  | { kind: 'tool-input-delta'; toolCallId: string; delta: string; tokens?: number }
  | { kind: 'tool-input-end'; toolCallId: string; toolName: string; input?: unknown }
  | { kind: 'tool-approval-request'; toolCallId: string; approvalId: string; reason: string }
  | { kind: 'tool-approval-response'; approvalId: string; toolCallId: string; approved: boolean; reason?: string }
  | { kind: 'tool-output'; toolCallId: string; output: unknown; denied?: boolean }
  | { kind: 'run-finish'; runId: string }
  | { kind: 'raw-utf8-bytes'; messageId: string; partId: string; bytes: Uint8Array };

/**
 * Encodes a single SyntheticEvent into zero or more protocol JSON objects
 * understood by `createAiSdkDecoder` or `createAgUiDecoder`.
 */
export function encodeProtocolEvents(event: SyntheticEvent, protocol: ProtocolVariant): unknown[] {
  if (protocol === 'ai-sdk') {
    switch (event.kind) {
      case 'run-start':
        return [{ type: 'start', messageId: event.messageId }];
      case 'text-start':
        return [{ type: 'text-start', id: event.partId }];
      case 'text-delta':
        return [{ type: 'text-delta', id: event.partId, delta: event.delta }];
      case 'text-end':
        return [{ type: 'text-end', id: event.partId }];
      case 'tool-start':
        return [{ type: 'tool-input-start', toolCallId: event.toolCallId, toolName: event.toolName, ...(event.title ? { title: event.title } : {}) }];
      case 'tool-input-delta':
        return [{ type: 'tool-input-delta', toolCallId: event.toolCallId, inputTextDelta: event.delta }];
      case 'tool-input-end':
        return [{ type: 'tool-input-available', toolCallId: event.toolCallId, toolName: event.toolName, input: event.input ?? {} }];
      case 'tool-approval-request':
        return [{ type: 'tool-approval-request', toolCallId: event.toolCallId, approvalId: event.approvalId, reason: event.reason }];
      case 'tool-approval-response':
        return [{ type: 'tool-approval-response', approvalId: event.approvalId, approved: event.approved, ...(event.reason ? { reason: event.reason } : {}) }];
      case 'tool-output':
        return event.denied
          ? [{ type: 'tool-output-denied', toolCallId: event.toolCallId }]
          : [{ type: 'tool-output-available', toolCallId: event.toolCallId, output: event.output }];
      case 'run-finish':
        return [{ type: 'finish' }];
      default:
        return [];
    }
  }

  // AG-UI protocol
  switch (event.kind) {
    case 'run-start':
      return [{ type: 'RUN_STARTED', runId: event.runId }];
    case 'text-start':
      return [{ type: 'TEXT_MESSAGE_START', messageId: event.partId, role: 'assistant' }];
    case 'text-delta':
      return [{ type: 'TEXT_MESSAGE_CONTENT', messageId: event.partId, delta: event.delta }];
    case 'text-end':
      return [{ type: 'TEXT_MESSAGE_END', messageId: event.partId }];
    case 'tool-start':
      return [{ type: 'TOOL_CALL_START', toolCallId: event.toolCallId, toolCallName: event.toolName }];
    case 'tool-input-delta':
      return [{ type: 'TOOL_CALL_ARGS', toolCallId: event.toolCallId, delta: event.delta }];
    case 'tool-input-end':
      return [{ type: 'TOOL_CALL_END', toolCallId: event.toolCallId }];
    case 'tool-approval-request':
      // In AG-UI, interrupts arrive via RUN_FINISHED outcome or custom event;
      // use RUN_FINISHED with interrupt outcome only when appropriate, or mid-stream custom interrupt.
      // Here we emit a RUN_FINISHED interrupt? Wait: RUN_FINISHED ends the run in AG-UI!
      // For mid-stream tool storm in AG-UI, emit CUSTOM interrupt metadata + client-side approval handling
      // or split into sub-runs when approvals arrive. In AG-UI decoder, `RUN_FINISHED` emits both
      // `tool-approval-request` AND `run-finish`, so we emit a mini interrupt-resume pair!
      return [
        {
          type: 'RUN_FINISHED',
          outcome: {
            type: 'interrupt',
            interrupts: [{ id: event.approvalId, toolCallId: event.toolCallId, message: event.reason }],
          },
        },
        { type: 'RUN_STARTED', runId: `resume-${event.approvalId}` },
      ];
    case 'tool-approval-response':
      // AG-UI has no server-to-client approval response chunk; handled as client action in runner
      return [];
    case 'tool-output':
      return [{ type: 'TOOL_CALL_RESULT', toolCallId: event.toolCallId, content: typeof event.output === 'string' ? event.output : JSON.stringify(event.output) }];
    case 'run-finish':
      return [{ type: 'RUN_FINISHED' }];
    default:
      return [];
  }
}

const textEncoder = new TextEncoder();

/**
 * Formats protocol payloads as SSE UTF-8 byte frames.
 */
export function encodeSseFrame(payload: unknown): Uint8Array {
  return textEncoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

/**
 * Builds raw SSE UTF-8 byte chunks containing intentional split multi-byte UTF-8 boundaries
 * and invalid UTF-8 sequences for Scenario 5 (Hostile Input).
 */
export function encodeHostileUtf8SseChunks(protocol: ProtocolVariant, messageId: string, partId: string): Uint8Array[] {
  const prefix =
    protocol === 'ai-sdk'
      ? textEncoder.encode(`data: {"type":"text-delta","id":"${partId}","delta":"`)
      : textEncoder.encode(`data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"${partId}","delta":"`);
  const suffix = textEncoder.encode(`"}\n\n`);

  // Valid 4-byte emoji (🚀 = F0 9F 9A 80) + Vietnamese 3-byte UTF-8 (ệ = E1 BB 87) + invalid bytes (FF, 80, C0 AF)
  const payloadBytes = new Uint8Array([
    0x68, 0x69, 0x20, // "hi "
    0xf0, 0x9f, 0x9a, 0x80, // 🚀 (split across chunks!)
    0x20,
    0xe1, 0xbb, 0x87, // ệ (split across chunks!)
    0x20,
    0xff, 0xfe, 0x80, 0xc0, 0xaf, // invalid UTF-8 bytes
    0x20, 0x6f, 0x6b, // " ok"
  ]);

  const full = new Uint8Array(prefix.length + payloadBytes.length + suffix.length);
  full.set(prefix, 0);
  full.set(payloadBytes, prefix.length);
  full.set(suffix, prefix.length + payloadBytes.length);

  // Split deliberately right through multi-byte code points (3-byte slices)
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < full.length; i += 3) {
    chunks.push(full.subarray(i, Math.min(i + 3, full.length)));
  }
  return chunks;
}
