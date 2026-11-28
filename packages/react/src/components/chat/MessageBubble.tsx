import type { ReactNode } from 'react';
import { Avatar, Collapse, Typography } from 'antd';
import { RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { ChatMessage, ChatRole } from '@aikitstudio/agul-chat';
import { ToolCallCard } from './ToolCallCard.js';

export interface BubbleProps {
  role: ChatRole;
  children?: ReactNode;
  error?: boolean;
}

/** The row and bubble every message sits in. The test ids are the ones ChatView always had. */
export function Bubble({ role, children, error }: BubbleProps) {
  const mine = role === 'user';
  return (
    <div data-testid={`agul-chat-message-${mine ? 'user' : 'assistant'}`} style={{ display: 'flex', gap: 8, flexDirection: mine ? 'row-reverse' : 'row' }}>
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
          background: error ? '#fff2f0' : mine ? '#e6f4ff' : '#f5f5f5',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export interface MessageBubbleProps {
  message: ChatMessage;
  /** The failure of this message's run, shown under what arrived before it. */
  errorText?: string;
  /** The reply is still coming and has nothing to show yet. */
  pending?: boolean;
  onAnswer: (approvalId: string, approved: boolean) => void;
}

/** One message with its parts in order: text, reasoning (folded), tool calls with their approvals. */
export function MessageBubble({ message, errorText, pending, onAnswer }: MessageBubbleProps) {
  const parts = message.parts.flatMap((part, index) => {
    if (part.type === 'text') return part.text ? [<span key={index}>{part.text}</span>] : [];
    if (part.type === 'reasoning') {
      if (!part.text) return [];
      return [
        <Collapse
          key={index}
          size="small"
          ghost
          data-testid="agul-chat-reasoning"
          items={[{ key: 'reasoning', label: <Typography.Text type="secondary">Reasoning</Typography.Text>, children: <Typography.Text type="secondary">{part.text}</Typography.Text> }]}
        />,
      ];
    }
    if (part.type === 'tool') return [<ToolCallCard key={part.toolCallId} tool={part} onAnswer={onAnswer} />];
    return [];
  });
  return (
    <Bubble role={message.role} error={errorText !== undefined && parts.length === 0}>
      {parts}
      {pending && parts.length === 0 && <Typography.Text type="secondary">…</Typography.Text>}
      {errorText !== undefined && (
        <Typography.Text type={parts.length > 0 ? 'danger' : undefined} data-testid="agul-chat-error">
          {errorText}
        </Typography.Text>
      )}
      {message.stopped && (
        <Typography.Text type="secondary" italic data-testid="agul-chat-stopped">
          Stopped, so this reply may be cut short
        </Typography.Text>
      )}
    </Bubble>
  );
}
