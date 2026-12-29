// Pulls display text, or an error, out of one parsed chunk from a plain chat endpoint. A heuristic for endpoints
// with no protocol; AG-UI and AI SDK streams have their own decoders (`createAgUiDecoder`, `createAiSdkDecoder`).
const TEXT_PATHS: readonly (readonly string[])[] =
  'delta.text,delta.content,choices.0.delta.content,choices.0.text,choices.0.message.content,delta,text,content,token,message,reply,answer,output'
    .split(',')
    .map((p) => p.split('.'));

/**
 * Event types that carry something other than answer text: tool arguments and results, reasoning, run and
 * state events, errors (AG-UI `TOOL_CALL_ARGS`, `REASONING_MESSAGE_CONTENT`, `RUN_ERROR`; AI SDK `tool-*`,
 * `reasoning-delta`, `data-*`, `error`; OpenAI Responses `*.reasoning*`, `*function_call*`). Their `delta` or
 * `content` is never shown as the answer.
 */
const NOT_TEXT = /tool|reasoning|thinking|function|error|^(run|state|step|messages|activity)_|^(custom|raw|file|abort)$|^data-|^source|^(start|finish)|metadata/i;

function isErrorEventType(type: string): boolean {
  const len = type.length;
  if (len !== 5 && len !== 9 && len !== 14) return false;
  const c0 = type.charCodeAt(0) | 32;
  if (c0 !== 101 /* e */ && c0 !== 114 /* r */) return false;
  const lower = type.toLowerCase();
  return lower === 'error' || lower === 'run_error' || lower === 'response.error';
}

export function readPath(value: unknown, path: readonly string[]): unknown {
  let node: unknown = value;
  for (let i = 0; i < path.length; i += 1) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[path[i]!];
  }
  return node;
}

/**
 * The answer text in one chunk: OpenAI- and Anthropic-style deltas, the text deltas of AG-UI and AI SDK events,
 * or common `{ text | content | token }` shapes. Undefined for chunks that are not answer text (see `NOT_TEXT`).
 */
export function extractChunkText(chunk: unknown): string | undefined {
  if (typeof chunk === 'string') return chunk;
  if (chunk === null || typeof chunk !== 'object') return undefined;
  const rec = chunk as Record<string, unknown>;
  const type = rec.type;
  if (typeof type === 'string' && NOT_TEXT.test(type)) return undefined;
  if (rec.error) return undefined;
  for (let i = 0; i < TEXT_PATHS.length; i += 1) {
    const value = readPath(rec, TEXT_PATHS[i]!);
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/**
 * The error message when a chunk reports a failure: AI SDK `{ type: 'error', errorText }`, AG-UI
 * `{ type: 'RUN_ERROR', message }`, or `{ error: string | { message } }`.
 */
export function extractChunkError(chunk: unknown): string | undefined {
  if (chunk === null || typeof chunk !== 'object') return undefined;
  const rec = chunk as Record<string, unknown>;
  const type = rec.type;
  const errField = rec.error;
  // Only failures of the whole stream. `tool-output-error` and the like are a tool's result, not a failed reply.
  if (!errField && !(typeof type === 'string' && isErrorEventType(type))) return undefined;
  if (typeof rec.errorText === 'string' && rec.errorText) return rec.errorText;
  if (typeof rec.message === 'string' && rec.message) return rec.message;
  if (errField !== null && typeof errField === 'object') {
    const nested = (errField as Record<string, unknown>).message;
    if (typeof nested === 'string' && nested) return nested;
  }
  if (typeof errField === 'string' && errField) return errField;
  return 'The stream reported an error';
}
