// Pulls display text, or an error, out of one parsed chunk from a plain chat endpoint. A heuristic for endpoints
// with no protocol; AG-UI and AI SDK streams have their own decoders (`createAgUiDecoder`, `createAiSdkDecoder`).
const TEXT_PATHS: string[][] = [
  ['delta', 'text'],
  ['delta', 'content'],
  ['choices', '0', 'delta', 'content'],
  ['choices', '0', 'text'],
  ['choices', '0', 'message', 'content'],
  ['delta'],
  ['text'],
  ['content'],
  ['token'],
  ['message'],
  ['reply'],
  ['answer'],
  ['output'],
];

/**
 * Event types that carry something other than answer text: tool arguments and results, reasoning, run and
 * state events, errors (AG-UI `TOOL_CALL_ARGS`, `REASONING_MESSAGE_CONTENT`, `RUN_ERROR`; AI SDK `tool-*`,
 * `reasoning-delta`, `data-*`, `error`; OpenAI Responses `*.reasoning*`, `*function_call*`). Their `delta` or
 * `content` is never shown as the answer.
 */
const NOT_TEXT = /tool|reasoning|thinking|function|error|^(run|state|step|messages|activity)_|^(custom|raw|file|abort)$|^data-|^source|^(start|finish)|metadata/i;

export function readPath(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (node, key) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined),
    value,
  );
}

function typeOf(chunk: unknown): string | undefined {
  const type = readPath(chunk, ['type']);
  return typeof type === 'string' ? type : undefined;
}

/**
 * The answer text in one chunk: OpenAI- and Anthropic-style deltas, the text deltas of AG-UI and AI SDK events,
 * or common `{ text | content | token }` shapes. Undefined for chunks that are not answer text (see `NOT_TEXT`).
 */
export function extractChunkText(chunk: unknown): string | undefined {
  if (typeof chunk === 'string') return chunk;
  const type = typeOf(chunk);
  if (type !== undefined && NOT_TEXT.test(type)) return undefined;
  if (readPath(chunk, ['error'])) return undefined;
  for (const path of TEXT_PATHS) {
    const value = readPath(chunk, path);
    if (typeof value === 'string') return value;
  }
  return undefined;
}

const ERROR_PATHS: string[][] = [['errorText'], ['message'], ['error', 'message'], ['error']];

/**
 * The error message when a chunk reports a failure: AI SDK `{ type: 'error', errorText }`, AG-UI
 * `{ type: 'RUN_ERROR', message }`, or `{ error: string | { message } }`.
 */
export function extractChunkError(chunk: unknown): string | undefined {
  if (chunk === null || typeof chunk !== 'object') return undefined;
  const type = typeOf(chunk);
  // Only failures of the whole stream. `tool-output-error` and the like are a tool's result, not a failed reply.
  const isError = (type !== undefined && /^(error|run_error|response\.error)$/i.test(type)) || Boolean(readPath(chunk, ['error']));
  if (!isError) return undefined;
  for (const path of ERROR_PATHS) {
    const value = readPath(chunk, path);
    if (typeof value === 'string' && value) return value;
  }
  return 'The stream reported an error';
}
