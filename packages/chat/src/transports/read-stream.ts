import { extractChunkError, extractChunkText } from './chunk-text.js';

/** How a response body is cut into chunks. Protocols (AG-UI, AI SDK) are read on top of `sse`. */
export type StreamFraming = 'sse' | 'ndjson' | 'text';

export interface StreamHandlers {
  /**
   * Answer text for plain endpoints, found by a heuristic (`extractChunkText`). Tool, reasoning and error events
   * never reach it. For AG-UI or AI SDK streams, decode `onChunk` events instead (and `onText` may be omitted).
   */
  onText?: (text: string) => void;
  /** Every parsed JSON chunk, e.g. to pick up a `session_id` or a protocol event. */
  onChunk?: (value: unknown) => void;
  /** A chunk reported a failure (see `extractChunkError`). Reading stops after it. */
  onError?: (message: string) => void;
}

/** How a stream ended: `error` is set when a chunk reported a failure. */
export interface StreamEnd {
  error?: string;
}

function parseData(data: string, wantText: boolean): { done: boolean; text?: string; value?: unknown; error?: string } {
  if (data === '[DONE]') return { done: true };
  try {
    const value = JSON.parse(data);
    const error = extractChunkError(value);
    if (error !== undefined) return { done: true, value, error };
    return wantText ? { done: false, text: extractChunkText(value), value } : { done: false, value };
  } catch {
    return wantText ? { done: false, text: data } : { done: false };
  }
}

/**
 * Reads a streaming HTTP response body. `sse`: `data:` lines (multi-line events joined, `[DONE]` ends);
 * `ndjson`: one JSON value per line; `text`: raw text chunks. An error chunk ends the stream, so a failed reply
 * is never shown as a short answer.
 */
export async function readStream(response: Response, framing: StreamFraming, handlers: StreamHandlers): Promise<StreamEnd> {
  if (!response.body) {
    handlers.onText?.(await response.text());
    return {};
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const wantText = handlers.onText !== undefined;
  let buffer = '';
  const eventData: string[] = [];

  const end: StreamEnd = {};
  const emit = (data: string) => {
    const parsed = parseData(data, wantText);
    if (parsed.value !== undefined) handlers.onChunk?.(parsed.value);
    if (parsed.error !== undefined) {
      end.error = parsed.error;
      handlers.onError?.(parsed.error);
    }
    if (parsed.text) handlers.onText?.(parsed.text);
    return parsed.done;
  };

  const handleLine = (line: string): boolean => {
    if (framing === 'ndjson') {
      const trimmed = line.trim();
      return trimmed ? emit(trimmed) : false;
    }
    if (line === '') {
      if (eventData.length === 0) return false;
      const joined = eventData.length === 1 ? eventData[0]! : eventData.join('\n');
      eventData.length = 0;
      return emit(joined);
    }
    if (line.startsWith('data:')) {
      eventData.push(line.charCodeAt(5) === 32 ? line.slice(6) : line.slice(5));
    }
    return false;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (framing === 'text') {
      handlers.onText?.(value);
      continue;
    }
    buffer += value;
    // Index-based line scan avoids regex split() array allocations per chunk
    let start = 0;
    let nl = buffer.indexOf('\n', start);
    while (nl !== -1) {
      const lineEnd = nl > start && buffer.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      if (handleLine(buffer.slice(start, lineEnd))) {
        await reader.cancel();
        return end;
      }
      start = nl + 1;
      nl = buffer.indexOf('\n', start);
    }
    buffer = start === 0 ? buffer : buffer.slice(start);
  }

  if (buffer.endsWith('\r')) buffer = buffer.slice(0, -1);
  if (!(buffer && handleLine(buffer)) && eventData.length > 0) {
    emit(eventData.length === 1 ? eventData[0]! : eventData.join('\n'));
  }
  return end;
}
