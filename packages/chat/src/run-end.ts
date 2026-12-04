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
  if (!state.messages.some((message) => message.parts.some(openText))) return state;
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.parts.some(openText)
        ? { ...message, parts: message.parts.map((part) => (openText(part) ? { ...(part as TextPart | ReasoningPart), done: true } : part)) }
        : message,
    ),
  };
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
  if (!state.messages.some((message) => message.parts.some(askingTool))) return state;
  return { ...state, messages: state.messages.map((message) => closeParts(message, askingTool, TOOL_EXPIRED_TEXT, 'expired')) };
}

/**
 * After a failed or stopped run, tool calls of this turn that never finished end as `output-error` with
 * `errorText` and an `endReason`, so no spinner runs forever and no approval stays answerable for a run that is
 * gone. Calls of earlier turns are left alone. `stop` also marks the turn's reply as stopped, adding an empty
 * one when the user stopped before anything arrived, so the turn keeps a record of the stop.
 */
export function closeTurn(state: ChatState, errorText: string, endReason: Exclude<ToolEndReason, 'expired'>, keepAnswered = false): ChatState {
  const stop = endReason === 'stopped';
  const closing = keepAnswered ? (part: ChatPart) => openTool(part) && !(part.type === 'tool' && part.state === 'approval-responded') : openTool;
  const start = turnStart(state.messages);
  let lastAssistant = -1;
  state.messages.forEach((message, index) => {
    if (index >= start && message.role === 'assistant') lastAssistant = index;
  });
  const messages = state.messages.map((message, index) => {
    if (index < start) return message;
    const closed = closeParts(message, closing, errorText, endReason);
    return stop && index === lastAssistant ? { ...closed, stopped: true } : closed;
  });
  if (stop && lastAssistant === -1) {
    const userId = start > 0 ? state.messages[start - 1]!.id : 'turn';
    messages.push({ id: `${userId}:stopped`, role: 'assistant', parts: [], stopped: true });
  }
  const changed = messages.length !== state.messages.length || messages.some((message, index) => message !== state.messages[index]);
  return changed ? { ...state, messages } : state;
}
