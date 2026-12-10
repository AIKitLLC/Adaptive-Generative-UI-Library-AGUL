import React from 'react';
import { Alert, Button, Card, Collapse, Form, Input, Space } from 'antd';
import { SendOutlined, StopOutlined, ClearOutlined } from '@ant-design/icons';
import { buildApiUrl, type OperationPage } from '@aikitstudio/agul-core';
import { useAgulChat } from '@aikitstudio/agul-chat/react';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { useAgulRuntime } from '../runtime.js';
import { renderSchemaFields, schemaDefaults } from './FormView.js';
import { MessageList } from './chat/MessageList.js';
import { chatAccept, chatBody, chatFetch, chatProtocol, replyTextOf, sessionOf, settingsSchema } from './chat/chat-request.js';

/**
 * Conversation UI over a chat endpoint, on the agul-chat client: plain message-in / reply-out endpoints (SSE,
 * NDJSON, text or JSON), AG-UI agents and AI SDK streams, with tool calls and approvals shown as they happen.
 */
export function ChatView({ page }: { page: OperationPage }) {
  const binding = page.chat!;
  const { baseUrl, schemas, fetch: agulFetch } = useAgulRuntime();
  const plugins = useAgulPlugins();
  const [settings] = Form.useForm();
  const [draft, setDraft] = React.useState('');
  const [warning, setWarning] = React.useState<string | null>(null);
  const extra = React.useMemo(() => settingsSchema(page), [page]);
  // read by the client at request time, never during render
  const settingsRef = React.useRef<Record<string, unknown>>({});
  const sessionRef = React.useRef<string | undefined>(undefined);
  const fetcher = React.useMemo(() => chatFetch(agulFetch), [agulFetch]);

  const chat = useAgulChat({
    url: buildApiUrl(baseUrl, page.apiEndpoint),
    protocol: chatProtocol(page.stream),
    fetch: fetcher,
    init: { method: page.method.toUpperCase(), headers: { Accept: chatAccept(page.stream) } },
    body: (turn) => chatBody({ page, turn, settings: settingsRef.current, session: sessionRef.current }),
    onChunk: (chunk) => {
      const session = sessionOf(chunk, binding.sessionField);
      if (session) sessionRef.current = session;
    },
    replyText: (payload) => replyTextOf(payload, binding.replyPath),
  });
  const busy = chat.status === 'submitted' || chat.status === 'streaming';
  const { stop } = chat;
  // leaving the page stops a reply that is still running
  React.useEffect(() => stop, [stop]);

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    if (busy) {
      setWarning('Still replying — wait for the answer to finish or press Stop');
      return;
    }
    if (extra) {
      try {
        settingsRef.current = await settings.validateFields();
      } catch {
        setWarning('Fill in the required settings first');
        return;
      }
    }
    setDraft('');
    setWarning(null);
    await chat.send(text);
  };

  const reset = () => {
    sessionRef.current = undefined;
    setWarning(null);
    chat.reset();
  };

  return (
    <Card
      data-testid="agul-chat-view"
      title={page.label}
      extra={
        <Button size="small" icon={<ClearOutlined />} onClick={reset} disabled={chat.messages.length === 0}>
          New conversation
        </Button>
      }
      styles={{ body: { display: 'flex', flexDirection: 'column', gap: 12 } }}
    >
      {extra && (
        <Collapse
          size="small"
          items={[
            {
              key: 'settings',
              label: 'Settings',
              forceRender: true,
              children: (
                <Form form={settings} layout="vertical" initialValues={schemaDefaults(extra)} data-testid="agul-chat-settings">
                  {renderSchemaFields(extra, { schemas, plugins })}
                </Form>
              ),
            },
          ]}
        />
      )}

      <MessageList
        messages={chat.messages}
        status={chat.status}
        error={chat.error}
        emptyText={
          // the summary names the agent; the description is usually the hint on what to ask, so show both
          <span data-testid="agul-chat-empty">
            {page.summary || page.description ? (
              <>
                {page.summary}
                {page.summary && page.description && <br />}
                {page.description}
              </>
            ) : (
              'Start the conversation'
            )}
            <br />
            {/* the keyboard help once, here, where a phone's narrow placeholder would cut it off */}
            <span data-testid="agul-chat-keys" style={{ fontSize: 12 }}>
              Enter to send, Shift+Enter for a new line, Esc to stop
            </span>
          </span>
        }
        onAnswer={(approvalId, approved) => void chat.respondApproval(approvalId, approved)}
        onRetry={() => void chat.retry()}
      />

      {warning && <Alert type="warning" showIcon title={warning} closable={{ onClose: () => setWarning(null) }} />}

      <Space.Compact style={{ width: '100%' }}>
        <Input.TextArea
          value={draft}
          data-testid="agul-chat-input"
          placeholder="Type a message"
          aria-label="Message"
          autoSize={{ minRows: 1, maxRows: 6 }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && busy) {
              event.preventDefault();
              chat.stop();
            }
          }}
          onPressEnter={(event) => {
            if (!event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {/* one button that changes, so keyboard focus stays on it when a reply starts and ends */}
        <Button
          type={busy ? 'default' : 'primary'}
          icon={busy ? <StopOutlined /> : <SendOutlined />}
          onClick={busy ? chat.stop : () => void send()}
          data-testid={busy ? 'agul-chat-stop' : 'agul-chat-send'}
          style={{ height: 'auto', minHeight: 40 }}
        >
          {busy ? 'Stop' : 'Send'}
        </Button>
      </Space.Compact>
    </Card>
  );
}
