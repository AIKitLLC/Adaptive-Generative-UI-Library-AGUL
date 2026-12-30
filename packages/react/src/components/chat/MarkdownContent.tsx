import React from 'react';
import { dequeueSharedFrame, enqueueSharedFrame } from '@aikitstudio/agul-frame-loop';
import {
  IncrementalMarkdownParser,
  parseInline,
  type CodeBlock,
  type CustomTagBlock,
  type InlineNode,
  type ListItem,
  type MarkdownBlock,
  type TableAlign,
  type TableBlock,
} from '@aikitstudio/agul-markdown';

const MAX_MOUNTED_BLOCKS = 16;
const MAX_VISIBLE_TABLE_ROWS = 16;
const MAX_VISIBLE_PARAGRAPH_CHARS = 4096;
const MAX_PARSE_BYTES_PER_FRAME = 65_536;
const MAX_HIGHLIGHT_CHARS = 8192;
const STYLE_ELEMENT_ID = 'agul-md-styles';

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'defn',
  'elif', 'else', 'enum', 'export', 'extends', 'false', 'fn', 'for', 'from', 'func', 'function',
  'if', 'impl', 'import', 'in', 'interface', 'let', 'match', 'null', 'package', 'pub', 'return',
  'select', 'struct', 'switch', 'true', 'try', 'type', 'undefined', 'var', 'where', 'while',
]);

/**
 * Single shared stylesheet injected lazily once per document so rendered markdown elements
 * (`<td>`, `<th>`, `<code>`, `<pre>`, `<li>`, `<p>`, highlight `<span>`s) never allocate per-element
 * inline `CSSStyleDeclaration` / `MutableCSSPropertyValueSet` objects in Blink.
 */
const MARKDOWN_CSS = [
  '.agul-md{display:flex;flex-direction:column;gap:2px}',
  '.agul-md-p{margin:2px 0}',
  '.agul-md-pt{margin:2px 0;overflow-wrap:anywhere}',
  '.agul-md-ic{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;background:rgba(0,0,0,.06);padding:1px 4px;border-radius:4px}',
  '.agul-md-pre{margin:4px 0;padding:8px 10px;border-radius:6px;background:rgba(0,0,0,.05);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;overflow-x:auto;max-height:360px;white-space:pre}',
  '.agul-md-ln{display:block}',
  '.agul-md-da{display:block;background:rgba(46,160,67,.14)}',
  '.agul-md-dd{display:block;background:rgba(248,81,73,.14)}',
  '.agul-md-dh{display:block;color:#0969da}',
  '.agul-md-cm{color:#6e7781}',
  '.agul-md-kw{color:#cf222e}',
  '.agul-md-tw{overflow-x:auto;margin:4px 0}',
  '.agul-md-tbl{border-collapse:collapse;font-size:12px;width:100%}',
  '.agul-md-tbl th{border-bottom:1px solid rgba(0,0,0,.15);padding:4px 8px;text-align:left}',
  '.agul-md-tbl td{border-bottom:1px solid rgba(0,0,0,.06);padding:3px 8px;text-align:left}',
  '.agul-md-tbl .agul-md-ac{text-align:center}',
  '.agul-md-tbl .agul-md-ar{text-align:right}',
  '.agul-md-tm{font-size:11px;opacity:.65;padding:2px 4px}',
  '.agul-md-ct{border-left:2px solid rgba(0,0,0,.2);padding-left:8px;margin:4px 0;font-size:12px;opacity:.85}',
  '.agul-md-ctl{font-weight:600;text-transform:capitalize;font-size:11px}',
  '.agul-md-ls{margin:4px 0;padding-left:20px}',
  '.agul-md-hr{border:0;border-top:1px solid rgba(0,0,0,.15);margin:8px 0}',
  '.agul-md-bq{margin:4px 0;border-left:3px solid rgba(0,0,0,.2);opacity:.85}',
  '.agul-md-btn{border:none;background:rgba(0,0,0,.06);border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer}',
  '.agul-md-ebtn{align-self:flex-start;border:none;background:rgba(0,0,0,.06);border-radius:4px;padding:2px 8px;font-size:11px;cursor:pointer}',
  '.agul-md-h1{margin:6px 0 2px;font-size:1.27em}',
  '.agul-md-h2{margin:6px 0 2px;font-size:1.19em}',
  '.agul-md-h3{margin:6px 0 2px;font-size:1.11em}',
  '.agul-md-h4{margin:6px 0 2px;font-size:1.03em}',
  '.agul-md-h5,.agul-md-h6{margin:6px 0 2px;font-size:1em}',
].join('');

function ensureMarkdownStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = MARKDOWN_CSS;
  document.head.appendChild(style);
}

function alignClass(align: TableAlign | undefined): string | undefined {
  if (align === 'center') return 'agul-md-ac';
  if (align === 'right') return 'agul-md-ar';
  return undefined;
}

/** Defense-in-depth URL scheme guard in case a pre-parsed InlineNode is ever passed directly. */
function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.startsWith('\\\\')) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return false;
  return true;
}

/** Fast O(N) scan returning plain string directly when no inline markdown syntax chars are present (0 allocs). */
function renderInlineText(text: string, keyPrefix: string): React.ReactNode {
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 96 /* ` */ || c === 42 /* * */ || c === 95 /* _ */ || c === 126 /* ~ */ || c === 91 /* [ */ || c === 92 /* \ */) {
      return renderInlineNodes(parseInline(text), keyPrefix);
    }
  }
  return text;
}

function renderInlineNodes(nodes: readonly InlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'code':
        return (
          <code key={key} className="agul-md-ic">
            {node.value}
          </code>
        );
      case 'strong':
        return <strong key={key}>{renderInlineNodes(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInlineNodes(node.children, key)}</em>;
      case 'strike':
        return <del key={key}>{renderInlineNodes(node.children, key)}</del>;
      case 'link':
        if (!isSafeHref(node.href)) {
          return <React.Fragment key={key}>{renderInlineNodes(node.children, key)}</React.Fragment>;
        }
        return (
          <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInlineNodes(node.children, key)}
          </a>
        );
    }
  });
}

