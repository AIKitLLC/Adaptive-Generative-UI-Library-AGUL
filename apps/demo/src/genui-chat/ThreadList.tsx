import { Badge, Button } from 'antd';
import { LoadingOutlined, PlusOutlined } from '@ant-design/icons';
import { lastLine, type Thread } from './threads.js';

interface ThreadListProps {
  threads: Thread[];
  activeId: string;
  onOpen: (threadId: string) => void;
  onNew: () => void;
}

/** Every conversation, newest activity first, with what was said last and how many replies are unread. */
export function ThreadList({ threads, activeId, onOpen, onNew }: ThreadListProps) {
  return (
    <nav className="chat-threads" aria-label="Conversations">
      <Button block icon={<PlusOutlined />} onClick={onNew} data-testid="chat-new">
        New chat
      </Button>
      <ul className="chat-threads__list">
        {threads.map((thread) => (
          <li key={thread.id}>
            <button
              type="button"
              className={`chat-thread${thread.id === activeId ? ' chat-thread--active' : ''}`}
              onClick={() => onOpen(thread.id)}
              aria-current={thread.id === activeId ? 'true' : undefined}
              data-testid="chat-thread"
            >
              <span className="chat-thread__top">
                <span className="chat-thread__title">{thread.title}</span>
                {thread.typing ? <LoadingOutlined /> : <Badge count={thread.unread} size="small" />}
              </span>
              <span className="chat-thread__last">{lastLine(thread)}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
