import type { ChatAction } from './actions.js';
import { getStateIndex, syncToolIndex, transferStateIndex } from './index-store.js';
import {
  initialChatState,
  TOOL_RUN_FAILED_TEXT,
  TOOL_STOPPED_TEXT,
  type ChatMessage,
  type ChatPart,
  type ChatState,
  type DataPart,
  type ReasoningPart,
  type TextPart,
  type ToolPart,
} from './model.js';
import {
  appendPartToMessage,
  findToolPart,
  findToolPartByApproval,
  replaceToolPart,
  updateMessage,
  upsertPartByKey,
} from './messages.js';
import { closeOpenText, closeTurn, expireApprovals } from './run-end.js';
import { moveTool, parseToolInput } from './tools.js';

function appendText<P extends TextPart | ReasoningPart>(
  state: ChatState,
  messageId: string,
  key: string,
  create: () => P,
  delta: string,
): ChatState {
  const idx = getStateIndex(state);
  const msgIdx = idx.msgById.get(messageId);
  if (msgIdx === undefined) {
    const part = create();
    const first = part.done ? part : ({ ...part, text: part.text + delta } as P);
    return appendPartToMessage(state, messageId, first, 'assistant');
  }
  const msg = state.messages[msgIdx]!;
  const nextMsg = upsertPartByKey(idx, msgIdx, msg, key, (part) => (part.done ? part : ({ ...part, text: part.text + delta } as P)), create);
  if (nextMsg === msg) return state;
  const messages = state.messages.slice();
  messages[msgIdx] = nextMsg;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

function endText<P extends TextPart | ReasoningPart>(
  state: ChatState,
  messageId: string,
  key: string,
  create: () => P,
): ChatState {
  const idx = getStateIndex(state);
  const msgIdx = idx.msgById.get(messageId);
  if (msgIdx === undefined) {
    return appendPartToMessage(state, messageId, { ...create(), done: true }, 'assistant');
  }
  const msg = state.messages[msgIdx]!;
  const nextMsg = upsertPartByKey(idx, msgIdx, msg, key, (part) => (part.done ? part : ({ ...part, done: true } as P)), create);
  if (nextMsg === msg) return state;
  const messages = state.messages.slice();
  messages[msgIdx] = nextMsg;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

function changeTool(state: ChatState, toolCallId: string, change: (part: ToolPart) => ToolPart): ChatState {
  const found = findToolPart(state, toolCallId);
  if (!found) return state;
  const next = change(found.part);
  return next === found.part ? state : replaceToolPart(state, toolCallId, next);
}

function expired(part: ToolPart, at: number | undefined): boolean {
  const until = part.approval?.expiresAt === undefined ? Number.NaN : Date.parse(part.approval.expiresAt);
  return at !== undefined && !Number.isNaN(until) && at >= until;
}

function inThisTurn(state: ChatState, toolCallId: string): boolean {
  const idx = getStateIndex(state);
  const loc = idx.toolLoc.get(toolCallId);
  return loc !== undefined && loc.msgIdx >= idx.turnStartIdx;
}

/** Actions that do not put anything of the reply on screen, so they never move `submitted` to `streaming`. */
const NOT_CONTENT = new Set<ChatAction['type']>([
  'reset',
  'user-message',
  'run-start',
  'run-finish',
  'run-error',
  'run-abort',
  'message-start',
  'tool-approval-response',
  'tool-approval-sent',
]);

/** Pure: same state and action in, same state out. Actions that do not fit the current state are ignored. */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  const next = reduce(state, action);
  if (next.status !== 'submitted' || NOT_CONTENT.has(action.type) || next === state) return next;
  const idx = getStateIndex(next);
  const streaming: ChatState = { ...next, status: 'streaming' };
  transferStateIndex(next, streaming, idx);
  return streaming;
}

/**
 * Applies a batch of chat actions in one pass, coalescing adjacent `text-delta`, `reasoning-delta`,
 * and `tool-input-delta` actions for the same part before touching state arrays — eliminating
 * O(N * P) array copies when streaming bursts of tokens or parallel tool calls in a single frame.
 */
export function reduceChatBatch(state: ChatState, actions: readonly ChatAction[]): ChatState {
  const n = actions.length;
  if (n === 0) return state;
  if (n === 1) return chatReducer(state, actions[0]!);

  // Fast coalescing pass: merge consecutive deltas targeting the same part or toolCallId
  let cur = state;
  let i = 0;
  while (i < n) {
    const a = actions[i]!;
    if (a.type === 'text-delta') {
      let j = i + 1;
      let delta = a.delta;
      while (j < n) {
        const b = actions[j]!;
        if (b.type === 'text-delta' && b.messageId === a.messageId && b.partId === a.partId) {
          delta += b.delta;
          j += 1;
        } else {
          break;
        }
      }
      cur = chatReducer(cur, j === i + 1 ? a : { ...a, delta });
      i = j;
      continue;
    }
    if (a.type === 'reasoning-delta') {
      let j = i + 1;
      let delta = a.delta;
      while (j < n) {
        const b = actions[j]!;
        if (b.type === 'reasoning-delta' && b.messageId === a.messageId && b.partId === a.partId) {
          delta += b.delta;
          j += 1;
        } else {
          break;
        }
      }
      cur = chatReducer(cur, j === i + 1 ? a : { ...a, delta });
      i = j;
      continue;
    }
    if (a.type === 'tool-input-delta') {
      let j = i + 1;
      let delta = a.delta;
      while (j < n) {
        const b = actions[j]!;
        if (b.type === 'tool-input-delta' && b.toolCallId === a.toolCallId) {
          delta += b.delta;
          j += 1;
        } else {
          break;
        }
      }
      cur = chatReducer(cur, j === i + 1 ? a : { ...a, delta });
      i = j;
      continue;
    }
    cur = chatReducer(cur, a);
    i += 1;
  }
  return cur;
}

export interface CompactHistoryOptions {
  /** Maximum number of messages retained in memory (default: 40). */
  maxMessages?: number;
  /** Maximum total text characters retained across completed earlier messages (default: 2_000_000). */
  maxTotalChars?: number;
}

/**
 * Pure structural-sharing history compaction for ultra-long ADE marathons (e.g. 10M+ tokens):
 * evicts the oldest completed turns once `maxMessages` or `maxTotalChars` is exceeded so JS heap stays flat.
 */
export function compactChatHistory(state: ChatState, options: CompactHistoryOptions = {}): ChatState {
  const maxMessages = options.maxMessages ?? 40;
  const maxTotalChars = options.maxTotalChars ?? 2_000_000;
  const msgs = state.messages;
  if (msgs.length <= 2) return state;

  let start = Math.max(0, msgs.length - maxMessages);
  let chars = 0;
  // Always keep at least the latest 2 messages (active turn)
  for (let i = msgs.length - 1; i >= start; i -= 1) {
    const parts = msgs[i]!.parts;
    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p]!;
      if (part.type === 'text' || part.type === 'reasoning') chars += part.text.length;
      else if (part.type === 'tool') chars += part.inputText.length;
    }
    if (chars > maxTotalChars && i < msgs.length - 2) {
      start = i + 1;
      break;
    }
  }
  if (start === 0) return state;
  const trimmed = msgs.slice(start);
  return { ...state, messages: trimmed };
}

