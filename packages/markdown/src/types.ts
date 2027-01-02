export type ParserBackend = 'wasm' | 'js';

export type TableAlign = 'left' | 'center' | 'right' | null;

export interface HeadingBlock {
  readonly id: number;
  readonly kind: 'heading';
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  readonly text: string;
  readonly closed: boolean;
}

export interface CodeBlock {
  readonly id: number;
  readonly kind: 'code';
  readonly lang: string;
  readonly fenceChar: '`' | '~';
  readonly fenceLen: number;
  readonly text: string;
  readonly closed: boolean;
}

export interface ListItem {
  readonly depth: number;
  readonly text: string;
  /** Present for GFM task list items (`- [ ]` -> false, `- [x]`/`- [X]` -> true). */
  readonly checked?: boolean;
}

export interface ListBlock {
  readonly id: number;
  readonly kind: 'list';
  readonly ordered: boolean;
  readonly items: readonly ListItem[];
  readonly closed: boolean;
}

export interface BlockquoteBlock {
  readonly id: number;
  readonly kind: 'blockquote';
  readonly depth: number;
  readonly text: string;
  readonly closed: boolean;
}

export interface TableBlock {
  readonly id: number;
  readonly kind: 'table';
  readonly headers: readonly string[];
  readonly alignments: readonly TableAlign[];
  readonly rows: readonly (readonly string[])[];
  readonly closed: boolean;
}

export interface ThematicBreakBlock {
  readonly id: number;
  readonly kind: 'thematic-break';
  readonly closed: true;
}

export interface CustomTagBlock {
  readonly id: number;
  readonly kind: 'custom-tag';
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly text: string;
  readonly closed: boolean;
}

export interface MathBlock {
  readonly id: number;
  readonly kind: 'math';
  readonly text: string;
  readonly closed: boolean;
}

export interface FootnoteDefBlock {
  readonly id: number;
  readonly kind: 'footnote-def';
  readonly label: string;
  readonly text: string;
  readonly closed: boolean;
}

export interface ParagraphBlock {
  readonly id: number;
  readonly kind: 'paragraph';
  readonly text: string;
  readonly closed: boolean;
}

export type MarkdownBlock =
  | HeadingBlock
  | CodeBlock
  | ListBlock
  | BlockquoteBlock
  | TableBlock
  | ThematicBreakBlock
  | CustomTagBlock
  | MathBlock
  | FootnoteDefBlock
  | ParagraphBlock;

export type BlockOp =
  | { readonly type: 'append'; readonly block: MarkdownBlock }
  | { readonly type: 'replace-last-block'; readonly block: MarkdownBlock }
  | { readonly type: 'close-block'; readonly id: number };

export type InlineNode =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'code'; readonly value: string }
  | { readonly type: 'strong'; readonly children: readonly InlineNode[] }
  | { readonly type: 'em'; readonly children: readonly InlineNode[] }
  | { readonly type: 'strike'; readonly children: readonly InlineNode[] }
  | { readonly type: 'link'; readonly href: string; readonly children: readonly InlineNode[] }
  | { readonly type: 'image'; readonly src: string; readonly alt: string }
  | { readonly type: 'math'; readonly value: string; readonly display?: boolean }
  | { readonly type: 'footnote-ref'; readonly label: string };

export interface InlineOptions {
  /** Parse inline images `![alt](url)` validated via `sanitizeUrl` (default: true). */
  images?: boolean;
  /** Parse bare `http://` / `https://` autolinks validated via `sanitizeUrl` (default: true). */
  autolinks?: boolean;
  /** End bare autolinks at CJK characters / full-width punctuation (default: true). */
  cjkUrlBoundary?: boolean;
  /** Parse footnote references `[^id]` (default: true). */
  footnotes?: boolean;
  /** Parse inline LaTeX math `\(...\)`, `\[...\]`, `$$...$$` (default: true). */
  math?: boolean;
  /** Also parse single-dollar `$...$` inline math (default: false to avoid price ambiguity like `$5 to $10`). */
  singleDollarMath?: boolean;
}

export interface LexerStats {
  /** Number of non-empty `push()` calls since last reset. */
  readonly pushes: number;
  /** Number of `update(fullText)` snapshot calls since last reset. */
  readonly updates: number;
  /** Number of immutable closed blocks reused across `update()` calls without re-parsing. */
  readonly prefixReusedBlocks: number;
  /** Number of lines committed through `commitLine` since last reset. */
  readonly reparsedLines: number;
  /** Current total block count. */
  readonly blocks: number;
}

export interface ParserOptions {
  /** Select 'auto' (WASM when WebAssembly is available, else JS fallback for Hermes), 'wasm', or 'js'. */
  backend?: 'auto' | ParserBackend;
  /** Custom XML-like model tags permitted as CustomTagBlock (default: ['thinking', 'artifact', 'cite']). */
  allowedCustomTags?: readonly string[];
  /** Suppress provisional tail preview for incomplete `<custom-tag...` lines until `>` arrives (default: false). */
  maskIncompleteCustomTags?: boolean;
  /** Bounded cap on footnote definition blocks per document to prevent DoS (default: 256). */
  maxFootnoteDefs?: number;
}

export const DEFAULT_ALLOWED_CUSTOM_TAGS: readonly string[] = ['thinking', 'artifact', 'cite'];
export const DEFAULT_MAX_FOOTNOTE_DEFS = 256;
export const MAX_LINE_BYTES = 16_384;
export const MAX_NESTING_DEPTH = 16;

export const enum LineKind {
  Blank = 0,
  Paragraph = 1,
  Heading = 2,
  FenceOpen = 3,
  FenceBody = 4,
  FenceClose = 5,
  ListItem = 6,
  Blockquote = 7,
  TableRow = 8,
  ThematicBreak = 9,
  TagLine = 10,
}

export interface ScannedLine {
  /** 1 = complete line (LF/CR), 2 = soft-wrapped at MAX_LINE_BYTES, 0 = partial tail */
  readonly flags: number;
  readonly kind: LineKind;
  readonly meta: number;
  readonly start: number;
  readonly end: number;
}

/**
 * Zero-copy flat Int32Array batch callback (4 i32s per record: flags_strip, kind_meta, start, end).
 * Enables bounded O(1) memory streaming without allocating intermediate ScannedLine objects.
 */
export type Int32ScanConsumer = (
  records: Int32Array,
  baseI32: number,
  count: number,
  text: string,
  bytes: Uint8Array,
  ascii: boolean,
  byteBase: number,
) => void;

export interface ByteScanner {
  readonly backend: ParserBackend;
  reset(): void;
  scan(bytes: Uint8Array, out: ScannedLine[]): number;
  /** Optional zero-alloc bounded-window Int32Array streaming fast path. */
  scanWindow?(text: string, consume: Int32ScanConsumer): void;
}
