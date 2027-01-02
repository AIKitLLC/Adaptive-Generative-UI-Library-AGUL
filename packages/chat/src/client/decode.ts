import type { ChatAction } from '../actions.js';
import { createAgUiDecoder } from '../protocols/ag-ui.js';
import { createAiSdkDecoder } from '../protocols/ai-sdk.js';
import { extractChunkError, extractChunkText } from '../transports/chunk-text.js';
import { readStream } from '../transports/read-stream.js';
import { framingOf, type ChatProtocol } from './protocol.js';

export interface ReplyOptions {
  /** Id for the assistant message of a plain (non-protocol) reply. */
  messageId: string;
  /** Every parsed chunk, e.g. to remember a session id the server sends. */
  onChunk?: (value: unknown) => void;
  /** Picks the reply text out of a `json` answer; the text heuristic is used when it gives nothing. */
  replyText?: (payload: unknown) => string | undefined;
  /** Called when an SSE `id:` field arrives, enabling `Last-Event-ID` reconnects. */
  onEventId?: (id: string) => void;
  /** Optional DoS cap overrides forwarded to `readStream`. */
  maxLineBytes?: number;
  maxEventBytes?: number;
}

const TERMINAL = new Set<ChatAction['type']>(['run-finish', 'run-error', 'run-abort']);
export const CUT_SHORT = 'The reply ended before it finished';

/**
 * Reads one reply and dispatches its actions. Every reply ends with exactly one of run-finish, run-error or
 * run-abort: a stream that stops without its protocol's end event is reported as cut short, never as done.
 */
export async function readReply(response: Response, protocol: ChatProtocol, dispatch: (action: ChatAction) => void, options: ReplyOptions): Promise<void> {
  let ended = false;
  const send = (action: ChatAction) => {
    if (ended) return;
    if (TERMINAL.has(action.type)) ended = true;
    dispatch(action);
  };
  const { messageId, onEventId, maxLineBytes, maxEventBytes } = options;

  if (protocol === 'ag-ui' || protocol === 'ai-sdk') {
    const decode = protocol === 'ag-ui' ? createAgUiDecoder() : createAiSdkDecoder({ messageId });
    const streamEnd = await readStream(response, framingOf(protocol), {
      onChunk: (value) => {
        options.onChunk?.(value);
        const actions = decode(value);
        for (let i = 0; i < actions.length; i += 1) send(actions[i]!);
      },
      onEventId,
      maxLineBytes,
      maxEventBytes,
    });
    send({ type: 'run-error', message: streamEnd.error ?? CUT_SHORT });
    return;
  }

  if (protocol === 'json') {
    const payload: unknown = await response.json().catch(() => undefined);
    options.onChunk?.(payload);
    const error = extractChunkError(payload);
    if (error !== undefined) return send({ type: 'run-error', message: error, messageId });
    const text = options.replyText?.(payload) ?? extractChunkText(payload) ?? (payload === undefined ? '' : JSON.stringify(payload, null, 2));
    if (text) {
      send({ type: 'text-delta', messageId, partId: messageId, delta: text });
      send({ type: 'text-end', messageId, partId: messageId });
    }
    return send({ type: 'run-finish' });
  }

  let wrote = false;
  const end = await readStream(response, framingOf(protocol), {
    onText: (delta) => {
      wrote = true;
      send({ type: 'text-delta', messageId, partId: messageId, delta });
    },
    onChunk: options.onChunk,
    onEventId,
    maxLineBytes,
    maxEventBytes,
  });
  if (end.error !== undefined) return send({ type: 'run-error', message: end.error, messageId });
  if (wrote) send({ type: 'text-end', messageId, partId: messageId });
  send({ type: 'run-finish' });
}
