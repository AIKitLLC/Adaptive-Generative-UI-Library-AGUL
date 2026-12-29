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

/** Messages after the last user message: the reply that a run end applies to. */
export function turnStart(messages: ChatMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]!.role === 'user') return index + 1;
  }
  return 0;
}

const openText = (part: ChatPart) => (part.type === 'text' || part.type === 'reasoning') && !part.done;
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
    if (!message || !message.parts.some(openText)) continue;
    if (!messages) messages = state.messages.slice();
    const nextParts = message.parts.map((part) => (openText(part) ? { ...(part as TextPart | ReasoningPart), done: true } : part));
    const nextMsg: ChatMessage = { ...message, parts: nextParts };
    const pMap = idx.partIndexByMsg.get(message);
    if (pMap) {
      idx.partIndexByMsg.delete(message);
      idx.partIndexByMsg.set(nextMsg, pMap);
    }
    messages[m] = nextMsg;
  }
  idx.openTextMsgs.clear();
  if (!messages) return state;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}

/** An unanswered approval never ran, so it ends as `expired`, never as a failure of the step itself. */
function closeTool(part: ToolPart, errorText: string, endReason: ToolEndReason): ToolPart {
  if (part.state === 'approval-requested' || endReason === 'expired') return { ...part, state: 'output-error', errorText: TOOL_EXPIRED_TEXT, endReason: 'expired' };
  return { ...part, state: 'output-error', errorText, endReason };
}

function closeParts(message: ChatMessage, match: (part: ChatPart) => boolean, errorText: string, endReason: ToolEndReason): ChatMessage {
  if (!message.parts.some(match)) return message;
  return { ...message, parts: message.parts.map((part) => (part.type === 'tool' && match(part) ? closeTool(part, errorText, endReason) : part)) };
}

/**
 * A new user message abandons every approval still asked for, or answered but not sent: the user moved on, so an
 * Approve pressed later on the old card must not act in their name (AG-UI treats an unresumed interrupt as
 * cancelled). An answer the server already has is left for the server to finish.
 */
export function expireApprovals(state: ChatState): ChatState {
  const idx = getStateIndex(state);
  if (idx.askingTools.size === 0) return state;
  if (!state.messages.some((message) => message.parts.some(askingTool))) {
    idx.askingTools.clear();
    return state;
  }
  const messages = state.messages.map((message, m) => {
    const nextMsg = closeParts(message, askingTool, TOOL_EXPIRED_TEXT, 'expired');
    if (nextMsg !== message) {
      const pMap = idx.partIndexByMsg.get(message);
      if (pMap) {
        idx.partIndexByMsg.delete(message);
        idx.partIndexByMsg.set(nextMsg, pMap);
      }
      for (let p = 0; p < nextMsg.parts.length; p += 1) {
        const part = nextMsg.parts[p]!;
        if (part.type === 'tool') syncToolIndex(idx, m, p, part);
      }
    }
    return nextMsg;
  });
  idx.askingTools.clear();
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
      const pMap = idx.partIndexByMsg.get(message);
      if (pMap) {
        idx.partIndexByMsg.delete(message);
        idx.partIndexByMsg.set(nextMsg, pMap);
      }
      for (let p = 0; p < nextMsg.parts.length; p += 1) {
        const part = nextMsg.parts[p]!;
        if (part.type === 'tool') syncToolIndex(idx, index, p, part);
      }
    }
  }
  if (stop && lastAssistant === -1) {
    const userId = start > 0 ? state.messages[start - 1]!.id : 'turn';
    const stoppedMsg: ChatMessage = { id: `${userId}:stopped`, role: 'assistant', parts: [], stopped: true };
    const newIdx = messages.length;
    messages.push(stoppedMsg);
    idx.msgById.set(stoppedMsg.id, newIdx);
    idx.partIndexByMsg.set(stoppedMsg, new Map());
    changed = true;
  }
  if (!changed) return state;
  const nextState: ChatState = { ...state, messages };
  transferStateIndex(state, nextState, idx);
  return nextState;
}
