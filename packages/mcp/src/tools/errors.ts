/**
 * Instructive machine-parseable MCP error responses and token-saving `fields`/`limit` projection helpers.
 */

export interface InstructiveError {
  readonly errorCode: string;
  readonly why: string;
  readonly remediation: string;
  readonly example: Record<string, unknown>;
}

/**
 * Return a fail-closed, agent-actionable MCP error result carrying `errorCode`, `why`, `remediation`, and `example`.
 */
export function toInstructiveError(
  errorCode: string,
  why: string,
  remediation: string,
  example: Record<string, unknown>,
) {
  const payload: InstructiveError = { errorCode, why, remediation, example };
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as unknown as Record<string, unknown>,
  };
}

/**
 * Recursively strip `undefined` object properties in one pass (replaces double `JSON.parse(JSON.stringify(...))`).
 */
export function stripUndefined<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      out.push(stripUndefined(value[i]));
    }
    return out as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const dst: Record<string, unknown> = {};
  for (const key in src) {
    if (!Object.hasOwn(src, key)) continue;
    const v = src[key];
    if (v !== undefined) {
      dst[key] = stripUndefined(v);
    }
  }
  return dst as T;
}

/** Project top-level keys of a plain object when `fields` is provided (ignores unknown/prototype keys safely). */
export function projectFields<T extends Record<string, unknown>>(
  obj: T,
  fields?: readonly string[],
): Record<string, unknown> {
  if (!fields || fields.length === 0) return obj;
  const out: Record<string, unknown> = {};
  for (let i = 0; i < fields.length; i += 1) {
    const key = fields[i]!;
    if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype' && Object.hasOwn(obj, key)) {
      out[key] = obj[key];
    }
  }
  return out;
}

/** Slice an array safely when `limit` is a positive integer. */
export function applyLimit<T>(items: readonly T[], limit?: number): T[] {
  if (limit === undefined || !Number.isInteger(limit) || limit < 0 || limit >= items.length) {
    return items.slice();
  }
  return items.slice(0, limit);
}
