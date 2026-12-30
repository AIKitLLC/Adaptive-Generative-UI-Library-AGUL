import type { InlineNode } from './types.js';

const MAX_INLINE_SCAN_CHARS = 8192;
const INLINE_SYNTAX_RE = /[\\`*_~[]/;
const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:|\/(?![/\\])|#|\.\.?\/)/i;
const ENTITY_RE = /&#(?:x([0-9a-f]+)|(\d+));?|&(colon|tab|newline);?/gi;

function isForbiddenUrlChar(c: number): boolean {
  return (
    c <= 0x1f ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0x00ad ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x2069) ||
    c === 0xfeff
  );
}

function decodeHtmlEntitiesForSchemeCheck(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(ENTITY_RE, (_m, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
    if (named) {
      const n = named.toLowerCase();
      return n === 'colon' ? ':' : n === 'tab' ? '\t' : '\n';
    }
    const cp = hex ? parseInt(hex, 16) : parseInt(dec!, 10);
    if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return '';
    return String.fromCodePoint(cp);
  });
}

function hasAllowedSchemeOrRelative(s: string): boolean {
  if (!s || s.startsWith('//') || s.startsWith('/\\') || s.startsWith('\\')) return false;
  if (SAFE_PROTOCOL_RE.test(s)) return true;
  const colon = s.indexOf(':');
  if (colon === -1) return true;
  const slash = s.indexOf('/');
  const bslash = s.indexOf('\\');
  const q = s.indexOf('?');
  const h = s.indexOf('#');
  const firstSep = Math.min(
    slash === -1 ? Infinity : slash,
    bslash === -1 ? Infinity : bslash,
    q === -1 ? Infinity : q,
    h === -1 ? Infinity : h,
  );
  return colon > firstSep;
}

/**
 * Validates a markdown link URL against a strict safe allowlist.
 * Rejects `javascript:`, `data:`, `vbscript:`, control/BiDi chars, backslash/protocol-relative `//` & `/\`,
 * and whitespace/newline/HTML-entity obfuscated schemes (`java\tscript:`, `&#106;avascript:`, `javascript&colon;`).
 */
export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let hasSpaceOrAmp = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed.charCodeAt(i);
    if (isForbiddenUrlChar(c)) return null;
    if (c === 32 || c === 38) hasSpaceOrAmp = true;
  }
  if (!hasAllowedSchemeOrRelative(trimmed)) return null;
  // Zero-alloc fast path: no HTML entities or spaces that could obfuscate a scheme
  if (!hasSpaceOrAmp) return trimmed;

  // Normalize entity- and whitespace-obfuscated forms before final scheme check
  const decoded = decodeHtmlEntitiesForSchemeCheck(trimmed);
  let normalized = '';
  for (let i = 0; i < decoded.length; i += 1) {
    const c = decoded.charCodeAt(i);
    if (c <= 0x20 || isForbiddenUrlChar(c)) continue;
    normalized += decoded[i]!;
  }
  if (!hasAllowedSchemeOrRelative(normalized)) return null;
  return trimmed;
}

/**
 * Linear-time single-pass inline parser (zero regex backtracking, zero raw HTML interpretation).
 * Memoizes missing closing delimiters so adversarial unclosed punctuation stays strictly O(N).
 * Supports inline `code`, **strong**, *em* / _em_, ~~strike~~, and safe [label](url) links.
 */
export function parseInline(text: string, depth = 0): InlineNode[] {
  if (!text) return [];
  if (depth >= 4 || text.length > MAX_INLINE_SCAN_CHARS || !INLINE_SYNTAX_RE.test(text)) {
    return [{ type: 'text', value: text }];
  }

  const out: InlineNode[] = [];
  const n = text.length;
  let i = 0;
  let plainStart = 0;
  let noBacktick = false;
  let noStrongStar = false;
  let noStrongUnder = false;
  let noStrike = false;
  let noStar = false;
  let noUnder = false;
  let noCloseBracket = false;

  while (i < n) {
    const ch = text.charCodeAt(i);

    // Escaped ASCII punctuation
    if (ch === 92 /* \ */ && i + 1 < n) {
      if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
      out.push({ type: 'text', value: text[i + 1]! });
      i += 2;
      plainStart = i;
      continue;
    }

    // Inline code span: `...`
    if (ch === 96 /* ` */ && !noBacktick) {
      const close = text.indexOf('`', i + 1);
      if (close !== -1) {
        if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
        out.push({ type: 'code', value: text.slice(i + 1, close) });
        i = close + 1;
        plainStart = i;
        continue;
      }
      noBacktick = true;
    }

    // Strong: **...** or __...__
    if ((ch === 42 /* * */ || ch === 95 /* _ */) && i + 1 < n && text.charCodeAt(i + 1) === ch) {
      const isStar = ch === 42;
      if (!(isStar ? noStrongStar : noStrongUnder)) {
        const close = text.indexOf(isStar ? '**' : '__', i + 2);
        if (close !== -1 && close > i + 2) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'strong', children: parseInline(text.slice(i + 2, close), depth + 1) });
          i = close + 2;
          plainStart = i;
          continue;
        }
        if (close === -1) {
          if (isStar) noStrongStar = true;
          else noStrongUnder = true;
        }
      }
    }

    // Strikethrough: ~~...~~
    if (ch === 126 /* ~ */ && !noStrike && i + 1 < n && text.charCodeAt(i + 1) === 126) {
      const close = text.indexOf('~~', i + 2);
      if (close !== -1 && close > i + 2) {
        if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
        out.push({ type: 'strike', children: parseInline(text.slice(i + 2, close), depth + 1) });
        i = close + 2;
        plainStart = i;
        continue;
      }
      if (close === -1) noStrike = true;
    }

    // Emphasis: *...* or _..._ (avoid mid-word underscores)
    if (ch === 42 /* * */ || ch === 95 /* _ */) {
      const isStar = ch === 42;
      if (!(isStar ? noStar : noUnder)) {
        const prevAlpha = i > 0 && isWordChar(text.charCodeAt(i - 1));
        if (!(ch === 95 && prevAlpha)) {
          const close = text.indexOf(isStar ? '*' : '_', i + 1);
          if (close !== -1 && close > i + 1 && text.charCodeAt(i + 1) !== 32) {
            if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
            out.push({ type: 'em', children: parseInline(text.slice(i + 1, close), depth + 1) });
            i = close + 1;
            plainStart = i;
            continue;
          }
          if (close === -1) {
            if (isStar) noStar = true;
            else noUnder = true;
          }
        }
      }
    }

    // Link: [label](url)
    if (ch === 91 /* [ */ && !noCloseBracket) {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket === -1) {
        noCloseBracket = true;
      } else if (closeBracket + 1 < n && text.charCodeAt(closeBracket + 1) === 40 /* ( */) {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeUrl(rawHref);
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          if (safeHref !== null) {
            out.push({ type: 'link', href: safeHref, children: parseInline(label, depth + 1) });
          } else {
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

  if (n > plainStart) out.push({ type: 'text', value: text.slice(plainStart, n) });
  return out;
}

function isWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}
