import { DEFAULT_ALLOWED_CUSTOM_TAGS, type TableBlock } from './types.js';

export interface RemendOptions {
  /** Close unterminated `**bold` (default: true). */
  bold?: boolean;
  /** Close unterminated `*italic` (default: true). */
  italic?: boolean;
  /** Close unterminated `***boldItalic` (default: true). */
  boldItalic?: boolean;
  /** Close unterminated `` `code `` (default: true). */
  inlineCode?: boolean;
  /** Close unterminated `~~strike` (default: true). */
  strikethrough?: boolean;
  /** Close unterminated `$$math` blocks (default: true). */
  math?: boolean;
  /** Handle incomplete `[label](url` links (default: true). */
  links?: boolean;
  /** `'text-only'` shows just the label text (default); `'placeholder'` uses `#incomplete-link`. */
  linkMode?: 'text-only' | 'placeholder';
  /** Strip incomplete trailing `![alt](url` image syntax so broken image icons never flash (default: true). */
  images?: boolean;
  /** Strip trailing incomplete allowlisted `<tag...` openers until `>` arrives (default: true). */
  customTags?: boolean;
  /** Allowed custom tags for incomplete-tag masking (default: DEFAULT_ALLOWED_CUSTOM_TAGS). */
  allowedCustomTags?: readonly string[];
  /** Escape `- > 25` comparison operators in list items (default: true). */
  comparisonOperators?: boolean;
  /** Escape single `~` between digits/word chars like `20~25` (default: true). */
  singleTilde?: boolean;
}

export interface TableExportOptions {
  /**
   * Prefix spreadsheet formula-trigger characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'`
   * in CSV/TSV output to neutralize Excel/Sheets formula injection (default: true).
   */
  formulaSafe?: boolean;
}

/**
 * Strips a trailing incomplete custom tag opener (e.g. `<artifact id="a1` or `</think`) at EOF
 * when its name matches a prefix of `allowedTags`, preventing mid-stream raw-tag flicker.
 */
export function maskIncompleteCustomTag(
  text: string,
  allowedTags: readonly string[] = DEFAULT_ALLOWED_CUSTOM_TAGS,
): string {
  const lt = text.lastIndexOf('<');
  if (lt === -1) return text;
  // Already closed if '>' appears after the last '<'
  if (text.indexOf('>', lt + 1) !== -1) return text;
  const tail = text.slice(lt + 1);
  if (!tail) return text;
  const isClosing = tail.charCodeAt(0) === 47; /* / */
  const afterSlash = isClosing ? tail.slice(1) : tail;
  if (!afterSlash) return text.slice(0, lt);
  // Extract tag name prefix
  let end = 0;
  while (end < afterSlash.length) {
    const c = afterSlash.charCodeAt(end);
    const ok =
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      c === 45 ||
      c === 95;
    if (!ok) break;
    end += 1;
  }
  if (end === 0) return text;
  const name = afterSlash.slice(0, end).toLowerCase();
  const hasRest = end < afterSlash.length;
  // If attributes follow the name (whitespace after name), require an exact allowlist match;
  // if we are still typing the tag name itself, match any allowlisted tag prefix.
  if (hasRest) {
    const nextCh = afterSlash.charCodeAt(end);
    if (nextCh !== 32 && nextCh !== 9 && nextCh !== 10 && nextCh !== 13 && nextCh !== 47) return text;
    for (let i = 0; i < allowedTags.length; i += 1) {
      if (allowedTags[i]!.toLowerCase() === name) return text.slice(0, lt);
    }
    return text;
  }
  for (let i = 0; i < allowedTags.length; i += 1) {
    if (allowedTags[i]!.toLowerCase().startsWith(name)) return text.slice(0, lt);
  }
  return text;
}

/**
 * Returns true when `text` currently ends inside an unclosed fenced code block (``` or ~~~).
 */
