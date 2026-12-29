import { getStateIndex, syncToolIndex, transferStateIndex } from './index-store.js';
import {
  TERMINAL_TOOL_STATES,
  TOOL_EXPIRED_TEXT,
  type ChatMessage,
  type ChatPart,
  type ChatState,
  type ReasoningPart,
  type TextPart,
  type ToolEndReason,
  type ToolPart,
} from './model.js';
import { forEachPart, partMap } from './parts-list.js';

/** Messages after the last user message: the reply that a run end applies to. */
export function turnStart(messages: ChatMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]!.role === 'user') return index + 1;
  }
  return 0;
}

const openText = (part: ChatPart): part is TextPart | ReasoningPart =>
  (part.type === 'text' || part.type === 'reasoning') && !part.done;
const openTool = (part: ChatPart) => part.type === 'tool' && !TERMINAL_TOOL_STATES.includes(part.state);
/** An approval still asked for, or answered but never sent: either way the server never acted on it. */
const askingTool = (part: ChatPart) =>
  part.type === 'tool' && (part.state === 'approval-requested' || (part.state === 'approval-responded' && !part.approval?.sent));

/** A finished or failed run leaves no text still streaming, so a UI never shows a caret forever. */
export function closeOpenText(state: ChatState): ChatState {
  const idx = getStateIndex(state);
  if (idx.openTextMsgs.size === 0) return state;

  let messages: ChatMessage[] | undefined;
  for (const m of idx.openTextMsgs) {
    const message = state.messages[m];
    if (!message) continue;
    const nextParts = partMap(message.parts, (part) => {
      if (!openText(part)) return part;
      // Flatten deep V8 ConsString trees once a streamed text/reasoning part completes
      if (part.text.length >= 1024) part.text.indexOf('\uFFFF');
      return { ...part, done: true };
    });
    if (nextParts !== message.parts) {
      if (!messages) messages = state.messages.slice();
      messages[m] = { ...message, parts: nextParts };
    }
  }
  idx.openTextMsgs.clear();
  if (!messages) return state;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

function closeTool(part: ToolPart, errorText: string, endReason: ToolEndReason): ToolPart {
  if (part.state === 'approval-requested' || endReason === 'expired') {
    return { ...part, state: 'output-error', errorText: TOOL_EXPIRED_TEXT, endReason: 'expired' };
  }
  return { ...part, state: 'output-error', errorText, endReason };
}

function closeParts(message: ChatMessage, match: (part: ChatPart) => boolean, errorText: string, endReason: ToolEndReason): ChatMessage {
  const nextParts = partMap(message.parts, (part) => (part.type === 'tool' && match(part) ? closeTool(part, errorText, endReason) : part));
  return nextParts === message.parts ? message : { ...message, parts: nextParts };
}

/**
 * A new user message abandons every approval still asked for, or answered but not sent: the user moved on, so an
 * Approve pressed later on the old card must not act in their name (AG-UI treats an unresumed interrupt as
 * cancelled). An answer the server already has is left for the server to finish.
 */
export function expireApprovals(state: ChatState): ChatState {
  const idx = getStateIndex(state);
  if (idx.askingTools.size === 0) return state;
  let messages: ChatMessage[] | undefined;
  for (let m = 0; m < state.messages.length; m += 1) {
    const message = state.messages[m]!;
    const nextMsg = closeParts(message, askingTool, TOOL_EXPIRED_TEXT, 'expired');
    if (nextMsg !== message) {
      if (!messages) messages = state.messages.slice();
      messages[m] = nextMsg;
      forEachPart(nextMsg.parts, (part, p) => {
        if (part.type === 'tool') syncToolIndex(idx, m, p, part);
      });
    }
  }
  idx.askingTools.clear();
  if (!messages) return state;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

/**
 * After a failed or stopped run, tool calls of this turn that never finished end as `output-error` with
 * `errorText` and an `endReason`, so no spinner runs forever and no approval stays answerable for a run that is
 * gone. Calls of earlier turns are left alone. `stop` also marks the turn's reply as stopped, adding an empty
 * one when the user stopped before anything arrived, so the turn keeps a record of the stop.
 */
export function closeTurn(state: ChatState, errorText: string, endReason: Exclude<ToolEndReason, 'expired'>, keepAnswered = false): ChatState {
  const idx = getStateIndex(state);
  const stop = endReason === 'stopped';
  const closing = keepAnswered ? (part: ChatPart) => openTool(part) && !(part.type === 'tool' && part.state === 'approval-responded') : openTool;
  const start = idx.turnStartIdx;
  let lastAssistant = -1;
  for (let index = start; index < state.messages.length; index += 1) {
    if (state.messages[index]!.role === 'assistant') lastAssistant = index;
  }
  let changed = false;
  const messages = state.messages.slice();
  for (let index = start; index < messages.length; index += 1) {
    const message = messages[index]!;
    const closed = closeParts(message, closing, errorText, endReason);
    const nextMsg = stop && index === lastAssistant ? { ...closed, stopped: true } : closed;
    if (nextMsg !== message) {
      changed = true;
      messages[index] = nextMsg;
      forEachPart(nextMsg.parts, (part, p) => {
        if (part.type === 'tool') syncToolIndex(idx, index, p, part);
      });
    }
  }
  if (stop && lastAssistant === -1) {
    const userId = start > 0 ? state.messages[start - 1]!.id : 'turn';
    const stoppedMsg: ChatMessage = { id: `${userId}:stopped`, role: 'assistant', parts: [], stopped: true };
    const newIdx = messages.length;
    messages.push(stoppedMsg);
    idx.msgById.set(stoppedMsg.id, newIdx);
    idx.partMaps[newIdx] = undefined;
    changed = true;
  }
  if (!changed) return state;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}
