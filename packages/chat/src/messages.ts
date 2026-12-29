import {
  buildPartIndex,
  getStateIndex,
  partKey,
  syncToolIndex,
  transferStateIndex,
  type StateIndex,
} from './index-store.js';
import type { ChatMessage, ChatPart, ChatRole, ChatState, ToolPart } from './model.js';

function getPartMap(idx: StateIndex, message: ChatMessage): Map<string, number> {
  let map = idx.partIndexByMsg.get(message);
  if (!map) {
    map = buildPartIndex(message);
    idx.partIndexByMsg.set(message, map);
  }
  return map;
}

/** Returns the state with message `id` changed by `update`; creates it (as `role`) when missing. */
export function updateMessage(
  state: ChatState,
  id: string,
  update: (message: ChatMessage) => ChatMessage,
  role: ChatRole = 'assistant',
): ChatState {
  const idx = getStateIndex(state);
  const index = idx.msgById.get(id);
  if (index === undefined) {
    const base: ChatMessage = { id, role, parts: [] };
    const created = update(base);
    const messages = state.messages.slice();
    const newIndex = messages.length;
    messages.push(created);
    const next: ChatState = { ...state, messages };
    idx.msgById.set(id, newIndex);
    if (role === 'user') idx.turnStartIdx = newIndex + 1;
    idx.partIndexByMsg.set(created, buildPartIndex(created));
    for (let p = 0; p < created.parts.length; p += 1) {
      const part = created.parts[p]!;
      if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(newIndex);
      if (part.type === 'tool') syncToolIndex(idx, newIndex, p, part);
    }
    transferStateIndex(state, next, idx);
    return next;
  }
  const current = state.messages[index]!;
  const updated = update(current);
  if (updated === current) return state;
  const messages = state.messages.slice();
  messages[index] = updated;
  const next: ChatState = { ...state, messages };
  transferStateIndex(state, next, idx);
  return next;
}

/** O(1) keyed part upsert on a message, updating the StateIndex part map without scanning. */
export function upsertPartByKey<P extends ChatPart>(
  idx: StateIndex,
  msgIdx: number,
  message: ChatMessage,
  key: string,
  change: (part: P) => P,
  create: () => P,
): ChatMessage {
  const pMap = getPartMap(idx, message);
  const foundIdx = pMap.get(key);
  if (foundIdx === undefined) {
    const created = change(create());
    const parts = message.parts.slice();
    const newPartIdx = parts.length;
    parts.push(created);
    const nextMsg: ChatMessage = { ...message, parts };
    pMap.set(key, newPartIdx);
    idx.partIndexByMsg.delete(message);
    idx.partIndexByMsg.set(nextMsg, pMap);
    if ((created.type === 'text' || created.type === 'reasoning') && !created.done) {
      idx.openTextMsgs.add(msgIdx);
    } else if (created.type === 'tool') {
      syncToolIndex(idx, msgIdx, newPartIdx, created);
    }
    return nextMsg;
  }
  const existing = message.parts[foundIdx] as P;
  const changed = change(existing);
  if (changed === existing) return message;
  const parts = message.parts.slice();
  parts[foundIdx] = changed;
  const nextMsg: ChatMessage = { ...message, parts };
  idx.partIndexByMsg.delete(message);
  idx.partIndexByMsg.set(nextMsg, pMap);
  if ((changed.type === 'text' || changed.type === 'reasoning') && !changed.done) {
    idx.openTextMsgs.add(msgIdx);
  } else if (changed.type === 'tool') {
    syncToolIndex(idx, msgIdx, foundIdx, changed);
  }
  return nextMsg;
}

/** Changes the part matched by `find`, or appends `create()` when none matches. */
export function upsertPart<P extends ChatPart>(
  message: ChatMessage,
  find: (part: ChatPart) => part is P,
  change: (part: P) => P,
  create: () => P,
): ChatMessage {
  const index = message.parts.findIndex(find);
  const parts = message.parts.slice();
  if (index === -1) parts.push(change(create()));
  else parts[index] = change(parts[index] as P);
  return { ...message, parts };
}