function endsInOpenFence(text: string): boolean {
  let inFence = 0;
  let fenceLen = 0;
  let pos = 0;
  const n = text.length;
  while (pos < n) {
    let nl = text.indexOf('\n', pos);
    if (nl === -1) nl = n;
    let p = pos;
    let spaces = 0;
    while (p < nl && spaces < 3 && text.charCodeAt(p) === 32) {
      p += 1;
      spaces += 1;
    }
    if (p < nl) {
      const ch = text.charCodeAt(p);
      if (ch === 96 || ch === 126) {
        let run = 0;
        while (p + run < nl && text.charCodeAt(p + run) === ch) run += 1;
        if (run >= 3) {
          if (inFence === 0) {
            inFence = ch;
            fenceLen = run;
          } else if (ch === inFence && run >= fenceLen) {
            let rest = p + run;
            while (rest < nl && (text.charCodeAt(rest) === 32 || text.charCodeAt(rest) === 9 || text.charCodeAt(rest) === 13)) {
              rest += 1;
            }
            if (rest === nl) {
              inFence = 0;
              fenceLen = 0;
            }
          }
        }
      }
    }
    pos = nl + 1;
  }
  return inFence !== 0;
}

/**
 * Linear-time streaming Markdown incomplete-syntax repair (zero external dependencies).
 * Safely completes unterminated inline/block formatting during LLM token streaming so partial
 * tokens render smoothly without flickering raw `**`, `` ` ``, `[label](url`, `$$`, or `<tag`.
 */
export function remendStreamingMarkdown(text: string, options: RemendOptions = {}): string {
  if (!text) return text;
  let out = text;

  if (options.customTags !== false) {
    out = maskIncompleteCustomTag(out, options.allowedCustomTags);
  }

  // Never alter syntax inside an open fenced code block
  if (endsInOpenFence(out)) return out;

  if (options.comparisonOperators !== false) {
    out = out.replace(/^([ \t]*[-*+][ \t]+)>(?=[ \t]+\d)/gm, '$1\\>');
  }

  if (options.singleTilde !== false) {
    out = out.replace(/(\w)~(\w)/g, '$1\\~$2');
  }

  // Unterminated display math block `$$`
  if (options.math !== false) {
    let ddCount = 0;
    let idx = out.indexOf('$$');
    while (idx !== -1) {
      if (idx === 0 || out.charCodeAt(idx - 1) !== 92) ddCount += 1;
      idx = out.indexOf('$$', idx + 2);
    }
    if (ddCount % 2 === 1) {
      return out.endsWith('\n') ? `${out}$$` : `${out}\n$$`;
    }
  }

  // Focus inline repair on the active trailing line/paragraph so earlier blocks are never touched
  const lastBreak = out.lastIndexOf('\n\n');
  const head = lastBreak === -1 ? '' : out.slice(0, lastBreak + 2);
  let tail = lastBreak === -1 ? out : out.slice(lastBreak + 2);

  // Count single inline backticks (ignoring triple fences already handled above)
  let backticks = 0;
  for (let i = 0; i < tail.length; i += 1) {
    if (tail.charCodeAt(i) === 92) {
      i += 1;
      continue;
    }
    if (tail.charCodeAt(i) === 96) backticks += 1;
  }
  if (backticks % 2 === 1) {
    if (options.inlineCode !== false) {
      return `${head}${tail}\``;
    }
    return `${head}${tail}`;
  }

  // Incomplete trailing image `![alt](url` or `![alt`
  if (options.images !== false) {
    const imgStart = tail.lastIndexOf('![');
    if (imgStart !== -1) {
      const afterImg = tail.slice(imgStart);
      if (!/^!\[[^\]]*\]\([^)]*\)/.test(afterImg)) {
        tail = tail.slice(0, imgStart);
        return `${head}${tail}`;
      }
    }
  }

  // Incomplete trailing link `[label](url`
  if (options.links !== false) {
    const openBr = tail.lastIndexOf('[');
    if (openBr !== -1 && (openBr === 0 || tail.charCodeAt(openBr - 1) !== 33)) {
      const closeBr = tail.indexOf(']', openBr + 1);
      if (closeBr !== -1 && closeBr + 1 < tail.length && tail.charCodeAt(closeBr + 1) === 40) {
        const closeParen = tail.indexOf(')', closeBr + 2);
        if (closeParen === -1) {
          const label = tail.slice(openBr + 1, closeBr);
          if (options.linkMode === 'placeholder') {
            tail = `${tail.slice(0, openBr)}[${label}](#incomplete-link)`;
          } else {
            tail = `${tail.slice(0, openBr)}${label}`;
          }
          return `${head}${tail}`;
        }
      }
    }
  }

  // Scan emphasis & strikethrough markers outside inline code spans on `tail`
  let inCode = false;
  let strongStar = 0;
  let boldItalicStar = 0;
  let singleStar = 0;
  let strike = 0;

  for (let i = 0; i < tail.length; i += 1) {
    const c = tail.charCodeAt(i);
    if (c === 92) {
      i += 1;
      continue;
    }
    if (c === 96) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (c === 42) {
      let run = 1;
      while (i + run < tail.length && tail.charCodeAt(i + run) === 42) run += 1;
      if (run >= 3) boldItalicStar += 1;
      else if (run === 2) strongStar += 1;
      else {
        // Ignore list bullet `* ` at line start
        const isBullet = (i === 0 || tail.charCodeAt(i - 1) === 10) && i + 1 < tail.length && tail.charCodeAt(i + 1) === 32;
        if (!isBullet) singleStar += 1;
      }
      i += run - 1;
    } else if (c === 126 && i + 1 < tail.length && tail.charCodeAt(i + 1) === 126) {
      strike += 1;
      i += 1;
    }
  }

  let suffix = '';
  if (options.boldItalic !== false && boldItalicStar % 2 === 1 && !tail.endsWith('***')) suffix += '***';
  if (options.bold !== false && strongStar % 2 === 1 && !tail.endsWith('**')) suffix += '**';
  if (options.italic !== false && singleStar % 2 === 1 && !tail.endsWith('*')) suffix += '*';
  if (options.strikethrough !== false && strike % 2 === 1 && !tail.endsWith('~~')) suffix += '~~';

  return `${head}${tail}${suffix}`;
}

function isRtlCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0590 && cp <= 0x05ff) || // Hebrew
    (cp >= 0x0600 && cp <= 0x08ff) || // Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic
    (cp >= 0xfb1d && cp <= 0xfdff) || // Hebrew / Arabic Presentation Forms-A
    (cp >= 0xfe70 && cp <= 0xfefc) // Arabic Presentation Forms-B
  );
}

function isLtrCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0041 && cp <= 0x005a) || // A-Z
    (cp >= 0x0061 && cp <= 0x007a) || // a-z
    (cp >= 0x00c0 && cp <= 0x02af) || // Latin Extended
    (cp >= 0x0370 && cp <= 0x052f) || // Greek + Cyrillic
    (cp >= 0x3040 && cp <= 0x30ff) || // Hiragana + Katakana
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0xac00 && cp <= 0xd7af) // Hangul
  );
}

/**
 * Per-block content-majority BiDi text direction detector (`'ltr' | 'rtl'`).
 * Excludes fenced code blocks and inline code spans from evidence; uses first-strong as tie-breaker.
 */
export function detectTextDirection(text: string): 'ltr' | 'rtl' {
  if (!text) return 'ltr';
  let ltr = 0;
  let rtl = 0;
  let first: 'ltr' | 'rtl' | null = null;
  let inCode = false;
  let inFence = 0;
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text.charCodeAt(i);
    if ((i === 0 || text.charCodeAt(i - 1) === 10) && (ch === 96 || ch === 126)) {
      let run = 1;
      while (i + run < n && text.charCodeAt(i + run) === ch) run += 1;
      if (run >= 3) {
        inFence = inFence === 0 ? ch : inFence === ch ? 0 : inFence;
        const nl = text.indexOf('\n', i + run);
        i = nl === -1 ? n : nl + 1;
        continue;
      }
    }
    if (inFence !== 0) {
      i += 1;
      continue;
    }
    if (ch === 96) {
      inCode = !inCode;
      i += 1;
      continue;
    }
    if (inCode) {
      i += 1;
      continue;
    }
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    if (isRtlCodePoint(cp)) {
      rtl += 1;
      first ??= 'rtl';
    } else if (isLtrCodePoint(cp)) {
      ltr += 1;
      first ??= 'ltr';
    }
    i += step;
  }

  if (rtl > ltr) return 'rtl';
  if (ltr > rtl) return 'ltr';
  return first ?? 'ltr';
}

