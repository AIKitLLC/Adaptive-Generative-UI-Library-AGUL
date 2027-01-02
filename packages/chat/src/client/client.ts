import type { ChatAction } from '../actions.js';
import { getStateIndex } from '../index-store.js';
import { findToolPartByApproval } from '../messages.js';
import { runChatMiddleware, type ChatMiddleware } from '../middleware.js';
import { initialChatState, type ChatState, type ToolPart } from '../model.js';
import { forEachPart } from '../parts-list.js';
import { chatReducer, compactChatHistory, reduceChatBatch, type CompactHistoryOptions } from '../reducer.js';
import { turnStart } from '../run-end.js';
import { defaultBody, type ApprovalAnswer, type ChatTurn } from './bodies.js';
import { readReply } from './decode.js';
import { httpError } from './errors.js';
import {
  dequeueSharedFrame,
  enqueueSharedFrame,
  isMultiStreamActive,
  trackActiveStream,
} from './frame-scheduler.js';
import { settleLoadedHistory, type HistoryStore } from './history.js';
import { acceptHeader, protocolOf, type ChatProtocol } from './protocol.js';

export interface RetryOptions {
  /** Maximum total attempts (initial try + retries). Default 1 (no automatic retries unless opted in). */
  maxAttempts?: number;
  /** Initial backoff delay in ms. Default 250. */
  baseDelayMs?: number;
  /** Upper bound on backoff delay in ms. Default 5_000. */
  maxDelayMs?: number;
  /** Apply full jitter (`0.5..1.0x`) to prevent thundering herds. Default true. */
  jitter?: boolean;
  /** HTTP status codes eligible for retry. Default `[408, 429, 500, 502, 503, 504]`. */
  retryableStatuses?: readonly number[];
  /**
   * When true and the SSE stream yielded a `Last-Event-ID`, automatically reconnect on mid-stream
   * network drops sending the `Last-Event-ID` header. Default true when `retry` is configured.
   */
  reconnectOnDisconnect?: boolean;
}

export interface OfflineQueueOptions {
  /** Maximum queued user messages retained while offline. Default 20. */
  maxSize?: number;
}

export interface ChatClientOptions {
  /** The chat endpoint. Requests send a JSON body, with POST unless `init` sets another method. */
  url: string | URL;
  /** Fixes the reply protocol. When unset it is read from each response's headers. */
  protocol?: ChatProtocol;
  fetch?: typeof fetch;
  /** Extra request options, e.g. auth headers; a function is called for every request. */
  init?: RequestInit | (() => RequestInit | Promise<RequestInit>);
  /** Builds the request body when the endpoint wants another shape than the protocol's own. */
  body?: (turn: ChatTurn) => unknown;
  /** Where the conversation is kept. Loaded history is settled: unfinished tool calls are closed. */
  history?: HistoryStore;
  threadId?: string;
  /** Id generator for messages, runs and threads. */
  createId?: () => string;
  /** Every parsed reply chunk, e.g. to remember a session id the server sends. */
  onChunk?: (value: unknown) => void;
  /** Picks the reply text out of a `json` answer. */
  replyText?: (payload: unknown) => string | undefined;
  /**
   * Coalesce high-frequency streaming deltas into one `reduceChatBatch` + subscriber notification
   * per animation frame (defaults to `true` when `requestAnimationFrame` is available).
   */
  coalesceFrames?: boolean;
  /**
   * Optional bounded history compaction for long-running ADE marathons so JS heap stays flat
   * across millions of tokens.
   */
  compactHistory?: CompactHistoryOptions;
  /** Opt-in bounded exponential backoff + jitter + `Last-Event-ID` SSE reconnect on transient failures. */
  retry?: RetryOptions;
  /** Opt-in bounded offline send queue (queues `send()` calls when offline until `flushOfflineQueue()` or `online`). */
  offlineQueue?: OfflineQueueOptions;
  /** Optional DoS cap overrides forwarded to `readStream`. */
  maxLineBytes?: number;
  maxEventBytes?: number;
  /** Optional composable event middleware chain inspecting/filtering/transforming incoming actions. */
  middleware?: readonly ChatMiddleware[];
  /** Maximum queued follow-up messages buffered while a run is streaming (default: 20). */
  maxQueuedMessages?: number;
}

