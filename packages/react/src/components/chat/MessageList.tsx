import React from 'react';
import { Empty, Typography } from 'antd';
import type { ChatError, ChatMessage, ChatStatus } from '@aikitstudio/agul-chat';
import { Bubble, MessageBubble } from './MessageBubble.js';

export interface MessageListProps {
  messages: ChatMessage[];
  status: ChatStatus;
  error?: ChatError;
  emptyText: string;
  onAnswer: (approvalId: string, approved: boolean) => void;
}

/**
 * The conversation. A failed run shows on its own reply when the server names it, else as a reply of its own,
 * so the user always sees what went wrong where the answer would have been.
 */
export function MessageList({ messages, status, error, emptyText, onAnswer }: MessageListProps) {
  const bottomRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    // Newer Chromium returns a Promise from scrollIntoView; returning it would make React call it as a cleanup.
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, status]);

  const busy = status === 'submitted' || status === 'streaming';
  const last = messages.at(-1);
  const failed = status === 'error' ? error : undefined;
  const ownedError = failed?.messageId !== undefined && messages.some((message) => message.id === failed.messageId);

  return (
    <div
      data-testid="agul-chat-messages"
      aria-live="polite"
      style={{ minHeight: 280, maxHeight: '55vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12, padding: 4 }}
    >
      {messages.length === 0 && !failed ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
      ) : (
        messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            errorText={ownedError && message.id === failed!.messageId ? failed!.message : undefined}
            pending={busy && message === last && message.role === 'assistant'}
            onAnswer={onAnswer}
          />
        ))
      )}
      {busy && last?.role !== 'assistant' && (
        <Bubble role="assistant">
          <Typography.Text type="secondary">…</Typography.Text>
        </Bubble>
      )}
      {failed && !ownedError && (
        <Bubble role="assistant" error>
          <span data-testid="agul-chat-error">{failed.message}</span>
        </Bubble>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
