import { applyJsonPatch } from '@aikitstudio/agul-patch';
import type { ChatAction } from './actions.js';
import { buildPartIndex, getStateIndex, syncToolIndex, transferStateIndex, type StateIndex } from './index-store.js';
import {
  initialChatState,
  TOOL_RUN_FAILED_TEXT,
  TOOL_STOPPED_TEXT,
  type ChatMessage,
  type ChatPart,
  type ChatState,
  type DataPart,
  type FilePart,
  type ReasoningPart,
  type SourcePart,
  type TextPart,
  type ToolPart,
} from './model.js';
import {
  appendPartToMessage,
  findToolPart,
  findToolPartByApproval,
  updateMessage,
  upsertPartByKey,
} from './messages.js';
import { createPartsDraft, partAt, partPush, partSet, type PartsDraft } from './parts-list.js';
import { closeOpenText, closeTurn, expireApprovals } from './run-end.js';
import { canMoveTo, moveTool, parseToolInput } from './tools.js';

type DirectToolAction = Extract<
  ChatAction,
  { type: 'tool-input-delta' | 'tool-input' | 'tool-output' | 'tool-error' | 'tool-denied' }
>;

type BatchableToolAction = DirectToolAction | Extract<ChatAction, { type: 'tool-start' }>;

function isBatchableToolAction(action: ChatAction): action is BatchableToolAction {
  const t = action.type;
  return (
    t === 'tool-start' ||
    t === 'tool-input-delta' ||
    t === 'tool-input' ||
    t === 'tool-output' ||
    t === 'tool-error' ||
    t === 'tool-denied'
  );
}

function resolveMsgIdx(messages: ChatMessage[], idx: StateIndex, messageId: string): number | undefined {
  const lastIdx = messages.length - 1;
  return lastIdx >= 0 && messages[lastIdx]!.id === messageId ? lastIdx : idx.msgById.get(messageId);
}

function findTextPartIdx(
  idx: StateIndex,
  msgIdx: number,
  parts: ChatPart[],
  kind: 'text' | 'reasoning',
  partId: string,
): number {
  const len = parts.length;
  if (len === 0) return -1;
  const last = partAt(parts, len - 1)!;
  if (last.type === kind && last.id === partId) return len - 1;
  if (len <= 4) {
    for (let i = 0; i < len - 1; i += 1) {
      const p = parts[i]!;
      if (p.type === kind && p.id === partId) return i;
    }
    return -1;
  }
  const pMap = (idx.partMaps[msgIdx] ??= buildPartIndex({ id: '', role: 'assistant', parts }));
  return pMap.get(`${kind === 'text' ? 't:' : 'r:'}${partId}`) ?? -1;
}

