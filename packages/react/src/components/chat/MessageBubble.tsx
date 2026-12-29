import React, { type ReactNode } from 'react';
import { Button, Collapse } from 'antd';
import { ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { ChatMessage, ChatRole, ToolPart } from '@aikitstudio/agul-chat';
import { ChatColorsContext, useChatColors } from './chat-colors.js';
import { ErrorLine } from './ErrorLine.js';
import { MarkdownContent } from './MarkdownContent.js';
import { Muted } from './Muted.js';
import { ToolCallCard } from './ToolCallCard.js';

const MAX_INLINE_TOOLS = 20;

const ROW_STYLE_MINE: React.CSSProperties = { display: 'flex', gap: 8, flexDirection: 'row-reverse' };
const ROW_STYLE_THEIRS: React.CSSProperties = { display: 'flex', gap: 8, flexDirection: 'row' };
const AVATAR_STYLE: React.CSSProperties = {
  width: 24,
  height: 24,
  borderRadius: '50%',
  background: 'rgba(0,0,0,0.25)',
  color: '#fff',
  fontSize: 14,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};
const BUBBLE_BASE_STYLE: React.CSSProperties = {
  maxWidth: '75%',
  minWidth: 0,
  padding: '8px 12px',
  borderRadius: 12,
  whiteSpace: 'pre-wrap',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};
const RUN_ERROR_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 };

/** Lightweight zero-ResizeObserver circular avatar matching antd `Avatar size="small"`. */
const BubbleAvatar = React.memo(function BubbleAvatar({ mine }: { mine: boolean }) {
  return (
    <span aria-hidden style={AVATAR_STYLE}>
      {mine ? <UserOutlined /> : <RobotOutlined />}
    </span>
  );
});

export interface BubbleProps {
  role: ChatRole;
  children?: ReactNode;
  error?: boolean;
  /** Still being written: assistive tech waits for it to finish instead of reading half a sentence. */
  busy?: boolean;
}

function BubbleFrame({ role, children, busy, background }: BubbleProps & { background: string }) {
  const mine = role === 'user';
  const bubbleStyle = React.useMemo(() => ({ ...BUBBLE_BASE_STYLE, background }), [background]);
  return (
    <div
      data-testid={`agul-chat-message-${mine ? 'user' : 'assistant'}`}
      aria-busy={busy || undefined}
      style={mine ? ROW_STYLE_MINE : ROW_STYLE_THEIRS}
    >
      <BubbleAvatar mine={mine} />
      <div style={bubbleStyle}>{children}</div>
    </div>
  );
}

function StandaloneBubble(props: BubbleProps) {
  const { bubble } = useChatColors();
  const mine = props.role === 'user';
  return <BubbleFrame {...props} background={bubble[props.error ? 'error' : mine ? 'mine' : 'theirs']} />;
}

/** The row and bubble every message sits in. The test ids are the ones ChatView always had. */
export const Bubble = React.memo(function Bubble(props: BubbleProps) {
  const ctx = React.useContext(ChatColorsContext);
  if (ctx) {
    const mine = props.role === 'user';
    return <BubbleFrame {...props} background={ctx.bubble[props.error ? 'error' : mine ? 'mine' : 'theirs']} />;
  }
  return <StandaloneBubble {...props} />;
});

/** The failure of a run with its way out, so a failed send is one press from trying again. */
export const RunError = React.memo(function RunError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div style={RUN_ERROR_STYLE}>
      <ErrorLine testId="agul-chat-error">{text}</ErrorLine>
      {onRetry && (
        <Button icon={<ReloadOutlined />} onClick={onRetry} data-testid="agul-chat-retry">
          Retry
        </Button>
      )}
    </div>
  );
});

export interface MessageBubbleProps {
  message: ChatMessage;
  /** The failure of this message's run, shown under what arrived before it. */
  errorText?: string;
  /** The reply is still coming. */
  streaming?: boolean;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry?: () => void;
}

/**
 * One message with its parts in order: incremental markdown text, reasoning (folded), and tool calls
 * with their approvals. Memoized so prior messages never re-render while a new turn streams.
 * Virtualizes tool-call lists when a single message contains >20 tool calls (e.g. 500-file edits or 10k tool storms),
 * always keeping pending approvals and the active tail visible in O(1) DOM nodes.
 */
