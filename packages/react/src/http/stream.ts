// The readers live in @aikitstudio/agul-chat so any product can use them without React. This keeps agul-react's API.
import type { StreamFormat } from '@aikitstudio/agul-core';
import { readStream as readFramed, type StreamEnd, type StreamFraming, type StreamHandlers } from '@aikitstudio/agul-chat';

export type { StreamEnd, StreamHandlers } from '@aikitstudio/agul-chat';
export { extractChunkError, extractChunkText, readPath } from '@aikitstudio/agul-chat/text';

/** Maps an AGUL stream format to its framing. Unknown and protocol formats are read as SSE, as before. */
export function framingOf(format: StreamFormat): StreamFraming {
  if (format === 'ndjson') return 'ndjson';
  if (format === 'text' || format === 'none') return 'text';
  return 'sse';
}

/** Resolves with `error` set when a chunk reported a failure; that chunk is never passed to `onText`. */
export function readStream(response: Response, format: StreamFormat, handlers: StreamHandlers): Promise<StreamEnd> {
  return readFramed(response, framingOf(format), handlers);
}
