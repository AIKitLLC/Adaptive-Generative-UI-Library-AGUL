import { useCallback, useEffect, useReducer, useRef } from 'react';
import { Alert, ConfigProvider, Typography } from 'antd';
import type { Reply } from '../genui/reply.js';
import { answer, seededChat } from './agent.js';
import { chatReducer } from './threads.js';
import { ThreadList } from './ThreadList.js';
import { ThreadView } from './ThreadView.js';
import '../genui/genui.css';
import './chat.css';

/** How long the mock agent "thinks": long enough to switch threads and watch the unread badge. */
const AGENT_DELAY_MS = 1200;

/** A chat app with several threads, where the agent can answer with a form that AGUL draws in the thread. */
export function ChatDemo() {
  const [state, dispatch] = useReducer(chatReducer, undefined, seededChat);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const send = useCallback((threadId: string, text: string) => {
    dispatch({ type: 'user', threadId, text });
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      dispatch({ type: 'agent', threadId, message: answer(text) });
    }, AGENT_DELAY_MS);
    timers.current.add(timer);
  }, []);

  const confirmed = useCallback(
    (threadId: string, messageId: string, reply: Reply) => dispatch({ type: 'confirmed', threadId, messageId, reply }),
    [],
  );

  return (
    <ConfigProvider theme={{ token: { colorPrimary: '#4f46e5', borderRadius: 10 } }}>
      <main className="chat-app">
        <header className="chat-app__head">
          <Typography.Title level={3}>Chat threads with forms inside</Typography.Title>
          <Alert
            type="info"
            showIcon
            title="Demo only. The agent is a set of keyword rules and every app is mocked: nothing leaves this page."
          />
        </header>
        <div className="chat-app__body">
          <ThreadList
            threads={state.threads}
            activeId={state.activeId}
            onOpen={(threadId) => dispatch({ type: 'open', threadId })}
            onNew={() => dispatch({ type: 'new' })}
          />
          <div className="chat-app__threads">
            {state.threads.map((thread) => (
              <ThreadView
                key={thread.id}
                thread={thread}
                hidden={thread.id !== state.activeId}
                onDraft={(text) => dispatch({ type: 'draft', threadId: thread.id, text })}
                onSend={(text) => send(thread.id, text)}
                onConfirmed={(messageId, reply) => confirmed(thread.id, messageId, reply)}
              />
            ))}
          </div>
        </div>
      </main>
    </ConfigProvider>
  );
}
