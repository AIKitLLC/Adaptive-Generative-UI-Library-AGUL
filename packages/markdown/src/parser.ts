import { dequeueSharedFrame, enqueueSharedFrame } from '@aikitstudio/agul-frame-loop';
import { maskIncompleteCustomTag } from './helpers.js';
import { sanitizeUrl } from './inline.js';
import { JsByteScanner } from './scanner-js.js';
import { tryCreateWasmScanner } from './scanner-wasm.js';
import {
  DEFAULT_ALLOWED_CUSTOM_TAGS,
  DEFAULT_MAX_FOOTNOTE_DEFS,
  LineKind,
  MAX_LINE_BYTES,
  MAX_NESTING_DEPTH,
  type BlockOp,
  type BlockquoteBlock,
  type ByteScanner,
  type CodeBlock,
  type CustomTagBlock,
  type FootnoteDefBlock,
  type LexerStats,
  type ListBlock,
  type ListItem,
  type MarkdownBlock,
  type MathBlock,
  type ParagraphBlock,
  type ParserBackend,
  type ParserOptions,
  type ScannedLine,
  type TableAlign,
  type TableBlock,
} from './types.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

/**
 * Max UTF-16 code units sliced per bounded window:
 * `pendingLine` is strictly < MAX_LINE_BYTES (16,384 bytes) + 16,384 UTF-16 chars (<= 49,152 UTF-8 bytes)
 * = <= 65,535 UTF-8 bytes < 65,536 B fixed WASM input window (NEVER triggers WASM memory.grow).
 */
const WINDOW_SLICE_CHARS = MAX_LINE_BYTES;
const SINGLE_SHOT_MAX_CHARS = 21_845; // floor(65536 / 3)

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
  let start = 0;
  let end = line.length;
  while (start < end && line.charCodeAt(start) <= 32) start += 1;
  while (end > start && line.charCodeAt(end - 1) <= 32) end -= 1;
  if (start < end && line.charCodeAt(start) === 124) start += 1;
  if (end > start && line.charCodeAt(end - 1) === 124) end -= 1;
  const cells: string[] = [];
  let pos = start;
  while (pos <= end) {
    let pipe = line.indexOf('|', pos);
    if (pipe === -1 || pipe > end) pipe = end;
    let cs = pos;
    let ce = pipe;
    while (cs < ce && line.charCodeAt(cs) <= 32) cs += 1;
    while (ce > cs && line.charCodeAt(ce - 1) <= 32) ce -= 1;
    cells.push(cs >= ce ? '' : line.slice(cs, ce));
    if (pipe === end) break;
    pos = pipe + 1;
  }
  return cells;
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

function extractFenceLang(afterFence: string): string {
  const n = afterFence.length;
  let end = 0;
  while (end < n) {
    const c = afterFence.charCodeAt(end);
    if (c === 32 || c === 9 || c === 13 || c === 10) break;
    end += 1;
  }
  return end === n ? afterFence : afterFence.slice(0, end);
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Amortized O(N) V8 ConsString flattening at power-of-2 boundaries (>= 64 KiB)
 * prevents large streaming code blocks & paragraphs from retaining deep ConsString trees.
 */
function appendLineFlat(prev: string, line: string): string {
  const next = `${prev}\n${line}`;
  if (next.length >= 65_536 && Math.clz32(prev.length) !== Math.clz32(next.length)) {
    next.indexOf('\uFFFF');
  }
  return next;
}

/**
 * Incremental O(delta) streaming markdown parser emitting immutable block-level ops:
 *  - `append`
 *  - `replace-last-block`
 *  - `close-block`
 *
 * Completed blocks are never re-parsed or mutated. Uses a zero-import SWAR Alien WASM scanner
 * with a strict O(1) bounded 192 KiB linear memory cap (zero `memory.grow` even on 5 MB+ inputs)
 * and direct `Int32Array` zero-copy reads, falling back transparently to the bit-for-bit
 * identical JS scanner on Hermes or restricted runtimes.
 */
const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]{1,64})\]:[ \t]*(.*)$/;