/** Members are plain functions, safe to pass around unbound (`const { send } = client`). */
export interface ChatClient {
  getState: () => ChatState;
  /** For `useSyncExternalStore`: called after every state change. */
  subscribe: (listener: () => void) => () => void;
  /** Resolves once stored history is loaded. */
  readonly ready: Promise<void>;
  /** Sends a user message. A reply still running is stopped first. */
  send: (text: string) => Promise<void>;
  /** Stops the reply that is running, if any; it is marked stopped. */
  stop: () => void;
  /**
   * Answers an approval the server asked for. Only counts while that approval is requested, before its
   * `expiresAt`, and never for one the server decided itself (`isAutomatic`). Answers go to the server together,
   * once no call of the reply still waits; one given while the reply is still streaming goes when it ends.
   */
  respondApproval: (approvalId: string, approved: boolean, reason?: string) => Promise<void>;
  /**
   * After a failed request (`status: 'error'`), sends it again: the same message, and any answers that never
   * reached the server. Does nothing otherwise.
   */
  retry: () => Promise<void>;
  /** Stops any reply, empties the conversation and starts a new thread. */
  reset: () => void;
  /** Last SSE `id:` seen on the active thread (sent as `Last-Event-ID` on reconnects). */
  getLastEventId?: () => string | undefined;
  /** Number of messages currently buffered in the opt-in offline send queue. */
  getOfflineQueueLength?: () => number;
  /** Drains any messages buffered in the opt-in offline send queue in FIFO order. */
  flushOfflineQueue?: () => Promise<void>;
  /** Queues a follow-up user message to send automatically once the active streaming run finishes (or immediately if idle). */
  queueMessage?: (text: string) => Promise<void>;
  /** Returns a snapshot of messages currently queued behind an active streaming run. */
  getQueuedMessages?: () => readonly string[];
  /** Removes a queued follow-up message by index. */
  removeQueuedMessage?: (index: number) => void;
}

let fallbackIds = 0;
const defaultId = () => globalThis.crypto?.randomUUID?.() ?? `chat-${Date.now().toString(36)}-${(fallbackIds += 1)}`;

const BATCHABLE_STREAM_ACTIONS = new Set<ChatAction['type']>([
  'message-start',
  'text-delta',
  'text-end',
  'reasoning-delta',
  'reasoning-end',
  'tool-start',
  'tool-input-delta',
  'tool-input',
  'tool-output',
  'tool-error',
  'tool-denied',
  'data',
  'file-part',
  'source-part',
  'state-snapshot',
  'state-delta',
]);

const NO_PENDING: { waiting: boolean; answers: ApprovalAnswer[] } = { waiting: false, answers: [] };

/**
 * Answers a continuation run carries: the user's answers in the latest reply that have not reached the server.
 * Only the latest reply counts, so an old card can never send an answer after the user moved on.
 */
function pendingAnswers(state: ChatState): { waiting: boolean; answers: ApprovalAnswer[] } {
  if (getStateIndex(state).askingTools.size === 0) return NO_PENDING;
  const start = turnStart(state.messages);
  let waiting = false;
  const answers: ApprovalAnswer[] = [];
  for (let m = start; m < state.messages.length; m += 1) {
    forEachPart(state.messages[m]!.parts, (part) => {
      if (part.type !== 'tool') return;
      if (part.state === 'approval-requested') waiting = true;
      else if (part.state === 'approval-responded' && part.approval?.approved !== undefined && !part.approval.sent) {
        answers.push({
          approvalId: part.approval.id,
          toolCallId: part.toolCallId,
          approved: part.approval.approved,
          ...(part.approval.reason !== undefined ? { reason: part.approval.reason } : {}),
        });
      }
    });
  }
  return { waiting, answers };
}