function neutralizeFormula(cell: string): string {
  if (!cell) return cell;
  const c0 = cell.charCodeAt(0);
  if (c0 === 61 /* = */ || c0 === 43 /* + */ || c0 === 45 /* - */ || c0 === 64 /* @ */ || c0 === 9 || c0 === 13) {
    return `'${cell}`;
  }
  return cell;
}

/** Escapes pipes and line breaks for safe GFM Markdown table cells. */
export function escapeMarkdownTableCell(cell: string): string {
  return cell.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function csvCell(raw: string, formulaSafe: boolean): string {
  const val = formulaSafe ? neutralizeFormula(raw) : raw;
  if (val.includes('"') || val.includes(',') || val.includes('\n') || val.includes('\r')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function tsvCell(raw: string, formulaSafe: boolean): string {
  const val = formulaSafe ? neutralizeFormula(raw) : raw;
  return val.replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
}

/** Exports a parsed `TableBlock` to RFC-4180 CSV (with spreadsheet formula-injection protection enabled by default). */
export function tableToCSV(table: Pick<TableBlock, 'headers' | 'rows'>, options: TableExportOptions = {}): string {
  const formulaSafe = options.formulaSafe !== false;
  const lines: string[] = [table.headers.map((h) => csvCell(h, formulaSafe)).join(',')];
  for (let i = 0; i < table.rows.length; i += 1) {
    lines.push(table.rows[i]!.map((c) => csvCell(c, formulaSafe)).join(','));
  }
  return lines.join('\n');
}

/** Exports a parsed `TableBlock` to TSV (with spreadsheet formula-injection protection enabled by default). */
export function tableToTSV(table: Pick<TableBlock, 'headers' | 'rows'>, options: TableExportOptions = {}): string {
  const formulaSafe = options.formulaSafe !== false;
  const lines: string[] = [table.headers.map((h) => tsvCell(h, formulaSafe)).join('\t')];
  for (let i = 0; i < table.rows.length; i += 1) {
    lines.push(table.rows[i]!.map((c) => tsvCell(c, formulaSafe)).join('\t'));
  }
  return lines.join('\n');
}

/** Exports a parsed `TableBlock` back to canonical GFM Markdown table syntax. */
export function tableToMarkdown(table: Pick<TableBlock, 'headers' | 'alignments' | 'rows'>): string {
  const cols = table.headers.length;
  const headerLine = `| ${table.headers.map(escapeMarkdownTableCell).join(' | ')} |`;
  const sepCells: string[] = [];
  for (let i = 0; i < cols; i += 1) {
    const a = table.alignments[i];
    sepCells.push(a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---');
  }
  const lines: string[] = [headerLine, `| ${sepCells.join(' | ')} |`];
  for (let r = 0; r < table.rows.length; r += 1) {
    const row = table.rows[r]!;
    const cells: string[] = [];
    for (let c = 0; c < cols; c += 1) cells.push(escapeMarkdownTableCell(row[c] ?? ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}
