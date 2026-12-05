import type { ChatMessage, ChatPart, ChatRole, ChatState, ToolPart } from './model.js';

/** Returns the state with message `id` changed by `update`; creates it (as `role`) when missing. */
export function updateMessage(
  state: ChatState,
  id: string,
  update: (message: ChatMessage) => ChatMessage,
  role: ChatRole = 'assistant',
): ChatState {
  const index = state.messages.findIndex((message) => message.id === id);
  if (index === -1) return { ...state, messages: [...state.messages, update({ id, role, parts: [] })] };
  const messages = [...state.messages];
  messages[index] = update(messages[index]!);
  return { ...state, messages };
}

/** Changes the part matched by `find`, or appends `create()` when none matches. */
export function upsertPart<P extends ChatPart>(
  message: ChatMessage,
  find: (part: ChatPart) => part is P,
  change: (part: P) => P,
  create: () => P,
): ChatMessage {
  const index = message.parts.findIndex(find);
  const parts = [...message.parts];
  if (index === -1) parts.push(change(create()));
  else parts[index] = change(parts[index] as P);
  return { ...message, parts };
}

/** The latest call with this id: a reused id refers to the newest call. */
export function findToolPart(state: ChatState, toolCallId: string): { messageId: string; part: ToolPart } | undefined {
  for (const message of [...state.messages].reverse()) {
    for (const part of message.parts) {
      if (part.type === 'tool' && part.toolCallId === toolCallId) return { messageId: message.id, part };
    }
  }
  return undefined;
}

export function findToolPartByApproval(state: ChatState, approvalId: string): ToolPart | undefined {
  for (const message of [...state.messages].reverse()) {
    for (const part of message.parts) {
      if (part.type === 'tool' && part.approval?.id === approvalId) return part;
    }
  }
  return undefined;
}

/** Replaces one tool part in place, wherever it lives. */
export function replaceToolPart(state: ChatState, toolCallId: string, next: ToolPart): ChatState {
  const found = findToolPart(state, toolCallId);
  if (!found) return state;
  return updateMessage(state, found.messageId, (message) => ({
    ...message,
    parts: message.parts.map((part) => (part.type === 'tool' && part.toolCallId === toolCallId ? next : part)),
  }));
}
