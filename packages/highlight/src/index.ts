/**
 * Zero-dependency single-pass O(N) zero-ReDoS streaming syntax tokenizer.
 * Emits plain `{ type, text }` token tuples (0 HTML / 0 XSS) with lossless text round-trip.
 */

export type TokenType =
  | 'plain'
  | 'keyword'
  | 'type'
  | 'string'
  | 'number'
  | 'comment'
  | 'operator'
  | 'punctuation'
  | 'function'
  | 'property'
  | 'diff-add'
  | 'diff-del'
  | 'diff-hunk';

export interface HighlightToken {
  readonly type: TokenType;
  readonly text: string;
}

export type SupportedLanguage = 'ts' | 'py' | 'rs' | 'go' | 'aln' | 'json' | 'yaml' | 'bash' | 'sql' | 'diff';

export interface HighlightOptions {
  /** Maximum characters tokenized before falling back to a single `plain` token (default: 524_288). */
  readonly maxChars?: number;
}

export const DEFAULT_MAX_HIGHLIGHT_CHARS = 524_288;

const LANG_ALIASES: Readonly<Record<string, SupportedLanguage>> = {
  ts: 'ts',
  tsx: 'ts',
  typescript: 'ts',
  js: 'ts',
  jsx: 'ts',
  javascript: 'ts',
  mjs: 'ts',
  cjs: 'ts',
  py: 'py',
  python: 'py',
  rs: 'rs',
  rust: 'rs',
  go: 'go',
  golang: 'go',
  aln: 'aln',
  alien: 'aln',
  lisp: 'aln',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  sql: 'sql',
  diff: 'diff',
  patch: 'diff',
};

const KW_TS = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for',
  'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let',
  'new', 'null', 'of', 'private', 'protected', 'public', 'readonly', 'return', 'static',
  'super', 'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var',
  'void', 'while', 'yield',
]);

const KW_PY = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif',
  'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
  'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while',
  'with', 'yield', 'match', 'case',
]);

const KW_RS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern',
  'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub',
  'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
  'use', 'where', 'while',
]);

const KW_GO = new Set([
  'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'for',
  'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'package', 'range', 'return',
  'select', 'struct', 'switch', 'type', 'var', 'true', 'false', 'nil',
]);

const KW_ALN = new Set([
  'def', 'def-', 'defn', 'let', 'let*', 'if', 'cond', 'when', 'unless', 'progn', 'begin', 'lambda',
  'fn', 'match', 'export-c', 'import', 'module', 'struct', 'enum', 'type', 'and', 'or', 'not',
  't', 'nil', 'true', 'false', 'set!', 'recur', 'loop',
]);

const KW_BASH = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until', 'case', 'esac',
  'function', 'return', 'export', 'local', 'readonly', 'set', 'unset', 'shift', 'exit', 'echo',
  'true', 'false',
]);

const KW_SQL = new Set([
  'select', 'from', 'where', 'join', 'inner', 'left', 'right', 'outer', 'on', 'as', 'insert',
  'into', 'values', 'update', 'set', 'delete', 'create', 'table', 'index', 'drop', 'alter',
  'group', 'by', 'order', 'asc', 'desc', 'limit', 'offset', 'having', 'distinct', 'union', 'all',
  'and', 'or', 'not', 'in', 'is', 'null', 'like', 'between', 'case', 'when', 'then', 'else',
  'end', 'primary', 'key', 'foreign', 'references', 'true', 'false', 'with',
]);

const KW_JSON = new Set(['true', 'false', 'null']);
const KW_YAML = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off']);

const TYPES_COMMON = new Set([
  'string', 'number', 'boolean', 'unknown', 'never', 'any', 'object', 'symbol', 'bigint',
  'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64', 'usize', 'isize', 'bool',
  'int', 'float', 'str', 'bytes', 'char', 'c-ptr', 'Vec', 'Option', 'Result', 'String', 'Promise',
  'Record', 'Array', 'Map', 'Set', 'Uint8Array', 'Int32Array', 'Float64Array', 'Error',
]);

