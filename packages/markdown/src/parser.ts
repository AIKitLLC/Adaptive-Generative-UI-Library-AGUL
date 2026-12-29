import { sanitizeUrl } from './inline.js';
import { JsByteScanner } from './scanner-js.js';
import { tryCreateWasmScanner } from './scanner-wasm.js';
import {
  DEFAULT_ALLOWED_CUSTOM_TAGS,
  LineKind,
  MAX_NESTING_DEPTH,
  type BlockOp,
  type BlockquoteBlock,
  type ByteScanner,
  type CodeBlock,
  type CustomTagBlock,
  type ListBlock,
  type ListItem,
  type MarkdownBlock,
  type ParagraphBlock,
  type ParserBackend,
  type ParserOptions,
  type ScannedLine,
  type TableAlign,
  type TableBlock,
} from './types.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

const FORBIDDEN_ATTR_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'style',
  'srcdoc',
  'formaction',
  'xlink:href',
]);
const URL_ATTR_KEYS = new Set(['href', 'src', 'url', 'action']);
const MAX_CUSTOM_ATTRS = 16;
const MAX_ATTR_VALUE_LEN = 512;

function parseTableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  const raw = s.split('|');
  for (let i = 0; i < raw.length; i += 1) raw[i] = raw[i]!.trim();
  return raw;
}

function parseTableSeparator(line: string): TableAlign[] | null {
  const cells = parseTableCells(line);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i]!;
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    const left = cell.charCodeAt(0) === 58;
    const right = cell.charCodeAt(cell.length - 1) === 58;
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : null);
  }
  return aligns;
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = re.exec(raw)) !== null && count < MAX_CUSTOM_ATTRS) {
    const key = m[1]!.toLowerCase();
    if (FORBIDDEN_ATTR_KEYS.has(key)) continue;
    if (key.length > 2 && key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110) continue; // block on* handlers
    let val = m[2] ?? m[3] ?? m[4] ?? '';
    if (val.length > MAX_ATTR_VALUE_LEN) val = val.slice(0, MAX_ATTR_VALUE_LEN);
    if (URL_ATTR_KEYS.has(key)) {
      const safe = sanitizeUrl(val);
      if (safe === null) continue;
      val = safe;
    }
    attrs[key] = val;
    count += 1;
  }
  return attrs;
}

function parseCustomTagOpen(
  line: string,
  allowed: ReadonlySet<string>,
): {
  tag: string;
  attrs: Record<string, string>;
  inlineBody: string;
  selfClosed: boolean;
} | null {
  const trimmed = line.trim();
  const openMatch = /^<([a-zA-Z][\w-]*)(\s[^>]*?)?(\/?)>/.exec(trimmed);
  if (!openMatch) return null;
  const tag = openMatch[1]!.toLowerCase();
  if (!allowed.has(tag)) return null;
  const attrs = openMatch[2] ? parseAttrs(openMatch[2]) : {};
  if (openMatch[3] === '/') {
    return { tag, attrs, inlineBody: '', selfClosed: true };
  }
  const rest = trimmed.slice(openMatch[0].length);
  const closeToken = `</${tag}>`;
  const closeIdx = rest.toLowerCase().indexOf(closeToken);
  if (closeIdx !== -1) {
    return { tag, attrs, inlineBody: rest.slice(0, closeIdx), selfClosed: true };
  }
  return { tag, attrs, inlineBody: rest, selfClosed: false };
}

function stripHeadingPrefix(line: string): string {
  const trimmed = line.trimStart();
  let i = 0;
  while (i < trimmed.length && trimmed.charCodeAt(i) === 35) i += 1;
  while (i < trimmed.length && (trimmed.charCodeAt(i) === 32 || trimmed.charCodeAt(i) === 9)) i += 1;
  return trimmed.slice(i);
}

function stripListPrefix(line: string): string {
  const trimmed = line.trimStart();
  let i = 0;
  const n = trimmed.length;
  while (i < n) {
    const c = trimmed.charCodeAt(i);
    if (c === 32 || c === 9) break;
    i += 1;
  }
  while (i < n && (trimmed.charCodeAt(i) === 32 || trimmed.charCodeAt(i) === 9)) i += 1;
  return trimmed.slice(i);
}

