import React, { type ReactNode } from 'react';
import { Alert, Button, Card, Collapse, ConfigProvider, Form, Input, Space } from 'antd';
import { SendOutlined, StopOutlined, ClearOutlined } from '@ant-design/icons';
import type { OperationPage, SchemaObject } from '@aikitstudio/agul-core';
import { createChatClient, type ChatClient, type ChatTurn } from '@aikitstudio/agul-chat';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { useAgulChatRuntime } from '../runtime-context.js';
import { ChatColorsProvider } from './chat/chat-colors.js';
import { MessageList } from './chat/MessageList.js';
import { chatAccept, chatApiUrl, chatBody, chatFetch, chatProtocol, replyTextOf, sessionOf, settingsSchema } from './chat/chat-request.js';
import { chatSchemaDefaults, renderChatSettingsFields } from './chat/chat-settings-fields.js';

const COMPOSER_SPACE_STYLE: React.CSSProperties = { width: '100%' };
const SEND_BUTTON_STYLE: React.CSSProperties = { height: 'auto', minHeight: 40 };
const AUTO_SIZE = { minRows: 1, maxRows: 6 };
const CARD_STYLES = { body: { display: 'flex', flexDirection: 'column' as const, gap: 12 } };
const KEYS_STYLE: React.CSSProperties = { fontSize: 12 };
const COMPACT_HISTORY = { maxMessages: 24, maxTotalChars: 512_000 };
// Disables Ant Design's 5-second click WaveEffect DOMTimer which otherwise pins detached ChatView DOM trees after unmount
const DISABLED_WAVE = { disabled: true } as const;

interface ChatComposerProps {
  busy: boolean;
  onSend: (text: string, clearDraft: () => void) => void;
  onStop: () => void;
}

/**
 * Owns `draft` keystroke state locally so typing never re-renders `ChatView`, `Card`, `ChatSettings`,
 * or `ConnectedMessageList`.
 */
