import { Avatar } from 'antd';
import { CheckCircleFilled, MinusCircleOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { Reply } from '../genui/reply.js';
import type { Message } from './threads.js';
import { FormMessage } from './FormMessage.js';

function ReplyLines({ reply }: { reply: Reply }) {
  if (reply.lines.length === 0) return null;
  return (
    <ul className="chat-reply">
      {reply.lines.map((line, index) => (
        <li key={index} className={line.done ? '' : 'chat-reply__skipped'}>
          {line.done ? <CheckCircleFilled className="chat-reply__ok" /> : <MinusCircleOutlined />}
          <span>{line.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** One message: the user's text, the agent's text, or a form the agent sent. */
export function MessageItem({ message, onConfirmed }: { message: Message; onConfirmed: (messageId: string, reply: Reply) => void }) {
  const mine = message.role === 'user';
  return (
    <div className={`chat-msg chat-msg--${message.role}`} data-testid={`chat-msg-${message.role}`}>
      <Avatar size="small" icon={mine ? <UserOutlined /> : <RobotOutlined />} className="chat-msg__avatar" />
      <div className="chat-msg__body">
        {message.kind === 'ui' ? (
          <>
            <div className="chat-bubble">{message.intro}</div>
            <FormMessage scenarioId={message.scenarioId} done={message.done} onConfirmed={(reply) => onConfirmed(message.id, reply)} />
          </>
        ) : (
          <div className="chat-bubble">
            {message.text}
            {message.role === 'agent' && message.reply && <ReplyLines reply={message.reply} />}
          </div>
        )}
      </div>
    </div>
  );
}
