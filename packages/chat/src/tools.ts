import type { ToolPart, ToolState } from './model.js';

const BIT: Record<ToolState, number> = {
  'input-streaming': 1,
  'input-available': 2,
  'approval-requested': 4,
  'approval-responded': 8,
  'output-available': 16,
  'output-error': 32,
  'output-denied': 64,
};

const NEXT_MASK: Record<ToolState, number> = {
  'input-streaming': 118, // 2|4|16|32|64
  'input-available': 116, // 4|16|32|64
  'approval-requested': 120, // 8|16|32|64
  'approval-responded': 112, // 16|32|64
  'output-available': 0,
  'output-error': 0,
  'output-denied': 0,
};

export function canMoveTo(from: ToolState, to: ToolState): boolean {
  return (NEXT_MASK[from] & BIT[to]) !== 0;
}

/** Moves the part to `to` with `changes`, or returns it unchanged when that move is not allowed. */
export function moveTool(part: ToolPart, to: ToolState, changes?: Partial<ToolPart>): ToolPart {
  if ((NEXT_MASK[part.state] & BIT[to]) === 0) return part;
  return changes ? { ...part, ...changes, state: to } : { ...part, state: to };
}

/** Parses streamed arguments; text that is not complete JSON stays unparsed. */
export function parseToolInput(text: string): unknown {
  let i = 0;
  const len = text.length;
  while (i < len && text.charCodeAt(i) <= 32) i += 1;
  if (i === len) return undefined;
  // Quick leading-character guard avoids throwing V8 SyntaxError on obviously non-JSON prefixes
  const c = text.charCodeAt(i);
  if (c !== 123 /* { */ && c !== 91 /* [ */ && c !== 34 /* " */ && c !== 45 /* - */ && (c < 48 || c > 57) && c !== 116 /* t */ && c !== 102 /* f */ && c !== 110 /* n */) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export interface PartialJsonOptions {
  /** Maximum characters scanned (default: 262_144 = 256 KiB). */
  readonly maxBytes?: number;
  /** Maximum container nesting depth (default: 32). */
  readonly maxDepth?: number;
}

const DEFAULT_PARTIAL_MAX_BYTES = 262_144;
const DEFAULT_PARTIAL_MAX_DEPTH = 32;

/**
 * Linear-time O(N), zero-`eval` partial JSON parser for live streaming tool arguments (`tool.inputText`).
 * Closes unterminated strings, trims trailing incomplete keys/colons/commas, and balances open `{`/`[` stacks
 * up to `maxDepth` and `maxBytes`. Returns `undefined` when the prefix cannot form valid JSON yet.
 */
export function parsePartialJson(text: string, options: PartialJsonOptions = {}): unknown {
  if (!text) return undefined;
  const maxBytes = options.maxBytes ?? DEFAULT_PARTIAL_MAX_BYTES;
  const maxDepth = options.maxDepth ?? DEFAULT_PARTIAL_MAX_DEPTH;
  if (text.length > maxBytes) return undefined;

  // Fast path: already complete valid JSON
  const exact = parseToolInput(text);
  if (exact !== undefined) return exact;

  let start = 0;
  const n = text.length;
  while (start < n && text.charCodeAt(start) <= 32) start += 1;
  if (start >= n) return undefined;
  const c0 = text.charCodeAt(start);
  if (c0 !== 123 && c0 !== 91 && c0 !== 34) return undefined;

  const stack: number[] = []; // 125 = '}', 93 = ']'
  let inString = false;
  let escaped = false;
  let lastValidEnd = start;

  for (let i = start; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (c === 92 /* \ */) {
        escaped = true;
      } else if (c === 34 /* " */) {
        inString = false;
        lastValidEnd = i + 1;
      }
      continue;
    }
    if (c === 34) {
      inString = true;
      continue;
    }
    if (c === 123 /* { */) {
      if (stack.length >= maxDepth) return undefined;
      stack.push(125);
      lastValidEnd = i + 1;
    } else if (c === 91 /* [ */) {
      if (stack.length >= maxDepth) return undefined;
      stack.push(93);
      lastValidEnd = i + 1;
    } else if (c === 125 || c === 93) {
      if (stack.length === 0 || stack[stack.length - 1] !== c) return undefined;
      stack.pop();
      lastValidEnd = i + 1;
    } else if (c > 32) {
      lastValidEnd = i + 1;
    }
  }

  let body = text.slice(start, inString ? (escaped ? n - 1 : n) : lastValidEnd);
  if (inString) {
    body += '"';
  }

  // Count consecutive preceding backslashes so `\\"` is recognized as an unescaped quote.
  const isUnescapedQuote = (s: string, pos: number): boolean => {
    if (s.charCodeAt(pos) !== 34 /* " */) return false;
    let slashes = 0;
    for (let j = pos - 1; j >= 0 && s.charCodeAt(j) === 92 /* \ */; j -= 1) slashes += 1;
    return (slashes & 1) === 0;
  };

  // Pure O(N) backward scan to strip a single trailing quoted string (and optional leading comma/whitespace).
  const stripTrailingQuotedString = (s: string): string | null => {
    let end = s.length;
    while (end > 0 && s.charCodeAt(end - 1) <= 32) end -= 1;
    if (end === 0 || !isUnescapedQuote(s, end - 1)) return null;
    let k = end - 2;
    while (k >= 0 && !isUnescapedQuote(s, k)) k -= 1;
    if (k < 0) return null;
    while (k > 0 && s.charCodeAt(k - 1) <= 32) k -= 1;
    if (k > 0 && s.charCodeAt(k - 1) === 44 /* , */) k -= 1;
    return s.slice(0, k);
  };

  // Pure O(N) backward scan to strip a truncated trailing literal (`tr`, `fa`, `nu`, `1e-`, `-`, `1.`).
  const stripTrailingIncompletePrimitive = (s: string): string | null => {
    let end = s.length;
    while (end > 0 && s.charCodeAt(end - 1) <= 32) end -= 1;
    let k = end;
    while (k > 0) {
      const ch = s.charCodeAt(k - 1);
      const isPrimChar =
        (ch >= 97 && ch <= 122) || // a-z
        (ch >= 65 && ch <= 90) || // A-Z
        (ch >= 48 && ch <= 57) || // 0-9
        ch === 46 || // .
        ch === 45 || // -
        ch === 43; // +
      if (!isPrimChar) break;
      k -= 1;
    }
    if (k === end) return null;
    let prev = k;
    while (prev > 0 && s.charCodeAt(prev - 1) <= 32) prev -= 1;
    if (prev === 0) return null;
    const delim = s.charCodeAt(prev - 1);
    if (delim !== 58 /* : */ && delim !== 44 /* , */ && delim !== 91 /* [ */) return null;
    return s.slice(0, prev);
  };

  // Strip dangling trailing comma, colon, or incomplete object key-without-value (`{"a": 1, "b"`)
  const trimDangling = (s: string): string => {
    let cur = s.trimEnd();
    while (cur.length > 0) {
      const last = cur.charCodeAt(cur.length - 1);
      if (last === 44 /* , */ || last === 58 /* : */) {
        cur = cur.slice(0, -1).trimEnd();
        // If we just stripped a ':', also drop the preceding dangling property key string
        if (last === 58 && cur.endsWith('"')) {
          const withoutKey = stripTrailingQuotedString(cur);
          if (withoutKey !== null) cur = withoutKey.trimEnd();
        }
        continue;
      }
      break;
    }
    return cur;
  };

  let closing = '';
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    closing += String.fromCharCode(stack[i]!);
  }

  const candidate1 = trimDangling(body) + closing;
  try {
    return JSON.parse(candidate1);
  } catch {
    // Fallback 1: object ended mid-key string `{"a":1,"incompl"` (now `{"a":1,"incompl"}`) -> drop dangling key
    const strippedKey = stripTrailingQuotedString(body);
    if (strippedKey !== null && strippedKey.length > 0) {
      try {
        return JSON.parse(trimDangling(strippedKey) + closing);
      } catch {
        // continue to primitive fallback
      }
    }
    // Fallback 2: truncated boolean/null/number literal `{"a":1,"ok":tr` or `[1,2,fa` -> drop incomplete value
    const strippedPrim = stripTrailingIncompletePrimitive(body);
    if (strippedPrim !== null && strippedPrim.length > 0) {
      try {
        return JSON.parse(trimDangling(strippedPrim) + closing);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}
