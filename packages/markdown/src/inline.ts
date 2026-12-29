import type { InlineNode } from './types.js';

const MAX_INLINE_SCAN_CHARS = 8192;
const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:|\/(?!\/)|#|\.\.?\/)/i;

/**
 * Validates a markdown link URL against a strict safe allowlist.
 * Rejects `javascript:`, `data:`, `vbscript:`, control chars, and protocol-relative `//`.
 */
export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return null;
  }
  if (trimmed.startsWith('//')) return null;
  if (SAFE_PROTOCOL_RE.test(trimmed)) return trimmed;
  // Relative path without scheme (no colon before first slash/query/hash)
  const colon = trimmed.indexOf(':');
  if (colon === -1) return trimmed;
  const slash = trimmed.indexOf('/');
  const q = trimmed.indexOf('?');
  const h = trimmed.indexOf('#');
  const firstSep = Math.min(slash === -1 ? Infinity : slash, q === -1 ? Infinity : q, h === -1 ? Infinity : h);
  if (colon > firstSep) return trimmed;
  return null;
}

/**
 * Linear-time single-pass inline parser (zero regex backtracking, zero raw HTML interpretation).
 * Supports inline `code`, **strong**, *em* / _em_, ~~strike~~, and safe [label](url) links.
 */
export function parseInline(text: string, depth = 0): InlineNode[] {
  if (!text) return [];
  if (depth >= 4 || text.length > MAX_INLINE_SCAN_CHARS) {
    return [{ type: 'text', value: text }];
  }

  const out: InlineNode[] = [];
  const n = text.length;
  let i = 0;
  let plainStart = 0;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      out.push({ type: 'text', value: text.slice(plainStart, end) });
    }
  };

  while (i < n) {
    const ch = text.charCodeAt(i);

    // Escaped ASCII punctuation
    if (ch === 92 /* \ */ && i + 1 < n) {
      flushPlain(i);
      out.push({ type: 'text', value: text[i + 1]! });
      i += 2;
      plainStart = i;
      continue;
    }

    // Inline code span: `...`
    if (ch === 96 /* ` */) {
      const close = text.indexOf('`', i + 1);
      if (close !== -1) {
        flushPlain(i);
        out.push({ type: 'code', value: text.slice(i + 1, close) });
        i = close + 1;
        plainStart = i;
        continue;
      }
    }

    // Strong: **...** or __...__
    if ((ch === 42 /* * */ || ch === 95 /* _ */) && i + 1 < n && text.charCodeAt(i + 1) === ch) {
      const marker = ch === 42 ? '**' : '__';
      const close = text.indexOf(marker, i + 2);
      if (close !== -1 && close > i + 2) {
        flushPlain(i);
        out.push({ type: 'strong', children: parseInline(text.slice(i + 2, close), depth + 1) });
        i = close + 2;
        plainStart = i;
        continue;
      }
    }

    // Strikethrough: ~~...~~
    if (ch === 126 /* ~ */ && i + 1 < n && text.charCodeAt(i + 1) === 126) {
      const close = text.indexOf('~~', i + 2);
      if (close !== -1 && close > i + 2) {
        flushPlain(i);
        out.push({ type: 'strike', children: parseInline(text.slice(i + 2, close), depth + 1) });
        i = close + 2;
        plainStart = i;
        continue;
      }
    }

    // Emphasis: *...* or _..._ (avoid mid-word underscores)
    if (ch === 42 /* * */ || ch === 95 /* _ */) {
      const prevAlpha = i > 0 && isWordChar(text.charCodeAt(i - 1));
      if (!(ch === 95 && prevAlpha)) {
        const mark = ch === 42 ? '*' : '_';
        const close = text.indexOf(mark, i + 1);
        if (close !== -1 && close > i + 1 && text.charCodeAt(i + 1) !== 32) {
          flushPlain(i);
          out.push({ type: 'em', children: parseInline(text.slice(i + 1, close), depth + 1) });
          i = close + 1;
          plainStart = i;
          continue;
        }
      }
    }

    // Link: [label](url)
    if (ch === 91 /* [ */) {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && closeBracket + 1 < n && text.charCodeAt(closeBracket + 1) === 40 /* ( */) {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeUrl(rawHref);
          flushPlain(i);
          if (safeHref !== null) {
            out.push({ type: 'link', href: safeHref, children: parseInline(label, depth + 1) });
          } else {
            // Downgrade unsafe URL schemes (javascript:, data:, vbscript:) to harmless text
            out.push({ type: 'text', value: label });
          }
          i = closeParen + 1;
          plainStart = i;
          continue;
        }
      }
    }

    i += 1;
  }

  flushPlain(n);
  return out;
}

function isWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}
