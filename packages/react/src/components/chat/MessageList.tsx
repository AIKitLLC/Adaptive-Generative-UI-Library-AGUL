import React, { type ReactNode } from 'react';
import { Button, Empty } from 'antd';
import { ArrowDownOutlined } from '@ant-design/icons';
import type { ChatError, ChatMessage, ChatStatus } from '@aikitstudio/agul-chat';
import { Bubble, MessageBubble, RunError } from './MessageBubble.js';
import { Muted } from './Muted.js';
import { runAnnouncement } from './run-announcement.js';
import { useStickToBottom } from './use-stick-to-bottom.js';
import { visuallyHidden } from './visually-hidden.js';

const VIRTUALIZE_THRESHOLD = 16;
const DEFAULT_VISIBLE_WINDOW = 12;

const WRAPPER_STYLE: React.CSSProperties = { position: 'relative' };
const SCROLL_BOX_STYLE: React.CSSProperties = {
  minHeight: 280,
  maxHeight: '55vh',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 4,
  contain: 'content',
};
const JUMP_BTN_STYLE: React.CSSProperties = {
  position: 'absolute',
  bottom: 8,
  left: '50%',
  transform: 'translateX(-50%)',
};

export interface MessageListProps {
  messages: ChatMessage[];
  status: ChatStatus;
  error?: ChatError;
  emptyText: ReactNode;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry?: () => void;
}

/** Announces a run once it ends, derived synchronously in the same commit to avoid a post-paint double render. */
function useAnnouncement(messages: ChatMessage[], status: ChatStatus, error?: ChatError) {
  const [state, setState] = React.useState({ status, text: '' });
  if (state.status !== status) {
    const said = runAnnouncement(state.status, status, messages, error);
    setState({ status, text: said ?? state.text });
  }
  return state.text;
}

/**
 * The conversation. Virtualizes long histories (>16 messages) so DOM node count stays O(viewport)
 * across 10M-token marathons while allowing on-demand expansion when scrolling up.
 */
export const MessageList = React.memo(function MessageList({ messages, status, error, emptyText, onAnswer, onRetry }: MessageListProps) {
  const busy = status === 'submitted' || status === 'streaming';
  const [windowSize, setWindowSize] = React.useState(DEFAULT_VISIBLE_WINDOW);

  // O(1)-amortized reverse scan without allocating a reversed copy of `messages`
  let userTurn: string | undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.role === 'user') {
      userTurn = messages[i]!.id;
      break;
    }
  }

  const { ref: listRef, onScroll, unseen, jump } = useStickToBottom<HTMLDivElement>(messages, status, userTurn);
  const announcement = useAnnouncement(messages, status, error);
  const last = messages.at(-1);
  const failed = status === 'error' ? error : undefined;
  const ownedError = failed?.messageId !== undefined && messages.some((message) => message.id === failed.messageId);

  const hiddenCount = messages.length > VIRTUALIZE_THRESHOLD ? Math.max(0, messages.length - windowSize) : 0;
  const visibleMessages = hiddenCount > 0 ? messages.slice(hiddenCount) : messages;

  const pagingRef = React.useRef({ hiddenCount, total: messages.length });
  pagingRef.current.hiddenCount = hiddenCount;
  pagingRef.current.total = messages.length;

  const handleScroll = React.useCallback(() => {
    onScroll();
    const box = listRef.current;
    if (box && pagingRef.current.hiddenCount > 0 && box.scrollTop < 120) {
      const total = pagingRef.current.total;
      setWindowSize((prev) => Math.min(total, prev + DEFAULT_VISIBLE_WINDOW));
    }
  }, [onScroll, listRef]);

  const handleLoadEarlier = React.useCallback(() => {
    const total = pagingRef.current.total;
    setWindowSize((prev) => Math.min(total, prev + DEFAULT_VISIBLE_WINDOW));
  }, []);

  return (
    <div style={WRAPPER_STYLE}>
      <div
        ref={listRef}
        onScroll={handleScroll}
        data-testid="agul-chat-messages"
        role="log"
        aria-label="Conversation"
        aria-live="off"
        aria-busy={busy || undefined}
        style={SCROLL_BOX_STYLE}
      >
        {messages.length === 0 && !failed ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
        ) : (
          <>
            {hiddenCount > 0 && (
              <Button size="small" type="dashed" data-testid="agul-chat-load-earlier" onClick={handleLoadEarlier}>
                Show earlier messages ({hiddenCount} hidden)
              </Button>
            )}
            {visibleMessages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                errorText={ownedError && message.id === failed!.messageId ? failed!.message : undefined}
                streaming={busy && message === last && message.role === 'assistant'}
                onAnswer={onAnswer}
                onRetry={onRetry}
              />
            ))}
          </>
        )}
        {busy && last?.role !== 'assistant' && (
          <Bubble role="assistant" busy>
            <Muted>…</Muted>
          </Bubble>
        )}
        {!busy && !failed && last?.role === 'user' && (
          <Bubble role="assistant">
            <Muted testId="agul-chat-empty-reply">The agent finished without a text reply</Muted>
          </Bubble>
        )}
        {failed && !ownedError && (
          <Bubble role="assistant" error>
            <RunError text={failed.message} onRetry={onRetry} />
          </Bubble>
        )}
      </div>
      {unseen && (
        <Button
          size="small"
          shape="round"
          icon={<ArrowDownOutlined />}
          onClick={jump}
          data-testid="agul-chat-new-messages"
          style={JUMP_BTN_STYLE}
        >
          New messages
        </Button>
      )}
      <div role="status" aria-live="polite" data-testid="agul-chat-announce" style={visuallyHidden}>
        {announcement}
      </div>
    </div>
  );
});