export const MessageBubble = React.memo(function MessageBubble({ message, errorText, streaming, onAnswer, onRetry }: MessageBubbleProps) {
  const [showAllTools, setShowAllTools] = React.useState(false);

  const { renderedParts, hiddenToolCount } = React.useMemo(() => {
    const rawParts = message.parts;
    // Fast path for single text-part messages (99% of streaming frames)
    if (rawParts.length === 1 && rawParts[0]!.type === 'text') {
      const part = rawParts[0]!;
      return {
        renderedParts: part.text ? [<MarkdownContent key={`t-${part.id}-0`} text={part.text} done={part.done} />] : [],
        hiddenToolCount: 0,
      };
    }

    // Single-pass iteration via Symbol.iterator avoids O(N) Proxy `get`/`parseIdx` traps on 10k-tool chunked parts
    const kept: Array<{ order: number; kind: 'node' | 'tool'; node?: ReactNode; tool?: ToolPart }> = [];
    const tailRing: Array<{ order: number; tool: ToolPart } | undefined> | null = showAllTools ? null : new Array(MAX_INLINE_TOOLS);
    let totalTools = 0;
    let index = 0;
    for (const part of rawParts) {
      if (part.type === 'text') {
        if (part.text) kept.push({ order: index, kind: 'node', node: <MarkdownContent key={`t-${part.id}-${index}`} text={part.text} done={part.done} /> });
      } else if (part.type === 'reasoning') {
        if (part.text) {
          kept.push({
            order: index,
            kind: 'node',
            node: (
              <Collapse
                key={`r-${part.id}-${index}`}
                size="small"
                ghost
                data-testid="agul-chat-reasoning"
                items={[{ key: 'reasoning', label: <Muted>Reasoning</Muted>, children: <Muted>{part.text}</Muted> }]}
              />
            ),
          });
        }
      } else if (part.type === 'tool') {
        if (tailRing) {
          const slot = totalTools % MAX_INLINE_TOOLS;
          const evicted = tailRing[slot];
          if (evicted && evicted.tool.state === 'approval-requested') {
            kept.push({ order: evicted.order, kind: 'tool', tool: evicted.tool });
          }
          tailRing[slot] = { order: index, tool: part };
        } else {
          kept.push({ order: index, kind: 'tool', tool: part });
        }
        totalTools += 1;
      }
      index += 1;
    }

    const compactTools = totalTools > MAX_INLINE_TOOLS;
    let hidden = 0;
    if (tailRing) {
      const tailCount = Math.min(totalTools, MAX_INLINE_TOOLS);
      const tailStart = totalTools > MAX_INLINE_TOOLS ? totalTools % MAX_INLINE_TOOLS : 0;
      let pendingBeforeTail = 0;
      for (let i = 0; i < kept.length; i += 1) {
        if (kept[i]!.kind === 'tool') pendingBeforeTail += 1;
      }
      for (let k = 0; k < tailCount; k += 1) {
        const entry = tailRing[(tailStart + k) % MAX_INLINE_TOOLS]!;
        kept.push({ order: entry.order, kind: 'tool', tool: entry.tool });
      }
      if (kept.length > 1) kept.sort((a, b) => a.order - b.order);
      hidden = Math.max(0, totalTools - tailCount - pendingBeforeTail);
    }

    const out: ReactNode[] = new Array(kept.length);
    for (let i = 0; i < kept.length; i += 1) {
      const item = kept[i]!;
      out[i] =
        item.kind === 'node' ? (
          item.node
        ) : (
          <ToolCallCard key={item.tool!.toolCallId} tool={item.tool!} onAnswer={onAnswer} compact={compactTools} />
        );
    }
    return { renderedParts: out, hiddenToolCount: hidden };
  }, [message.parts, onAnswer, showAllTools]);

  const failed = errorText !== undefined;
  const silent = !streaming && !failed && !message.stopped && renderedParts.length === 0 && hiddenToolCount === 0 && message.role === 'assistant';
  return (
    <Bubble role={message.role} error={failed && renderedParts.length === 0} busy={streaming}>
      {hiddenToolCount > 0 && (
        <Button size="small" type="dashed" onClick={() => setShowAllTools(true)} data-testid="agul-chat-tools-collapsed">
          Show {hiddenToolCount.toLocaleString()} earlier tool calls
        </Button>
      )}
      {renderedParts}
      {streaming && renderedParts.length === 0 && hiddenToolCount === 0 && <Muted>…</Muted>}
      {silent && <Muted testId="agul-chat-empty-reply">The agent finished without a text reply</Muted>}
      {failed && <RunError text={errorText} onRetry={onRetry} />}
      {message.stopped && (
        <Muted italic testId="agul-chat-stopped">
          Stopped, so this reply may be cut short
        </Muted>
      )}
    </Bubble>
  );
});
