// The readers live in @aikitstudio/agul-chat so any product can use them without React. This keeps agul-react's API.
import type { StreamFormat } from '@aikitstudio/agul-core';
import { readStream as readFramed, type StreamFraming, type StreamHandlers } from '@aikitstudio/agul-chat';

export { extractChunkText, readPath, type StreamHandlers } from '@aikitstudio/agul-chat';

/** Maps an AGUL stream format to its framing. Unknown and protocol formats are read as SSE, as before. */
export function framingOf(format: StreamFormat): StreamFraming {
  if (format === 'ndjson') return 'ndjson';
  if (format === 'text' || format === 'none') return 'text';
  return 'sse';
}

export function readStream(response: Response, format: StreamFormat, handlers: StreamHandlers): Promise<void> {
  return readFramed(response, framingOf(format), handlers);
}
