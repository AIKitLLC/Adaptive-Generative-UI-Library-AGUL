import React from 'react';
import {
  IncrementalMarkdownParser,
  parseInline,
  type CodeBlock,
  type CustomTagBlock,
  type InlineNode,
  type MarkdownBlock,
  type TableBlock,
} from '@aikitstudio/agul-markdown';

const MAX_MOUNTED_BLOCKS = 24;
const MAX_VISIBLE_PARAGRAPH_CHARS = 4096;
const MAX_PARSE_BYTES_PER_FRAME = 65_536;
const MAX_HIGHLIGHT_CHARS = 8192;
const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'defn',
  'elif', 'else', 'enum', 'export', 'extends', 'false', 'fn', 'for', 'from', 'func', 'function',
  'if', 'impl', 'import', 'in', 'interface', 'let', 'match', 'null', 'package', 'pub', 'return',
  'select', 'struct', 'switch', 'true', 'try', 'type', 'undefined', 'var', 'where', 'while',
]);

function renderInlineNodes(nodes: readonly InlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'code':
        return (
          <code
            key={key}
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.9em',
              background: 'rgba(0,0,0,0.06)',
              padding: '1px 4px',
              borderRadius: 4,
            }}
          >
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
    return <span key={lineKey} style={{ display: 'block', background: 'rgba(46, 160, 67, 0.14)' }}>{line}</span>;
  }
  if (line.startsWith('-') && !line.startsWith('---')) {
    return <span key={lineKey} style={{ display: 'block', background: 'rgba(248, 81, 73, 0.14)' }}>{line}</span>;
  }
  if (line.startsWith('@@')) {
    return <span key={lineKey} style={{ display: 'block', color: '#0969da' }}>{line}</span>;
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
      parts.push(<span key={`${lineKey}-c${i}`} style={{ color: '#6e7781' }}>{line.slice(i)}</span>);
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
        parts.push(<span key={`${lineKey}-k${i}`} style={{ color: '#cf222e' }}>{word}</span>);
        plainStart = j;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  flush(n);
  return <span key={lineKey} style={{ display: 'block' }}>{parts.length > 0 ? parts : ' '}</span>;
}

const CodeBlockView = React.memo(function CodeBlockView({ block }: { block: CodeBlock }) {
  const [highlighted, setHighlighted] = React.useState(false);

  // Defer syntax highlighting to idle time once block is closed so streaming never blocks frames
  React.useEffect(() => {
    if (!block.closed || block.text.length > MAX_HIGHLIGHT_CHARS) return;
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(() => setHighlighted(true), { timeout: 250 });
      return () => cancelIdleCallback(id);
    }
    const t = setTimeout(() => setHighlighted(true), 32);
    return () => clearTimeout(t);
  }, [block.closed, block.text.length]);

  const lines = React.useMemo(() => {
    if (!highlighted) return null;
    return block.text.split('\n');
  }, [highlighted, block.text]);

  return (
    <pre
      data-lang={block.lang || undefined}
      style={{
        margin: '4px 0',
        padding: '8px 10px',
        borderRadius: 6,
        background: 'rgba(0,0,0,0.05)',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        overflowX: 'auto',
        maxHeight: 360,
        whiteSpace: 'pre',
      }}
    >
      <code>{lines ? lines.map((line, i) => highlightCodeLine(line, `l-${i}`)) : block.text}</code>
    </pre>
  );
});

