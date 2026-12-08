import type { ParsedEndpoint } from './types.js';

/**
 * Wire format of a streamed reply. `ag-ui` (AG-UI events) and `ai-sdk` (the Vercel AI SDK UI message
 * stream) are event protocols carried over SSE: naming them lets the chat layer read tool calls and
 * approvals from the stream, not only text.
 */
export type StreamFormat = 'sse' | 'ndjson' | 'text' | 'none' | 'ag-ui' | 'ai-sdk';
export const STREAM_FORMATS: readonly StreamFormat[] = ['sse', 'ndjson', 'text', 'none', 'ag-ui', 'ai-sdk'];

/** How the bytes are split on the wire, whatever protocol rides inside. */
export type StreamFraming = 'sse' | 'ndjson' | 'text' | 'none';

/** Response header the AI SDK sets on a UI message stream. */
export const AI_SDK_STREAM_HEADER = 'x-vercel-ai-ui-message-stream';

export function isStreamFormat(value: unknown): value is StreamFormat {
  return typeof value === 'string' && (STREAM_FORMATS as readonly string[]).includes(value);
}

/** `ag-ui` and `ai-sdk` are read as SSE; the other formats are their own framing. */
export function streamFraming(format: StreamFormat): StreamFraming {
  return format === 'ag-ui' || format === 'ai-sdk' ? 'sse' : format;
}

function declaresAiSdkHeader(endpoint: ParsedEndpoint): boolean {
  return Object.values(endpoint.responses ?? {}).some((response) =>
    Object.keys(response?.headers ?? {}).some((name) => name.toLowerCase() === AI_SDK_STREAM_HEADER),
  );
}

/**
 * `x-agul-stream` wins when it names a known format (an unknown value is ignored, not passed on);
 * then the AI SDK response header; then the response content types.
 */
export function streamFormatOf(endpoint: ParsedEndpoint): StreamFormat {
  const declared = endpoint.extensions?.['x-agul-stream'];
  if (isStreamFormat(declared)) return declared;
  if (declaresAiSdkHeader(endpoint)) return 'ai-sdk';
  const types = Object.values(endpoint.responses ?? {}).flatMap((response) => Object.keys(response?.content ?? {}));
  if (types.some((type) => type.includes('event-stream'))) return 'sse';
  if (types.some((type) => /ndjson|jsonl|json-seq/.test(type))) return 'ndjson';
  if (types.length > 0 && types.every((type) => type.startsWith('text/plain'))) return 'text';
  return 'none';
}
