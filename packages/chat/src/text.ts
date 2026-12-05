// `@aikitstudio/agul-chat/text`: the text heuristic for plain chat endpoints. Kept off the root export so the
// main API stays protocol-aware; `readStream` uses it for `onText`.
export { extractChunkError, extractChunkText, readPath } from './transports/chunk-text.js';