const ChatComposer = React.memo(function ChatComposer({ busy, onSend, onStop }: ChatComposerProps) {
  const [draft, setDraft] = React.useState('');
  const draftRef = React.useRef('');

  const clearDraft = React.useCallback(() => {
    draftRef.current = '';
    setDraft('');
  }, []);
  const submit = React.useCallback(() => {
    onSend(draftRef.current, clearDraft);
  }, [onSend, clearDraft]);

  const needsAutoSize = draft.length > 60 || draft.includes('\n');
  return (
    <Space.Compact style={COMPOSER_SPACE_STYLE}>
      <Input.TextArea
        value={draft}
        rows={1}
        data-testid="agul-chat-input"
        placeholder="Type a message"
        aria-label="Message"
        autoSize={needsAutoSize ? AUTO_SIZE : false}
        onChange={(event) => {
          const next = event.target.value;
          draftRef.current = next;
          setDraft(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && busy) {
            event.preventDefault();
            onStop();
          }
        }}
        onPressEnter={(event) => {
          if (!event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
      />
      {/* one button that changes, so keyboard focus stays on it when a reply starts and ends */}
      <Button
        type={busy ? 'default' : 'primary'}
        icon={busy ? <StopOutlined /> : <SendOutlined />}
        onClick={busy ? onStop : submit}
        data-testid={busy ? 'agul-chat-stop' : 'agul-chat-send'}
        style={SEND_BUTTON_STYLE}
      >
        {busy ? 'Stop' : 'Send'}
      </Button>
    </Space.Compact>
  );
});

/** Mounted only when the operation declares extra settings fields, avoiding unused FormStore allocations. */
const ChatSettings = React.memo(function ChatSettings({
  extra,
  validateRef,
}: {
  extra: SchemaObject;
  validateRef: React.RefObject<(() => Promise<Record<string, unknown>>) | null>;
}) {
  const { schemas } = useAgulChatRuntime();
  const plugins = useAgulPlugins();
  const [settings] = Form.useForm<Record<string, unknown>>();
  validateRef.current = () => settings.validateFields();
  React.useEffect(
    () => () => {
      validateRef.current = null;
    },
    [validateRef],
  );
  const items = React.useMemo(
    () => [
      {
        key: 'settings',
        label: 'Settings',
        forceRender: true,
        children: (
          <Form form={settings} layout="vertical" initialValues={chatSchemaDefaults(extra)} data-testid="agul-chat-settings">
            {renderChatSettingsFields(extra, { schemas, plugins })}
          </Form>
        ),
      },
    ],
    [settings, extra, schemas, plugins],
  );
  return <Collapse size="small" items={items} />;
});

/**
 * Isolated subscription boundary for the message stream: only `MessageList` re-renders on streaming token
 * commits while the surrounding Ant Design `Card`, `Button`, `Collapse`, and `ChatComposer` stay untouched.
 */
const ConnectedMessageList = React.memo(function ConnectedMessageList({
  client,
  emptyText,
  onAnswer,
  onRetry,
}: {
  client: ChatClient;
  emptyText: ReactNode;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry: () => void;
}) {
  const state = React.useSyncExternalStore(client.subscribe, client.getState, client.getState);
  const deferred = React.useDeferredValue(state);
  return (
    <MessageList
      messages={deferred.messages}
      status={deferred.status}
      error={deferred.error}
      emptyText={emptyText}
      onAnswer={onAnswer}
      onRetry={onRetry}
    />
  );
});

const getServerFalse = () => false;

/**
 * Conversation UI over a chat endpoint, on the agul-chat client: plain message-in / reply-out endpoints (SSE,
 * NDJSON, text or JSON), AG-UI agents and AI SDK streams, with tool calls and approvals shown as they happen.
 */
export function ChatView({ page }: { page: OperationPage }) {
  const binding = page.chat!;
  const { baseUrl, fetch: agulFetch } = useAgulChatRuntime();
  const [warning, setWarning] = React.useState<string | null>(null);
  const extra = React.useMemo(() => settingsSchema(page), [page]);
  // read by the client at request time, never during render
  const settingsRef = React.useRef<Record<string, unknown>>({});
  const sessionRef = React.useRef<string | undefined>(undefined);
  const validateSettingsRef = React.useRef<(() => Promise<Record<string, unknown>>) | null>(null);
  const fetcher = React.useMemo(() => chatFetch(agulFetch), [agulFetch]);

  const url = chatApiUrl(baseUrl, page.apiEndpoint);
  const protocol = chatProtocol(page.stream);
  const method = page.method.toUpperCase();
  const accept = chatAccept(page.stream);

  const liveRef = React.useRef({ url, protocol, fetcher, method, accept, page, binding });
  React.useLayoutEffect(() => {
    liveRef.current = { url, protocol, fetcher, method, accept, page, binding };
  }, [url, protocol, fetcher, method, accept, page, binding]);

  const [client] = React.useState<ChatClient>(() =>
    createChatClient({
      get url() {
        return liveRef.current.url;
      },
      get protocol() {
        return liveRef.current.protocol;
      },
      fetch: (...args) => liveRef.current.fetcher(...args),
      init: () => ({
        method: liveRef.current.method,
        headers: { Accept: liveRef.current.accept },
      }),
      body: (turn: ChatTurn) =>
        chatBody({
          page: liveRef.current.page,
          turn,
          settings: settingsRef.current,
          session: sessionRef.current,
        }),
      onChunk: (chunk) => {
        const session = sessionOf(chunk, liveRef.current.binding.sessionField);
        if (session) sessionRef.current = session;
      },
      replyText: (payload) => replyTextOf(payload, liveRef.current.binding.replyPath),
      compactHistory: COMPACT_HISTORY,
    }),
  );

  // leaving the page stops any active reply and releases buffered messages/state so unmounted views retain 0 MB
  React.useEffect(
    () => () => {
      sessionRef.current = undefined;
      settingsRef.current = {};
      client.reset();
    },
    [client],
  );

  const getBusy = React.useCallback(() => {
    const s = client.getState().status;
    return s === 'submitted' || s === 'streaming';
  }, [client]);
  const getHasMessages = React.useCallback(() => client.getState().messages.length > 0, [client]);

  const busy = React.useSyncExternalStore(client.subscribe, getBusy, getServerFalse);
  const hasMessages = React.useSyncExternalStore(client.subscribe, getHasMessages, getServerFalse);

  const { stop, respondApproval, retry, send: chatSend, reset: chatReset } = client;

  const handleAnswer = React.useCallback(
    (approvalId: string, approved: boolean) => {
      void respondApproval(approvalId, approved);
    },
    [respondApproval],
  );
  const handleRetry = React.useCallback(() => {
    void retry();
  }, [retry]);

  const busyRef = React.useRef(busy);
  React.useLayoutEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const send = React.useCallback(
    async (raw: string, clearDraft: () => void) => {
      const text = raw.trim();
      if (!text) return;
      if (busyRef.current) {
        setWarning('Still replying — wait for the answer to finish or press Stop');
        return;
      }
      if (extra && validateSettingsRef.current) {
        try {
          settingsRef.current = await validateSettingsRef.current();
        } catch {
          setWarning('Fill in the required settings first');
          return;
        }
      }
      clearDraft();
      setWarning(null);
      await chatSend(text);
    },
    [extra, chatSend],
  );

  const handleSend = React.useCallback(
    (raw: string, clearDraft: () => void) => {
      void send(raw, clearDraft);
    },
    [send],
  );

  const reset = React.useCallback(() => {
    sessionRef.current = undefined;
    setWarning(null);
    chatReset();
  }, [chatReset]);

  const emptyText = React.useMemo(
    () => (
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
        <span data-testid="agul-chat-keys" style={KEYS_STYLE}>
          Enter to send, Shift+Enter for a new line, Esc to stop
        </span>
      </span>
    ),
    [page.summary, page.description],
  );

  const cardExtra = React.useMemo(
    () => (
      <Button size="small" icon={<ClearOutlined />} onClick={reset} disabled={!hasMessages}>
        New conversation
      </Button>
    ),
    [reset, hasMessages],
  );

  return (
    <ConfigProvider wave={DISABLED_WAVE}>
      <Card
        data-testid="agul-chat-view"
        title={page.label}
        extra={cardExtra}
        styles={CARD_STYLES}
      >
        {extra && <ChatSettings extra={extra} validateRef={validateSettingsRef} />}

        <ChatColorsProvider>
          <ConnectedMessageList
            client={client}
            emptyText={emptyText}
            onAnswer={handleAnswer}
            onRetry={handleRetry}
          />
        </ChatColorsProvider>

        {warning && <Alert type="warning" showIcon title={warning} closable={{ onClose: () => setWarning(null) }} />}

        <ChatComposer busy={busy} onSend={handleSend} onStop={stop} />
      </Card>
    </ConfigProvider>
  );
}
