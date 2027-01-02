import { extractChunkError, extractChunkText } from './chunk-text.js';

/** How a response body is cut into chunks. Protocols (AG-UI, AI SDK) are read on top of `sse`. */
export type StreamFraming = 'sse' | 'ndjson' | 'text';

/** Default per-line DoS cap (1 MiB) for SSE / NDJSON framing. */
export const DEFAULT_MAX_LINE_BYTES = 1_048_576;
/** Default per-event DoS cap (4 MiB) for multi-line SSE `data:` payloads. */
export const DEFAULT_MAX_EVENT_BYTES = 4_194_304;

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
  /** Called when an SSE `id:` field arrives (for `Last-Event-ID` reconnection). */
  onEventId?: (id: string) => void;
  /** Maximum characters/bytes permitted in a single SSE/NDJSON line before failing closed. Default 1 MiB. */
  maxLineBytes?: number;
  /** Maximum characters/bytes permitted across a single SSE multi-line event before failing closed. Default 4 MiB. */
  maxEventBytes?: number;
}

/** How a stream ended: `error` is set when a chunk reported a failure or a size cap was exceeded. */
export interface StreamEnd {
  error?: string;
  /** Last valid SSE `id:` field seen on the stream, if any (for `Last-Event-ID` reconnect). */
  lastEventId?: string;
}

/**
 * Reads a streaming HTTP response body. `sse`: `data:` lines (multi-line events joined, `[DONE]` ends);
 * `ndjson`: one JSON value per line; `text`: raw text chunks. An error chunk or exceeded DoS size cap
 * ends the stream fail-closed, so a failed reply is never shown as a short answer and hostile streams cannot OOM.
 */
export async function readStream(response: Response, framing: StreamFraming, handlers: StreamHandlers): Promise<StreamEnd> {
  if (!response.body) {
    handlers.onText?.(await response.text());
    return {};
  }

  // Direct byte reader + streaming TextDecoder avoids Web Streams TextDecoderStream TransformStream overhead
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const { onText, onChunk, onError, onEventId } = handlers;
  const maxLineBytes = handlers.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  const maxEventBytes = handlers.maxEventBytes ?? DEFAULT_MAX_EVENT_BYTES;
  let buffer = '';
  // Fast single-slot accumulator for single-line SSE `data:` events (avoids array push/clear per event)
  let singleData: string | null = null;
  let multiData: string[] | null = null;
  let eventSize = 0;

  const end: StreamEnd = {};

  const failClosed = (message: string): true => {
    buffer = '';
    singleData = null;
    multiData = null;
    eventSize = 0;
    end.error = message;
    if (onError) onError(message);
    return true;
  };

  const emit = (data: string): boolean => {
    if (data === '[DONE]') return true;
    let value: unknown;
    try {
      value = JSON.parse(data);
    } catch {
      if (onText && data) onText(data);
      return false;
    }
    if (onChunk) onChunk(value);
    const error = extractChunkError(value);
    if (error !== undefined) {
      end.error = error;
      if (onError) onError(error);
      return true;
    }
    if (onText) {
      const text = extractChunkText(value);
      if (text) onText(text);
    }
    return false;
  };

  const flushSseEvent = (): boolean => {
    eventSize = 0;
    if (multiData) {
      const joined = multiData.join('\n');
      multiData = null;
      singleData = null;
      return emit(joined);
    }
    if (singleData !== null) {
      const payload = singleData;
      singleData = null;
      return emit(payload);
    }
    return false;
  };

  const handleLineRange = (src: string, start: number, lineEnd: number): boolean => {
    if (lineEnd - start > maxLineBytes) {
      return failClosed(`Stream line exceeded maximum size limit (${maxLineBytes} bytes)`);
    }
    if (framing === 'ndjson') {
      let s = start;
      let e = lineEnd;
      while (s < e && src.charCodeAt(s) <= 32) s += 1;
      while (e > s && src.charCodeAt(e - 1) <= 32) e -= 1;
      return s < e ? emit(src.slice(s, e)) : false;
    }
    if (lineEnd === start) return flushSseEvent();
    if (src.startsWith('data:', start)) {
      const payload = src.slice(start + 5 < lineEnd && src.charCodeAt(start + 5) === 32 ? start + 6 : start + 5, lineEnd);
      eventSize += payload.length + (singleData !== null ? 1 : 0);
      if (eventSize > maxEventBytes) {
        return failClosed(`Stream event exceeded maximum size limit (${maxEventBytes} bytes)`);
      }
      if (singleData === null) singleData = payload;
      else if (multiData === null) multiData = [singleData, payload];
      else multiData.push(payload);
    } else if (src.startsWith('id:', start)) {
      const id = src.slice(start + 3 < lineEnd && src.charCodeAt(start + 3) === 32 ? start + 4 : start + 3, lineEnd);
      if (!id.includes('\0')) {
        end.lastEventId = id;
        onEventId?.(id);
      }
    }
    return false;
  };

  const feedText = (chunk: string): boolean => {
    if (!chunk) return false;
    if (framing === 'text') {
      if (onText) onText(chunk);
      return false;
    }
    buffer = buffer ? buffer + chunk : chunk;
    let start = 0;
    let nl = buffer.indexOf('\n', start);
    while (nl !== -1) {
      const lineEnd = nl > start && buffer.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      if (handleLineRange(buffer, start, lineEnd)) return true;
      start = nl + 1;
      nl = buffer.indexOf('\n', start);
    }
    buffer = start === 0 ? buffer : start === buffer.length ? '' : buffer.slice(start);
    if (buffer.length > maxLineBytes) {
      return failClosed(`Stream line exceeded maximum size limit (${maxLineBytes} bytes)`);
    }
    return false;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
    if (feedText(text)) {
      await reader.cancel();
      return end;
    }
  }

  const tail = decoder.decode();
  if (tail && feedText(tail)) return end;

  if (buffer.length > 0) {
    const lineEnd = buffer.charCodeAt(buffer.length - 1) === 13 ? buffer.length - 1 : buffer.length;
    if (handleLineRange(buffer, 0, lineEnd)) return end;
  }
  flushSseEvent();
  return end;
}
