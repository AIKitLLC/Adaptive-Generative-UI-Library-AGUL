import {
  buildPartIndex,
  getStateIndex,
  partKey,
  syncToolIndex,
  transferStateIndex,
  type StateIndex,
} from './index-store.js';
import type { ChatMessage, ChatPart, ChatRole, ChatState, ToolPart } from './model.js';
import { forEachPart, partAt, partPush, partSet } from './parts-list.js';

function getPartMap(idx: StateIndex, msgIdx: number, message: ChatMessage): Map<string, number> {
  let map = idx.partMaps[msgIdx];
  if (!map) {
    map = buildPartIndex(message);
    idx.partMaps[msgIdx] = map;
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
    const created = update({ id, role, parts: [] });
    const newIndex = state.messages.length;
    const messages = [...state.messages, created];
    const next: ChatState = { ...state, messages };
    idx.msgById.set(id, newIndex);
    if (role === 'user') idx.turnStartIdx = newIndex + 1;
    idx.partMaps[newIndex] = created.parts.length > 4 ? buildPartIndex(created) : undefined;
    forEachPart(created.parts, (part, p) => {
      if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(newIndex);
      if (part.type === 'tool') syncToolIndex(idx, newIndex, p, part);
    });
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
  const pMap = getPartMap(idx, msgIdx, message);
  const foundIdx = pMap.get(key);
  if (foundIdx === undefined) {
    const created = change(create());
    const newPartIdx = message.parts.length;
    const parts = partPush(message.parts, created);
    pMap.set(key, newPartIdx);
    if ((created.type === 'text' || created.type === 'reasoning') && !created.done) idx.openTextMsgs.add(msgIdx);
    else if (created.type === 'tool') syncToolIndex(idx, msgIdx, newPartIdx, created);
    return { ...message, parts };
  }
  const existing = partAt(message.parts, foundIdx) as P;
  const changed = change(existing);
  if (changed === existing) return message;
  const parts = partSet(message.parts, foundIdx, changed);
  if ((changed.type === 'text' || changed.type === 'reasoning') && !changed.done) idx.openTextMsgs.add(msgIdx);
  else if (changed.type === 'tool') syncToolIndex(idx, msgIdx, foundIdx, changed);
  return { ...message, parts };
}

/** O(1) lookup of the latest tool call with this id. */
export function findToolPart(state: ChatState, toolCallId: string): { messageId: string; part: ToolPart } | undefined {
  const idx = getStateIndex(state);
  const loc = idx.toolLoc.get(toolCallId);
  if (!loc) return undefined;
  const msg = state.messages[loc.msgIdx];
  const part = msg ? partAt(msg.parts, loc.partIdx) : undefined;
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
    const newIdx = state.messages.length;
    const messages = [...state.messages, created];
    const nextState: ChatState = { ...state, messages };
    idx.msgById.set(messageId, newIdx);
    if (role === 'user') idx.turnStartIdx = newIdx + 1;
    idx.partMaps[newIdx] = undefined;
    if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(newIdx);
    if (part.type === 'tool') syncToolIndex(idx, newIdx, 0, part);
    transferStateIndex(state, nextState, idx);
    return nextState;
  }
  const msg = state.messages[msgIdx]!;
  const newPartIdx = msg.parts.length;
  const parts = partPush(msg.parts, part);
  const pMap = idx.partMaps[msgIdx];
  if (pMap) {
    const key = partKey(part);
    if (key !== undefined && !pMap.has(key)) pMap.set(key, newPartIdx);
  }
  if ((part.type === 'text' || part.type === 'reasoning') && !part.done) idx.openTextMsgs.add(msgIdx);
  if (part.type === 'tool') syncToolIndex(idx, msgIdx, newPartIdx, part);

  const messages = state.messages.slice();
  messages[msgIdx] = { ...msg, parts };
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}