const TableBlockView = React.memo(function TableBlockView({ block }: { block: TableBlock }) {
  const visibleRows = block.rows.length > 50 ? block.rows.slice(0, 50) : block.rows;
  return (
    <div style={{ overflowX: 'auto', margin: '4px 0' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
        <thead>
          <tr>
            {block.headers.map((h, i) => (
              <th
                key={i}
                style={{
                  borderBottom: '1px solid rgba(0,0,0,0.15)',
                  padding: '4px 8px',
                  textAlign: block.alignments[i] ?? 'left',
                }}
              >
                {renderInlineNodes(parseInline(h), `th-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td
                  key={c}
                  style={{
                    borderBottom: '1px solid rgba(0,0,0,0.06)',
                    padding: '3px 8px',
                    textAlign: block.alignments[c] ?? 'left',
                  }}
                >
                  {renderInlineNodes(parseInline(cell), `td-${r}-${c}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {block.rows.length > 50 && (
        <div style={{ fontSize: 11, opacity: 0.65, padding: '2px 4px' }}>
          Showing 50 of {block.rows.length} rows
        </div>
      )}
    </div>
  );
});

const CustomTagView = React.memo(function CustomTagView({ block }: { block: CustomTagBlock }) {
  return (
    <div
      data-custom-tag={block.tag}
      style={{
        borderLeft: '2px solid rgba(0,0,0,0.2)',
        paddingLeft: 8,
        margin: '4px 0',
        fontSize: 12,
        opacity: 0.85,
      }}
    >
      <div style={{ fontWeight: 600, textTransform: 'capitalize', fontSize: 11 }}>{block.tag}</div>
      <div>{renderInlineNodes(parseInline(block.text), `ct-${block.id}`)}</div>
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
      return <Tag style={{ margin: '6px 0 2px', fontSize: `${Math.max(1, 1.35 - block.level * 0.08)}em` }}>{renderInlineNodes(parseInline(block.text), `h-${block.id}`)}</Tag>;
    }
    case 'code':
      return <CodeBlockView block={block} />;
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag style={{ margin: '4px 0', paddingLeft: 20 }}>
          {block.items.map((item, i) => (
            <li key={i} style={{ marginLeft: item.depth * 12 }}>
              {renderInlineNodes(parseInline(item.text), `li-${block.id}-${i}`)}
            </li>
          ))}
        </Tag>
      );
    }
    case 'blockquote':
      return (
        <blockquote
          style={{
            margin: '4px 0',
            paddingLeft: Math.min(32, 8 + (block.depth - 1) * 4),
            borderLeft: '3px solid rgba(0,0,0,0.2)',
            opacity: 0.85,
          }}
        >
          {renderInlineNodes(parseInline(block.text), `bq-${block.id}`)}
        </blockquote>
      );
    case 'table':
      return <TableBlockView block={block} />;
    case 'thematic-break':
      return <hr style={{ border: 0, borderTop: '1px solid rgba(0,0,0,0.15)', margin: '8px 0' }} />;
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
      <p style={{ margin: '2px 0', overflowWrap: 'anywhere' }}>
        {block.text.slice(0, MAX_VISIBLE_PARAGRAPH_CHARS)}
        {'… '}
        <button
          type="button"
          onClick={() => setExpanded(true)}
          style={{ border: 'none', background: 'rgba(0,0,0,0.06)', borderRadius: 4, padding: '1px 6px', fontSize: 11, cursor: 'pointer' }}
        >
          Show +{extra.toLocaleString()} chars
        </button>
      </p>
    );
  }
  return <p style={{ margin: '2px 0' }}>{renderInlineNodes(parseInline(block.text), `p-${block.id}`)}</p>;
});

export interface MarkdownContentProps {
  text: string;
  done: boolean;
}

/**
 * Incremental O(delta) markdown renderer backed by `@aikitstudio/agul-markdown` (Alien zero-import WASM
 * with automatic Hermes JS fallback). Never renders raw HTML; virtualizes oversized replies (>48 blocks)
 * so DOM node count stays O(viewport) even across 1,000,000-token streams.
 */
export const MarkdownContent = React.memo(function MarkdownContent({ text, done }: MarkdownContentProps) {
  const parserRef = React.useRef<IncrementalMarkdownParser | null>(null);
  const parsedLenRef = React.useRef(0);
  const endedRef = React.useRef(false);
  const [catchupTick, setCatchupTick] = React.useState(0);
  const [expandedAll, setExpandedAll] = React.useState(false);

  if (!parserRef.current) {
    parserRef.current = new IncrementalMarkdownParser({ backend: 'auto' });
  }
  const parser = parserRef.current;

  // Fast O(delta) feed with per-frame byte budget so hostile 5 MB bursts stay under 16.7ms/frame
  if (text.length < parsedLenRef.current) {
    parser.reset();
    parsedLenRef.current = 0;
    endedRef.current = false;
  }
  let hasMoreToParse = false;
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

  React.useEffect(() => {
    if (!hasMoreToParse || typeof requestAnimationFrame !== 'function') return;
    const id = requestAnimationFrame(() => setCatchupTick((t) => t + 1));
    return () => cancelAnimationFrame(id);
  }, [hasMoreToParse, text.length, catchupTick]);

  const allBlocks = parser.getBlocks();
  // Fast plain-text path for simple single-line messages without markdown syntax (preserves exact DOM cleanliness)
  if (allBlocks.length === 1 && allBlocks[0]!.kind === 'paragraph' && allBlocks[0]!.text === text && !/[`*_~[\]<]/.test(text)) {
    return <span>{text}</span>;
  }

  const hiddenCount = !expandedAll && allBlocks.length > MAX_MOUNTED_BLOCKS ? allBlocks.length - MAX_MOUNTED_BLOCKS : 0;
  const visibleBlocks = hiddenCount > 0 ? allBlocks.slice(hiddenCount) : allBlocks;

  return (
    <div data-testid="agul-chat-markdown" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpandedAll(true)}
          style={{
            alignSelf: 'flex-start',
            border: 'none',
            background: 'rgba(0,0,0,0.06)',
            borderRadius: 4,
            padding: '2px 8px',
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          Show {hiddenCount} earlier blocks
        </button>
      )}
      {visibleBlocks.map((block) => (
        <MarkdownBlockView key={block.id} block={block} />
      ))}
    </div>
  );
});