export function normalizeLanguage(lang?: string): SupportedLanguage | 'plain' {
  if (!lang) return 'plain';
  const cleaned = lang.trim().toLowerCase();
  return LANG_ALIASES[cleaned] ?? 'plain';
}

// 128-byte ASCII classification bitmask table for O(1) branchless character dispatch
const CC_IDENT_START = 1; // A-Z a-z _
const CC_DIGIT = 2; // 0-9
const CC_HEX = 4; // 0-9 A-F a-f
const CC_PUNCT = 8; // ( ) [ ] { } , : ; .
const CC_ALN_EXTRA = 16; // - ? ! *
const CC_UPPER = 32; // A-Z

const CHAR_CLASS = new Uint8Array(128);
for (let c = 65; c <= 90; c += 1) CHAR_CLASS[c] |= CC_IDENT_START | CC_UPPER;
for (let c = 97; c <= 122; c += 1) CHAR_CLASS[c] |= CC_IDENT_START;
CHAR_CLASS[95] |= CC_IDENT_START; // _
for (let c = 48; c <= 57; c += 1) CHAR_CLASS[c] |= CC_DIGIT | CC_HEX;
for (let c = 65; c <= 70; c += 1) CHAR_CLASS[c] |= CC_HEX;
for (let c = 97; c <= 102; c += 1) CHAR_CLASS[c] |= CC_HEX;
for (const p of [40, 41, 91, 93, 123, 125, 44, 58, 59, 46]) CHAR_CLASS[p] |= CC_PUNCT;
for (const a of [45, 63, 33, 42]) CHAR_CLASS[a] |= CC_ALN_EXTRA;

function keywordsFor(lang: SupportedLanguage): ReadonlySet<string> {
  switch (lang) {
    case 'ts': return KW_TS;
    case 'py': return KW_PY;
    case 'rs': return KW_RS;
    case 'go': return KW_GO;
    case 'aln': return KW_ALN;
    case 'bash': return KW_BASH;
    case 'sql': return KW_SQL;
    case 'json': return KW_JSON;
    case 'yaml': return KW_YAML;
    case 'diff': return KW_JSON;
  }
}

function tokenizeDiff(code: string): HighlightToken[] {
  const out: HighlightToken[] = [];
  let pos = 0;
  const n = code.length;
  while (pos < n) {
    const nl = code.indexOf('\n', pos);
    const end = nl === -1 ? n : nl + 1;
    const c0 = code.charCodeAt(pos);
    let type: TokenType = 'plain';
    if (c0 === 64 /* @ */ && code.charCodeAt(pos + 1) === 64) {
      type = 'diff-hunk';
    } else if (c0 === 43 /* + */) {
      type = code.charCodeAt(pos + 1) === 43 && code.charCodeAt(pos + 2) === 43 ? 'comment' : 'diff-add';
    } else if (c0 === 45 /* - */) {
      type = code.charCodeAt(pos + 1) === 45 && code.charCodeAt(pos + 2) === 45 ? 'comment' : 'diff-del';
    } else if (c0 === 100 /* d */ && code.startsWith('diff ', pos)) {
      type = 'comment';
    }
    out.push({ type, text: code.slice(pos, end) });
    pos = end;
  }
  return out;
}

/**
 * Single-pass O(N) zero-ReDoS syntax tokenizer returning plain `{ type, text }` tokens (0 HTML / 0 XSS).
 * Guarantees lossless text preservation: `tokenizeCode(s, lang).map(t => t.text).join('') === s`.
 */
