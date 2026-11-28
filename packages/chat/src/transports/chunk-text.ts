// Pulls display text out of one parsed stream chunk, whatever backend sent it.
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

export function readPath(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (node, key) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined),
    value,
  );
}

/** Pulls the text out of one stream chunk: OpenAI/Anthropic-style deltas, AG-UI and AI SDK `delta`, or common `{ text | content | token }` shapes. */
export function extractChunkText(chunk: unknown): string | undefined {
  if (typeof chunk === 'string') return chunk;
  for (const path of TEXT_PATHS) {
    const value = readPath(chunk, path);
    if (typeof value === 'string') return value;
  }
  return undefined;
}