function stripBqPrefix(line: string): string {
  let i = 0;
  let stripped = 0;
  while (i < line.length && stripped < MAX_NESTING_DEPTH) {
    while (i < line.length && (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9)) i += 1;
    if (i < line.length && line.charCodeAt(i) === 62) {
      i += 1;
      stripped += 1;
      if (i < line.length && line.charCodeAt(i) === 32) i += 1;
    } else {
      break;
    }
  }
  return line.slice(i);
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Incremental O(delta) streaming markdown parser emitting immutable block-level ops:
 *  - `append`
 *  - `replace-last-block`
 *  - `close-block`
 *
 * Completed blocks are never re-parsed or mutated. Within a single `push()` batch, updates to the
 * currently-open tail block coalesce into one copy & op (eliminating O(R^2)/O(L^2) copies on large
 * tables and lists while keeping every snapshot returned between `push()` calls strictly immutable).
 * Uses the zero-import Alien WASM scanner when WebAssembly is available, falling back
 * transparently to the bit-for-bit identical JS scanner on Hermes or restricted runtimes.
 */
export class IncrementalMarkdownParser {
  readonly backend: ParserBackend;
  private readonly scanner: ByteScanner;
  private readonly allowedTags: ReadonlySet<string>;
  private readonly blocks: MarkdownBlock[] = [];
  private readonly scanScratch: ScannedLine[] = [];

  private nextId = 0;
  private pendingLine = '';
  /** True when the last block in `blocks` is a provisional preview of `pendingLine`. */
  private hasProvisionalTail = false;
  /** Table header line waiting for a GFM separator row on the next line. */
  private pendingTableHeader: { blockIndex: number; cells: string[]; raw: string } | null = null;
  /** Active open custom tag name if inside a multi-line allowlisted custom tag. */
  private openCustomTag: string | null = null;
  /** Index of a block freshly allocated during the current `push()`/`end()` batch (safe to extend in place). */
  private batchMutableIdx = -1;

  constructor(options: ParserOptions = {}) {
    const mode = options.backend ?? 'auto';
    if (mode === 'js') {
      this.scanner = new JsByteScanner();
    } else {
      const wasm = tryCreateWasmScanner();
      if (wasm) {
        this.scanner = wasm;
      } else if (mode === 'wasm') {
        throw new Error('@aikitstudio/agul-markdown: WebAssembly requested but unavailable in this runtime');
      } else {
        this.scanner = new JsByteScanner();
      }
    }
    this.backend = this.scanner.backend;
    this.allowedTags = new Set(
      (options.allowedCustomTags ?? DEFAULT_ALLOWED_CUSTOM_TAGS).map((t) => t.toLowerCase()),
    );
  }

  getBlocks(): readonly MarkdownBlock[] {
    return this.blocks;
  }

  reset(): void {
    this.scanner.reset();
    this.blocks.length = 0;
    this.scanScratch.length = 0;
    this.nextId = 0;
    this.pendingLine = '';
    this.hasProvisionalTail = false;
    this.pendingTableHeader = null;
    this.openCustomTag = null;
    this.batchMutableIdx = -1;
  }

  private emitAppend(block: MarkdownBlock, ops: BlockOp[], allowBatchMutate = false): void {
    const idx = this.blocks.length;
    this.blocks.push(block);
    this.batchMutableIdx = allowBatchMutate ? idx : -1;
    ops.push({ type: 'append', block });
  }

  private emitReplaceLast(block: MarkdownBlock, ops: BlockOp[], allowBatchMutate = false): void {
    if (this.blocks.length === 0) {
      this.emitAppend(block, ops, allowBatchMutate);
      return;
    }
    const idx = this.blocks.length - 1;
    this.blocks[idx] = block;
    this.batchMutableIdx = allowBatchMutate ? idx : -1;
    const prevOp = ops.length > 0 ? ops[ops.length - 1] : undefined;
    if (prevOp && prevOp.type !== 'close-block' && prevOp.block.id === block.id) {
      ops[ops.length - 1] = { type: prevOp.type, block };
    } else {
      ops.push({ type: 'replace-last-block', block });
    }
  }

  private closeOpenBlock(ops: BlockOp[]): void {
    const idx = this.blocks.length - 1;
    if (idx < 0) return;
    const last = this.blocks[idx]!;
    if (last.closed) return;
    if (this.batchMutableIdx === idx) {
      (last as Mutable<MarkdownBlock>).closed = true;
      this.batchMutableIdx = -1;
      ops.push({ type: 'close-block', id: last.id });
    } else {
      const closed = { ...last, closed: true } as MarkdownBlock;
      this.blocks[idx] = closed;
      this.batchMutableIdx = -1;
      ops.push({ type: 'close-block', id: closed.id });
    }
    this.pendingTableHeader = null;
    this.openCustomTag = null;
  }

  private commitLine(kind: LineKind, meta: number, line: string, softWrap: boolean, ops: BlockOp[]): void {
    const lastIdx = this.blocks.length - 1;

    // If inside an allowlisted multi-line custom tag, look for its closing tag
    if (this.openCustomTag !== null) {
      const closeTok = `</${this.openCustomTag}>`;
      const idx = line.toLowerCase().indexOf(closeTok);
      const last = lastIdx >= 0 ? (this.blocks[lastIdx] as CustomTagBlock) : undefined;
      if (last && last.kind === 'custom-tag' && !last.closed) {
        if (idx !== -1) {
          const piece = line.slice(0, idx);
          const nextText = last.text ? (piece ? `${last.text}\n${piece}` : last.text) : piece;
          if (this.batchMutableIdx === lastIdx) {
            (last as Mutable<CustomTagBlock>).text = nextText;
            (last as Mutable<CustomTagBlock>).closed = true;
            this.batchMutableIdx = -1;
            ops.push({ type: 'close-block', id: last.id });
          } else {
            const updated: CustomTagBlock = { ...last, text: nextText, closed: true };
            this.emitReplaceLast(updated, ops);
            ops.push({ type: 'close-block', id: updated.id });
          }
          this.openCustomTag = null;
          return;
        }
        const nextText = last.text ? `${last.text}\n${line}` : line;
        if (this.batchMutableIdx === lastIdx) {
          (last as Mutable<CustomTagBlock>).text = nextText;
        } else {
          this.emitReplaceLast({ ...last, text: nextText }, ops, true);
        }
        return;
      }
      this.openCustomTag = null;
    }

    // Check if previous line was a candidate table header and this line is the GFM separator
    if (this.pendingTableHeader !== null) {
      const sep = kind === LineKind.TableRow ? parseTableSeparator(line) : null;
      if (sep !== null) {
        const hdr = this.pendingTableHeader;
        this.pendingTableHeader = null;
        const last = this.blocks[hdr.blockIndex]!;
        const table: TableBlock = {
          id: last.id,
          kind: 'table',
          headers: hdr.cells,
          alignments: sep,
          rows: [],
          closed: false,
        };
        this.emitReplaceLast(table, ops, true);
        return;
      }
      this.pendingTableHeader = null;
    }

    if (kind === LineKind.Blank) {
      this.closeOpenBlock(ops);
      return;
    }

    if (kind === LineKind.FenceOpen) {
      this.closeOpenBlock(ops);
      const fenceLen = meta & 255;
      const isTilde = (meta & 256) !== 0;
      const fenceChar: '`' | '~' = isTilde ? '~' : '`';
      const trimmed = line.trimStart();
      let i = 0;
      while (i < trimmed.length && trimmed[i] === fenceChar) i += 1;
      const rest = trimmed.slice(i).trim();
      const sp = rest.search(/\s/);
      const lang = sp === -1 ? rest : rest.slice(0, sp);
      const block: CodeBlock = {
        id: this.nextId++,
        kind: 'code',
        lang,
        fenceChar,
        fenceLen,
        text: '',
        closed: false,
      };
      this.emitAppend(block, ops, true);
      return;
    }

    if (kind === LineKind.FenceBody) {
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'code' && !last.closed) {
        const nextText = last.text.length === 0 ? line : `${last.text}\n${line}`;
        if (this.batchMutableIdx === lastIdx) {
          (last as Mutable<CodeBlock>).text = nextText;
        } else {
          this.emitReplaceLast({ ...last, text: nextText }, ops, true);
        }
        return;
      }
    }

    if (kind === LineKind.FenceClose) {
      this.closeOpenBlock(ops);
      return;
    }

    if (kind === LineKind.Heading) {
      this.closeOpenBlock(ops);
      const level = Math.min(6, Math.max(1, meta & 255)) as 1 | 2 | 3 | 4 | 5 | 6;
      const block: MarkdownBlock = {
        id: this.nextId++,
        kind: 'heading',
        level,
        text: stripHeadingPrefix(line),
        closed: true,
      };
      this.emitAppend(block, ops);
      ops.push({ type: 'close-block', id: block.id });
      return;
    }

    if (kind === LineKind.ThematicBreak) {
      this.closeOpenBlock(ops);
      const block: MarkdownBlock = {
        id: this.nextId++,
        kind: 'thematic-break',
        closed: true,
      };
      this.emitAppend(block, ops);
      ops.push({ type: 'close-block', id: block.id });
      return;
    }

    if (kind === LineKind.ListItem) {
      const ordered = (meta & 255) === 1;
      const depth = Math.min(MAX_NESTING_DEPTH, (meta >> 8) & 255);
      const item: ListItem = { depth, text: stripListPrefix(line) };
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'list' && !last.closed && last.ordered === ordered) {
        if (this.batchMutableIdx === lastIdx) {
          (last.items as ListItem[]).push(item);
        } else {
          const items = last.items.slice();
          items.push(item);
          this.emitReplaceLast({ ...last, items } as ListBlock, ops, true);
        }
        return;
      }
      this.closeOpenBlock(ops);
      this.emitAppend({ id: this.nextId++, kind: 'list', ordered, items: [item], closed: false }, ops, true);
      return;
    }

    if (kind === LineKind.Blockquote) {
      const depth = Math.min(MAX_NESTING_DEPTH, Math.max(1, meta & 255));
      const body = stripBqPrefix(line);
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'blockquote' && !last.closed) {
        const nextText = last.text ? `${last.text}\n${body}` : body;
        const nextDepth = last.depth > depth ? last.depth : depth;
        if (this.batchMutableIdx === lastIdx) {
          (last as Mutable<BlockquoteBlock>).depth = nextDepth;
          (last as Mutable<BlockquoteBlock>).text = nextText;
        } else {
          this.emitReplaceLast({ ...last, depth: nextDepth, text: nextText }, ops, true);
        }
        return;
      }
      this.closeOpenBlock(ops);
      this.emitAppend({ id: this.nextId++, kind: 'blockquote', depth, text: body, closed: false }, ops, true);
      return;
    }

    if (kind === LineKind.TableRow) {
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'table' && !last.closed) {
        const cells = parseTableCells(line);
        if (this.batchMutableIdx === lastIdx) {
          (last.rows as (readonly string[])[]).push(cells);
        } else {
          const rows = last.rows.slice();
          rows.push(cells);
          this.emitReplaceLast({ ...last, rows } as TableBlock, ops, true);
        }
        return;
      }
      this.closeOpenBlock(ops);
      const para: ParagraphBlock = { id: this.nextId++, kind: 'paragraph', text: line, closed: false };
      this.emitAppend(para, ops, true);
      this.pendingTableHeader = { blockIndex: this.blocks.length - 1, cells: parseTableCells(line), raw: line };
      return;
    }

    if (kind === LineKind.TagLine) {
      const parsed = parseCustomTagOpen(line, this.allowedTags);
      if (parsed) {
        this.closeOpenBlock(ops);
        const block: CustomTagBlock = {
          id: this.nextId++,
          kind: 'custom-tag',
          tag: parsed.tag,
          attrs: parsed.attrs,
          text: parsed.inlineBody,
          closed: parsed.selfClosed,
        };
        this.emitAppend(block, ops, !parsed.selfClosed);
        if (parsed.selfClosed) {
          ops.push({ type: 'close-block', id: block.id });
        } else {
          this.openCustomTag = parsed.tag;
        }
        return;
      }
      // Disallowed raw HTML tag -> falls through to safe escaped paragraph text
    }

    // Default: Paragraph (with soft-wrap boundary enforcement for 5 MB single lines)
    if (softWrap) {
      this.closeOpenBlock(ops);
      const chunkBlock: ParagraphBlock = { id: this.nextId++, kind: 'paragraph', text: line, closed: true };
      this.emitAppend(chunkBlock, ops);
      ops.push({ type: 'close-block', id: chunkBlock.id });
      return;
    }

    const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
    if (last && last.kind === 'paragraph' && !last.closed) {
      const nextText = last.text ? `${last.text}\n${line}` : line;
      if (this.batchMutableIdx === lastIdx) {
        (last as Mutable<ParagraphBlock>).text = nextText;
      } else {
        this.emitReplaceLast({ ...last, text: nextText }, ops, true);
      }
      return;
    }
    this.closeOpenBlock(ops);
    this.emitAppend({ id: this.nextId++, kind: 'paragraph', text: line, closed: false }, ops, true);
  }

  private scanLines(text: string): { count: number; ascii: boolean; bytes: Uint8Array } {
    if (this.scanner.scanString) return this.scanner.scanString(text, this.scanScratch);
    const bytes = encoder.encode(text);
    const count = this.scanner.scan(bytes, this.scanScratch);
    return { count, ascii: bytes.length === text.length, bytes };
  }

  /**
   * Processes a new delta string (typically a frame-batched chunk of tokens) in O(delta) time
   * and returns the exact sequence of block-level ops produced.
   */
  push(delta: string): BlockOp[] {
    if (!delta) return [];
    const ops: BlockOp[] = [];
    this.batchMutableIdx = -1;

    // Remove provisional tail preview before re-evaluating the carried incomplete line
    if (this.hasProvisionalTail) {
      this.blocks.pop();
      this.hasProvisionalTail = false;
    }

    const combined = this.pendingLine ? this.pendingLine + delta : delta;
    this.pendingLine = '';
    const { count, ascii, bytes } = this.scanLines(combined);

    for (let i = 0; i < count; i += 1) {
      const rec = this.scanScratch[i]!;
      const lineText = ascii
        ? combined.slice(rec.start, rec.end)
        : decoder.decode(bytes.subarray(rec.start, rec.end));
      if (rec.flags === 0) {
        this.pendingLine = lineText;
        if (lineText.length > 0) {
          const preview: ParagraphBlock = { id: this.nextId, kind: 'paragraph', text: lineText, closed: false };
          this.blocks.push(preview);
          this.hasProvisionalTail = true;
          ops.push({ type: 'replace-last-block', block: preview });
        }
      } else {
        this.commitLine(rec.kind, rec.meta, lineText, rec.flags === 2, ops);
      }
    }

    this.batchMutableIdx = -1;
    return ops;
  }

  /** Finalizes any trailing incomplete line and closes all open blocks cleanly (including unclosed fences). */
  end(): BlockOp[] {
    const ops: BlockOp[] = [];
    this.batchMutableIdx = -1;
    if (this.hasProvisionalTail) {
      this.blocks.pop();
      this.hasProvisionalTail = false;
    }
    if (this.pendingLine.length > 0) {
      const tail = this.pendingLine + '\n';
      this.pendingLine = '';
      const { count, ascii, bytes } = this.scanLines(tail);
      for (let i = 0; i < count; i += 1) {
        const rec = this.scanScratch[i]!;
        if (rec.flags !== 0) {
          const lineText = ascii
            ? tail.slice(rec.start, rec.end)
            : decoder.decode(bytes.subarray(rec.start, rec.end));
          this.commitLine(rec.kind, rec.meta, lineText, rec.flags === 2, ops);
        }
      }
    }
    this.closeOpenBlock(ops);
    this.batchMutableIdx = -1;
    return ops;
  }
}

