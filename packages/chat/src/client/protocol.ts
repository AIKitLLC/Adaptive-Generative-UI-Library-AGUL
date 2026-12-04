import type { StreamFraming } from '../transports/read-stream.js';

/** What a chat endpoint answers with. `ag-ui` and `ai-sdk` are event protocols over SSE. `json` is one reply, not streamed. */
export type ChatProtocol = 'text' | 'sse' | 'ndjson' | 'json' | 'ag-ui' | 'ai-sdk';

const AI_SDK_HEADER = 'x-vercel-ai-ui-message-stream';

/** The protocol of a response, from its headers, when the host did not fix one. */
export function protocolOf(response: Response): ChatProtocol {
  if (response.headers.get(AI_SDK_HEADER)) return 'ai-sdk';
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('event-stream')) return 'sse';
  if (/ndjson|jsonl|json-seq/.test(type)) return 'ndjson';
  if (type.includes('json')) return 'json';
  return 'text';
}

export function framingOf(protocol: Exclude<ChatProtocol, 'json'>): StreamFraming {
  return protocol === 'ag-ui' || protocol === 'ai-sdk' ? 'sse' : protocol;
}

export function acceptHeader(protocol: ChatProtocol | undefined): string {
  if (protocol === 'json') return 'application/json';
  if (protocol === 'text') return 'text/plain, */*';
  if (protocol === 'ndjson') return 'application/x-ndjson, */*';
  return 'text/event-stream, application/json, text/plain, */*';
}
