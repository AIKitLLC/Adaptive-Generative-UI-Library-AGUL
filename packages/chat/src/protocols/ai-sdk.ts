import type { ChatAction } from '../actions.js';
import type { ServerApprovalFields } from '../model.js';

const str = (value: unknown): value is string => typeof value === 'string';

export interface AiSdkDecoderOptions {
  /** Id for the assistant message when the stream's `start` chunk gives none. */
  messageId?: string;
}

/**
 * Turns AI SDK UI message stream chunks into chat actions. One stream is one assistant message. A
 * `tool-approval-response` chunk is the server's record of an answer it already has; nothing is approved here.
 * Preliminary tool outputs, steps, metadata and custom chunks are skipped; transient `data-*` chunks are not kept.
 */
export function createAiSdkDecoder(options: AiSdkDecoderOptions = {}): (chunk: unknown) => ChatAction[] {
  // random, so a reply never takes the id of a stored message from an earlier page load
  let messageId = options.messageId ?? `ai-sdk-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  let started = false;
  const tools = new Set<string>();

  const makeStartTool = (toolCallId: string, toolName: string, title?: unknown): ChatAction | null => {
    if (tools.has(toolCallId)) return null;
    tools.add(toolCallId);
    return { type: 'tool-start', messageId, toolCallId, toolName, ...(str(title) ? { title } : {}) };
  };

  // Single fused switch: validates required fields with monomorphic static property loads
  // instead of a Map lookup + megamorphic keyed `chunk[field]` loop on every token.
  return (raw: unknown): ChatAction[] => {
    if (raw === null || typeof raw !== 'object') return [];
    const rec = raw as Record<string, unknown>;
    const type = rec.type;
    if (typeof type !== 'string') return [];

    switch (type) {
      case 'text-delta':
        return str(rec.id) && str(rec.delta) && rec.delta
          ? [{ type: 'text-delta', messageId, partId: rec.id, delta: rec.delta }]
          : [];
      case 'tool-input-delta':
        return str(rec.toolCallId) && str(rec.inputTextDelta)
          ? [{ type: 'tool-input-delta', toolCallId: rec.toolCallId, delta: rec.inputTextDelta }]
          : [];
      case 'tool-input-start': {
        if (!str(rec.toolCallId) || !str(rec.toolName)) return [];
        const s = makeStartTool(rec.toolCallId, rec.toolName, rec.title);
        return s ? [s] : [];
      }
      case 'tool-input-available': {
        if (!str(rec.toolCallId) || !str(rec.toolName)) return [];
        const s = makeStartTool(rec.toolCallId, rec.toolName, rec.title);
        const inp: ChatAction = { type: 'tool-input', toolCallId: rec.toolCallId, input: rec.input };
        return s ? [s, inp] : [inp];
      }
      case 'tool-output-available':
        return str(rec.toolCallId) && !rec.preliminary
          ? [{ type: 'tool-output', toolCallId: rec.toolCallId, output: rec.output }]
          : [];
      case 'start': {
        if (str(rec.messageId) && rec.messageId !== messageId) {
          messageId = rec.messageId;
          tools.clear();
        } else if (started) {
          tools.clear();
        }
        const msgStart: ChatAction = { type: 'message-start', messageId, role: 'assistant' };
        if (started) return [msgStart];
        started = true;
        return [{ type: 'run-start' }, msgStart];
      }
      case 'finish':
        return [{ type: 'run-finish' }];
      case 'abort':
        return [{ type: 'run-abort', ...(str(rec.reason) ? { reason: rec.reason } : {}) }];
      case 'error':
        return str(rec.errorText) ? [{ type: 'run-error', message: rec.errorText, messageId }] : [];
      case 'text-start':
      case 'reasoning-start':
        return [];
      case 'text-end':
        return str(rec.id) ? [{ type: 'text-end', messageId, partId: rec.id }] : [];
      case 'reasoning-delta':
        return str(rec.id) && str(rec.delta) && rec.delta
          ? [{ type: 'reasoning-delta', messageId, partId: rec.id, delta: rec.delta }]
          : [];
      case 'reasoning-end':
        return str(rec.id) ? [{ type: 'reasoning-end', messageId, partId: rec.id }] : [];
      case 'tool-input-error': {
        if (!str(rec.toolCallId) || !str(rec.toolName) || !str(rec.errorText)) return [];
        const s = makeStartTool(rec.toolCallId, rec.toolName, rec.title);
        const err: ChatAction = { type: 'tool-error', toolCallId: rec.toolCallId, errorText: rec.errorText, input: rec.input };
        return s ? [s, err] : [err];
      }
      case 'tool-approval-request': {
        if (!str(rec.toolCallId) || !str(rec.approvalId)) return [];
        let server: ServerApprovalFields | undefined;
        if (rec.approvalDescriptor != null) (server ??= {}).descriptor = rec.approvalDescriptor;
        if (Object.hasOwn(rec, 'inputSchemaInput')) (server ??= {}).inputSchemaInput = rec.inputSchemaInput;
        if (rec.isAutomatic === true) (server ??= {}).isAutomatic = true;
        if (str(rec.signature)) (server ??= {}).signature = rec.signature;
        return [
          {
            type: 'tool-approval-request',
            toolCallId: rec.toolCallId,
            approvalId: rec.approvalId,
            ...(str(rec.reason) ? { reason: rec.reason } : {}),
            ...(server ? { server } : {}),
          },
        ];
      }
      case 'tool-approval-response':
        return str(rec.approvalId) && typeof rec.approved === 'boolean'
          ? [{ type: 'tool-approval-response', approvalId: rec.approvalId, approved: rec.approved, ...(str(rec.reason) ? { reason: rec.reason } : {}) }]
          : [];
      case 'tool-output-error':
        return str(rec.toolCallId) && str(rec.errorText)
          ? [{ type: 'tool-error', toolCallId: rec.toolCallId, errorText: rec.errorText }]
          : [];
      case 'tool-output-denied':
        return str(rec.toolCallId) ? [{ type: 'tool-denied', toolCallId: rec.toolCallId }] : [];
      case 'source-url':
        return str(rec.sourceId) && str(rec.url)
          ? [{ type: 'data', messageId, name: 'source-url', id: rec.sourceId, data: { url: rec.url, title: rec.title } }]
          : [];
      case 'source-document':
        return str(rec.sourceId) && str(rec.mediaType) && str(rec.title)
          ? [{ type: 'data', messageId, name: 'source-document', id: rec.sourceId, data: { mediaType: rec.mediaType, title: rec.title, filename: rec.filename } }]
          : [];
      case 'file':
        return str(rec.url) && str(rec.mediaType)
          ? [{ type: 'data', messageId, name: 'file', data: { url: rec.url, mediaType: rec.mediaType } }]
          : [];
      default:
        return type.length > 5 && type.startsWith('data-') && !rec.transient
          ? [{ type: 'data', messageId, name: type.slice(5), id: str(rec.id) ? rec.id : undefined, data: rec.data }]
          : [];
    }
  };
}