function parseTaskListItem(depth: number, text: string): ListItem {
  if (
    text.length >= 3 &&
    text.charCodeAt(0) === 91 /* [ */ &&
    text.charCodeAt(2) === 93 /* ] */ &&
    (text.length === 3 || text.charCodeAt(3) === 32 || text.charCodeAt(3) === 9)
  ) {
    const mark = text.charCodeAt(1);
    if (mark === 32 || mark === 120 || mark === 88) {
      return { depth, text: text.length > 3 ? text.slice(4) : '', checked: mark !== 32 };
    }
  }
  return { depth, text };
}

export class IncrementalMarkdownParser {
  readonly backend: ParserBackend;
  private readonly scanner: ByteScanner;
  private readonly allowedTags: ReadonlySet<string>;
  private readonly allowedTagsList: readonly string[];
  private readonly maskIncompleteCustomTags: boolean;
  private readonly maxFootnoteDefs: number;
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
  /** True when inside a multi-line display math `$$ ... $$` block. */
  private openMath = false;
  /** Bounded counter of footnote definitions emitted in this document. */
  private footnoteCount = 0;
  /** Index of a block freshly allocated during the current `push()`/`end()` batch (safe to extend in place). */
  private batchMutableIdx = -1;
  /** Active `ops` buffer and preview flag for zero-closure `consumeRecords` callback. */
  private activeOps: BlockOp[] = [];
  private activePreview = false;

  /** Lexer telemetry counters exposed via `getStats()`. */
  private statPushes = 0;
  private statUpdates = 0;
  private statPrefixReused = 0;
  private statReparsedLines = 0;

  /** Lazily allocated snapshot state for `update(fullText)` (null during pure `push()` streaming -> 0 RAM overhead). */
  private lastUpdateSource: string | null = null;
  private blockEndOffsets: number[] | null = null;
  private updateCursorOffset = 0;
  private trackBlockOffsets = false;
  private windowCharOffset = 0;

