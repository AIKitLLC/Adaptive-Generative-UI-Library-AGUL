import type { ChatAction } from '../actions.js';
import type { ServerApprovalFields } from '../model.js';
import type { AiSdkChunk } from './ai-sdk-chunks.js';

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

  const startTool = (toolCallId: string, toolName: string, title?: unknown): ChatAction[] => {
    if (tools.has(toolCallId)) return [];
    tools.add(toolCallId);
    return [{ type: 'tool-start', messageId, toolCallId, toolName, ...(str(title) ? { title } : {}) }];
  };

  function decode(chunk: AiSdkChunk): ChatAction[] {
    switch (chunk.type) {
      case 'start': {
        if (str(chunk.messageId)) messageId = chunk.messageId;
        const out: ChatAction[] = started ? [] : [{ type: 'run-start' }];
        started = true;
        return [...out, { type: 'message-start', messageId, role: 'assistant' }];
      }
      case 'finish':
        return [{ type: 'run-finish' }];
      case 'abort':
        // the stream was stopped: the reply is cut short, never a finished answer
        return [{ type: 'run-abort', ...(str(chunk.reason) ? { reason: chunk.reason } : {}) }];
      case 'error':
        return [{ type: 'run-error', message: chunk.errorText, messageId }];
      case 'text-start':
      case 'reasoning-start':
        return [];
      case 'text-delta':
        return chunk.delta ? [{ type: 'text-delta', messageId, partId: chunk.id, delta: chunk.delta }] : [];
      case 'text-end':
        return [{ type: 'text-end', messageId, partId: chunk.id }];
      case 'reasoning-delta':
        return chunk.delta ? [{ type: 'reasoning-delta', messageId, partId: chunk.id, delta: chunk.delta }] : [];
      case 'reasoning-end':
        return [{ type: 'reasoning-end', messageId, partId: chunk.id }];
      case 'tool-input-start':
        return startTool(chunk.toolCallId, chunk.toolName, chunk.title);
      case 'tool-input-delta':
        return [{ type: 'tool-input-delta', toolCallId: chunk.toolCallId, delta: chunk.inputTextDelta }];
      case 'tool-input-available':
        return [...startTool(chunk.toolCallId, chunk.toolName, chunk.title), { type: 'tool-input', toolCallId: chunk.toolCallId, input: chunk.input }];
      case 'tool-input-error':
        return [...startTool(chunk.toolCallId, chunk.toolName, chunk.title), { type: 'tool-error', toolCallId: chunk.toolCallId, errorText: chunk.errorText, input: chunk.input }];
      case 'tool-approval-request': {
        // the same fields readUIMessageStream keeps on the UI part, so the answer goes back as the server sent it
        const server: ServerApprovalFields = {
          ...(chunk.approvalDescriptor != null ? { descriptor: chunk.approvalDescriptor } : {}),
          ...(Object.hasOwn(chunk, 'inputSchemaInput') ? { inputSchemaInput: chunk.inputSchemaInput } : {}),
          ...(chunk.isAutomatic === true ? { isAutomatic: true } : {}),
          ...(str(chunk.signature) ? { signature: chunk.signature } : {}),
        };
        return [
          {
            type: 'tool-approval-request',
            toolCallId: chunk.toolCallId,
            approvalId: chunk.approvalId,
            ...(str(chunk.reason) ? { reason: chunk.reason } : {}),
            ...(Object.keys(server).length > 0 ? { server } : {}),
          },
        ];
      }
      case 'tool-approval-response':
        return [{ type: 'tool-approval-response', approvalId: chunk.approvalId, approved: chunk.approved, reason: chunk.reason }];
      case 'tool-output-available':
        return chunk.preliminary ? [] : [{ type: 'tool-output', toolCallId: chunk.toolCallId, output: chunk.output }];
      case 'tool-output-error':
        return [{ type: 'tool-error', toolCallId: chunk.toolCallId, errorText: chunk.errorText }];
      case 'tool-output-denied':
        return [{ type: 'tool-denied', toolCallId: chunk.toolCallId }];
      case 'source-url':
        return [{ type: 'data', messageId, name: 'source-url', id: chunk.sourceId, data: { url: chunk.url, title: chunk.title } }];
      case 'source-document':
        return [{ type: 'data', messageId, name: 'source-document', id: chunk.sourceId, data: { mediaType: chunk.mediaType, title: chunk.title, filename: chunk.filename } }];
      case 'file':
        return [{ type: 'data', messageId, name: 'file', data: { url: chunk.url, mediaType: chunk.mediaType } }];
      default: {
        const data = chunk as { type: string; id?: unknown; data: unknown; transient?: boolean };
        if (!data.type.startsWith('data-') || data.transient) return [];
        return [{ type: 'data', messageId, name: data.type.slice(5), id: str(data.id) ? data.id : undefined, data: data.data }];
      }
    }
  }

  return (raw: unknown): ChatAction[] => {
    if (raw === null || typeof raw !== 'object' || !wellFormed(raw as Record<string, unknown>)) return [];
    return decode(raw as AiSdkChunk);
  };
}

/** Chunks this decoder reads, with the fields that must be strings. Anything else is dropped. */
const REQUIRED: Record<string, readonly string[]> = {
  start: [],
  finish: [],
  abort: [],
  error: ['errorText'],
  'text-start': ['id'],
  'text-delta': ['id', 'delta'],
  'text-end': ['id'],
  'reasoning-start': ['id'],
  'reasoning-delta': ['id', 'delta'],
  'reasoning-end': ['id'],
  'tool-input-start': ['toolCallId', 'toolName'],
  'tool-input-delta': ['toolCallId', 'inputTextDelta'],
  'tool-input-available': ['toolCallId', 'toolName'],
  'tool-input-error': ['toolCallId', 'toolName', 'errorText'],
  'tool-approval-request': ['toolCallId', 'approvalId'],
  'tool-approval-response': ['approvalId'],
  'tool-output-available': ['toolCallId'],
  'tool-output-error': ['toolCallId', 'errorText'],
  'tool-output-denied': ['toolCallId'],
  'source-url': ['sourceId', 'url'],
  'source-document': ['sourceId', 'mediaType', 'title'],
  file: ['url', 'mediaType'],
};

function wellFormed(chunk: Record<string, unknown>): boolean {
  if (!str(chunk.type)) return false;
  if (chunk.type === 'tool-approval-response' && typeof chunk.approved !== 'boolean') return false;
  if (chunk.type.startsWith('data-')) return chunk.type.length > 5;
  const fields = REQUIRED[chunk.type];
  return fields !== undefined && fields.every((field) => str(chunk[field]));
}