const DEFAULT_RETRY_STATUSES: readonly number[] = [408, 429, 500, 502, 503, 504];

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function backoffMs(attempt: number, retry: RetryOptions): number {
  const base = Math.max(0, retry.baseDelayMs ?? 250);
  const max = Math.max(base, retry.maxDelayMs ?? 5_000);
  const raw = Math.min(max, base * 2 ** attempt);
  if (retry.jitter === false) return raw;
  return Math.round(raw * (0.5 + Math.random() * 0.5));
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function createChatClient(options: ChatClientOptions): ChatClient {
  const createId = options.createId ?? defaultId;
  // read per request, so a host (the React hook) can change url, fetch, init or body after creation
  const doFetch: typeof fetch = (...args) => (options.fetch ?? globalThis.fetch)(...args);
  const useFrameCoalescing = options.coalesceFrames ?? typeof requestAnimationFrame === 'function';
  let state: ChatState = initialChatState;
  // Lazy threadId generation avoids eager `crypto.randomUUID()` at module scope (Cloudflare workerd safe).
  let threadId: string | undefined = options.threadId;
  const getThreadId = () => (threadId ??= createId());
  let lastEventId: string | undefined;
  let controller: AbortController | undefined;
  /** The message of the last request, for retry(); unset when it only carried answers. */
  let lastText: string | undefined;
  const listeners = new Set<() => void>();
  const offlineBuffer: string[] = [];
  const queuedMessages: string[] = [];
  let drainingOffline = false;

  let pendingQueue: ChatAction[] = [];

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const save = () => void options.history?.save(state.messages);

  const isActive = (s: ChatState['status']) => s === 'streaming' || s === 'submitted';

  const commit = (next: ChatState, shouldNotify: boolean) => {
    if (next === state) return;
    state = next;
    if (!isActive(state.status)) save();
    if (shouldNotify) notify();
  };

  const flushQueue = (shouldNotify: boolean) => {
    dequeueSharedFrame(onSharedFrame);
    if (pendingQueue.length === 0) return;
    const batch = pendingQueue;
    pendingQueue = [];
    let next = reduceChatBatch(state, batch);
    if (options.compactHistory && batch.some((a) => a.type === 'run-finish')) {
      next = compactChatHistory(next, options.compactHistory);
    }
    commit(next, shouldNotify);
  };

  const onSharedFrame = () => {
    flushQueue(true);
  };

  const cancelFrame = () => {
    dequeueSharedFrame(onSharedFrame);
  };

  const scheduleFrame = () => {
    enqueueSharedFrame(onSharedFrame);
  };

  const dispatchOne = (action: ChatAction, suppressNotify = false) => {
    const st = state.status;
    if (
      useFrameCoalescing &&
      isActive(st) &&
      ((st === 'streaming' && BATCHABLE_STREAM_ACTIONS.has(action.type)) ||
        (st === 'submitted' && action.type === 'message-start') ||
        (isMultiStreamActive() && (BATCHABLE_STREAM_ACTIONS.has(action.type) || action.type === 'run-finish')))
    ) {
      pendingQueue.push(action);
      scheduleFrame();
      return;
    }

    if (pendingQueue.length > 0) {
      flushQueue(false);
    }
    let next = chatReducer(state, action);
    if (options.compactHistory && (action.type === 'run-finish' || action.type === 'user-message')) {
      next = compactChatHistory(next, options.compactHistory);
    }
    commit(next, !suppressNotify);
  };

  const dispatch = (action: ChatAction, suppressNotify = false) => {
    const mws = options.middleware;
    if (!mws || mws.length === 0) {
      dispatchOne(action, suppressNotify);
      return;
    }
    const transformed = runChatMiddleware(mws, action, state);
    for (let i = 0; i < transformed.length; i += 1) {
      dispatchOne(transformed[i]!, suppressNotify && i === transformed.length - 1);
    }
  };

  const ready = Promise.resolve(options.history?.load() ?? [])
    .then((messages) => {
      if (messages.length > 0 && state.messages.length === 0) {
        state = { ...state, messages: settleLoadedHistory(messages) };
        notify();
      }
    })
    .catch(() => {});

  async function request(text: string | undefined, approvals: ApprovalAnswer[]): Promise<void> {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    lastText = text;
    let reached = false;
    let finished = false;
    const runId = createId();
    dispatch({ type: 'run-start', runId });
    const turn: ChatTurn = { threadId: getThreadId(), runId, ...(text !== undefined ? { text } : {}), messages: state.messages, approvals };
    const retryCfg = options.retry;
    const maxAttempts = Math.max(1, retryCfg?.maxAttempts ?? 1);
    const retryStatuses = retryCfg?.retryableStatuses ?? DEFAULT_RETRY_STATUSES;
    const allowReconnect = retryCfg ? (retryCfg.reconnectOnDisconnect ?? true) : false;

    trackActiveStream(1);
    try {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (current.signal.aborted || controller !== current) return;
        const extra = typeof options.init === 'function' ? await options.init() : (options.init ?? {});
        const headers = new Headers(extra.headers);
        headers.set('Content-Type', 'application/json');
        if (!headers.has('Accept')) headers.set('Accept', acceptHeader(options.protocol));
        if (lastEventId !== undefined && !headers.has('Last-Event-ID')) {
          headers.set('Last-Event-ID', lastEventId);
        }

        let response: Response;
        try {
          response = await doFetch(options.url, {
            ...extra,
            method: extra.method ?? 'POST',
            headers,
            body: JSON.stringify(options.body ? options.body(turn) : defaultBody(options.protocol, turn)),
            signal: current.signal,
          });
        } catch (fetchErr) {
          if (current.signal.aborted || controller !== current) return;
          if (retryCfg && attempt + 1 < maxAttempts) {
            await sleepAbortable(backoffMs(attempt, retryCfg), current.signal);
            continue;
          }
          throw fetchErr;
        }

        if (!response.ok) {
          if (retryCfg && attempt + 1 < maxAttempts && retryStatuses.includes(response.status)) {
            await response.body?.cancel?.().catch(() => {});
            await sleepAbortable(backoffMs(attempt, retryCfg), current.signal);
            continue;
          }
          const error = await httpError(response);
          if (controller === current) dispatch({ type: 'run-error', message: error.message, code: String(error.status), notSent: true });
          return;
        }

        reached = true;
        if (approvals.length > 0 && attempt === 0) {
          dispatch({ type: 'tool-approval-sent', approvalIds: approvals.map((answer) => answer.approvalId) });
        }
        const guarded = (action: ChatAction) => {
          if (controller === current && !current.signal.aborted) dispatch(action);
        };
        try {
          await readReply(response, options.protocol ?? protocolOf(response), guarded, {
            messageId: createId(),
            onChunk: options.onChunk,
            replyText: options.replyText,
            onEventId: (id) => {
              lastEventId = id;
            },
            maxLineBytes: options.maxLineBytes,
            maxEventBytes: options.maxEventBytes,
          });
          flushQueue(true);
          finished = controller === current && !current.signal.aborted;
          break;
        } catch (streamErr) {
          if (current.signal.aborted || controller !== current) return;
          if (retryCfg && allowReconnect && lastEventId !== undefined && attempt + 1 < maxAttempts) {
            await sleepAbortable(backoffMs(attempt, retryCfg), current.signal);
            continue;
          }
          throw streamErr;
        }
      }
    } catch (error) {
      if (current.signal.aborted || controller !== current) return;
      dispatch({ type: 'run-error', message: error instanceof Error ? error.message : String(error), ...(reached ? {} : { notSent: true }) });
    } finally {
      trackActiveStream(-1);
      if (controller === current) controller = undefined;
    }
    // answers given while this reply was streaming go as soon as it ends
    if (finished && state.status !== 'error') {
      await flush();
      if (!controller && queuedMessages.length > 0 && state.status === 'ready') {
        const nextQueued = queuedMessages.shift()!;
        await sendNow(nextQueued);
      }
    }
  }

  /** Sends the latest reply's answers once no call in it still waits for one. */
  async function flush(): Promise<void> {
    flushQueue(false);
    const pending = pendingAnswers(state);
    if (!controller && !pending.waiting && pending.answers.length > 0) await request(undefined, pending.answers);
  }

  const stop = () => {
    if (!controller) return;
    controller.abort();
    controller = undefined;
    dispatch({ type: 'run-abort' });
  };

  const unsent = () => pendingAnswers(state).answers;

  let onlineListening = false;
  const onOnline = (): void => {
    void flushOfflineQueue();
  };
  const detachOnline = (): void => {
    if (!onlineListening) return;
    onlineListening = false;
    if (typeof globalThis.removeEventListener === 'function') {
      globalThis.removeEventListener('online', onOnline);
    }
  };
  const attachOnline = (): void => {
    if (onlineListening || !options.offlineQueue) return;
    if (typeof globalThis.addEventListener === 'function') {
      onlineListening = true;
      globalThis.addEventListener('online', onOnline);
    }
  };

  const sendNow = async (text: string): Promise<void> => {
    stop();
    // Merge `user-message` and immediate `run-start` into one subscriber notification
    dispatch({ type: 'user-message', id: createId(), text }, true);
    await request(text, unsent());
  };

  const flushOfflineQueue = async (): Promise<void> => {
    if (drainingOffline || offlineBuffer.length === 0 || isBrowserOffline()) return;
    drainingOffline = true;
    try {
      while (offlineBuffer.length > 0 && !isBrowserOffline()) {
        const nextText = offlineBuffer.shift()!;
        await sendNow(nextText);
        if (state.status === 'error') {
          offlineBuffer.unshift(nextText);
          break;
        }
      }
    } finally {
      drainingOffline = false;
      if (offlineBuffer.length === 0) detachOnline();
    }
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) cancelFrame();
      };
    },
    ready,
    send: async (text) => {
      await ready;
      if (!text.trim()) return;
      if (options.offlineQueue && isBrowserOffline()) {
        const maxSize = Math.max(1, options.offlineQueue.maxSize ?? 20);
        if (offlineBuffer.length >= maxSize) offlineBuffer.shift();
        offlineBuffer.push(text);
        attachOnline();
        return;
      }
      await sendNow(text);
    },
    stop,
    respondApproval: async (approvalId, approved, reason) => {
      flushQueue(false);
      const asked: ToolPart | undefined = findToolPartByApproval(state, approvalId);
      if (asked?.approval?.isAutomatic) return;
      const before = state;
      dispatch({ type: 'tool-approval-response', approvalId, approved, at: Date.now(), ...(reason !== undefined ? { reason } : {}) });
      if (state === before) return;
      await flush();
    },
    retry: async () => {
      if (state.status !== 'error' || controller) return;
      const answers = unsent();
      if (lastText === undefined && answers.length === 0) return;
      await request(lastText, answers);
    },
    reset: () => {
      controller?.abort();
      controller = undefined;
      lastText = undefined;
      lastEventId = undefined;
      pendingQueue = [];
      offlineBuffer.length = 0;
      queuedMessages.length = 0;
      detachOnline();
      cancelFrame();
      threadId = undefined;
      dispatch({ type: 'reset' });
      save();
    },
    getLastEventId: () => lastEventId,
    getOfflineQueueLength: () => offlineBuffer.length,
    flushOfflineQueue,
    queueMessage: async (text) => {
      await ready;
      if (!text.trim()) return;
      if (controller || state.status === 'submitted' || state.status === 'streaming') {
        const cap = Math.max(1, options.maxQueuedMessages ?? 20);
        if (queuedMessages.length >= cap) queuedMessages.shift();
        queuedMessages.push(text);
        return;
      }
      await sendNow(text);
    },
    getQueuedMessages: () => queuedMessages.slice(),
    removeQueuedMessage: (index) => {
      if (index >= 0 && index < queuedMessages.length) queuedMessages.splice(index, 1);
    },
  };
}
