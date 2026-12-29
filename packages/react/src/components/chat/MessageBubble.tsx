import React, { type ReactNode } from 'react';
import { Avatar, Button, Collapse } from 'antd';
import { ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { ChatMessage, ChatRole, ToolPart } from '@aikitstudio/agul-chat';
import { useChatColors } from './chat-colors.js';
import { ErrorLine } from './ErrorLine.js';
import { MarkdownContent } from './MarkdownContent.js';
import { Muted } from './Muted.js';
import { ToolCallCard } from './ToolCallCard.js';

const MAX_INLINE_TOOLS = 20;

export interface BubbleProps {
  role: ChatRole;
  children?: ReactNode;
  error?: boolean;
  /** Still being written: assistive tech waits for it to finish instead of reading half a sentence. */
  busy?: boolean;
}

/** The row and bubble every message sits in. The test ids are the ones ChatView always had. */
export const Bubble = React.memo(function Bubble({ role, children, error, busy }: BubbleProps) {
  const mine = role === 'user';
  const { bubble } = useChatColors();
  return (
    <div
      data-testid={`agul-chat-message-${mine ? 'user' : 'assistant'}`}
      aria-busy={busy || undefined}
      style={{ display: 'flex', gap: 8, flexDirection: mine ? 'row-reverse' : 'row' }}
    >
      <Avatar size="small" icon={mine ? <UserOutlined /> : <RobotOutlined />} />
      <div
        style={{
          maxWidth: '75%',
          minWidth: 0,
          padding: '8px 12px',
          borderRadius: 12,
          whiteSpace: 'pre-wrap',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          background: bubble[error ? 'error' : mine ? 'mine' : 'theirs'],
        }}
      >
        {children}
      </div>
    </div>
  );
});

/** The failure of a run with its way out, so a failed send is one press from trying again. */
export const RunError = React.memo(function RunError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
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
    let totalTools = 0;
    for (let i = 0; i < rawParts.length; i += 1) {
      if (rawParts[i]!.type === 'tool') totalTools += 1;
    }
    const virtualizeTools = !showAllTools && totalTools > MAX_INLINE_TOOLS;
    const compactTools = totalTools > MAX_INLINE_TOOLS;
    const out: ReactNode[] = [];
    let seenTools = 0;
    let hidden = 0;
    const tailThreshold = totalTools - MAX_INLINE_TOOLS;

    for (let index = 0; index < rawParts.length; index += 1) {
      const part = rawParts[index]!;
      if (part.type === 'text') {
        if (part.text) {
          out.push(<MarkdownContent key={`t-${part.id}-${index}`} text={part.text} done={part.done} />);
        }
        continue;
      }
      if (part.type === 'reasoning') {
        if (!part.text) continue;
        out.push(
          <Collapse
            key={`r-${part.id}-${index}`}
            size="small"
            ghost
            data-testid="agul-chat-reasoning"
            items={[{ key: 'reasoning', label: <Muted>Reasoning</Muted>, children: <Muted>{part.text}</Muted> }]}
          />,
        );
        continue;
      }
      if (part.type === 'tool') {
        const toolIdx = seenTools;
        seenTools += 1;
        // Always mount pending approvals + the latest window of tools
        const keep = !virtualizeTools || toolIdx >= tailThreshold || (part as ToolPart).state === 'approval-requested';
        if (!keep) {
          hidden += 1;
          continue;
        }
        out.push(<ToolCallCard key={part.toolCallId} tool={part} onAnswer={onAnswer} compact={compactTools} />);
      }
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
