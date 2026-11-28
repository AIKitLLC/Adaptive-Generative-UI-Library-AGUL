import { extractChunkError, extractChunkText } from './chunk-text.js';

/** How a response body is cut into chunks. Protocols (AG-UI, AI SDK) are read on top of `sse`. */
export type StreamFraming = 'sse' | 'ndjson' | 'text';

export interface StreamHandlers {
  /**
   * Answer text for plain endpoints, found by a heuristic (`extractChunkText`). Tool, reasoning and error events
   * never reach it. For AG-UI or AI SDK streams, decode `onChunk` events instead.
   */
  onText: (text: string) => void;
  /** Every parsed JSON chunk, e.g. to pick up a `session_id` or a protocol event. */
  onChunk?: (value: unknown) => void;
  /** A chunk reported a failure (see `extractChunkError`). Reading stops after it. */
  onError?: (message: string) => void;
}

/** How a stream ended: `error` is set when a chunk reported a failure. */
export interface StreamEnd {
  error?: string;
}

function parseData(data: string): { done: boolean; text?: string; value?: unknown; error?: string } {
  if (data === '[DONE]') return { done: true };
  try {
    const value = JSON.parse(data);
    const error = extractChunkError(value);
    if (error !== undefined) return { done: true, value, error };
    return { done: false, text: extractChunkText(value), value };
  } catch {
    return { done: false, text: data };
  }
}

/**
 * Reads a streaming HTTP response body. `sse`: `data:` lines (multi-line events joined, `[DONE]` ends);
 * `ndjson`: one JSON value per line; `text`: raw text chunks. An error chunk ends the stream, so a failed reply
 * is never shown as a short answer.
 */
export async function readStream(response: Response, framing: StreamFraming, handlers: StreamHandlers): Promise<StreamEnd> {
  if (!response.body) {
    handlers.onText(await response.text());
    return {};
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let eventData: string[] = [];

  const end: StreamEnd = {};
  const emit = (data: string) => {
    const parsed = parseData(data);
    if (parsed.value !== undefined) handlers.onChunk?.(parsed.value);
    if (parsed.error !== undefined) {
      end.error = parsed.error;
      handlers.onError?.(parsed.error);
    }
    if (parsed.text) handlers.onText(parsed.text);
    return parsed.done;
  };

  const handleLine = (line: string): boolean => {
    if (framing === 'ndjson') return line.trim() ? emit(line.trim()) : false;
    if (line === '') {
      const done = eventData.length > 0 && emit(eventData.join('\n'));
      eventData = [];
      return done;
    }
    if (line.startsWith('data:')) eventData.push(line.slice(5).replace(/^ /, ''));
    return false;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (framing === 'text') {
      handlers.onText(value);
      continue;
    }
    buffer += value;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (handleLine(line)) {
        await reader.cancel();
        return end;
      }
    }
  }

  if (!(buffer && handleLine(buffer)) && eventData.length > 0) emit(eventData.join('\n'));
  return end;
}