function highlightCodeLine(line: string, lineKey: string): React.ReactNode {
  if (line.startsWith('+') && !line.startsWith('+++')) {
    return <span key={lineKey} className="agul-md-da">{line}</span>;
  }
  if (line.startsWith('-') && !line.startsWith('---')) {
    return <span key={lineKey} className="agul-md-dd">{line}</span>;
  }
  if (line.startsWith('@@')) {
    return <span key={lineKey} className="agul-md-dh">{line}</span>;
  }
  // Lightweight linear tokenizer (no regex backtracking)
  const parts: React.ReactNode[] = [];
  let i = 0;
  let plainStart = 0;
  const n = line.length;
  const flush = (end: number) => {
    if (end > plainStart) parts.push(line.slice(plainStart, end));
  };
  while (i < n) {
    const c = line.charCodeAt(i);
    // Line comments // or #
    if ((c === 47 && line.charCodeAt(i + 1) === 47) || (c === 35 && (i === 0 || line.charCodeAt(i - 1) === 32))) {
      flush(i);
      parts.push(<span key={`${lineKey}-c${i}`} className="agul-md-cm">{line.slice(i)}</span>);
      plainStart = n;
      break;
    }
    // Identifiers / keywords
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95) {
      let j = i + 1;
      while (j < n) {
        const d = line.charCodeAt(j);
        if ((d >= 65 && d <= 90) || (d >= 97 && d <= 122) || (d >= 48 && d <= 57) || d === 95) j += 1;
        else break;
      }
      const word = line.slice(i, j);
      if (KEYWORDS.has(word)) {
        flush(i);
        parts.push(<span key={`${lineKey}-k${i}`} className="agul-md-kw">{word}</span>);
        plainStart = j;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  flush(n);
  return <span key={lineKey} className="agul-md-ln">{parts.length > 0 ? parts : ' '}</span>;
}

const CodeBlockView = React.memo(function CodeBlockView({ block }: { block: CodeBlock }) {
  const [highlighted, setHighlighted] = React.useState(false);

  // Debounce + defer syntax highlighting so code blocks that scroll off-screen during fast streaming
  // never trigger wasted React commits, while resting code blocks highlight cleanly in idle time.
  React.useEffect(() => {
    if (!block.closed || block.text.length > MAX_HIGHLIGHT_CHARS) return;
    let idleId: number | null = null;
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') {
        idleId = requestIdleCallback(() => {
          React.startTransition(() => setHighlighted(true));
        });
      } else {
        React.startTransition(() => setHighlighted(true));
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      if (idleId !== null && typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(idleId);
      }
    };
  }, [block.closed, block.text.length]);

  const lines = React.useMemo(() => {
    if (!highlighted) return null;
    return block.text.split('\n');
  }, [highlighted, block.text]);

  return (
    <pre data-lang={block.lang || undefined} className="agul-md-pre">
      <code>{lines ? lines.map((line, i) => highlightCodeLine(line, `l-${i}`)) : block.text}</code>
    </pre>
  );
});

const TableRowView = React.memo(function TableRowView({
  row,
  alignments,
  rowIdx,
}: {
  row: readonly string[];
  alignments: readonly TableAlign[];
  rowIdx: number;
}) {
  return (
    <tr>
      {row.map((cell, c) => (
        <td key={c} className={alignClass(alignments[c])}>
          {renderInlineText(cell, `td-${rowIdx}-${c}`)}
        </td>
      ))}
    </tr>
  );
});

const TableBlockView = React.memo(function TableBlockView({ block }: { block: TableBlock }) {
  const [expanded, setExpanded] = React.useState(false);
  const capped = !expanded && block.rows.length > MAX_VISIBLE_TABLE_ROWS;
  const visibleRows = capped ? block.rows.slice(0, MAX_VISIBLE_TABLE_ROWS) : block.rows;
  return (
    <div className="agul-md-tw">
      <table className="agul-md-tbl">
        <thead>
          <tr>
            {block.headers.map((h, i) => (
              <th key={i} className={alignClass(block.alignments[i])}>
                {renderInlineText(h, `th-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, r) => (
            <TableRowView key={r} row={row} alignments={block.alignments} rowIdx={r} />
          ))}
        </tbody>
      </table>
      {capped && (
        <div className="agul-md-tm">
          Showing {MAX_VISIBLE_TABLE_ROWS} of {block.rows.length} rows{' '}
          <button type="button" onClick={() => setExpanded(true)} className="agul-md-btn">
            Show all
          </button>
        </div>
      )}
    </div>
  );
});

const ListItemView = React.memo(function ListItemView({
  item,
  blockId,
  idx,
}: {
  item: ListItem;
  blockId: number;
  idx: number;
}) {
  return (
    <li style={item.depth > 0 ? { marginLeft: item.depth * 12 } : undefined}>
      {renderInlineText(item.text, `li-${blockId}-${idx}`)}
    </li>
  );
});

const CustomTagView = React.memo(function CustomTagView({ block }: { block: CustomTagBlock }) {
  return (
    <div data-custom-tag={block.tag} className="agul-md-ct">
      <div className="agul-md-ctl">{block.tag}</div>
      <div>{renderInlineText(block.text, `ct-${block.id}`)}</div>
    </div>
  );
});

/**
 * Strictly memoized markdown block renderer.
 * Completed blocks (`block.closed === true`) keep immutable references in `@aikitstudio/agul-markdown`,
 * so React never re-renders or re-parses finished blocks while new tokens stream at the tail.
 */
const MarkdownBlockView = React.memo(function MarkdownBlockView({ block }: { block: MarkdownBlock }) {
  switch (block.kind) {
    case 'heading': {
      const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      return <Tag className={`agul-md-h${block.level}`}>{renderInlineText(block.text, `h-${block.id}`)}</Tag>;
    }
    case 'code':
      return <CodeBlockView block={block} />;
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag className="agul-md-ls">
          {block.items.map((item, i) => (
            <ListItemView key={i} item={item} blockId={block.id} idx={i} />
          ))}
        </Tag>
      );
    }
    case 'blockquote':
      return (
        <blockquote className="agul-md-bq" style={{ paddingLeft: Math.min(32, 8 + (block.depth - 1) * 4) }}>
          {renderInlineText(block.text, `bq-${block.id}`)}
        </blockquote>
      );
    case 'table':
      return <TableBlockView block={block} />;
    case 'thematic-break':
      return <hr className="agul-md-hr" />;
    case 'custom-tag':
      return <CustomTagView block={block} />;
    case 'paragraph':
      return <ParagraphBlockView block={block} />;
  }
});

const ParagraphBlockView = React.memo(function ParagraphBlockView({ block }: { block: Extract<MarkdownBlock, { kind: 'paragraph' }> }) {
  const [expanded, setExpanded] = React.useState(false);
  if (!expanded && block.text.length > MAX_VISIBLE_PARAGRAPH_CHARS) {
    const extra = block.text.length - MAX_VISIBLE_PARAGRAPH_CHARS;
    return (
      <p className="agul-md-pt">
        {block.text.slice(0, MAX_VISIBLE_PARAGRAPH_CHARS)}
        {'… '}
        <button type="button" onClick={() => setExpanded(true)} className="agul-md-btn">
          Show +{extra.toLocaleString()} chars
        </button>
      </p>
    );
  }
  return <p className="agul-md-p">{renderInlineText(block.text, `p-${block.id}`)}</p>;
});

export interface MarkdownContentProps {
  text: string;
  done: boolean;
}

interface FrozenTail {
  text: string;
  visibleBlocks: readonly MarkdownBlock[];
  totalBlocks: number;
}

/**
 * Zero-alloc O(N) check for single-line plain text containing no block or inline markdown tokens.
 * Lets completed plain turns bypass `IncrementalMarkdownParser` instantiation completely.
 */
function isFastPlainText(text: string): boolean {
  const len = text.length;
  if (len === 0 || len > MAX_VISIBLE_PARAGRAPH_CHARS) return false;
  const first = text.charCodeAt(0);
  const last = text.charCodeAt(len - 1);
  if (first <= 32 || last <= 32) return false;
  // Exclude leading ordered-list digits or '+' unordered-list marker
  if (first === 43 /* + */ || (first >= 48 && first <= 57)) return false;
  for (let i = 0; i < len; i += 1) {
    const c = text.charCodeAt(i);
    if (
      c === 10 /* \n */ ||
      c === 13 /* \r */ ||
      c === 35 /* # */ ||
      c === 42 /* * */ ||
      c === 45 /* - */ ||
      c === 60 /* < */ ||
      c === 62 /* > */ ||
      c === 91 /* [ */ ||
      c === 92 /* \ */ ||
      c === 95 /* _ */ ||
      c === 96 /* ` */ ||
      c === 124 /* | */ ||
      c === 126 /* ~ */
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Incremental O(delta) markdown renderer backed by `@aikitstudio/agul-markdown` (Alien zero-import WASM
 * with automatic Hermes JS fallback). Never renders raw HTML; virtualizes oversized replies (>16 blocks)
 * and releases completed parsers immediately so DOM node count and heap stay O(viewport) across
 * 1,000,000-token streams and 10M-token marathons.
 */
export const MarkdownContent = React.memo(function MarkdownContent({ text, done }: MarkdownContentProps) {
  const parserRef = React.useRef<IncrementalMarkdownParser | null>(null);
  const parsedLenRef = React.useRef(0);
  const endedRef = React.useRef(false);
  const frozenRef = React.useRef<FrozenTail | null>(null);
  const [catchupTick, setCatchupTick] = React.useState(0);
  const [expandedAll, setExpandedAll] = React.useState(false);

  // Inject shared stylesheet once per document & release parser buffers cleanly on unmount
  React.useEffect(() => {
    ensureMarkdownStyles();
    return () => {
      parserRef.current?.reset();
      parserRef.current = null;
      frozenRef.current = null;
      parsedLenRef.current = 0;
      endedRef.current = false;
    };
  }, []);

  // Pre-parser fast path: completed single-line plain text skips IncrementalMarkdownParser completely
  const plainFastPath = done && !expandedAll && !parserRef.current && !frozenRef.current && isFastPlainText(text);

  // Fast frozen path: completed non-expanded messages retain only their <=16 visible tail blocks
  // and zero IncrementalMarkdownParser state.
  let visibleBlocks: readonly MarkdownBlock[];
  let hiddenCount = 0;
  let hasMoreToParse = false;

  if (plainFastPath) {
    visibleBlocks = [];
  } else if (done && !expandedAll && frozenRef.current && frozenRef.current.text === text) {
    visibleBlocks = frozenRef.current.visibleBlocks;
    hiddenCount = Math.max(0, frozenRef.current.totalBlocks - visibleBlocks.length);
  } else {
    if (frozenRef.current) {
      frozenRef.current = null;
    }
    if (!parserRef.current) {
      parserRef.current = new IncrementalMarkdownParser({ backend: 'auto' });
      parsedLenRef.current = 0;
      endedRef.current = false;
    }
    const parser = parserRef.current;

    // Fast O(delta) feed with per-frame byte budget so hostile 5 MB bursts stay under 16.7ms/frame
    if (text.length < parsedLenRef.current) {
      parser.reset();
      parsedLenRef.current = 0;
      endedRef.current = false;
    }
    if (text.length > parsedLenRef.current) {
      if (endedRef.current) {
        parser.reset();
        parsedLenRef.current = 0;
        endedRef.current = false;
      }
      const remaining = text.length - parsedLenRef.current;
      if (remaining > MAX_PARSE_BYTES_PER_FRAME && typeof requestAnimationFrame === 'function') {
        const nextEnd = parsedLenRef.current + MAX_PARSE_BYTES_PER_FRAME;
        parser.push(text.slice(parsedLenRef.current, nextEnd));
        parsedLenRef.current = nextEnd;
        hasMoreToParse = true;
      } else {
        parser.push(text.slice(parsedLenRef.current));
        parsedLenRef.current = text.length;
      }
    }
    if (done && !hasMoreToParse && !endedRef.current) {
      parser.end();
      endedRef.current = true;
    }

    const allBlocks = parser.getBlocks();
    hiddenCount = !expandedAll && allBlocks.length > MAX_MOUNTED_BLOCKS ? allBlocks.length - MAX_MOUNTED_BLOCKS : 0;
    visibleBlocks = hiddenCount > 0 ? allBlocks.slice(hiddenCount) : allBlocks.slice();

    // Once complete and not expanded, freeze the visible tail and release the full parser block list
    if (done && !hasMoreToParse && !expandedAll) {
      frozenRef.current = {
        text,
        visibleBlocks,
        totalBlocks: allBlocks.length,
      };
      parser.reset();
      parserRef.current = null;
      parsedLenRef.current = 0;
      endedRef.current = false;
    }
  }

  React.useEffect(() => {
    if (!hasMoreToParse || typeof requestAnimationFrame !== 'function') return;
    const tick = () => setCatchupTick((t) => t + 1);
    enqueueSharedFrame(tick);
    return () => dequeueSharedFrame(tick);
  }, [hasMoreToParse, text.length, catchupTick]);

  // Fast plain-text path for simple single-line messages without markdown syntax (preserves exact DOM cleanliness)
  if (
    plainFastPath ||
    (hiddenCount === 0 &&
      visibleBlocks.length === 1 &&
      visibleBlocks[0]!.kind === 'paragraph' &&
      text.length <= MAX_VISIBLE_PARAGRAPH_CHARS &&
      visibleBlocks[0]!.text === text &&
      !/[`*_~[\]<]/.test(text))
  ) {
    return <span>{text}</span>;
  }

  return (
    <div data-testid="agul-chat-markdown" className="agul-md">
      {hiddenCount > 0 && (
        <button type="button" onClick={() => setExpandedAll(true)} className="agul-md-ebtn">
          Show {hiddenCount} earlier blocks
        </button>
      )}
      {visibleBlocks.map((block) => (
        <MarkdownBlockView key={block.id} block={block} />
      ))}
    </div>
  );
});