  private readonly consumeRecords = (
    records: Int32Array,
    baseI32: number,
    count: number,
    text: string,
    bytes: Uint8Array,
    ascii: boolean,
    byteBase: number,
  ): void => {
    const ops = this.activeOps;
    const emitPreview = this.activePreview;
    const trackOffsets = this.trackBlockOffsets && ascii;
    const offsets = trackOffsets ? this.blockEndOffsets : null;
    const winOff = this.windowCharOffset;
    let p = baseI32;
    for (let i = 0; i < count; i += 1) {
      const flagsStrip = records[p]!;
      const flags = flagsStrip & 3;
      const km = records[p + 1]!;
      const start = byteBase + records[p + 2]!;
      const end = byteBase + records[p + 3]!;
      p += 4;

      if (flags === 0) {
        const tailText = ascii ? text.slice(start, end) : decoder.decode(bytes.subarray(start, end));
        this.pendingLine = tailText;
        if (emitPreview && tailText.length > 0) {
          const shown = this.maskIncompleteCustomTags
            ? maskIncompleteCustomTag(tailText, this.allowedTagsList)
            : tailText;
          if (shown.length > 0) {
            const preview: ParagraphBlock = { id: this.nextId, kind: 'paragraph', text: shown, closed: false };
            this.blocks.push(preview);
            this.hasProvisionalTail = true;
            ops.push({ type: 'replace-last-block', block: preview });
            if (offsets !== null) {
              while (offsets.length < this.blocks.length) offsets.push(winOff + end);
              offsets[this.blocks.length - 1] = winOff + end;
            }
          }
        }
        continue;
      }

      const prevLen = offsets !== null ? this.blocks.length : 0;
      const kind = (km & 255) as LineKind;
      if (
        this.openCustomTag === null &&
        !this.openMath &&
        (kind === LineKind.Blank || kind === LineKind.ThematicBreak || kind === LineKind.FenceClose)
      ) {
        this.commitLine(kind, km >> 8, '', false, ops);
      } else {
        const stripOff = this.openCustomTag === null && !this.openMath ? flagsStrip >>> 8 : 0;
        const cs = start + stripOff;
        const lineText = cs >= end ? '' : ascii ? text.slice(cs, end) : decoder.decode(bytes.subarray(cs, end));
        this.commitLine(kind, km >> 8, lineText, flags === 2, ops);
      }

      if (offsets !== null) {
        let relEnd = end;
        if (flags === 1) {
          if (text.charCodeAt(relEnd) === 13) relEnd += 1;
          if (text.charCodeAt(relEnd) === 10) relEnd += 1;
        }
        const lineEnd = winOff + relEnd;
        const blen = this.blocks.length;
        if (blen === prevLen && blen > 0) offsets[blen - 1] = lineEnd;
        else while (offsets.length < blen) offsets.push(lineEnd);
      }
    }
  };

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
    this.allowedTagsList = (options.allowedCustomTags ?? DEFAULT_ALLOWED_CUSTOM_TAGS).map((t) => t.toLowerCase());
    this.allowedTags = new Set(this.allowedTagsList);
    this.maskIncompleteCustomTags = options.maskIncompleteCustomTags === true;
    this.maxFootnoteDefs = options.maxFootnoteDefs ?? DEFAULT_MAX_FOOTNOTE_DEFS;
  }

  getBlocks(): readonly MarkdownBlock[] {
    return this.blocks;
  }

  getStats(): LexerStats {
    return {
      pushes: this.statPushes,
      updates: this.statUpdates,
      prefixReusedBlocks: this.statPrefixReused,
      reparsedLines: this.statReparsedLines,
      blocks: this.blocks.length,
    };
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
    this.openMath = false;
    this.footnoteCount = 0;
    this.batchMutableIdx = -1;
    this.activeOps = [];
    this.statPushes = 0;
    this.statUpdates = 0;
    this.statPrefixReused = 0;
    this.statReparsedLines = 0;
    this.lastUpdateSource = null;
    this.blockEndOffsets = null;
    this.updateCursorOffset = 0;
    this.trackBlockOffsets = false;
    this.windowCharOffset = 0;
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
    this.openMath = false;
  }

  private commitLine(
    kind: LineKind,
    meta: number,
    text: string,
    softWrap: boolean,
    ops: BlockOp[],
  ): void {
    this.statReparsedLines += 1;
    const lastIdx = this.blocks.length - 1;

    // If inside a multi-line display math `$$ ... $$` block, collect lines until closing `$$`
    if (this.openMath) {
      const last = lastIdx >= 0 ? (this.blocks[lastIdx] as MathBlock) : undefined;
      if (last && last.kind === 'math' && !last.closed) {
        const trimmed = text.trim();
        if (trimmed === '$$') {
          if (this.batchMutableIdx === lastIdx) {
            (last as Mutable<MathBlock>).closed = true;
            this.batchMutableIdx = -1;
            ops.push({ type: 'close-block', id: last.id });
          } else {
            const updated: MathBlock = { ...last, closed: true };
            this.emitReplaceLast(updated, ops);
            ops.push({ type: 'close-block', id: updated.id });
          }
          this.openMath = false;
          return;
        }
        const nextText = last.text ? appendLineFlat(last.text, text) : text;
        if (this.batchMutableIdx === lastIdx) {
          (last as Mutable<MathBlock>).text = nextText;
        } else {
          this.emitReplaceLast({ ...last, text: nextText }, ops, true);
        }
        return;
      }
      this.openMath = false;
    }

    // If inside an allowlisted multi-line custom tag, look for its closing tag
    if (this.openCustomTag !== null) {
      const closeTok = `</${this.openCustomTag}>`;
      const idx = text.toLowerCase().indexOf(closeTok);
      const last = lastIdx >= 0 ? (this.blocks[lastIdx] as CustomTagBlock) : undefined;
      if (last && last.kind === 'custom-tag' && !last.closed) {
        if (idx !== -1) {
          const piece = text.slice(0, idx);
          const nextText = last.text ? (piece ? appendLineFlat(last.text, piece) : last.text) : piece;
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
        const nextText = last.text ? appendLineFlat(last.text, text) : text;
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
      const sep = kind === LineKind.TableRow ? parseTableSeparator(text) : null;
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
      const block: CodeBlock = {
        id: this.nextId++,
        kind: 'code',
        lang: extractFenceLang(text),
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
        const nextText = last.text.length === 0 ? text : appendLineFlat(last.text, text);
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
        text,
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
      const item: ListItem = parseTaskListItem(depth, text);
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
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'blockquote' && !last.closed) {
        const nextText = last.text ? appendLineFlat(last.text, text) : text;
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
      this.emitAppend({ id: this.nextId++, kind: 'blockquote', depth, text, closed: false }, ops, true);
      return;
    }

    if (kind === LineKind.TableRow) {
      const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
      if (last && last.kind === 'table' && !last.closed) {
        const cells = parseTableCells(text);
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
      const para: ParagraphBlock = { id: this.nextId++, kind: 'paragraph', text, closed: false };
      this.emitAppend(para, ops, true);
      this.pendingTableHeader = { blockIndex: this.blocks.length - 1, cells: parseTableCells(text), raw: text };
      return;
    }

    if (kind === LineKind.TagLine) {
      const parsed = parseCustomTagOpen(text, this.allowedTags);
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
    }

    // Default: Paragraph (check display math `$$` & footnote definitions `[^id]:` first; fast charCodeAt guards!)
    if (!softWrap && text.length >= 2) {
      const c0 = text.charCodeAt(0);
      // Display math block: `$$...$$` or multi-line `$$`
      if (c0 === 36 /* $ */ && text.charCodeAt(1) === 36) {
        const trimmed = text.trim();
        if (trimmed === '$$') {
          this.closeOpenBlock(ops);
          const block: MathBlock = { id: this.nextId++, kind: 'math', text: '', closed: false };
          this.emitAppend(block, ops, true);
          this.openMath = true;
          return;
        }
        if (trimmed.length > 4 && trimmed.endsWith('$$')) {
          this.closeOpenBlock(ops);
          const block: MathBlock = {
            id: this.nextId++,
            kind: 'math',
            text: trimmed.slice(2, -2).trim(),
            closed: true,
          };
          this.emitAppend(block, ops);
          ops.push({ type: 'close-block', id: block.id });
          return;
        }
      }
      // Footnote definition: `[^id]: text` (bounded by maxFootnoteDefs against DoS)
      if (c0 === 91 /* [ */ && text.charCodeAt(1) === 94 /* ^ */ && this.footnoteCount < this.maxFootnoteDefs) {
        const fnMatch = FOOTNOTE_DEF_RE.exec(text);
        if (fnMatch) {
          this.closeOpenBlock(ops);
          this.footnoteCount += 1;
          const block: FootnoteDefBlock = {
            id: this.nextId++,
            kind: 'footnote-def',
            label: fnMatch[1]!,
            text: fnMatch[2]!,
            closed: true,
          };
          this.emitAppend(block, ops);
          ops.push({ type: 'close-block', id: block.id });
          return;
        }
      }
    }

    if (softWrap) {
      this.closeOpenBlock(ops);
      const chunkBlock: ParagraphBlock = { id: this.nextId++, kind: 'paragraph', text, closed: true };
      this.emitAppend(chunkBlock, ops);
      ops.push({ type: 'close-block', id: chunkBlock.id });
      return;
    }

    const last = lastIdx >= 0 ? this.blocks[lastIdx] : undefined;
    if (last && last.kind === 'paragraph' && !last.closed) {
      const nextText = last.text ? appendLineFlat(last.text, text) : text;
      if (this.batchMutableIdx === lastIdx) {
        (last as Mutable<ParagraphBlock>).text = nextText;
      } else {
        this.emitReplaceLast({ ...last, text: nextText }, ops, true);
      }
      return;
    }
    this.closeOpenBlock(ops);
    this.emitAppend({ id: this.nextId++, kind: 'paragraph', text, closed: false }, ops, true);
  }

  private processWindow(piece: string, ops: BlockOp[], emitPreview: boolean): void {
    if (this.scanner.scanWindow) {
      this.activeOps = ops;
      this.activePreview = emitPreview;
      this.scanner.scanWindow(piece, this.consumeRecords);
      this.activeOps = [];
      return;
    }

    // Fallback for custom ByteScanner implementations without scanWindow
    const bytes = encoder.encode(piece);
    const ascii = bytes.length === piece.length;
    const count = this.scanner.scan(bytes, this.scanScratch);
    for (let i = 0; i < count; i += 1) {
      const rec = this.scanScratch[i]!;
      const lineText = ascii ? piece.slice(rec.start, rec.end) : decoder.decode(bytes.subarray(rec.start, rec.end));
      if (rec.flags === 0) {
        this.pendingLine = lineText;
        if (emitPreview && lineText.length > 0) {
          const preview: ParagraphBlock = { id: this.nextId, kind: 'paragraph', text: lineText, closed: false };
          this.blocks.push(preview);
          this.hasProvisionalTail = true;
          ops.push({ type: 'replace-last-block', block: preview });
        }
      } else {
        this.commitLine(rec.kind, rec.meta, lineText, rec.flags === 2, ops);
      }
    }
  }

  /**
   * Processes a new delta string (typically a frame-batched chunk of tokens) in O(delta) time
   * and strict O(1) bounded WASM scratch memory, returning immutable block-level ops.
   */
  push(delta: string): BlockOp[] {
    if (!delta) return [];
    this.statPushes += 1;
    const ops: BlockOp[] = [];
    this.batchMutableIdx = -1;

    // Remove provisional tail preview before re-evaluating the carried incomplete line
    if (this.hasProvisionalTail) {
      this.blocks.pop();
      if (this.trackBlockOffsets && this.blockEndOffsets !== null && this.blockEndOffsets.length > this.blocks.length) {
        this.blockEndOffsets.length = this.blocks.length;
      }
      this.hasProvisionalTail = false;
    }

    const totalChars = this.pendingLine.length + delta.length;
    if (totalChars <= SINGLE_SHOT_MAX_CHARS) {
      if (this.trackBlockOffsets) {
        this.windowCharOffset = this.updateCursorOffset - this.pendingLine.length;
      }
      const combined = this.pendingLine ? this.pendingLine + delta : delta;
      this.pendingLine = '';
      this.processWindow(combined, ops, true);
      if (this.trackBlockOffsets) {
        this.updateCursorOffset += delta.length;
      }
      this.batchMutableIdx = -1;
      return ops;
    }

    // Bounded-window streaming: each window is guaranteed <= 65,535 UTF-8 bytes (< 64 KiB fixed cap)
    let pos = 0;
    const len = delta.length;
    while (pos < len) {
      let end = pos + WINDOW_SLICE_CHARS;
      if (end >= len) {
        end = len;
      } else {
        const lastCode = delta.charCodeAt(end - 1);
        if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1; // never split UTF-16 surrogate pair
      }
      const chunk = delta.slice(pos, end);
      if (this.trackBlockOffsets) {
        this.windowCharOffset = this.updateCursorOffset - this.pendingLine.length;
      }
      const piece = this.pendingLine ? this.pendingLine + chunk : chunk;
      this.pendingLine = '';
      this.processWindow(piece, ops, end >= len);
      if (this.trackBlockOffsets) {
        this.updateCursorOffset += chunk.length;
      }
      pos = end;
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
      this.processWindow(tail, ops, false);
    }
    this.closeOpenBlock(ops);
    this.batchMutableIdx = -1;
    return ops;
  }

  /**
   * Accepts a complete source snapshot and reuses all verified closed blocks before the first edited character,
   * re-parsing only the modified suffix in O(delta). Safe for live editing & re-synced snapshots.
   */
  update(fullText: string): BlockOp[] {
    this.statUpdates += 1;
    if (this.lastUpdateSource !== null && fullText === this.lastUpdateSource) {
      this.statPrefixReused += this.blocks.length;
      return [];
    }

    // Fast append path: fullText strictly extends the previous snapshot
    if (this.lastUpdateSource !== null && fullText.startsWith(this.lastUpdateSource)) {
      let prevClosed = this.blocks.length;
      while (prevClosed > 0 && !this.blocks[prevClosed - 1]!.closed) prevClosed -= 1;
      this.statPrefixReused += prevClosed;
      const delta = fullText.slice(this.lastUpdateSource.length);
      this.lastUpdateSource = fullText;
      return this.pushWithOffsets(delta);
    }

    // Mid-document edit: find first differing offset and keep all closed blocks ending strictly before it
    let keepCount = 0;
    let keepOffset = 0;
    if (this.lastUpdateSource !== null && this.blockEndOffsets !== null) {
      const prev = this.lastUpdateSource;
      const minLen = Math.min(prev.length, fullText.length);
      let diffIdx = 0;
      while (diffIdx + 128 <= minLen && prev.slice(diffIdx, diffIdx + 128) === fullText.slice(diffIdx, diffIdx + 128)) {
        diffIdx += 128;
      }
      while (diffIdx < minLen && prev.charCodeAt(diffIdx) === fullText.charCodeAt(diffIdx)) diffIdx += 1;

      const offsets = this.blockEndOffsets;
      let lo = 0;
      let hi = Math.min(this.blocks.length, offsets.length);
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (offsets[mid]! <= diffIdx) lo = mid + 1;
        else hi = mid;
      }
      while (lo > 0 && !this.blocks[lo - 1]!.closed) lo -= 1;
      if (lo > 0) {
        keepCount = lo;
        keepOffset = offsets[lo - 1]!;
      }
    }

    this.statPrefixReused += keepCount;
    this.blocks.length = keepCount;
    const offsets = (this.blockEndOffsets ??= []);
    offsets.length = keepCount;

    // Recompute footnote count from retained prefix only if footnotes were present
    if (this.footnoteCount > 0) {
      let fnCount = 0;
      for (let i = 0; i < keepCount; i += 1) {
        if (this.blocks[i]!.kind === 'footnote-def') fnCount += 1;
      }
      this.footnoteCount = fnCount;
    }

    // Reset open-tail parser state while preserving immutable retained prefix blocks
    this.scanner.reset();
    this.pendingLine = '';
    this.hasProvisionalTail = false;
    this.pendingTableHeader = null;
    this.openCustomTag = null;
    this.openMath = false;
    this.batchMutableIdx = -1;
    this.updateCursorOffset = keepOffset;
    this.lastUpdateSource = fullText;

    return this.pushWithOffsets(fullText.slice(keepOffset));
  }

  private pushWithOffsets(delta: string): BlockOp[] {
    if (!delta) return [];
    const offsets = (this.blockEndOffsets ??= []);
    const isAsciiStr = (s: string): boolean => {
      for (let i = 0; i < s.length; i += 1) if (s.charCodeAt(i) > 127) return false;
      return true;
    };

    // Fast path for ASCII chunks with scanWindow: single bulk push with inline offset recording
    if (this.scanner.scanWindow && isAsciiStr(delta) && isAsciiStr(this.pendingLine)) {
      this.trackBlockOffsets = true;
      try {
        return this.push(delta);
      } finally {
        this.trackBlockOffsets = false;
      }
    }

    const ops: BlockOp[] = [];
    for (let pos = 0; pos < delta.length; ) {
      const nl = delta.indexOf('\n', pos);
      const nextPos = nl === -1 ? delta.length : nl + 1;
      const prevLen = this.blocks.length;
      const lineOps = this.push(delta.slice(pos, nextPos));
      this.updateCursorOffset += nextPos - pos;
      for (let i = 0; i < lineOps.length; i += 1) ops.push(lineOps[i]!);
      const blen = this.blocks.length;
      if (blen === prevLen && blen > 0) offsets[blen - 1] = this.updateCursorOffset;
      else while (offsets.length < blen) offsets.push(this.updateCursorOffset);
      pos = nextPos;
    }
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
 * Batches incoming token deltas through one shared animation-frame loop (`@aikitstudio/agul-frame-loop`)
 * so the JS <-> WASM boundary is crossed at most once per frame per stream (~60/120 Hz), never once per token.
 */
export class FrameBatcher {
  private readonly parser: IncrementalMarkdownParser;
  private readonly onOps: (ops: BlockOp[], blocks: readonly MarkdownBlock[]) => void;
  private readonly flushTask: () => void;
  private buffer = '';
  private closed = false;

  constructor(
    parser: IncrementalMarkdownParser,
    onOps: (ops: BlockOp[], blocks: readonly MarkdownBlock[]) => void,
  ) {
    this.parser = parser;
    this.onOps = onOps;
    this.flushTask = () => {
      this.flush();
    };
  }

  enqueue(delta: string): void {
    if (!delta || this.closed) return;
    this.buffer += delta;
    enqueueSharedFrame(this.flushTask);
  }

  flush(): BlockOp[] {
    dequeueSharedFrame(this.flushTask);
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
    dequeueSharedFrame(this.flushTask);
    this.buffer = '';
  }
}
