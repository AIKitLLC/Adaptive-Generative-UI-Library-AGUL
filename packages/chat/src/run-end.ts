import { TERMINAL_TOOL_STATES, type ChatMessage, type ChatPart, type ChatState, type ReasoningPart, type TextPart } from './model.js';

/** Messages after the last user message: the reply that a run end applies to. */
function turnStart(messages: ChatMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]!.role === 'user') return index + 1;
  }
  return 0;
}

const openText = (part: ChatPart) => (part.type === 'text' || part.type === 'reasoning') && !part.done;
const openTool = (part: ChatPart) => part.type === 'tool' && !TERMINAL_TOOL_STATES.includes(part.state);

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

/**
 * After a failed or stopped run, tool calls of this turn that never finished end as `output-error` with
 * `errorText`, so no spinner runs forever and no approval stays answerable for a run that is gone. Calls of
 * earlier turns are left alone. `stop` also marks the turn's last assistant message as stopped.
 */
export function closeTurn(state: ChatState, errorText: string, stop: boolean): ChatState {
  const start = turnStart(state.messages);
  let lastAssistant = -1;
  state.messages.forEach((message, index) => {
    if (index >= start && message.role === 'assistant') lastAssistant = index;
  });
  const needed = state.messages.some((message, index) => index >= start && message.parts.some(openTool)) || (stop && lastAssistant !== -1);
  if (!needed) return state;
  return {
    ...state,
    messages: state.messages.map((message, index) => {
      if (index < start) return message;
      const parts = message.parts.some(openTool)
        ? message.parts.map((part) => (part.type === 'tool' && openTool(part) ? { ...part, state: 'output-error' as const, errorText } : part))
        : message.parts;
      const stopped = stop && index === lastAssistant;
      return parts === message.parts && !stopped ? message : { ...message, parts, ...(stopped ? { stopped: true } : {}) };
    }),
  };
}
