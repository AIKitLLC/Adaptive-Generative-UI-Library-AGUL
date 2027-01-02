import type { ChatMessage, ChatPart, ChatState, ToolPart } from './model.js';
import { forEachPart } from './parts-list.js';

export interface ToolLocation {
  msgIdx: number;
  partIdx: number;
}

/**
 * Internal O(1) normalized lookup table attached to a `ChatState` via WeakMap so the public
 * `ChatState` shape stays 100% unchanged while eliminating O(M * P) linear scans.
 *
 * Uses linear single-owner transfer: when `chatReducer(state, action)` advances a tip state,
 * ownership of the index moves in O(1) to the returned `nextState` with zero map cloning.
 * Per-message part maps are indexed by `msgIdx` (lazily built only when `parts.length > 4`),
 * avoiding WeakMap ephemeron churn on every streaming delta.
 */
export interface StateIndex {
  msgById: Map<string, number>;
  partMaps: Array<Map<string, number> | undefined>;
  toolLoc: Map<string, ToolLocation>;
  approvalToTool: Map<string, string>;
  turnStartIdx: number;
  openTextMsgs: Set<number>;
  askingTools: Set<string>;
}

const stateIndexes = new WeakMap<ChatState, StateIndex>();

export function partKey(part: ChatPart): string | undefined {
  switch (part.type) {
    case 'text':
      return `t:${part.id}`;
    case 'reasoning':
      return `r:${part.id}`;
    case 'tool':
      return `tool:${part.toolCallId}`;
    case 'data':
      return part.id !== undefined ? `d:${part.name}\0${part.id}` : undefined;
    case 'file':
      return `f:${part.id}`;
    case 'source':
      return `s:${part.id}`;
  }
}

export function buildPartIndex(message: ChatMessage): Map<string, number> {
  const map = new Map<string, number>();
  forEachPart(message.parts, (part, i) => {
    const key = partKey(part);
    if (key !== undefined && !map.has(key)) map.set(key, i);
  });
  return map;
}

function isAskingTool(part: ToolPart): boolean {
  return part.state === 'approval-requested' || (part.state === 'approval-responded' && !part.approval?.sent);
}

export function buildStateIndex(state: ChatState): StateIndex {
  const msgById = new Map<string, number>();
  const messages = state.messages;
  const partMaps: Array<Map<string, number> | undefined> = [];
  const toolLoc = new Map<string, ToolLocation>();
  const approvalToTool = new Map<string, string>();
  const openTextMsgs = new Set<number>();
  const askingTools = new Set<string>();
  let turnStartIdx = 0;

  for (let m = 0; m < messages.length; m += 1) {
    const msg = messages[m]!;
    msgById.set(msg.id, m);
    if (msg.role === 'user') turnStartIdx = m + 1;

    const pMap = msg.parts.length > 4 ? new Map<string, number>() : undefined;
    forEachPart(msg.parts, (part, p) => {
      if (pMap) {
        const key = partKey(part);
        if (key !== undefined && !pMap.has(key)) pMap.set(key, p);
      }
      if ((part.type === 'text' || part.type === 'reasoning') && !part.done) {
        openTextMsgs.add(m);
      } else if (part.type === 'tool') {
        toolLoc.set(part.toolCallId, { msgIdx: m, partIdx: p });
        if (part.approval?.id !== undefined) approvalToTool.set(part.approval.id, part.toolCallId);
        if (isAskingTool(part)) askingTools.add(part.toolCallId);
        else if (askingTools.size > 0) askingTools.delete(part.toolCallId);
      }
    });
    partMaps[m] = pMap;
  }

  return { msgById, partMaps, toolLoc, approvalToTool, turnStartIdx, openTextMsgs, askingTools };
}

/** Retrieves (or lazily builds) the O(1) index for `state`. */
export function getStateIndex(state: ChatState): StateIndex {
  let idx = stateIndexes.get(state);
  if (!idx) {
    idx = buildStateIndex(state);
    stateIndexes.set(state, idx);
  }
  return idx;
}

/**
 * Transfers linear ownership of `idx` from `prev` to `next` in O(1) with zero map copy.
 * If `prev` is ever passed into `chatReducer` again later, `getStateIndex(prev)` cleanly rebuilds.
 */
export function transferStateIndex(prev: ChatState, next: ChatState, idx: StateIndex): void {
  if (prev !== next) {
    stateIndexes.delete(prev);
    stateIndexes.set(next, idx);
  }
}

export function syncToolIndex(idx: StateIndex, msgIdx: number, partIdx: number, part: ToolPart): void {
  const existing = idx.toolLoc.get(part.toolCallId);
  if (!existing || existing.msgIdx !== msgIdx || existing.partIdx !== partIdx) {
    idx.toolLoc.set(part.toolCallId, { msgIdx, partIdx });
  }
  if (part.approval?.id !== undefined) idx.approvalToTool.set(part.approval.id, part.toolCallId);
  if (isAskingTool(part)) idx.askingTools.add(part.toolCallId);
  else if (idx.askingTools.size > 0) idx.askingTools.delete(part.toolCallId);
}
