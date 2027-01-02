import React, { type ReactNode } from 'react';
import { Button } from 'antd';
import { ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { ChatMessage, ChatRole, FilePart, SourcePart, ToolPart } from '@aikitstudio/agul-chat';
import { sanitizeUrl } from '@aikitstudio/agul-markdown';
import { MessageActions, type MessageFeedback } from '../../primitives/MessageActions.js';
import { ThoughtChain } from '../../primitives/ThoughtChain.js';
import { ensurePrimitiveStyles } from '../../primitives/styles.js';
import { ChatColorsContext, useChatColors } from './chat-colors.js';
import { ErrorLine } from './ErrorLine.js';
import { MarkdownContent, type CustomTagRenderer } from './MarkdownContent.js';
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
const PART_CHIP_STYLE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 8px',
  borderRadius: 6,
  border: '1px solid rgba(128,128,128,0.28)',
  fontSize: 12,
  lineHeight: 1.3,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
};

function renderFilePart(part: FilePart, index: number): ReactNode {
  const safeHref = part.url ? sanitizeUrl(part.url) : '';
  const label = part.name || part.mediaType || 'Attachment';
  const meta = part.name && part.mediaType ? ` (${part.mediaType})` : '';
  return (
    <div key={`f-${part.id}-${index}`} data-testid="agul-chat-file" style={PART_CHIP_STYLE}>
      {safeHref ? (
        <a href={safeHref} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : (
        <span>{label}</span>
      )}
      {meta && <span style={{ opacity: 0.7 }}>{meta}</span>}
    </div>
  );
}

function renderSourcePart(part: SourcePart, index: number): ReactNode {
  const safeHref = part.url ? sanitizeUrl(part.url) : '';
  const label = part.title || safeHref || part.id;
  return (
    <div key={`s-${part.id}-${index}`} data-testid="agul-chat-source" style={PART_CHIP_STYLE}>
      {safeHref ? (
        <a href={safeHref} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : (
        <span>{label}</span>
      )}
      {part.mediaType && <span style={{ opacity: 0.7 }}>({part.mediaType})</span>}
    </div>
  );
}

export type ToolCallRenderer = (
  tool: ToolPart,
  helpers: { onAnswer: (approvalId: string, approved: boolean) => void },
) => ReactNode;

const CustomToolView = React.memo(function CustomToolView({
  tool,
  renderer,
  onAnswer,
}: {
  tool: ToolPart;
  renderer: ToolCallRenderer;
  onAnswer: (approvalId: string, approved: boolean) => void;
}) {
  return (
    <div data-testid="agul-chat-tool-custom" data-tool-name={tool.toolName}>
      {renderer(tool, { onAnswer })}
    </div>
  );
});

/** Per-message ErrorBoundary so a broken custom tool/tag renderer never crashes the conversation. */
class MessageErrorBoundary extends React.Component<
  { children: ReactNode; onError?: (error: Error) => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error): void {
    this.props.onError?.(error);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <ErrorLine testId="agul-chat-render-error">
          Failed to render message part: {this.state.error.message}
        </ErrorLine>
      );
    }
    return this.props.children;
  }
}

/** Accessible typing indicator respecting `prefers-reduced-motion: reduce`. */
export const TypingIndicator = React.memo(function TypingIndicator() {
  React.useEffect(() => {
    ensurePrimitiveStyles();
  }, []);
  return (
    <span className="agul-typing" role="status" aria-label="Assistant is typing" data-testid="agul-chat-typing">
      <span className="agul-typing-dot" aria-hidden="true" />
      <span className="agul-typing-dot" aria-hidden="true" />
      <span className="agul-typing-dot" aria-hidden="true" />
    </span>
  );
});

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
  /** True when this is the final assistant message in the thread (enables Regenerate). */
  isLastAssistant?: boolean;
  showActions?: boolean;
  toolRenderers?: Record<string, ToolCallRenderer>;
  customTagRenderers?: Record<string, CustomTagRenderer>;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry?: () => void;
  onCopy?: (messageId: string, text: string) => void;
  onFeedback?: (messageId: string, feedback: MessageFeedback) => void;
  onRegenerate?: (messageId: string) => void;
  onRenderError?: (error: Error) => void;
}

/**
 * One message with its parts in order: incremental markdown text, ThoughtChain reasoning, and tool calls
 * (custom `toolRenderers` or default `ToolCallCard`) wrapped in a per-message ErrorBoundary.
 * Virtualizes tool-call lists when a single message contains >20 tool calls (e.g. 10k tool storms),
 * keeping pending approvals and the active tail visible in O(1) DOM nodes.
 */
