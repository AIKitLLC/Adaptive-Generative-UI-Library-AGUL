import React, { type ReactNode } from 'react';
import { Alert, Button, Card, Collapse, ConfigProvider, Form, Input, Space } from 'antd';
import { SendOutlined, StopOutlined, ClearOutlined } from '@ant-design/icons';
import type { OperationPage, SchemaObject } from '@aikitstudio/agul-core';
import { createChatClient, type ChatClient, type ChatTurn } from '@aikitstudio/agul-chat';
import { useAgulPlugins } from '../plugins/PluginContext.js';
import { useAgulChatRuntime } from '../runtime-context.js';
import type { MessageFeedback } from '../primitives/MessageActions.js';
import type { PromptSuggestion } from '../primitives/PromptChips.js';
import { ensurePrimitiveStyles } from '../primitives/styles.js';
import { ChatColorsProvider } from './chat/chat-colors.js';
import type { CustomTagRenderer } from './chat/MarkdownContent.js';
import type { ToolCallRenderer } from './chat/MessageBubble.js';
import { MessageList } from './chat/MessageList.js';
import { chatAccept, chatApiUrl, chatBody, chatFetch, chatProtocol, replyTextOf, sessionOf, settingsSchema } from './chat/chat-request.js';
import { chatSchemaDefaults, renderChatSettingsFields } from './chat/chat-settings-fields.js';

const COMPOSER_SPACE_STYLE: React.CSSProperties = { width: '100%' };
const SEND_BUTTON_STYLE: React.CSSProperties = { height: 'auto', minHeight: 40 };
const AUTO_SIZE = { minRows: 1, maxRows: 6 };
const CARD_STYLES = { body: { display: 'flex', flexDirection: 'column' as const, gap: 12 } };
const KEYS_STYLE: React.CSSProperties = { fontSize: 12 };
const COMPACT_HISTORY = { maxMessages: 24, maxTotalChars: 512_000 };
const DEFAULT_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 5;
// Disables Ant Design's 5-second click WaveEffect DOMTimer which otherwise pins detached ChatView DOM trees after unmount
const DISABLED_WAVE = { disabled: true } as const;

export interface ChatAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  file: File;
}

export interface ChatObservabilityHooks {
  onMessageSent?: (text: string, attachments?: readonly ChatAttachment[]) => void;
  onCopy?: (messageId: string, text: string) => void;
  onFeedback?: (messageId: string, feedback: MessageFeedback) => void;
  onRegenerate?: (messageId: string) => void;
  onChatStarted?: () => void;
  onChatStopped?: () => void;
  onError?: (error: Error | string) => void;
}

export interface ChatViewProps {
  page: OperationPage;
  /** Custom Generative UI renderers keyed by tool name (e.g. `{ weather: (tool) => <WeatherCard /> }`). */
  toolRenderers?: Record<string, ToolCallRenderer>;
  /** Custom renderers for markdown custom tags (e.g. `{ card: (block) => <InfoCard /> }`). */
  customTagRenderers?: Record<string, CustomTagRenderer>;
  /** Clickable starter & follow-up prompt suggestion chips. */
  suggestions?: readonly PromptSuggestion[];
  /** Enable drag-drop, clipboard paste, and file-picker attachments with bounded size cap. */
  enableAttachments?: boolean;
  /** Maximum size per attached file in bytes (default: 5 MiB). */
  maxAttachmentBytes?: number;
  /** Show per-message Copy / Regenerate / Feedback action bar on completed assistant turns (default: true). */
  showMessageActions?: boolean;
  /** Typed lifecycle & evaluation callbacks. */
  observability?: ChatObservabilityHooks;
}

