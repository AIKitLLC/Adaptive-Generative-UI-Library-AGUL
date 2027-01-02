import React, { type ReactNode } from 'react';
import { Button, Empty } from 'antd';
import { ArrowDownOutlined } from '@ant-design/icons';
import type { ChatError, ChatMessage, ChatStatus } from '@aikitstudio/agul-chat';
import { PromptChips, type PromptSuggestion } from '../../primitives/PromptChips.js';
import type { MessageFeedback } from '../../primitives/MessageActions.js';
import type { CustomTagRenderer } from './MarkdownContent.js';
import { Bubble, MessageBubble, RunError, TypingIndicator, type ToolCallRenderer } from './MessageBubble.js';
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
  /** True when older turns exist in an external cold archive (e.g. `createColdTurnArchive`) beyond `messages`. */
  hasEarlier?: boolean;
  /** Lazily hydrates older archived turns when the reader scrolls to the top or presses "Show earlier messages". */
  onLoadEarlier?: () => void | Promise<void>;
  toolRenderers?: Record<string, ToolCallRenderer>;
  customTagRenderers?: Record<string, CustomTagRenderer>;
  suggestions?: readonly PromptSuggestion[];
  onSelectSuggestion?: (prompt: string) => void;
  showMessageActions?: boolean;
  onCopy?: (messageId: string, text: string) => void;
  onFeedback?: (messageId: string, feedback: MessageFeedback) => void;
  onRegenerate?: (messageId: string) => void;
  onRenderError?: (error: Error) => void;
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
 * across 10M-token marathons while allowing on-demand expansion and optional cold-archive hydration
 * when scrolling up.
 */
export const MessageList = React.memo(function MessageList({
  messages,
  status,
  error,
  emptyText,
  onAnswer,
  onRetry,
  hasEarlier,
  onLoadEarlier,
  toolRenderers,
  customTagRenderers,
  suggestions,
  onSelectSuggestion,
  showMessageActions = true,
  onCopy,
  onFeedback,
  onRegenerate,
  onRenderError,
}: MessageListProps) {
  const busy = status === 'submitted' || status === 'streaming';
  const firstId = messages[0]?.id;
  const [windowState, setWindowState] = React.useState({
    size: DEFAULT_VISIBLE_WINDOW,
    firstId,
  });
  if (firstId !== windowState.firstId) {
    const prevFirst = windowState.firstId;
    const isPrepend =
      prevFirst !== undefined && firstId !== undefined && messages.some((m) => m.id === prevFirst);
    setWindowState({
      size: isPrepend ? Math.max(windowState.size, messages.length) : windowState.size,
      firstId,
    });
  }
  const windowSize = windowState.size;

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
  const canLoadExternal = hiddenCount === 0 && Boolean(hasEarlier && onLoadEarlier);

  const pagingRef = React.useRef({
    loadingExternal: false,
    prependAnchorHeight: 0,
    firstId: undefined as string | undefined,
  });

  // Preserve viewport anchor only when older archived turns are prepended at the top (zero DOM reads during streaming)
  React.useLayoutEffect(() => {
    const p = pagingRef.current;
    const prevFirst = p.firstId;
    p.firstId = firstId;
    if (p.prependAnchorHeight > 0 && prevFirst !== undefined && firstId !== prevFirst) {
      const box = listRef.current;
      const delta = box ? box.scrollHeight - p.prependAnchorHeight : 0;
      p.prependAnchorHeight = 0;
      if (box && delta > 0) box.scrollTop += delta;
    }
  }, [firstId, listRef]);

  const totalMessages = messages.length;
  const triggerLoadEarlier = React.useCallback(() => {
    if (hiddenCount > 0) {
      setWindowState((prev) => ({ ...prev, size: Math.min(totalMessages, prev.size + DEFAULT_VISIBLE_WINDOW) }));
      return;
    }
    const p = pagingRef.current;
    if (canLoadExternal && onLoadEarlier && !p.loadingExternal) {
      const box = listRef.current;
      p.prependAnchorHeight = box ? box.scrollHeight : 0;
      p.loadingExternal = true;
      try {
        const result = onLoadEarlier();
        if (result && typeof (result as PromiseLike<void>).then === 'function') {
          void Promise.resolve(result)
            .catch(() => {
              pagingRef.current.prependAnchorHeight = 0;
            })
            .finally(() => {
              pagingRef.current.loadingExternal = false;
            });
        } else {
          p.loadingExternal = false;
        }
      } catch {
        p.prependAnchorHeight = 0;
        p.loadingExternal = false;
      }
    }
  }, [hiddenCount, totalMessages, canLoadExternal, onLoadEarlier, listRef]);

  const handleScroll = React.useCallback(() => {
    onScroll();
    const box = listRef.current;
    if (box && box.scrollTop < 120 && (hiddenCount > 0 || canLoadExternal)) {
      triggerLoadEarlier();
    }
  }, [onScroll, listRef, hiddenCount, canLoadExternal, triggerLoadEarlier]);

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
          <div>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
            {suggestions && suggestions.length > 0 && onSelectSuggestion && (
              <PromptChips
                suggestions={suggestions}
                onSelect={onSelectSuggestion}
                style={{ alignItems: 'center', marginTop: 8 }}
              />
            )}
          </div>
        ) : (
          <>
            {(hiddenCount > 0 || canLoadExternal) && (
              <Button size="small" type="dashed" data-testid="agul-chat-load-earlier" onClick={triggerLoadEarlier}>
                {hiddenCount > 0 ? `Show earlier messages (${hiddenCount} hidden)` : 'Show earlier messages'}
              </Button>
            )}
            {visibleMessages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                errorText={ownedError && message.id === failed!.messageId ? failed!.message : undefined}
                streaming={busy && message === last && message.role === 'assistant'}
                isLastAssistant={message === last && message.role === 'assistant'}
                showActions={showMessageActions}
                toolRenderers={toolRenderers}
                customTagRenderers={customTagRenderers}
                onAnswer={onAnswer}
                onRetry={onRetry}
                onCopy={onCopy}
                onFeedback={onFeedback}
                onRegenerate={onRegenerate}
                onRenderError={onRenderError}
              />
            ))}
            {!busy && suggestions && suggestions.length > 0 && onSelectSuggestion && (
              <PromptChips suggestions={suggestions} onSelect={onSelectSuggestion} style={{ marginTop: 4 }} />
            )}
          </>
        )}
        {busy && last?.role !== 'assistant' && (
          <Bubble role="assistant" busy>
            <TypingIndicator />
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
