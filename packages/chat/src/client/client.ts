import type { ChatAction } from '../actions.js';
import { getStateIndex } from '../index-store.js';
import { findToolPartByApproval } from '../messages.js';
import { initialChatState, type ChatState, type ToolPart } from '../model.js';
import { forEachPart } from '../parts-list.js';
import { chatReducer, compactChatHistory, reduceChatBatch, type CompactHistoryOptions } from '../reducer.js';
import { turnStart } from '../run-end.js';
import { defaultBody, type ApprovalAnswer, type ChatTurn } from './bodies.js';
import { readReply } from './decode.js';
import { httpError } from './errors.js';
import { settleLoadedHistory, type HistoryStore } from './history.js';
import { acceptHeader, protocolOf, type ChatProtocol } from './protocol.js';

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
]);

/**
 * Shared module-level rAF coordinator so multiple concurrent ChatClients (e.g. 20 parallel agents)
 * coalesce all frame flushes into a single browser animation frame with zero interleaved reflows.
 */
const FRAME_FLUSH_BUDGET_MS = 2.5;
const MAX_CLIENTS_PER_FRAME = 4;
const sharedFrameSet = new Set<() => void>();
let sharedRafId: number | null = null;

function runSharedFrame(): void {
  sharedRafId = null;
  const start = typeof performance !== 'undefined' ? performance.now() : 0;
  let processed = 0;
  for (const fn of sharedFrameSet) {
    sharedFrameSet.delete(fn);
    fn();
    processed += 1;
    if (
      sharedFrameSet.size > 0 &&
      (processed >= MAX_CLIENTS_PER_FRAME ||
        (typeof performance !== 'undefined' && performance.now() - start >= FRAME_FLUSH_BUDGET_MS))
    ) {
      sharedRafId = requestAnimationFrame(runSharedFrame);
      return;
    }
  }
}

function enqueueSharedFrame(fn: () => void): void {
  if (sharedFrameSet.has(fn)) return;
  sharedFrameSet.add(fn);
  if (sharedRafId === null) sharedRafId = requestAnimationFrame(runSharedFrame);
}

function dequeueSharedFrame(fn: () => void): void {
  if (!sharedFrameSet.delete(fn)) return;
  if (sharedFrameSet.size === 0 && sharedRafId !== null) {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(sharedRafId);
    sharedRafId = null;
  }
}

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

export function createChatClient(options: ChatClientOptions): ChatClient {
  const createId = options.createId ?? defaultId;
  // read per request, so a host (the React hook) can change url, fetch, init or body after creation
  const doFetch: typeof fetch = (...args) => (options.fetch ?? globalThis.fetch)(...args);
  const useFrameCoalescing = options.coalesceFrames ?? typeof requestAnimationFrame === 'function';
  let state: ChatState = initialChatState;
  let threadId = options.threadId ?? createId();
  let controller: AbortController | undefined;
  /** The message of the last request, for retry(); unset when it only carried answers. */
  let lastText: string | undefined;
  const listeners = new Set<() => void>();

  let pendingQueue: ChatAction[] = [];

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const save = () => void options.history?.save(state.messages);

  const flushQueue = (shouldNotify: boolean) => {
    dequeueSharedFrame(onSharedFrame);
    if (pendingQueue.length === 0) return;
    const batch = pendingQueue;
    pendingQueue = [];
    const next = reduceChatBatch(state, batch);
    if (next === state) return;
    state = next;
    if (shouldNotify) notify();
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

  const dispatch = (action: ChatAction, suppressNotify = false) => {
    // Coalesce high-frequency streaming deltas into one commit per animation frame once already streaming,
    // and defer empty `message-start` while submitted so it merges with the first content delta.
    if (
      useFrameCoalescing &&
      ((state.status === 'streaming' && BATCHABLE_STREAM_ACTIONS.has(action.type)) ||
        (state.status === 'submitted' && action.type === 'message-start'))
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
    if (next === state) return;
    state = next;
    if (state.status !== 'streaming' && state.status !== 'submitted') save();
    if (!suppressNotify) notify();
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
    const turn: ChatTurn = { threadId, runId, ...(text !== undefined ? { text } : {}), messages: state.messages, approvals };
    try {
      const extra = typeof options.init === 'function' ? await options.init() : (options.init ?? {});
      const headers = new Headers(extra.headers);
      headers.set('Content-Type', 'application/json');
      if (!headers.has('Accept')) headers.set('Accept', acceptHeader(options.protocol));
      const response = await doFetch(options.url, {
        ...extra,
        method: extra.method ?? 'POST',
        headers,
        body: JSON.stringify(options.body ? options.body(turn) : defaultBody(options.protocol, turn)),
        signal: current.signal,
      });
      if (!response.ok) {
        const error = await httpError(response);
        if (controller === current) dispatch({ type: 'run-error', message: error.message, code: String(error.status), notSent: true });
        return;
      }
      reached = true;
      if (approvals.length > 0) dispatch({ type: 'tool-approval-sent', approvalIds: approvals.map((answer) => answer.approvalId) });
      const guarded = (action: ChatAction) => {
        if (controller === current && !current.signal.aborted) dispatch(action);
      };
      await readReply(response, options.protocol ?? protocolOf(response), guarded, {
        messageId: createId(),
        onChunk: options.onChunk,
        replyText: options.replyText,
      });
      flushQueue(true);
      finished = controller === current && !current.signal.aborted;
    } catch (error) {
      if (current.signal.aborted || controller !== current) return;
      dispatch({ type: 'run-error', message: error instanceof Error ? error.message : String(error), ...(reached ? {} : { notSent: true }) });
    } finally {
      if (controller === current) controller = undefined;
    }
    // answers given while this reply was streaming go as soon as it ends
    if (finished && state.status !== 'error') await flush();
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
      stop();
      // Merge `user-message` and immediate `run-start` into one subscriber notification
      dispatch({ type: 'user-message', id: createId(), text }, true);
      await request(text, unsent());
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
      pendingQueue = [];
      cancelFrame();
      threadId = createId();
      dispatch({ type: 'reset' });
      save();
    },
  };
}
