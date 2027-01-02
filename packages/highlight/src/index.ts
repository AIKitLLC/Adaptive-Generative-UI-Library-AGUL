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

function isIdentStart(c: number, lang: SupportedLanguage): boolean {
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95) return true;
  if (lang === 'ts' && c === 36 /* $ */) return true;
  if (lang === 'bash' && c === 36 /* $ */) return true;
  return false;
}

function isIdentPart(c: number, lang: SupportedLanguage): boolean {
  if (isIdentStart(c, lang) || (c >= 48 && c <= 57)) return true;
  if (lang === 'aln' && (c === 45 /* - */ || c === 63 /* ? */ || c === 33 /* ! */ || c === 42 /* * */)) return true;
  return false;
}

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isHexDigit(c: number): boolean {
  return isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function pushToken(out: HighlightToken[], type: TokenType, text: string): void {
  if (!text) return;
  const last = out.length > 0 ? out[out.length - 1] : undefined;
  if (last && last.type === type) {
    out[out.length - 1] = { type, text: last.text + text };
  } else {
    out.push({ type, text });
  }
}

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
    let nl = code.indexOf('\n', pos);
    const end = nl === -1 ? n : nl + 1;
    const line = code.slice(pos, end);
    let type: TokenType = 'plain';
    if (line.startsWith('@@')) type = 'diff-hunk';
    else if (line.startsWith('+') && !line.startsWith('+++')) type = 'diff-add';
    else if (line.startsWith('-') && !line.startsWith('---')) type = 'diff-del';
    else if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ')) type = 'comment';
    out.push({ type, text: line });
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

  const hasSlashComments = normalized === 'ts' || normalized === 'rs' || normalized === 'go' || normalized === 'json';
  const hasHashComments = normalized === 'py' || normalized === 'yaml' || normalized === 'bash';
  const hasSemicolonComments = normalized === 'aln';
  const hasDashComments = normalized === 'sql';

  while (i < n) {
    const c = code.charCodeAt(i);

    // Whitespace
    if (c <= 32) {
      let j = i + 1;
      while (j < n && code.charCodeAt(j) <= 32) j += 1;
      pushToken(out, 'plain', code.slice(i, j));
      i = j;
      continue;
    }

    // Line comments: //, #, ;, --
    if (
      (hasSlashComments && c === 47 && code.charCodeAt(i + 1) === 47) ||
      (hasHashComments && c === 35) ||
      (hasSemicolonComments && c === 59) ||
      (hasDashComments && c === 45 && code.charCodeAt(i + 1) === 45)
    ) {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? n : nl;
      pushToken(out, 'comment', code.slice(i, end));
      i = end;
      continue;
    }

    // Block comments: /* ... */
    if ((hasSlashComments || normalized === 'sql') && c === 47 && code.charCodeAt(i + 1) === 42) {
      const close = code.indexOf('*/', i + 2);
      const end = close === -1 ? n : close + 2;
      pushToken(out, 'comment', code.slice(i, end));
      i = end;
      continue;
    }

    // Strings: "...", '...', `...`
    if (
      c === 34 /* " */ ||
      (c === 39 /* ' */ && normalized !== 'aln' && normalized !== 'rs') ||
      (c === 96 /* ` */ && (normalized === 'ts' || normalized === 'go' || normalized === 'bash'))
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
      const strText = code.slice(i, j);
      // JSON object property key detection ("key":)
      if (normalized === 'json') {
        let k = j;
        while (k < n && (code.charCodeAt(k) === 32 || code.charCodeAt(k) === 9)) k += 1;
        pushToken(out, code.charCodeAt(k) === 58 ? 'property' : 'string', strText);
      } else {
        pushToken(out, 'string', strText);
      }
      i = j;
      continue;
    }

    // Numbers (decimal, hex 0x..., floats, underscores)
    if (isDigit(c)) {
      let j = i + 1;
      if (c === 48 && (code.charCodeAt(j) === 120 || code.charCodeAt(j) === 88)) {
        j += 1;
        while (j < n && (isHexDigit(code.charCodeAt(j)) || code.charCodeAt(j) === 95)) j += 1;
      } else {
        while (j < n && (isDigit(code.charCodeAt(j)) || code.charCodeAt(j) === 95)) j += 1;
        if (code.charCodeAt(j) === 46 && isDigit(code.charCodeAt(j + 1))) {
          j += 1;
          while (j < n && (isDigit(code.charCodeAt(j)) || code.charCodeAt(j) === 95)) j += 1;
        }
      }
      pushToken(out, 'number', code.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers, keywords, types, YAML keys, function calls
    if (isIdentStart(c, normalized)) {
      let j = i + 1;
      while (j < n && isIdentPart(code.charCodeAt(j), normalized)) j += 1;
      const word = code.slice(i, j);
      const lookup = normalized === 'sql' ? word.toLowerCase() : word;

      if (normalized === 'yaml' && code.charCodeAt(j) === 58 && (j + 1 >= n || code.charCodeAt(j + 1) <= 32)) {
        pushToken(out, 'property', word);
      } else if (kw.has(lookup)) {
        pushToken(out, 'keyword', word);
      } else if (TYPES_COMMON.has(word)) {
        pushToken(out, 'type', word);
      } else if (code.charCodeAt(j) === 40 /* ( */ && normalized !== 'aln') {
        pushToken(out, 'function', word);
      } else {
        pushToken(out, 'plain', word);
      }
      i = j;
      continue;
    }

    // Punctuation & operators
    if (c === 40 || c === 41 || c === 91 || c === 93 || c === 123 || c === 125 || c === 44 || c === 58 || c === 59 || c === 46) {
      pushToken(out, 'punctuation', code[i]!);
      i += 1;
      continue;
    }

    pushToken(out, 'operator', code[i]!);
    i += 1;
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