/**
 * Parses a full markdown document in one pass (reference oracle for incremental equivalence).
 */
export function parseFull(document: string, options?: ParserOptions): readonly MarkdownBlock[] {
  const parser = new IncrementalMarkdownParser(options);
  parser.push(document);
  parser.end();
  return parser.getBlocks();
}

/**
 * Parses a markdown document fed as arbitrary chunks and returns the resulting immutable blocks.
 */
export function parseIncremental(chunks: Iterable<string>, options?: ParserOptions): readonly MarkdownBlock[] {
  const parser = new IncrementalMarkdownParser(options);
  for (const chunk of chunks) {
    parser.push(chunk);
  }
  parser.end();
  return parser.getBlocks();
}

/**
 * Batches incoming token deltas across animation frames so the JS <-> WASM boundary
 * is crossed at most once per frame (~60/120 Hz), never once per token.
 */
export class FrameBatcher {
  private readonly parser: IncrementalMarkdownParser;
  private readonly onOps: (ops: BlockOp[], blocks: readonly MarkdownBlock[]) => void;
  private buffer = '';
  private rafId: number | null = null;
  private closed = false;

  constructor(
    parser: IncrementalMarkdownParser,
    onOps: (ops: BlockOp[], blocks: readonly MarkdownBlock[]) => void,
  ) {
    this.parser = parser;
    this.onOps = onOps;
  }

