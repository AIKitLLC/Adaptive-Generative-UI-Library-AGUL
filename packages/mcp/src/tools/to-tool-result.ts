import type { GeneratedUIConfig } from '../generate-ui.js';
import { applyLimit, projectFields, stripUndefined } from './errors.js';

export interface ToolResultProjectionOptions {
  /** Optional top-level fields to return (reduces token footprint on large OpenAPI specs). */
  readonly fields?: readonly string[];
  /** Optional maximum items per list (`resources`, `pages`, `routes`, `menu`). */
  readonly limit?: number;
}

/**
 * Wraps a generated config as an MCP tool result in a single serialization pass (no double `JSON.stringify`).
 * `structuredContent` is what UI-capable hosts (MCP Apps) render; the same JSON stays in a text
 * block for backwards compatibility with clients that only read `content`.
 */
export function toToolResult(result: GeneratedUIConfig, options?: ToolResultProjectionOptions) {
  let cleaned = stripUndefined(result) as unknown as Record<string, unknown>;
  if (options?.limit !== undefined && Number.isInteger(options.limit) && options.limit >= 0) {
    const lim = options.limit;
    cleaned = {
      ...cleaned,
      menu: applyLimit(result.menu, lim),
      resources: applyLimit(result.resources, lim),
      pages: applyLimit(result.pages, lim),
      routes: applyLimit(result.routes, lim),
    };
  }
  const structuredContent = options?.fields?.length ? projectFields(cleaned, options.fields) : cleaned;
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(structuredContent, null, 2) }],
    structuredContent,
  };
}
