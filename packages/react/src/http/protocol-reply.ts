import { AI_SDK_STREAM_HEADER, type StreamFormat } from '@aikitstudio/agul-core';
import { readStream } from './stream.js';

export type ReplyProtocol = 'ag-ui' | 'ai-sdk';

/** The event protocol of a reply: the declared one, or `ai-sdk` when the response carries the AI SDK header. */
export function replyProtocol(declared: StreamFormat, response: Response): ReplyProtocol | undefined {
  if (declared === 'ag-ui' || declared === 'ai-sdk') return declared;
  return response.headers.get(AI_SDK_STREAM_HEADER) ? 'ai-sdk' : undefined;
}

/**
 * The answer text or the failure in one protocol event. Everything else (tool arguments and results, reasoning,
 * run and state events) is not answer text and is skipped, until the agul-chat adapters render it properly.
 * Field names checked against `@ag-ui/core` 1.0.5 and `ai` 7.0.184.
 */
export function protocolEvent(protocol: ReplyProtocol, event: unknown): { text?: string; error?: string } {
  if (event === null || typeof event !== 'object') return {};
  const { type, delta, message, errorText } = event as Record<string, unknown>;
  if (protocol === 'ag-ui') {
    if ((type === 'TEXT_MESSAGE_CONTENT' || type === 'TEXT_MESSAGE_CHUNK') && typeof delta === 'string') return { text: delta };
    if (type === 'RUN_ERROR') return { error: typeof message === 'string' && message ? message : 'The agent run failed' };
    return {};
  }
  if (type === 'text-delta' && typeof delta === 'string') return { text: delta };
  if (type === 'error') return { error: typeof errorText === 'string' && errorText ? errorText : 'The stream reported an error' };
  return {};
}

/** Reads an AG-UI or AI SDK reply: only answer text reaches `onText`, and a failed run throws. */
export async function readProtocolReply(
  response: Response,
  protocol: ReplyProtocol,
  handlers: { onText: (text: string) => void; onChunk?: (value: unknown) => void },
): Promise<void> {
  let failure: string | undefined;
  await readStream(response, 'sse', {
    onText: () => {},
    onChunk: (value) => {
      handlers.onChunk?.(value);
      if (failure !== undefined) return;
      const { text, error } = protocolEvent(protocol, value);
      if (error !== undefined) failure = error;
      else if (text) handlers.onText(text);
    },
  });
  if (failure !== undefined) throw new Error(failure);
}
