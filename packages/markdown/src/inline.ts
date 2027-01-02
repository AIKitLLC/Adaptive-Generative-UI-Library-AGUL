import type { InlineNode, InlineOptions } from './types.js';

const MAX_INLINE_SCAN_CHARS = 8192;
const INLINE_SYNTAX_RE = /[\\`*_~[!$]/;
const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:|\/(?![/\\])|#|\.\.?\/)/i;
const ENTITY_RE = /&#(?:x([0-9a-f]+)|(\d+));?|&(colon|tab|newline);?/gi;
const MAX_FOOTNOTE_LABEL_LEN = 64;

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

function sanitizeImageUrl(raw: string): string | null {
  const safe = sanitizeUrl(raw);
  if (safe === null) return null;
  if (/^mailto:/i.test(safe)) return null;
  return safe;
}

function isFootnoteLabel(label: string): boolean {
  const len = label.length;
  if (len === 0 || len > MAX_FOOTNOTE_LABEL_LEN) return false;
  for (let i = 0; i < len; i += 1) {
    const c = label.charCodeAt(i);
    const ok =
      (c >= 48 && c <= 57) ||
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      c === 45 ||
      c === 95;
    if (!ok) return false;
  }
  return true;
}

function isCjkOrFullWidth(code: number): boolean {
  return code >= 0x3000;
}

function isAutolinkBoundaryBefore(code: number): boolean {
  return (
    code <= 32 ||
    code === 40 || // (
    code === 91 || // [
    code === 123 || // {
    code === 34 || // "
    code === 39 || // '
    isCjkOrFullWidth(code)
  );
}

function scanAutolinkEnd(text: string, start: number, cjkBoundary: boolean): number {
  const n = text.length;
  let end = start;
  let parenOpens = 0;
  let parenCloses = 0;
  let bracketOpens = 0;
  let bracketCloses = 0;
  while (end < n) {
    const c = text.charCodeAt(end);
    if (c <= 32 || c === 60 || c === 62 || c === 34 || c === 39 || c === 96) break;
    if (cjkBoundary && isCjkOrFullWidth(c)) break;
    if (c === 40) parenOpens += 1;
    else if (c === 41) parenCloses += 1;
    else if (c === 91) bracketOpens += 1;
    else if (c === 93) bracketCloses += 1;
    end += 1;
  }
  // O(N) trim of trailing sentence punctuation and unbalanced closing parens/brackets
  while (end > start) {
    const last = text.charCodeAt(end - 1);
    if (last === 46 || last === 44 || last === 59 || last === 58 || last === 33 || last === 63) {
      end -= 1;
      continue;
    }
    if (last === 41 /* ) */ && parenCloses > parenOpens) {
      parenCloses -= 1;
      end -= 1;
      continue;
    }
    if (last === 93 /* ] */ && bracketCloses > bracketOpens) {
      bracketCloses -= 1;
      end -= 1;
      continue;
    }
    break;
  }
  return end;
}

/**
 * Linear-time single-pass inline parser (zero regex backtracking, zero raw HTML interpretation).
 * Memoizes missing closing delimiters so adversarial unclosed punctuation stays strictly O(N).
 * Supports inline `code`, **strong**, *em* / _em_, ~~strike~~, safe [label](url) links,
 * safe ![alt](url) images, bare autolinks (with CJK boundaries), [^footnote] refs, and LaTeX math.
 */
export function parseInline(text: string, depthOrOptions: number | InlineOptions = 0, maybeOptions?: InlineOptions): InlineNode[] {
  const depth = typeof depthOrOptions === 'number' ? depthOrOptions : 0;
  const opts = typeof depthOrOptions === 'number' ? maybeOptions : depthOrOptions;
  if (!text) return [];
  const allowAutolinks = opts?.autolinks !== false;
  if (depth >= 4 || text.length > MAX_INLINE_SCAN_CHARS) {
    return [{ type: 'text', value: text }];
  }
  if (!INLINE_SYNTAX_RE.test(text) && (!allowAutolinks || text.indexOf('://') === -1)) {
    return [{ type: 'text', value: text }];
  }

  const allowImages = opts?.images !== false;
  const allowFootnotes = opts?.footnotes !== false;
  const allowMath = opts?.math !== false;
  const singleDollarMath = opts?.singleDollarMath === true;
  const cjkUrlBoundary = opts?.cjkUrlBoundary !== false;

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
  let noCloseParen = false;
  let noDoubleDollar = false;
  let noSingleDollar = false;
  let noParenMath = false;
  let noBracketMath = false;

  while (i < n) {
    const ch = text.charCodeAt(i);

    // Backslash: check `\(...\)` and `\[...\]` LaTeX math before generic punctuation escape
    if (ch === 92 /* \ */ && i + 1 < n) {
      const next = text.charCodeAt(i + 1);
      if (allowMath && next === 40 /* ( */ && !noParenMath) {
        const close = text.indexOf('\\)', i + 2);
        if (close !== -1 && close > i + 2) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'math', value: text.slice(i + 2, close), display: false });
          i = close + 2;
          plainStart = i;
          continue;
        }
        if (close === -1) noParenMath = true;
      } else if (allowMath && next === 91 /* [ */ && !noBracketMath) {
        const close = text.indexOf('\\]', i + 2);
        if (close !== -1 && close > i + 2) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'math', value: text.slice(i + 2, close), display: true });
          i = close + 2;
          plainStart = i;
          continue;
        }
        if (close === -1) noBracketMath = true;
      }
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

    // LaTeX Math: `$$...$$` and optional `$...$`
    if (ch === 36 /* $ */ && allowMath) {
      if (i + 1 < n && text.charCodeAt(i + 1) === 36) {
        if (!noDoubleDollar) {
          const close = text.indexOf('$$', i + 2);
          if (close !== -1 && close > i + 2) {
            if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
            out.push({ type: 'math', value: text.slice(i + 2, close).trim(), display: true });
            i = close + 2;
            plainStart = i;
            continue;
          }
          if (close === -1) noDoubleDollar = true;
        }
      } else if (singleDollarMath && !noSingleDollar && i + 1 < n && text.charCodeAt(i + 1) !== 32) {
        const close = text.indexOf('$', i + 1);
        if (
          close !== -1 &&
          close > i + 1 &&
          text.charCodeAt(close - 1) !== 32 &&
          !(close + 1 < n && text.charCodeAt(close + 1) >= 48 && text.charCodeAt(close + 1) <= 57)
        ) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'math', value: text.slice(i + 1, close), display: false });
          i = close + 1;
          plainStart = i;
          continue;
        }
        if (close === -1) noSingleDollar = true;
      }
    }

    // Strong: **...** or __...__
    if ((ch === 42 /* * */ || ch === 95 /* _ */) && i + 1 < n && text.charCodeAt(i + 1) === ch) {
      const isStar = ch === 42;
      if (!(isStar ? noStrongStar : noStrongUnder)) {
        const close = text.indexOf(isStar ? '**' : '__', i + 2);
        if (close !== -1 && close > i + 2) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'strong', children: parseInline(text.slice(i + 2, close), depth + 1, opts) });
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
        out.push({ type: 'strike', children: parseInline(text.slice(i + 2, close), depth + 1, opts) });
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
            out.push({ type: 'em', children: parseInline(text.slice(i + 1, close), depth + 1, opts) });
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

    // Inline Image: ![alt](url)
    if (ch === 33 /* ! */ && allowImages && !noCloseBracket && i + 1 < n && text.charCodeAt(i + 1) === 91 /* [ */) {
      const closeBracket = text.indexOf(']', i + 2);
      if (closeBracket === -1) {
        noCloseBracket = true;
      } else if (!noCloseParen && closeBracket + 1 < n && text.charCodeAt(closeBracket + 1) === 40 /* ( */) {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen === -1) {
          noCloseParen = true;
        } else {
          const alt = text.slice(i + 2, closeBracket);
          const rawSrc = text.slice(closeBracket + 2, closeParen);
          const safeSrc = sanitizeImageUrl(rawSrc);
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          if (safeSrc !== null) {
            out.push({ type: 'image', src: safeSrc, alt });
          } else {
            out.push({ type: 'text', value: alt });
          }
          i = closeParen + 1;
          plainStart = i;
          continue;
        }
      }
    }

    // Footnote reference `[^id]` or Link `[label](url)`
    if (ch === 91 /* [ */ && !noCloseBracket) {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket === -1) {
        noCloseBracket = true;
      } else if (
        allowFootnotes &&
        i + 2 < closeBracket &&
        text.charCodeAt(i + 1) === 94 /* ^ */ &&
        (closeBracket + 1 >= n || (text.charCodeAt(closeBracket + 1) !== 40 && text.charCodeAt(closeBracket + 1) !== 58))
      ) {
        const label = text.slice(i + 2, closeBracket);
        if (isFootnoteLabel(label)) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'footnote-ref', label });
          i = closeBracket + 1;
          plainStart = i;
          continue;
        }
      } else if (!noCloseParen && closeBracket + 1 < n && text.charCodeAt(closeBracket + 1) === 40 /* ( */) {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen === -1) {
          noCloseParen = true;
        } else {
          const label = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeUrl(rawHref);
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          if (safeHref !== null) {
            out.push({ type: 'link', href: safeHref, children: parseInline(label, depth + 1, opts) });
          } else {
            out.push({ type: 'text', value: label });
          }
          i = closeParen + 1;
          plainStart = i;
          continue;
        }
      }
    }

    // Bare autolink: http://... or https://...
    if (
      allowAutolinks &&
      (ch === 104 /* h */ || ch === 72 /* H */) &&
      (i === 0 || isAutolinkBoundaryBefore(text.charCodeAt(i - 1))) &&
      (text.startsWith('https://', i) || text.startsWith('http://', i))
    ) {
      const end = scanAutolinkEnd(text, i, cjkUrlBoundary);
      if (end > i + 8) {
        const rawUrl = text.slice(i, end);
        const safeHref = sanitizeUrl(rawUrl);
        if (safeHref !== null) {
          if (i > plainStart) out.push({ type: 'text', value: text.slice(plainStart, i) });
          out.push({ type: 'link', href: safeHref, children: [{ type: 'text', value: safeHref }] });
          i = end;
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