  enqueue(delta: string): void {
    if (!delta || this.closed) return;
    this.buffer += delta;
    if (this.rafId === null) {
      if (typeof requestAnimationFrame === 'function') {
        this.rafId = requestAnimationFrame(() => {
          this.rafId = null;
          this.flush();
        });
      } else {
        this.rafId = setTimeout(() => {
          this.rafId = null;
          this.flush();
        }, 16) as unknown as number;
      }
    }
  }

  flush(): BlockOp[] {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId);
      else clearTimeout(this.rafId);
      this.rafId = null;
    }
    if (!this.buffer) return [];
    const batch = this.buffer;
    this.buffer = '';
    const ops = this.parser.push(batch);
    if (ops.length > 0) this.onOps(ops, this.parser.getBlocks());
    return ops;
  }

  end(): BlockOp[] {
    this.closed = true;
    const ops1 = this.flush();
    const ops2 = this.parser.end();
    if (ops2.length > 0) this.onOps(ops2, this.parser.getBlocks());
    return ops1.length === 0 ? ops2 : ops2.length === 0 ? ops1 : [...ops1, ...ops2];
  }

  dispose(): void {
    this.closed = true;
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId);
      else clearTimeout(this.rafId);
      this.rafId = null;
    }
    this.buffer = '';
  }
}
