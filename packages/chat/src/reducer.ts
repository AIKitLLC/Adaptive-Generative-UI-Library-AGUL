import type { ChatAction } from './actions.js';
import { initialChatState, type ChatPart, type DataPart, type ChatState, type ReasoningPart, type TextPart, type ToolPart } from './model.js';
import { findToolPart, findToolPartByApproval, replaceToolPart, updateMessage, upsertPart } from './messages.js';
import { moveTool, parseToolInput } from './tools.js';

const isText = (id: string) => (part: ChatPart): part is TextPart => part.type === 'text' && part.id === id;
const isReasoning = (id: string) => (part: ChatPart): part is ReasoningPart => part.type === 'reasoning' && part.id === id;

function appendText<P extends TextPart | ReasoningPart>(state: ChatState, messageId: string, find: (part: ChatPart) => part is P, create: () => P, delta: string): ChatState {
  return updateMessage(state, messageId, (message) =>
    upsertPart(message, find, (part) => (part.done ? part : { ...part, text: part.text + delta }), create),
  );
}

function endText<P extends TextPart | ReasoningPart>(state: ChatState, messageId: string, find: (part: ChatPart) => part is P, create: () => P): ChatState {
  return updateMessage(state, messageId, (message) => upsertPart(message, find, (part) => ({ ...part, done: true }), create));
}

/** A finished or failed run leaves no text still streaming, so a UI never shows a caret forever. */
function closeOpenText(state: ChatState): ChatState {
  const open = (part: ChatPart) => (part.type === 'text' || part.type === 'reasoning') && !part.done;
  if (!state.messages.some((message) => message.parts.some(open))) return state;
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.parts.some(open)
        ? { ...message, parts: message.parts.map((part) => (open(part) ? { ...(part as TextPart | ReasoningPart), done: true } : part)) }
        : message,
    ),
  };
}

const isData = (name: string, id: string) => (part: ChatPart): part is DataPart => part.type === 'data' && part.name === name && part.id === id;

function changeTool(state: ChatState, toolCallId: string, change: (part: ToolPart) => ToolPart): ChatState {
  const found = findToolPart(state, toolCallId);
  if (!found) return state;
  const next = change(found.part);
  return next === found.part ? state : replaceToolPart(state, toolCallId, next);
}

/** Pure: same state and action in, same state out. Actions that do not fit the current state are ignored. */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return initialChatState;
    case 'user-message':
      return {
        ...state,
        error: undefined,
        messages: [...state.messages, { id: action.id, role: 'user', parts: [{ type: 'text', id: action.id, text: action.text, done: true }] }],
      };
    case 'run-start':
      return { ...state, status: 'streaming', error: undefined, runId: action.runId };
    case 'run-finish':
      return { ...closeOpenText(state), status: 'idle' };
    case 'run-error':
      return { ...closeOpenText(state), status: 'error', error: action.message };
    case 'message-start':
      return updateMessage(state, action.messageId, (message) => message, action.role);
    case 'text-delta':
      return appendText(state, action.messageId, isText(action.partId), () => ({ type: 'text', id: action.partId, text: '', done: false }), action.delta);
    case 'text-end':
      return endText(state, action.messageId, isText(action.partId), () => ({ type: 'text', id: action.partId, text: '', done: false }));
    case 'reasoning-delta':
      return appendText(state, action.messageId, isReasoning(action.partId), () => ({ type: 'reasoning', id: action.partId, text: '', done: false }), action.delta);
    case 'reasoning-end':
      return endText(state, action.messageId, isReasoning(action.partId), () => ({ type: 'reasoning', id: action.partId, text: '', done: false }));
    case 'tool-start':
      if (findToolPart(state, action.toolCallId)) return state;
      return updateMessage(state, action.messageId, (message) => ({
        ...message,
        parts: [...message.parts, { type: 'tool', toolCallId: action.toolCallId, toolName: action.toolName, state: 'input-streaming', inputText: '' }],
      }));
    case 'tool-input-delta':
      return changeTool(state, action.toolCallId, (part) =>
        part.state === 'input-streaming' ? { ...part, inputText: part.inputText + action.delta } : part,
      );
    case 'tool-input':
      return changeTool(state, action.toolCallId, (part) =>
        moveTool(part, 'input-available', { input: action.input !== undefined ? action.input : parseToolInput(part.inputText) }),
      );
    case 'tool-approval-request':
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'approval-requested', { approval: { id: action.approvalId } }));
    case 'tool-approval-response': {
      const part = findToolPartByApproval(state, action.approvalId);
      if (!part) return state;
      return changeTool(state, part.toolCallId, (current) =>
        moveTool(current, 'approval-responded', { approval: { id: action.approvalId, approved: action.approved, reason: action.reason } }),
      );
    }
    case 'tool-output':
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'output-available', { output: action.output }));
    case 'tool-error':
      return changeTool(state, action.toolCallId, (part) =>
        moveTool(part, 'output-error', action.input !== undefined ? { errorText: action.errorText, input: action.input } : { errorText: action.errorText }),
      );
    case 'tool-denied':
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'output-denied'));
    case 'data': {
      const { name, id, data } = action;
      if (id === undefined) {
        return updateMessage(state, action.messageId, (message) => ({ ...message, parts: [...message.parts, { type: 'data', name, data }] }));
      }
      return updateMessage(state, action.messageId, (message) =>
        upsertPart(message, isData(name, id), (part) => ({ ...part, data }), () => ({ type: 'data', name, id, data })),
      );
    }
  }
}