interface ChatComposerProps {
  busy: boolean;
  enableAttachments?: boolean;
  maxAttachmentBytes: number;
  lastSentRef: React.RefObject<string>;
  onSend: (text: string, attachments: readonly ChatAttachment[], clearDraft: () => void) => void;
  onStop: () => void;
  onWarning: (msg: string | null) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Owns `draft` keystroke and pending-attachment state locally so typing never re-renders `ChatView`,
 * `Card`, `ChatSettings`, or `ConnectedMessageList`.
 */
const ChatComposer = React.memo(function ChatComposer({
  busy,
  enableAttachments,
  maxAttachmentBytes,
  lastSentRef,
  onSend,
  onStop,
  onWarning,
}: ChatComposerProps) {
  const [draft, setDraft] = React.useState('');
  const [attachments, setAttachments] = React.useState<ChatAttachment[]>([]);
  const draftRef = React.useRef('');
  const attachmentsRef = React.useRef<ChatAttachment[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const seqRef = React.useRef(0);
  React.useEffect(() => {
    if (enableAttachments) ensurePrimitiveStyles();
  }, [enableAttachments]);

  const addFiles = React.useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;
      const accepted: ChatAttachment[] = [];
      let rejectedReason: string | null = null;
      const current = attachmentsRef.current;
      for (const file of incoming) {
        if (current.length + accepted.length >= MAX_ATTACHMENTS) {
          rejectedReason = `At most ${MAX_ATTACHMENTS} files can be attached per message`;
          break;
        }
        if (file.size > maxAttachmentBytes) {
          rejectedReason = `"${file.name}" exceeds the ${formatBytes(maxAttachmentBytes)} attachment limit`;
          continue;
        }
        seqRef.current += 1;
        accepted.push({
          id: `att-${seqRef.current}`,
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          file,
        });
      }
      onWarning(rejectedReason);
      if (accepted.length > 0) {
        const next = [...current, ...accepted];
        attachmentsRef.current = next;
        setAttachments(next);
      }
    },
    [maxAttachmentBytes, onWarning],
  );

  const removeAttachment = React.useCallback((id: string) => {
    const next = attachmentsRef.current.filter((a) => a.id !== id);
    attachmentsRef.current = next;
    setAttachments(next);
  }, []);

  const clearDraft = React.useCallback(() => {
    draftRef.current = '';
    attachmentsRef.current = [];
    setDraft('');
    setAttachments([]);
  }, []);

  const submit = React.useCallback(() => {
    onSend(draftRef.current, attachmentsRef.current, clearDraft);
  }, [onSend, clearDraft]);

  const needsAutoSize = draft.length > 60 || draft.includes('\n');
  return (
    <div
      onDragOver={
        enableAttachments
          ? (event) => {
              event.preventDefault();
            }
          : undefined
      }
      onDrop={
        enableAttachments
          ? (event) => {
              event.preventDefault();
              if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
            }
          : undefined
      }
    >
      {enableAttachments && attachments.length > 0 && (
        <div className="agul-att" data-testid="agul-chat-attachments">
          {attachments.map((att) => (
            <span key={att.id} className="agul-att-c" data-testid="agul-chat-attachment-chip">
              <span>
                {att.name} ({formatBytes(att.size)})
              </span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() => removeAttachment(att.id)}
                style={{ border: 0, background: 'none', cursor: 'pointer', padding: '0 2px', color: 'inherit' }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <Space.Compact style={COMPOSER_SPACE_STYLE}>
        {enableAttachments && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              data-testid="agul-chat-file-input"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = '';
              }}
            />
            <Button
              aria-label="Attach files"
              data-testid="agul-chat-attach"
              style={SEND_BUTTON_STYLE}
              onClick={() => fileInputRef.current?.click()}
            >
              Attach
            </Button>
          </>
        )}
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
          onPaste={
            enableAttachments
              ? (event) => {
                  const files = event.clipboardData?.files;
                  if (files && files.length > 0) addFiles(files);
                }
              : undefined
          }
          onKeyDown={(event) => {
            if (event.key === 'Escape' && busy) {
              event.preventDefault();
              onStop();
            } else if (event.key === 'ArrowUp' && !draftRef.current && lastSentRef.current) {
              event.preventDefault();
              const prev = lastSentRef.current;
              draftRef.current = prev;
              setDraft(prev);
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
    </div>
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
  toolRenderers,
  customTagRenderers,
  suggestions,
  onSelectSuggestion,
  showMessageActions,
  onAnswer,
  onRetry,
  onCopy,
  onFeedback,
  onRegenerate,
  onRenderError,
}: {
  client: ChatClient;
  emptyText: ReactNode;
  toolRenderers?: Record<string, ToolCallRenderer>;
  customTagRenderers?: Record<string, CustomTagRenderer>;
  suggestions?: readonly PromptSuggestion[];
  onSelectSuggestion?: (prompt: string) => void;
  showMessageActions?: boolean;
  onAnswer: (approvalId: string, approved: boolean) => void;
  onRetry: () => void;
  onCopy?: (messageId: string, text: string) => void;
  onFeedback?: (messageId: string, feedback: MessageFeedback) => void;
  onRegenerate?: (messageId: string) => void;
  onRenderError?: (error: Error) => void;
}) {
  const state = React.useSyncExternalStore(client.subscribe, client.getState, client.getState);
  const deferred = React.useDeferredValue(state);
  return (
    <MessageList
      messages={deferred.messages}
      status={deferred.status}
      error={deferred.error}
      emptyText={emptyText}
      toolRenderers={toolRenderers}
      customTagRenderers={customTagRenderers}
      suggestions={suggestions}
      onSelectSuggestion={onSelectSuggestion}
      showMessageActions={showMessageActions}
      onAnswer={onAnswer}
      onRetry={onRetry}
      onCopy={onCopy}
      onFeedback={onFeedback}
      onRegenerate={onRegenerate}
      onRenderError={onRenderError}
    />
  );
});

const getServerFalse = () => false;

/**
 * Conversation UI over a chat endpoint, on the agul-chat client: plain message-in / reply-out endpoints (SSE,
 * NDJSON, text or JSON), AG-UI agents and AI SDK streams, with custom tool/tag renderers, prompt suggestions,
 * optional attachments, per-message actions & ErrorBoundary, and observability hooks.
 */
export function ChatView({
  page,
  toolRenderers,
  customTagRenderers,
  suggestions,
  enableAttachments = false,
  maxAttachmentBytes = DEFAULT_MAX_ATTACHMENT_BYTES,
  showMessageActions = true,
  observability,
}: ChatViewProps) {
  const binding = page.chat!;
  const { baseUrl, fetch: agulFetch } = useAgulChatRuntime();
  const [warning, setWarning] = React.useState<string | null>(null);
  const extra = React.useMemo(() => settingsSchema(page), [page]);
  // read by the client at request time, never during render
  const settingsRef = React.useRef<Record<string, unknown>>({});
  const sessionRef = React.useRef<string | undefined>(undefined);
  const validateSettingsRef = React.useRef<(() => Promise<Record<string, unknown>>) | null>(null);
  const lastSentRef = React.useRef('');
  const obsRef = React.useRef(observability);
  React.useLayoutEffect(() => {
    obsRef.current = observability;
  }, [observability]);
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

  const handleStop = React.useCallback(() => {
    stop();
    obsRef.current?.onChatStopped?.();
  }, [stop]);
  const handleAnswer = React.useCallback((id: string, ok: boolean) => { void respondApproval(id, ok); }, [respondApproval]);
  const handleRetry = React.useCallback(() => { void retry(); }, [retry]);
  const handleCopy = React.useCallback((id: string, text: string) => { obsRef.current?.onCopy?.(id, text); }, []);
  const handleFeedback = React.useCallback((id: string, fb: MessageFeedback) => { obsRef.current?.onFeedback?.(id, fb); }, []);
  const handleRegenerate = React.useCallback((id: string) => { obsRef.current?.onRegenerate?.(id); void retry(); }, [retry]);
  const handleRenderError = React.useCallback((err: Error) => { obsRef.current?.onError?.(err); }, []);

  const busyRef = React.useRef(busy);
  React.useLayoutEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const send = React.useCallback(
    async (raw: string, attachments: readonly ChatAttachment[], clearDraft: () => void) => {
      const baseText = raw.trim();
      if (!baseText && attachments.length === 0) return;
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
      const attachmentSuffix =
        attachments.length > 0
          ? attachments.map((a) => `[Attached: ${a.name} (${formatBytes(a.size)})]`).join('\n')
          : '';
      const outgoing = baseText && attachmentSuffix ? `${baseText}\n\n${attachmentSuffix}` : baseText || attachmentSuffix;
      lastSentRef.current = baseText || outgoing;
      clearDraft();
      setWarning(null);
      obsRef.current?.onMessageSent?.(outgoing, attachments.length > 0 ? attachments : undefined);
      obsRef.current?.onChatStarted?.();
      await chatSend(outgoing);
      const st = client.getState();
      if (st.status === 'error' && st.error) {
        obsRef.current?.onError?.(st.error.message);
      }
    },
    [extra, chatSend, client],
  );

  const handleSend = React.useCallback(
    (raw: string, attachments: readonly ChatAttachment[], clearDraft: () => void) => {
      void send(raw, attachments, clearDraft);
    },
    [send],
  );

  const handleSelectSuggestion = React.useCallback(
    (prompt: string) => {
      void send(prompt, [], () => {});
    },
    [send],
  );

  const reset = React.useCallback(() => {
    sessionRef.current = undefined;
    lastSentRef.current = '';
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
            toolRenderers={toolRenderers}
            customTagRenderers={customTagRenderers}
            suggestions={suggestions}
            onSelectSuggestion={handleSelectSuggestion}
            showMessageActions={showMessageActions}
            onAnswer={handleAnswer}
            onRetry={handleRetry}
            onCopy={observability?.onCopy ? handleCopy : undefined}
            onFeedback={observability?.onFeedback ? handleFeedback : undefined}
            onRegenerate={handleRegenerate}
            onRenderError={handleRenderError}
          />
        </ChatColorsProvider>

        {warning && <Alert type="warning" showIcon title={warning} closable={{ onClose: () => setWarning(null) }} />}

        <ChatComposer
          busy={busy}
          enableAttachments={enableAttachments}
          maxAttachmentBytes={maxAttachmentBytes}
          lastSentRef={lastSentRef}
          onSend={handleSend}
          onStop={handleStop}
          onWarning={setWarning}
        />
      </Card>
    </ConfigProvider>
  );
}