function replaceMsg(state: ChatState, idx: StateIndex, msgIdx: number, nextMsg: ChatMessage): ChatState {
  const msgs = state.messages;
  const len = msgs.length;
  const messages = len === 1 ? [nextMsg] : len === 2 ? (msgIdx === 0 ? [nextMsg, msgs[1]!] : [msgs[0]!, nextMsg]) : msgs.slice();
  if (len > 2) messages[msgIdx] = nextMsg;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

/**
 * Amortized O(N) V8 ConsString flattening at power-of-2 length boundaries (>= 64 KB)
 * prevents 1M-token single-reply streams from retaining 40+ MB of ConsString tree nodes.
 */
function concatFlat(prev: string, delta: string): string {
  const next = prev + delta;
  if (next.length >= 65_536 && Math.clz32(prev.length) !== Math.clz32(next.length)) next.indexOf('\uFFFF');
  return next;
}

function applyToolUpdate(prev: ToolPart, action: DirectToolAction): ToolPart {
  switch (action.type) {
    case 'tool-input-delta':
      return prev.state === 'input-streaming' ? { ...prev, inputText: concatFlat(prev.inputText, action.delta) } : prev;
    case 'tool-input':
      return canMoveTo(prev.state, 'input-available')
        ? { ...prev, input: action.input !== undefined ? action.input : parseToolInput(prev.inputText), state: 'input-available' }
        : prev;
    case 'tool-output': {
      const target = prev.state === 'approval-responded' && prev.approval?.approved === false ? 'output-denied' : 'output-available';
      return canMoveTo(prev.state, target) ? { ...prev, output: action.output, state: target } : prev;
    }
    case 'tool-error':
      return canMoveTo(prev.state, 'output-error')
        ? action.input !== undefined
          ? { ...prev, errorText: action.errorText, input: action.input, state: 'output-error' }
          : { ...prev, errorText: action.errorText, state: 'output-error' }
        : prev;
    case 'tool-denied':
      return canMoveTo(prev.state, 'output-denied') ? { ...prev, state: 'output-denied' } : prev;
  }
}

function updateTextPart(state: ChatState, messageId: string, partId: string, kind: 'text' | 'reasoning', delta: string | null): ChatState {
  const idx = getStateIndex(state);
  const msgIdx = resolveMsgIdx(state.messages, idx, messageId);
  if (msgIdx === undefined) {
    return appendPartToMessage(state, messageId, { type: kind, id: partId, text: delta ?? '', done: delta === null }, 'assistant');
  }
  const msg = state.messages[msgIdx]!;
  const parts = msg.parts;
  // Monomorphic fast path for the 99% case: single active text/reasoning part at the tail
  if (parts.length === 1 && delta !== null) {
    const p0 = parts[0]!;
    if (p0.type === kind && p0.id === partId) {
      if (p0.done) return state;
      return replaceMsg(state, idx, msgIdx, {
        ...msg,
        parts: [{ type: kind, id: partId, text: concatFlat(p0.text, delta), done: false }],
      });
    }
  }
  const partIdx = findTextPartIdx(idx, msgIdx, parts, kind, partId);
  let nextParts: ChatPart[];
  if (partIdx === -1) {
    nextParts = partPush(parts, { type: kind, id: partId, text: delta ?? '', done: delta === null });
    idx.partMaps[msgIdx]?.set(`${kind === 'text' ? 't:' : 'r:'}${partId}`, nextParts.length - 1);
    if (delta !== null) idx.openTextMsgs.add(msgIdx);
  } else {
    const existing = partAt(parts, partIdx) as TextPart | ReasoningPart;
    if (existing.done) return state;
    if (delta === null && existing.text.length >= 1024) existing.text.indexOf('\uFFFF');
    nextParts = partSet(parts, partIdx, {
      type: kind,
      id: partId,
      text: delta === null ? existing.text : concatFlat(existing.text, delta),
      done: delta === null,
    });
  }
  return replaceMsg(state, idx, msgIdx, { ...msg, parts: nextParts });
}

/** Fused single-lookup O(1) tool mutation using structural-sharing chunked parts (zero closure for direct actions). */
function updateToolDirect(
  state: ChatState,
  toolCallId: string,
  change: DirectToolAction | ((part: ToolPart) => ToolPart),
): ChatState {
  const idx = getStateIndex(state);
  const loc = idx.toolLoc.get(toolCallId);
  if (!loc) return state;
  const msg = state.messages[loc.msgIdx];
  const prevPart = msg ? partAt(msg.parts, loc.partIdx) : undefined;
  if (!msg || !prevPart || prevPart.type !== 'tool' || prevPart.toolCallId !== toolCallId) return state;
  const nextPart = typeof change === 'function' ? change(prevPart) : applyToolUpdate(prevPart, change);
  if (nextPart === prevPart) return state;
  const nextParts = partSet(msg.parts, loc.partIdx, nextPart);
  syncToolIndex(idx, loc.msgIdx, loc.partIdx, nextPart);
  return replaceMsg(state, idx, loc.msgIdx, { ...msg, parts: nextParts });
}

function applyToolRunBatch(state: ChatState, actions: readonly ChatAction[], start: number, end: number): ChatState {
  const idx = getStateIndex(state);
  const drafts = new Map<number, PartsDraft>();
  let nextMessages: ChatMessage[] | undefined;
  let changed = false;

  const currentMessages = () => nextMessages ?? state.messages;
  const getDraft = (msgIdx: number): PartsDraft => {
    let draft = drafts.get(msgIdx);
    if (!draft) {
      draft = createPartsDraft(currentMessages()[msgIdx]!.parts);
      drafts.set(msgIdx, draft);
    }
    return draft;
  };

  for (let i = start; i < end; i += 1) {
    const action = actions[i] as BatchableToolAction;
    if (action.type === 'tool-start') {
      if (idx.toolLoc.has(action.toolCallId)) continue;
      const msgs = currentMessages();
      let msgIdx = resolveMsgIdx(msgs, idx, action.messageId);
      if (msgIdx === undefined) {
        nextMessages ??= state.messages.slice();
        msgIdx = nextMessages.length;
        nextMessages.push({ id: action.messageId, role: 'assistant', parts: [] });
        idx.msgById.set(action.messageId, msgIdx);
        idx.partMaps[msgIdx] = undefined;
      }
      const part: ToolPart = {
        type: 'tool',
        toolCallId: action.toolCallId,
        toolName: action.toolName,
        ...(action.title !== undefined ? { title: action.title } : {}),
        state: 'input-streaming',
        inputText: '',
      };
      const draft = getDraft(msgIdx);
      const partIdx = draft.push(part);
      idx.partMaps[msgIdx]?.set(`tool:${action.toolCallId}`, partIdx);
      idx.toolLoc.set(action.toolCallId, { msgIdx, partIdx });
      changed = true;
      continue;
    }

    const loc = idx.toolLoc.get(action.toolCallId);
    if (!loc || !currentMessages()[loc.msgIdx]) continue;
    const draft = getDraft(loc.msgIdx);
    const prev = draft.get(loc.partIdx);
    if (!prev || prev.type !== 'tool' || prev.toolCallId !== action.toolCallId) continue;
    const next = applyToolUpdate(prev, action);
    if (next === prev) continue;
    draft.set(loc.partIdx, next);
    if (next.approval !== undefined || idx.askingTools.size > 0) {
      syncToolIndex(idx, loc.msgIdx, loc.partIdx, next);
    }
    changed = true;
  }

  if (!changed) return state;
  const messages = nextMessages ?? state.messages.slice();
  for (const [mIdx, d] of drafts) {
    const msg = messages[mIdx]!;
    const parts = d.finish();
    if (parts !== msg.parts) messages[mIdx] = { ...msg, parts };
  }
  const nextState: ChatState =
    state.status === 'submitted' ? { ...state, status: 'streaming', messages } : { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

function expired(part: ToolPart, at: number | undefined): boolean {
  const until = part.approval?.expiresAt === undefined ? Number.NaN : Date.parse(part.approval.expiresAt);
  return at !== undefined && !Number.isNaN(until) && at >= until;
}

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
  if (next === state || next.status !== 'submitted' || NOT_CONTENT.has(action.type)) return next;
  const idx = getStateIndex(next);
  const streaming: ChatState = { ...next, status: 'streaming' };
  transferStateIndex(next, streaming, idx);
  return streaming;
}

/**
 * Applies a batch of chat actions in one pass, coalescing adjacent `text-delta`/`reasoning-delta` chunks
 * and batching runs of parallel tool updates onto a single structural-sharing `PartsDraft` per frame.
 */
export function reduceChatBatch(state: ChatState, actions: readonly ChatAction[]): ChatState {
  const n = actions.length;
  let cur = state;
  for (let i = 0; i < n; ) {
    const a = actions[i]!;
    if (a.type === 'text-delta' || a.type === 'reasoning-delta') {
      let j = i + 1;
      let delta = a.delta;
      while (j < n) {
        const b = actions[j]!;
        if (b.type === a.type && b.messageId === a.messageId && b.partId === a.partId) {
          delta += b.delta;
          j += 1;
        } else {
          break;
        }
      }
      cur = chatReducer(cur, j === i + 1 ? a : { ...a, delta });
      i = j;
    } else if (isBatchableToolAction(a)) {
      let j = i + 1;
      while (j < n && isBatchableToolAction(actions[j]!)) j += 1;
      if (j - i >= 2) {
        cur = applyToolRunBatch(cur, actions, i, j);
      } else {
        cur = chatReducer(cur, a);
      }
      i = j;
    } else {
      cur = chatReducer(cur, a);
      i += 1;
    }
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
  for (let i = msgs.length - 1; i >= start; i -= 1) {
    const parts = msgs[i]!.parts;
    for (let p = 0; p < parts.length; p += 1) {
      const part = partAt(parts, p)!;
      if (part.type === 'text' || part.type === 'reasoning') chars += part.text.length;
      else if (part.type === 'tool') chars += part.inputText.length;
    }
    if (chars > maxTotalChars && i < msgs.length - 2) {
      start = i + 1;
      break;
    }
  }
  return start === 0 ? state : { ...state, messages: msgs.slice(start) };
}

function reduce(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return initialChatState;
    case 'user-message': {
      const base = expireApprovals(state);
      const idx = getStateIndex(base);
      const newIdx = base.messages.length;
      const userMsg: ChatMessage = { id: action.id, role: 'user', parts: [{ type: 'text', id: action.id, text: action.text, done: true }] };
      const next: ChatState = { ...base, status: 'submitted', error: undefined, messages: [...base.messages, userMsg] };
      idx.msgById.set(action.id, newIdx);
      idx.turnStartIdx = newIdx + 1;
      idx.partMaps[newIdx] = undefined;
      transferStateIndex(base, next, idx);
      return next;
    }
    case 'run-start': {
      const idx = getStateIndex(state);
      const next: ChatState = { ...state, status: state.status === 'streaming' ? 'streaming' : 'submitted', error: undefined, runId: action.runId };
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
      const error = { message, ...(code !== undefined ? { code } : {}), ...(messageId !== undefined ? { messageId } : {}) };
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
      return updateTextPart(state, action.messageId, action.partId, 'text', action.delta);
    case 'text-end':
      return updateTextPart(state, action.messageId, action.partId, 'text', null);
    case 'reasoning-delta':
      return updateTextPart(state, action.messageId, action.partId, 'reasoning', action.delta);
    case 'reasoning-end':
      return updateTextPart(state, action.messageId, action.partId, 'reasoning', null);
    case 'tool-start': {
      const idx = getStateIndex(state);
      const existingLoc = idx.toolLoc.get(action.toolCallId);
      if (existingLoc !== undefined && existingLoc.msgIdx >= idx.turnStartIdx) return state;
      return appendPartToMessage(
        state,
        action.messageId,
        {
          type: 'tool',
          toolCallId: action.toolCallId,
          toolName: action.toolName,
          ...(action.title !== undefined ? { title: action.title } : {}),
          state: 'input-streaming',
          inputText: '',
        },
        'assistant',
      );
    }
    case 'tool-input-delta':
    case 'tool-input':
    case 'tool-output':
    case 'tool-error':
    case 'tool-denied':
      return updateToolDirect(state, action.toolCallId, action);
    case 'tool-approval-request': {
      const approval = {
        id: action.approvalId,
        ...(action.reason !== undefined ? { requestReason: action.reason } : {}),
        ...(action.expiresAt !== undefined ? { expiresAt: action.expiresAt } : {}),
        ...action.server,
      };
      if (!findToolPart(state, action.toolCallId) && action.messageId !== undefined) {
        return appendPartToMessage(
          state,
          action.messageId,
          { type: 'tool', toolCallId: action.toolCallId, toolName: action.toolName ?? '', state: 'approval-requested', inputText: '', approval },
          'assistant',
        );
      }
      return updateToolDirect(state, action.toolCallId, (part) => moveTool(part, 'approval-requested', { approval }));
    }
    case 'tool-approval-response': {
      const part = findToolPartByApproval(state, action.approvalId);
      if (!part || expired(part, action.at)) return state;
      return updateToolDirect(state, part.toolCallId, (current) =>
        moveTool(current, 'approval-responded', {
          approval: { ...current.approval!, approved: action.approved, ...(action.reason !== undefined ? { reason: action.reason } : {}) },
        }),
      );
    }
    case 'tool-approval-sent':
      return action.approvalIds.reduce((current, approvalId) => {
        const part = findToolPartByApproval(current, approvalId);
        if (!part || part.state !== 'approval-responded' || part.approval!.sent) return current;
        return updateToolDirect(current, part.toolCallId, (tool) => ({ ...tool, approval: { ...tool.approval!, sent: true } }));
      }, state);
    case 'data': {
      const { name, id, data } = action;
      if (id === undefined) return appendPartToMessage(state, action.messageId, { type: 'data', name, data }, 'assistant');
      const idx = getStateIndex(state);
      const msgIdx = idx.msgById.get(action.messageId);
      if (msgIdx === undefined) return appendPartToMessage(state, action.messageId, { type: 'data', name, id, data }, 'assistant');
      const msg = state.messages[msgIdx]!;
      const nextMsg = upsertPartByKey<DataPart>(idx, msgIdx, msg, `d:${name}\0${id}`, (part) => ({ ...part, data }), () => ({ type: 'data', name, id, data }));
      return nextMsg === msg ? state : replaceMsg(state, idx, msgIdx, nextMsg);
    }
    case 'file-part': {
      const part: FilePart = {
        type: 'file',
        id: action.id,
        name: action.name,
        mediaType: action.mediaType,
        ...(action.url !== undefined ? { url: action.url } : {}),
        ...(action.sizeBytes !== undefined ? { sizeBytes: action.sizeBytes } : {}),
      };
      const idx = getStateIndex(state);
      const msgIdx = idx.msgById.get(action.messageId);
      if (msgIdx === undefined) return appendPartToMessage(state, action.messageId, part, 'assistant');
      const msg = state.messages[msgIdx]!;
      const nextMsg = upsertPartByKey<FilePart>(idx, msgIdx, msg, `f:${action.id}`, () => part, () => part);
      return nextMsg === msg ? state : replaceMsg(state, idx, msgIdx, nextMsg);
    }
    case 'source-part': {
      const part: SourcePart = {
        type: 'source',
        id: action.id,
        sourceType: action.sourceType,
        ...(action.url !== undefined ? { url: action.url } : {}),
        ...(action.title !== undefined ? { title: action.title } : {}),
        ...(action.mediaType !== undefined ? { mediaType: action.mediaType } : {}),
      };
      const idx = getStateIndex(state);
      const msgIdx = idx.msgById.get(action.messageId);
      if (msgIdx === undefined) return appendPartToMessage(state, action.messageId, part, 'assistant');
      const msg = state.messages[msgIdx]!;
      const nextMsg = upsertPartByKey<SourcePart>(idx, msgIdx, msg, `s:${action.id}`, () => part, () => part);
      return nextMsg === msg ? state : replaceMsg(state, idx, msgIdx, nextMsg);
    }
    case 'state-snapshot': {
      const idx = getStateIndex(state);
      const next: ChatState = { ...state, agentState: action.state };
      transferStateIndex(state, next, idx);
      return next;
    }
    case 'state-delta': {
      if (action.delta.length === 0) return state;
      let nextAgentState: unknown;
      try {
        nextAgentState = applyJsonPatch(state.agentState ?? {}, action.delta);
      } catch {
        // Fail-closed: hostile or malformed RFC 6902 patch leaves state untouched
        return state;
      }
      if (nextAgentState === state.agentState) return state;
      const idx = getStateIndex(state);
      const next: ChatState = { ...state, agentState: nextAgentState };
      transferStateIndex(state, next, idx);
      return next;
    }
  }
}

export { syncToolIndex, type ChatPart };