/** O(1) lookup of the latest tool call with this id. */
export function findToolPart(state: ChatState, toolCallId: string): { messageId: string; part: ToolPart } | undefined {
  const idx = getStateIndex(state);
  const loc = idx.toolLoc.get(toolCallId);
  if (!loc) return undefined;
  const msg = state.messages[loc.msgIdx];
  const part = msg?.parts[loc.partIdx];
  if (msg && part && part.type === 'tool' && part.toolCallId === toolCallId) {
    return { messageId: msg.id, part };
  }
  return undefined;
}

/** O(1) lookup of a tool call by its approvalId. */
export function findToolPartByApproval(state: ChatState, approvalId: string): ToolPart | undefined {
  const idx = getStateIndex(state);
  const toolCallId = idx.approvalToTool.get(approvalId);
  if (toolCallId === undefined) return undefined;
  const found = findToolPart(state, toolCallId);
  return found?.part.approval?.id === approvalId ? found.part : undefined;
}

/** O(1) normalized replacement of one tool part in place (no full-array scan or map closure). */
export function replaceToolPart(state: ChatState, toolCallId: string, nextPart: ToolPart): ChatState {
  const idx = getStateIndex(state);
  const loc = idx.toolLoc.get(toolCallId);
  if (!loc) return state;
  const msg = state.messages[loc.msgIdx];
  if (!msg) return state;
  const prevPart = msg.parts[loc.partIdx];
  if (!prevPart || prevPart === nextPart) return state;

  const parts = msg.parts.slice();
  parts[loc.partIdx] = nextPart;
  const nextMsg: ChatMessage = { ...msg, parts };

  const pMap = idx.partIndexByMsg.get(msg);
  if (pMap) {
    idx.partIndexByMsg.delete(msg);
    idx.partIndexByMsg.set(nextMsg, pMap);
  }

  const messages = state.messages.slice();
  messages[loc.msgIdx] = nextMsg;
  const nextState: ChatState = { ...state, messages };
  syncToolIndex(idx, loc.msgIdx, loc.partIdx, nextPart);
  transferStateIndex(state, nextState, idx);
  return nextState;
}

/** O(1) append of a new part onto a message (by id, creating the message when absent). */
export function appendPartToMessage(
  state: ChatState,
  messageId: string,
  part: ChatPart,
  role: ChatRole = 'assistant',
): ChatState {
  const idx = getStateIndex(state);
  const msgIdx = idx.msgById.get(messageId);
  if (msgIdx === undefined) {
    const created: ChatMessage = { id: messageId, role, parts: [part] };
    const messages = state.messages.slice();
    const newIdx = messages.length;
    messages.push(created);
    const nextState: ChatState = { ...state, messages };
    idx.msgById.set(messageId, newIdx);
    if (role === 'user') idx.turnStartIdx = newIdx + 1;
    const pMap = new Map<string, number>();
    const key = partKey(part);
    if (key !== undefined) pMap.set(key, 0);
    idx.partIndexByMsg.set(created, pMap);
    if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(newIdx);
    if (part.type === 'tool') syncToolIndex(idx, newIdx, 0, part);
    transferStateIndex(state, nextState, idx);
    return nextState;
  }
  const msg = state.messages[msgIdx]!;
  const parts = msg.parts.slice();
  const newPartIdx = parts.length;
  parts.push(part);
  const nextMsg: ChatMessage = { ...msg, parts };
  const pMap = getPartMap(idx, msg);
  const key = partKey(part);
  if (key !== undefined && !pMap.has(key)) pMap.set(key, newPartIdx);
  idx.partIndexByMsg.delete(msg);
  idx.partIndexByMsg.set(nextMsg, pMap);
  if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(msgIdx);
  if (part.type === 'tool') syncToolIndex(idx, msgIdx, newPartIdx, part);

  const messages = state.messages.slice();
  messages[msgIdx] = nextMsg;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}
