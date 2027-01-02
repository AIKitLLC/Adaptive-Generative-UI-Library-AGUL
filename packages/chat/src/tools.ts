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
  /** Maximum UTF-8 bytes scanned (default: 262_144 = 256 KiB). */
  readonly maxBytes?: number;
  /** Maximum container nesting depth (default: 32). */
  readonly maxDepth?: number;
}

const DEFAULT_PARTIAL_MAX_BYTES = 262_144;
const DEFAULT_PARTIAL_MAX_DEPTH = 32;

/** Computes exact UTF-8 byte length without Node-only Buffer or TextEncoder allocation (Browser/Hermes safe). */
function utf8ByteLength(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function isUnescapedQuote(s: string, pos: number): boolean {
  if (s.charCodeAt(pos) !== 34) return false;
  let n = 0;
  for (let j = pos - 1; j >= 0 && s.charCodeAt(j) === 92; j -= 1) n += 1;
  return (n & 1) === 0;
}

function stripTrailingQuotedString(s: string): string | null {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) <= 32) end -= 1;
  if (end === 0 || !isUnescapedQuote(s, end - 1)) return null;
  let k = end - 2;
  while (k >= 0 && !isUnescapedQuote(s, k)) k -= 1;
  if (k < 0) return null;
  while (k > 0 && s.charCodeAt(k - 1) <= 32) k -= 1;
  return s.slice(0, k > 0 && s.charCodeAt(k - 1) === 44 ? k - 1 : k);
}

function isPrimChar(c: number): boolean {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 46 || c === 45 || c === 43;
}

function isCompletePrimitive(s: string, start: number, end: number): boolean {
  const len = end - start;
  if (len <= 0) return false;
  const c0 = s.charCodeAt(start);
  if (c0 === 116) return len === 4 && s.startsWith('true', start);
  if (c0 === 102) return len === 5 && s.startsWith('false', start);
  if (c0 === 110) return len === 4 && s.startsWith('null', start);
  const last = s.charCodeAt(end - 1);
  return (c0 === 45 || (c0 >= 48 && c0 <= 57)) && last >= 48 && last <= 57;
}

function trimDangling(s: string): string {
  let cur = s.trimEnd();
  while (cur.length > 0) {
    const last = cur.charCodeAt(cur.length - 1);
    if (last !== 44 && last !== 58) break;
    cur = cur.slice(0, -1).trimEnd();
    if (last === 58 && cur.endsWith('"')) {
      const k = stripTrailingQuotedString(cur);
      if (k !== null) cur = k.trimEnd();
    }
  }
  return cur;
}

/**
 * Linear-time O(N), zero-`eval`, zero-throw-on-truncated partial JSON parser for live streaming tool arguments (`tool.inputText`).
 * Closes unterminated strings, trims trailing incomplete keys/colons/commas/truncated primitives (`tr`, `fa`, `nu`, `1e-`),
 * and balances open `{`/`[` stacks up to `maxDepth` and `maxBytes` BEFORE calling `JSON.parse` once.
 */
export function parsePartialJson(text: string, options: PartialJsonOptions = {}): unknown {
  const n = text.length;
  const maxBytes = options.maxBytes ?? DEFAULT_PARTIAL_MAX_BYTES;
  if (n === 0 || maxBytes <= 0 || n > maxBytes || (n * 3 > maxBytes && utf8ByteLength(text) > maxBytes)) return undefined;
  const maxDepth = options.maxDepth ?? DEFAULT_PARTIAL_MAX_DEPTH;

  let start = 0;
  while (start < n && text.charCodeAt(start) <= 32) start += 1;
  if (start >= n) return undefined;

  const c0 = text.charCodeAt(start);
  if (c0 !== 123 && c0 !== 91 && c0 !== 34) {
    let end = n;
    while (end > start && text.charCodeAt(end - 1) <= 32) end -= 1;
    if (!isCompletePrimitive(text, start, end)) return undefined;
    try { return JSON.parse(text); } catch { return undefined; }
  }

  const stack: number[] = [];
  let inString = false;
  let escaped = false;
  let lastValidEnd = start;
  let lastNonWs = 0;
  let strStart = -1;
  let beforeStr = 0;

  for (let i = start; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (c === 92) escaped = true;
      else if (c === 34) { inString = false; lastValidEnd = i + 1; lastNonWs = 34; }
      continue;
    }
    if (c <= 32) continue;
    if (c === 34) { inString = true; strStart = i; beforeStr = lastNonWs; continue; }
    if (c === 123 || c === 91) {
      if (stack.length >= maxDepth) return undefined;
      stack.push(c === 123 ? 125 : 93);
    } else if (c === 125 || c === 93) {
      if (stack.length === 0 || stack[stack.length - 1] !== c) return undefined;
      stack.pop();
    }
    lastValidEnd = i + 1;
    lastNonWs = c;
  }

  if (!inString && stack.length === 0) {
    try { return JSON.parse(text); } catch { return undefined; }
  }

  const topObj = stack[stack.length - 1] === 125;
  const keyStart = topObj && (beforeStr === 123 || beforeStr === 44) && strStart >= start;
  let body: string;
  if (inString) {
    body = keyStart ? trimDangling(text.slice(start, strStart)) : text.slice(start, escaped ? n - 1 : n) + '"';
  } else if (lastNonWs === 34 && keyStart) {
    body = trimDangling(text.slice(start, strStart));
  } else {
    let end = lastValidEnd;
    if (isPrimChar(lastNonWs)) {
      let k = end;
      while (k > start && isPrimChar(text.charCodeAt(k - 1))) k -= 1;
      if (!isCompletePrimitive(text, k, end)) {
        let prev = k;
        while (prev > start && text.charCodeAt(prev - 1) <= 32) prev -= 1;
        const d = prev > start ? text.charCodeAt(prev - 1) : 0;
        if (d === 58 || d === 44 || d === 91) end = prev;
      }
    }
    body = trimDangling(text.slice(start, end));
  }

  let closing = '';
  for (let i = stack.length - 1; i >= 0; i -= 1) closing += String.fromCharCode(stack[i]!);
  try {
    return JSON.parse(body + closing);
  } catch {
    const sk = stripTrailingQuotedString(body);
    if (sk) {
      try { return JSON.parse(trimDangling(sk) + closing); } catch { return undefined; }
    }
    return undefined;
  }
}