function reduce(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return initialChatState;
    case 'user-message': {
      const base = expireApprovals(state);
      const idx = getStateIndex(base);
      const userMsg: ChatMessage = {
        id: action.id,
        role: 'user',
        parts: [{ type: 'text', id: action.id, text: action.text, done: true }],
      };
      const messages = base.messages.slice();
      const newIdx = messages.length;
      messages.push(userMsg);
      const next: ChatState = {
        ...base,
        status: 'submitted',
        error: undefined,
        messages,
      };
      idx.msgById.set(action.id, newIdx);
      idx.turnStartIdx = newIdx + 1;
      idx.partIndexByMsg.set(userMsg, new Map([[`t:${action.id}`, 0]]));
      transferStateIndex(base, next, idx);
      return next;
    }
    case 'run-start': {
      const idx = getStateIndex(state);
      const next: ChatState = {
        ...state,
        status: state.status === 'streaming' ? 'streaming' : 'submitted',
        error: undefined,
        runId: action.runId,
      };
      transferStateIndex(state, next, idx);
      return next;
    }
    case 'run-finish': {
      const closed = closeOpenText(state);
      const idx = getStateIndex(closed);
      const next: ChatState = { ...closed, status: 'ready' };
      transferStateIndex(closed, next, idx);
      return next;
    }
    case 'run-error': {
      const { message, code, messageId, notSent } = action;
      const error = {
        message,
        ...(code !== undefined ? { code } : {}),
        ...(messageId !== undefined ? { messageId } : {}),
      };
      const closed = closeTurn(closeOpenText(state), TOOL_RUN_FAILED_TEXT, 'run-failed', notSent === true);
      const idx = getStateIndex(closed);
      const next: ChatState = { ...closed, status: 'error', error };
      transferStateIndex(closed, next, idx);
      return next;
    }
    case 'run-abort': {
      const closed = closeTurn(closeOpenText(state), TOOL_STOPPED_TEXT, 'stopped');
      const idx = getStateIndex(closed);
      const next: ChatState = { ...closed, status: 'ready' };
      transferStateIndex(closed, next, idx);
      return next;
    }
    case 'message-start':
      return updateMessage(state, action.messageId, (message) => message, action.role);
    case 'text-delta':
      return appendText(
        state,
        action.messageId,
        `t:${action.partId}`,
        () => ({ type: 'text', id: action.partId, text: '', done: false }),
        action.delta,
      );
    case 'text-end':
      return endText(state, action.messageId, `t:${action.partId}`, () => ({
        type: 'text',
        id: action.partId,
        text: '',
        done: false,
      }));
    case 'reasoning-delta':
      return appendText(
        state,
        action.messageId,
        `r:${action.partId}`,
        () => ({ type: 'reasoning', id: action.partId, text: '', done: false }),
        action.delta,
      );
    case 'reasoning-end':
      return endText(state, action.messageId, `r:${action.partId}`, () => ({
        type: 'reasoning',
        id: action.partId,
        text: '',
        done: false,
      }));
    case 'tool-start': {
      // the same id again in this reply is a repeat; in an earlier turn it is a new call (ids may be reused)
      if (inThisTurn(state, action.toolCallId)) return state;
      const part: ToolPart = {
        type: 'tool',
        toolCallId: action.toolCallId,
        toolName: action.toolName,
        ...(action.title !== undefined ? { title: action.title } : {}),
        state: 'input-streaming',
        inputText: '',
      };
      return appendPartToMessage(state, action.messageId, part, 'assistant');
    }
    case 'tool-input-delta':
      return changeTool(state, action.toolCallId, (part) =>
        part.state === 'input-streaming' ? { ...part, inputText: part.inputText + action.delta } : part,
      );
    case 'tool-input':
      return changeTool(state, action.toolCallId, (part) =>
        moveTool(part, 'input-available', {
          input: action.input !== undefined ? action.input : parseToolInput(part.inputText),
        }),
      );
    case 'tool-approval-request': {
      const approval = {
        id: action.approvalId,
        ...(action.reason !== undefined ? { requestReason: action.reason } : {}),
        ...(action.expiresAt !== undefined ? { expiresAt: action.expiresAt } : {}),
        ...action.server,
      };
      if (!findToolPart(state, action.toolCallId) && action.messageId !== undefined) {
        const part: ToolPart = {
          type: 'tool',
          toolCallId: action.toolCallId,
          toolName: action.toolName ?? '',
          state: 'approval-requested',
          inputText: '',
          approval,
        };
        return appendPartToMessage(state, action.messageId, part, 'assistant');
      }
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'approval-requested', { approval }));
    }
    case 'tool-approval-response': {
      const part = findToolPartByApproval(state, action.approvalId);
      if (!part || expired(part, action.at)) return state;
      return changeTool(state, part.toolCallId, (current) =>
        moveTool(current, 'approval-responded', {
          approval: {
            ...current.approval!,
            approved: action.approved,
            ...(action.reason !== undefined ? { reason: action.reason } : {}),
          },
        }),
      );
    }
    case 'tool-approval-sent':
      return action.approvalIds.reduce((current, approvalId) => {
        const part = findToolPartByApproval(current, approvalId);
        if (!part || part.state !== 'approval-responded' || part.approval!.sent) return current;
        return changeTool(current, part.toolCallId, (tool) => ({
          ...tool,
          approval: { ...tool.approval!, sent: true },
        }));
      }, state);
    case 'tool-output':
      // after the user said no, a result is the server reporting on it (AG-UI has no denied event): still denied
      return changeTool(state, action.toolCallId, (part) =>
        part.state === 'approval-responded' && part.approval?.approved === false
          ? moveTool(part, 'output-denied', { output: action.output })
          : moveTool(part, 'output-available', { output: action.output }),
      );
    case 'tool-error':
      return changeTool(state, action.toolCallId, (part) =>
        moveTool(
          part,
          'output-error',
          action.input !== undefined ? { errorText: action.errorText, input: action.input } : { errorText: action.errorText },
        ),
      );
    case 'tool-denied':
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'output-denied'));
    case 'data': {
      const { name, id, data } = action;
      if (id === undefined) {
        return appendPartToMessage(state, action.messageId, { type: 'data', name, data }, 'assistant');
      }
      const idx = getStateIndex(state);
      const msgIdx = idx.msgById.get(action.messageId);
      if (msgIdx === undefined) {
        return appendPartToMessage(state, action.messageId, { type: 'data', name, id, data }, 'assistant');
      }
      const msg = state.messages[msgIdx]!;
      const nextMsg = upsertPartByKey<DataPart>(
        idx,
        msgIdx,
        msg,
        `d:${name}\0${id}`,
        (part) => ({ ...part, data }),
        () => ({ type: 'data', name, id, data }),
      );
      if (nextMsg === msg) return state;
      const messages = state.messages.slice();
      messages[msgIdx] = nextMsg;
      const nextState: ChatState = { ...state, messages };
      transferStateIndex(state, nextState, idx);
      return nextState;
    }
  }
}

export { syncToolIndex, type ChatPart };
