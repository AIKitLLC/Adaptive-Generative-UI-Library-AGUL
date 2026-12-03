import { useEffect, useRef } from 'react';
import { Empty, Typography } from 'antd';
import type { Reply } from '../genui/reply.js';
import type { Thread } from './threads.js';
import { MessageItem } from './MessageItem.js';
import { Composer } from './Composer.js';
import { HELP } from './agent.js';

interface ThreadViewProps {
  thread: Thread;
  hidden: boolean;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
  onConfirmed: (messageId: string, reply: Reply) => void;
}

/**
 * One conversation. Every thread stays mounted and only the open one shows.
 * Why: a form half filled in one thread must still be there after a look at another thread.
 */
export function ThreadView({ thread, hidden, onDraft, onSend, onConfirmed }: ThreadViewProps) {
  const bottom = useRef<HTMLDivElement>(null);
  const count = thread.messages.length;
  useEffect(() => {
    // a statement, not an arrow return: newer Chromium returns a Promise from scrollIntoView
    if (!hidden) bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [count, thread.typing, hidden]);

  return (
    <section className="chat-thread-view" hidden={hidden} data-testid="chat-thread-view" data-thread={thread.id}>
      <header className="chat-thread-view__head">
        <Typography.Text strong>{thread.title}</Typography.Text>
      </header>
      <div className="chat-messages" data-testid="chat-messages">
        {count === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={HELP} />
        ) : (
          thread.messages.map((message) => <MessageItem key={message.id} message={message} onConfirmed={onConfirmed} />)
        )}
        {thread.typing && (
          <div className="chat-typing" data-testid="chat-typing">
            Thinking…
          </div>
        )}
        <div ref={bottom} />
      </div>
      <Composer draft={thread.draft} busy={thread.typing} showSuggestions={count === 0} onDraft={onDraft} onSend={onSend} />
    </section>
  );
}