export function tokenizeCode(code: string, lang?: string, options: HighlightOptions = {}): HighlightToken[] {
  if (!code) return [];
  const maxChars = options.maxChars ?? DEFAULT_MAX_HIGHLIGHT_CHARS;
  const normalized = normalizeLanguage(lang);
  if (normalized === 'plain' || code.length > maxChars) {
    return [{ type: 'plain', text: code }];
  }
  if (normalized === 'diff') return tokenizeDiff(code);

  const kw = keywordsFor(normalized);
  const out: HighlightToken[] = [];
  const n = code.length;
  let i = 0;

  // Run-offset coalescing: defer `code.slice()` until token type actually changes (zero string concat churn)
  let runType: TokenType | null = null;
  let runStart = 0;
  let runEnd = 0;

  const hasSlashComments = normalized === 'ts' || normalized === 'rs' || normalized === 'go' || normalized === 'json';
  const hasHashComments = normalized === 'py' || normalized === 'yaml' || normalized === 'bash';
  const hasSemicolonComments = normalized === 'aln';
  const hasDashComments = normalized === 'sql';
  const hasBlockComments = hasSlashComments || normalized === 'sql';
  const allowSingleQuote = normalized !== 'aln' && normalized !== 'rs';
  const allowBacktick = normalized === 'ts' || normalized === 'go' || normalized === 'bash';
  const allowDollarIdent = normalized === 'ts' || normalized === 'bash';
  const isAln = normalized === 'aln';
  const isSql = normalized === 'sql';
  const isYaml = normalized === 'yaml';
  const isJson = normalized === 'json';
  const identPartMask = isAln ? (CC_IDENT_START | CC_DIGIT | CC_ALN_EXTRA) : (CC_IDENT_START | CC_DIGIT);

  while (i < n) {
    const c = code.charCodeAt(i);
    let nextType: TokenType;
    let nextEnd: number;

    // Whitespace
    if (c <= 32) {
      let j = i + 1;
      while (j < n && code.charCodeAt(j) <= 32) j += 1;
      nextType = 'plain';
      nextEnd = j;
    } else if (
      // Line comments: //, #, ;, --
      (hasSlashComments && c === 47 && code.charCodeAt(i + 1) === 47) ||
      (hasHashComments && c === 35) ||
      (hasSemicolonComments && c === 59) ||
      (hasDashComments && c === 45 && code.charCodeAt(i + 1) === 45)
    ) {
      const nl = code.indexOf('\n', i);
      nextType = 'comment';
      nextEnd = nl === -1 ? n : nl;
    } else if (hasBlockComments && c === 47 && code.charCodeAt(i + 1) === 42) {
      // Block comments: /* ... */
      const close = code.indexOf('*/', i + 2);
      nextType = 'comment';
      nextEnd = close === -1 ? n : close + 2;
    } else if (
      // Strings: "...", '...', `...`
      c === 34 ||
      (c === 39 && allowSingleQuote) ||
      (c === 96 && allowBacktick)
    ) {
      let j = i + 1;
      while (j < n) {
        const sc = code.charCodeAt(j);
        if (sc === 92 /* \ */) {
          j += 2;
          continue;
        }
        if (sc === c) {
          j += 1;
          break;
        }
        if (c !== 96 && sc === 10) break;
        j += 1;
      }
      if (j > n) j = n;
      if (isJson) {
        let k = j;
        while (k < n && (code.charCodeAt(k) === 32 || code.charCodeAt(k) === 9)) k += 1;
        nextType = code.charCodeAt(k) === 58 ? 'property' : 'string';
      } else {
        nextType = 'string';
      }
      nextEnd = j;
    } else if (c >= 48 && c <= 57) {
      // Numbers (decimal, hex 0x..., floats, underscores)
      let j = i + 1;
      if (c === 48 && (code.charCodeAt(j) === 120 || code.charCodeAt(j) === 88)) {
        j += 1;
        while (j < n) {
          const nc = code.charCodeAt(j);
          if ((nc < 128 && (CHAR_CLASS[nc]! & CC_HEX) !== 0) || nc === 95) j += 1;
          else break;
        }
      } else {
        while (j < n) {
          const nc = code.charCodeAt(j);
          if ((nc >= 48 && nc <= 57) || nc === 95) j += 1;
          else break;
        }
        if (code.charCodeAt(j) === 46) {
          const afterDot = code.charCodeAt(j + 1);
          if (afterDot >= 48 && afterDot <= 57) {
            j += 2;
            while (j < n) {
              const nc = code.charCodeAt(j);
              if ((nc >= 48 && nc <= 57) || nc === 95) j += 1;
              else break;
            }
          }
        }
      }
      nextType = 'number';
      nextEnd = j;
    } else if ((c < 128 && (CHAR_CLASS[c]! & CC_IDENT_START) !== 0) || (allowDollarIdent && c === 36)) {
      // Identifiers, keywords, types, YAML keys, function calls
      let j = i + 1;
      let hasUpper = c < 128 && (CHAR_CLASS[c]! & CC_UPPER) !== 0;
      while (j < n) {
        const nc = code.charCodeAt(j);
        if (nc < 128) {
          const cls = CHAR_CLASS[nc]!;
          if ((cls & identPartMask) !== 0 || (allowDollarIdent && nc === 36)) {
            if ((cls & CC_UPPER) !== 0) hasUpper = true;
            j += 1;
            continue;
          }
        }
        break;
      }
      nextEnd = j;
      if (isYaml && code.charCodeAt(j) === 58 && (j + 1 >= n || code.charCodeAt(j + 1) <= 32)) {
        nextType = 'property';
      } else {
        const word = code.slice(i, j);
        const lookup = isSql && hasUpper ? word.toLowerCase() : word;
        if (kw.has(lookup)) {
          nextType = 'keyword';
        } else if (TYPES_COMMON.has(word)) {
          nextType = 'type';
        } else if (!isAln && code.charCodeAt(j) === 40 /* ( */) {
          nextType = 'function';
        } else {
          nextType = 'plain';
        }
      }
    } else if (c < 128 && (CHAR_CLASS[c]! & CC_PUNCT) !== 0) {
      // Coalesce consecutive punctuation characters (excluding ';' in aln where ';' starts a comment)
      let j = i + 1;
      while (j < n) {
        const nc = code.charCodeAt(j);
        if (nc < 128 && (CHAR_CLASS[nc]! & CC_PUNCT) !== 0 && !(hasSemicolonComments && nc === 59)) j += 1;
        else break;
      }
      nextType = 'punctuation';
      nextEnd = j;
    } else {
      // Coalesce consecutive operator characters safely (stopping before comments, strings, ws, ident, digit, punct)
      let j = i + 1;
      while (j < n) {
        const nc = code.charCodeAt(j);
        if (nc <= 32) break;
        if (nc === 34 || (nc === 39 && allowSingleQuote) || (nc === 96 && allowBacktick)) break;
        if (nc < 128 && (CHAR_CLASS[nc]! & (CC_IDENT_START | CC_DIGIT | CC_PUNCT)) !== 0) break;
        if (allowDollarIdent && nc === 36) break;
        if (hasHashComments && nc === 35) break;
        if (hasSemicolonComments && nc === 59) break;
        if (nc === 47 && ((hasSlashComments && code.charCodeAt(j + 1) === 47) || (hasBlockComments && code.charCodeAt(j + 1) === 42))) break;
        if (hasDashComments && nc === 45 && code.charCodeAt(j + 1) === 45) break;
        j += 1;
      }
      nextType = 'operator';
      nextEnd = j;
    }

    if (runType === nextType) {
      runEnd = nextEnd;
    } else {
      if (runType !== null) {
        out.push({ type: runType, text: code.slice(runStart, runEnd) });
      }
      runType = nextType;
      runStart = i;
      runEnd = nextEnd;
    }
    i = nextEnd;
  }

  if (runType !== null) {
    out.push({ type: runType, text: code.slice(runStart, runEnd) });
  }

  return out;
}

/**
 * Splits tokenized output into per-line `HighlightToken[][]` arrays while preserving multi-line
 * comments and template strings across line boundaries (ideal for virtualized / streaming code views).
 */
export function tokenizeCodeLines(code: string, lang?: string, options: HighlightOptions = {}): HighlightToken[][] {
  const tokens = tokenizeCode(code, lang, options);
  const lines: HighlightToken[][] = [[]];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (!tok.text.includes('\n')) {
      lines[lines.length - 1]!.push(tok);
      continue;
    }
    const parts = tok.text.split('\n');
    for (let p = 0; p < parts.length; p += 1) {
      if (p > 0) lines.push([]);
      const seg = parts[p]!;
      if (seg) lines[lines.length - 1]!.push({ type: tok.type, text: seg });
    }
  }
  return lines;
}