export const MessageBubble = React.memo(function MessageBubble({
  message,
  errorText,
  streaming,
  isLastAssistant,
  showActions = true,
  toolRenderers,
  customTagRenderers,
  onAnswer,
  onRetry,
  onCopy,
  onFeedback,
  onRegenerate,
  onRenderError,
}: MessageBubbleProps) {
  const [showAllTools, setShowAllTools] = React.useState(false);

  const { renderedParts, hiddenToolCount, copyText } = React.useMemo(() => {
    const rawParts = message.parts;
    // Fast path for single text-part messages (99% of streaming frames)
    if (rawParts.length === 1 && rawParts[0]!.type === 'text') {
      const part = rawParts[0]!;
      return {
        renderedParts: part.text
          ? [<MarkdownContent key={`t-${part.id}-0`} text={part.text} done={part.done} customTagRenderers={customTagRenderers} />]
          : [],
        hiddenToolCount: 0,
        copyText: part.text,
      };
    }

    // Single-pass iteration via Symbol.iterator avoids O(N) Proxy `get`/`parseIdx` traps on 10k-tool chunked parts
    const kept: Array<{ order: number; kind: 'node' | 'tool'; node?: ReactNode; tool?: ToolPart }> = [];
    const tailRing: Array<{ order: number; tool: ToolPart } | undefined> | null = showAllTools ? null : new Array(MAX_INLINE_TOOLS);
    const textChunks: string[] = [];
    let totalTools = 0;
    let index = 0;
    for (const part of rawParts) {
      if (part.type === 'text') {
        if (part.text) {
          textChunks.push(part.text);
          kept.push({
            order: index,
            kind: 'node',
            node: <MarkdownContent key={`t-${part.id}-${index}`} text={part.text} done={part.done} customTagRenderers={customTagRenderers} />,
          });
        }
      } else if (part.type === 'reasoning') {
        if (part.text) {
          kept.push({
            order: index,
            kind: 'node',
            node: (
              <ThoughtChain
                key={`r-${part.id}-${index}`}
                testId="agul-chat-reasoning"
                text={part.text}
                streaming={!!streaming && !part.done}
              />
            ),
          });
        }
      } else if (part.type === 'file') {
        kept.push({ order: index, kind: 'node', node: renderFilePart(part, index) });
      } else if (part.type === 'source') {
        kept.push({ order: index, kind: 'node', node: renderSourcePart(part, index) });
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
      if (item.kind === 'node') {
        out[i] = item.node;
      } else {
        const tool = item.tool!;
        const custom = toolRenderers?.[tool.toolName];
        out[i] = custom ? (
          <MessageErrorBoundary key={tool.toolCallId} onError={onRenderError}>
            <CustomToolView tool={tool} renderer={custom} onAnswer={onAnswer} />
          </MessageErrorBoundary>
        ) : (
          <ToolCallCard key={tool.toolCallId} tool={tool} onAnswer={onAnswer} compact={compactTools} />
        );
      }
    }
    return { renderedParts: out, hiddenToolCount: hidden, copyText: textChunks.join('\n\n') };
  }, [message.parts, onAnswer, showAllTools, toolRenderers, customTagRenderers, streaming, onRenderError]);

  const handleCopy = React.useCallback(
    (text: string) => {
      onCopy?.(message.id, text);
    },
    [onCopy, message.id],
  );

  const handleFeedback = React.useCallback(
    (value: MessageFeedback) => {
      onFeedback?.(message.id, value);
    },
    [onFeedback, message.id],
  );

  const handleRegenerate = React.useCallback(() => {
    onRegenerate?.(message.id);
  }, [onRegenerate, message.id]);

  const failed = errorText !== undefined;
  const silent = !streaming && !failed && !message.stopped && renderedParts.length === 0 && hiddenToolCount === 0 && message.role === 'assistant';
  const showBar =
    showActions &&
    message.role === 'assistant' &&
    !streaming &&
    !failed &&
    (copyText.length > 0 || (isLastAssistant && !!onRegenerate) || !!onFeedback);

  const body = (
    <>
      {hiddenToolCount > 0 && (
        <Button size="small" type="dashed" onClick={() => setShowAllTools(true)} data-testid="agul-chat-tools-collapsed">
          Show {hiddenToolCount.toLocaleString()} earlier tool calls
        </Button>
      )}
      {renderedParts}
      {streaming && renderedParts.length === 0 && hiddenToolCount === 0 && <TypingIndicator />}
      {silent && <Muted testId="agul-chat-empty-reply">The agent finished without a text reply</Muted>}
      {failed && <RunError text={errorText} onRetry={onRetry} />}
      {message.stopped && (
        <Muted italic testId="agul-chat-stopped">
          Stopped, so this reply may be cut short
        </Muted>
      )}
      {showBar && (
        <MessageActions
          copyText={copyText || undefined}
          onCopy={onCopy ? handleCopy : undefined}
          onRegenerate={isLastAssistant && onRegenerate ? handleRegenerate : undefined}
          onFeedback={onFeedback ? handleFeedback : undefined}
        />
      )}
    </>
  );

  return (
    <Bubble role={message.role} error={failed && renderedParts.length === 0} busy={streaming}>
      {customTagRenderers ? <MessageErrorBoundary onError={onRenderError}>{body}</MessageErrorBoundary> : body}
    </Bubble>
  );
});
