import type { ChatAction } from './actions.js';
import {
  initialChatState,
  TOOL_RUN_FAILED_TEXT,
  TOOL_STOPPED_TEXT,
  type ChatPart,
  type ChatState,
  type DataPart,
  type ReasoningPart,
  type TextPart,
  type ToolPart,
} from './model.js';
import { findToolPart, findToolPartByApproval, replaceToolPart, updateMessage, upsertPart } from './messages.js';
import { closeOpenText, closeTurn, expireApprovals, turnStart } from './run-end.js';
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

const isData = (name: string, id: string) => (part: ChatPart): part is DataPart => part.type === 'data' && part.name === name && part.id === id;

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
  const found = findToolPart(state, toolCallId);
  if (!found) return false;
  return state.messages.findIndex((message) => message.id === found.messageId) >= turnStart(state.messages);
}

/** Actions that do not put anything of the reply on screen, so they never move `submitted` to `streaming`. */
const NOT_CONTENT = new Set<ChatAction['type']>(['reset', 'user-message', 'run-start', 'run-finish', 'run-error', 'run-abort', 'message-start', 'tool-approval-response', 'tool-approval-sent']);

/** Pure: same state and action in, same state out. Actions that do not fit the current state are ignored. */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  const next = reduce(state, action);
  if (next.status !== 'submitted' || NOT_CONTENT.has(action.type) || next === state) return next;
  return { ...next, status: 'streaming' };
}

function reduce(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return initialChatState;
    case 'user-message':
      return {
        ...state,
        status: 'submitted',
        error: undefined,
        messages: [...expireApprovals(state).messages, { id: action.id, role: 'user', parts: [{ type: 'text', id: action.id, text: action.text, done: true }] }],
      };
    case 'run-start':
      return { ...state, status: state.status === 'streaming' ? 'streaming' : 'submitted', error: undefined, runId: action.runId };
    case 'run-finish':
      return { ...closeOpenText(state), status: 'ready' };
    case 'run-error': {
      const { message, code, messageId, notSent } = action;
      const error = { message, ...(code !== undefined ? { code } : {}), ...(messageId !== undefined ? { messageId } : {}) };
      return { ...closeTurn(closeOpenText(state), TOOL_RUN_FAILED_TEXT, 'run-failed', notSent === true), status: 'error', error };
    }
    case 'run-abort':
      return { ...closeTurn(closeOpenText(state), TOOL_STOPPED_TEXT, 'stopped'), status: 'ready' };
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
      // the same id again in this reply is a repeat; in an earlier turn it is a new call (ids may be reused)
      if (inThisTurn(state, action.toolCallId)) return state;
      return updateMessage(state, action.messageId, (message) => ({
        ...message,
        parts: [
          ...message.parts,
          {
            type: 'tool',
            toolCallId: action.toolCallId,
            toolName: action.toolName,
            ...(action.title !== undefined ? { title: action.title } : {}),
            state: 'input-streaming',
            inputText: '',
          },
        ],
      }));
    case 'tool-input-delta':
      return changeTool(state, action.toolCallId, (part) =>
        part.state === 'input-streaming' ? { ...part, inputText: part.inputText + action.delta } : part,
      );
    case 'tool-input':
      return changeTool(state, action.toolCallId, (part) =>
        moveTool(part, 'input-available', { input: action.input !== undefined ? action.input : parseToolInput(part.inputText) }),
      );
    case 'tool-approval-request': {
      const approval = {
        id: action.approvalId,
        ...(action.reason !== undefined ? { requestReason: action.reason } : {}),
        ...(action.expiresAt !== undefined ? { expiresAt: action.expiresAt } : {}),
        ...action.server,
      };
      if (!findToolPart(state, action.toolCallId) && action.messageId !== undefined) {
        const part: ToolPart = { type: 'tool', toolCallId: action.toolCallId, toolName: action.toolName ?? '', state: 'approval-requested', inputText: '', approval };
        return updateMessage(state, action.messageId, (message) => ({ ...message, parts: [...message.parts, part] }));
      }
      return changeTool(state, action.toolCallId, (part) => moveTool(part, 'approval-requested', { approval }));
    }
    case 'tool-approval-response': {
      const part = findToolPartByApproval(state, action.approvalId);
      if (!part || expired(part, action.at)) return state;
      return changeTool(state, part.toolCallId, (current) =>
        moveTool(current, 'approval-responded', {
          approval: { ...current.approval!, approved: action.approved, ...(action.reason !== undefined ? { reason: action.reason } : {}) },
        }),
      );
    }
    case 'tool-approval-sent':
      return action.approvalIds.reduce(
        (current, approvalId) => {
          const part = findToolPartByApproval(current, approvalId);
          if (!part || part.state !== 'approval-responded' || part.approval!.sent) return current;
          return changeTool(current, part.toolCallId, (tool) => ({ ...tool, approval: { ...tool.approval!, sent: true } }));
        },
        state,
      );
    case 'tool-output':
      // after the user said no, a result is the server reporting on it (AG-UI has no denied event): still denied
      return changeTool(state, action.toolCallId, (part) =>
        part.state === 'approval-responded' && part.approval?.approved === false
          ? moveTool(part, 'output-denied', { output: action.output })
          : moveTool(part, 'output-available', { output: action.output }),
      );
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
