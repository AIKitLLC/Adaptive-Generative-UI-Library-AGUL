import type { ReactNode } from 'react';
import { Avatar, Button, Collapse, Typography } from 'antd';
import { ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { ChatMessage, ChatRole } from '@aikitstudio/agul-chat';
import { useChatColors } from './chat-colors.js';
import { Muted } from './Muted.js';
import { ToolCallCard } from './ToolCallCard.js';

export interface BubbleProps {
  role: ChatRole;
  children?: ReactNode;
  error?: boolean;
  /** Still being written: assistive tech waits for it to finish instead of reading half a sentence. */
  busy?: boolean;
}

/** The row and bubble every message sits in. The test ids are the ones ChatView always had. */
export function Bubble({ role, children, error, busy }: BubbleProps) {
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
}

/** The failure of a run with its way out, so a failed send is one press from trying again. */
export function RunError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
      <Typography.Text type="danger" data-testid="agul-chat-error">
        {text}
      </Typography.Text>
      {onRetry && (
        <Button icon={<ReloadOutlined />} onClick={onRetry} data-testid="agul-chat-retry">
          Retry
        </Button>
      )}
    </div>
  );
}

export interface MessageBubbleProps {
  message: ChatMessage;
  /** The failure of this message's run, shown under what arrived before it. */
  errorText?: string;
  /** The reply is still coming. */
  streaming?: boolean;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry?: () => void;
}

/** One message with its parts in order: text, reasoning (folded), tool calls with their approvals. */
export function MessageBubble({ message, errorText, streaming, onAnswer, onRetry }: MessageBubbleProps) {
  const parts = message.parts.flatMap((part, index) => {
    if (part.type === 'text') return part.text ? [<span key={index}>{part.text}</span>] : [];
    if (part.type === 'reasoning') {
      if (!part.text) return [];
      return [
        <Collapse key={index} size="small" ghost data-testid="agul-chat-reasoning" items={[{ key: 'reasoning', label: <Muted>Reasoning</Muted>, children: <Muted>{part.text}</Muted> }]} />,
      ];
    }
    if (part.type === 'tool') return [<ToolCallCard key={part.toolCallId} tool={part} onAnswer={onAnswer} />];
    return [];
  });
  const failed = errorText !== undefined;
  // a reply that ended with nothing to show still needs a line, or it reads as a broken bubble
  const silent = !streaming && !failed && !message.stopped && parts.length === 0 && message.role === 'assistant';
  return (
    <Bubble role={message.role} error={failed && parts.length === 0} busy={streaming}>
      {parts}
      {streaming && parts.length === 0 && <Muted>…</Muted>}
      {silent && <Muted testId="agul-chat-empty-reply">The agent finished without a text reply</Muted>}
      {failed && <RunError text={errorText} onRetry={onRetry} />}
      {message.stopped && (
        <Muted italic testId="agul-chat-stopped">
          Stopped, so this reply may be cut short
        </Muted>
      )}
    </Bubble>
  );
}
