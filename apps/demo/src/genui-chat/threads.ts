/**
 * Chat threads as plain data plus one reducer.
 * Why a reducer: every change (new thread, a message, a confirmed form) is one action, so the rules
 * (titles, unread counts, which thread is open) are tested without rendering anything.
 */
import type { Reply } from '../genui/reply.js';

export type Message =
  | { id: string; role: 'user'; kind: 'text'; text: string }
  | { id: string; role: 'agent'; kind: 'text'; text: string; reply?: Reply }
  | { id: string; role: 'agent'; kind: 'ui'; scenarioId: string; intro: string; done: boolean };

export interface Thread {
  id: string;
  title: string;
  messages: Message[];
  /** Agent messages that arrived while another thread was open. */
  unread: number;
  /** The user's unsent text, kept when they switch threads. */
  draft: string;
  /** The agent is answering in this thread. */
  typing: boolean;
}

export interface ChatState {
  threads: Thread[];
  activeId: string;
  nextId: number;
}

export type ChatAction =
  | { type: 'new' }
  | { type: 'open'; threadId: string }
  | { type: 'draft'; threadId: string; text: string }
  | { type: 'user'; threadId: string; text: string }
  | { type: 'agent'; threadId: string; message: DistributiveOmit<Message, 'id'> }
  | { type: 'confirmed'; threadId: string; messageId: string; reply: Reply };

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

export const NEW_TITLE = 'New chat';
const TITLE_LENGTH = 40;

export function titleFrom(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  return clean.length > TITLE_LENGTH ? `${clean.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : clean;
}

const emptyThread = (id: string): Thread => ({ id, title: NEW_TITLE, messages: [], unread: 0, draft: '', typing: false });

export function createChat(): ChatState {
  return { threads: [emptyThread('t1')], activeId: 't1', nextId: 2 };
}

function update(state: ChatState, threadId: string, change: (thread: Thread) => Thread): ChatState {
  return { ...state, threads: state.threads.map((thread) => (thread.id === threadId ? change(thread) : thread)) };
}

/** The thread that just changed moves to the top, like any chat app. */
function toTop(state: ChatState, threadId: string): ChatState {
  const thread = state.threads.find((item) => item.id === threadId);
  if (!thread) return state;
  return { ...state, threads: [thread, ...state.threads.filter((item) => item.id !== threadId)] };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'new': {
      // an empty thread is reused rather than piling up blank ones
      const blank = state.threads.find((thread) => thread.messages.length === 0);
      if (blank) return { ...toTop(state, blank.id), activeId: blank.id };
      const id = `t${state.nextId}`;
      return { threads: [emptyThread(id), ...state.threads], activeId: id, nextId: state.nextId + 1 };
    }
    case 'open':
      if (!state.threads.some((thread) => thread.id === action.threadId)) return state;
      return { ...update(state, action.threadId, (thread) => ({ ...thread, unread: 0 })), activeId: action.threadId };
    case 'draft':
      return update(state, action.threadId, (thread) => ({ ...thread, draft: action.text }));
    case 'user': {
      const text = action.text.trim();
      if (!text) return state;
      const id = `m${state.nextId}`;
      const next = update(state, action.threadId, (thread) => ({
        ...thread,
        title: thread.messages.length === 0 ? titleFrom(text) : thread.title,
        messages: [...thread.messages, { id, role: 'user', kind: 'text', text }],
        draft: '',
        typing: true,
      }));
      return toTop({ ...next, nextId: state.nextId + 1 }, action.threadId);
    }
    case 'agent': {
      const id = `m${state.nextId}`;
      const background = state.activeId !== action.threadId;
      const next = update(state, action.threadId, (thread) => ({
        ...thread,
        messages: [...thread.messages, { ...action.message, id } as Message],
        unread: background ? thread.unread + 1 : 0,
        typing: false,
      }));
      return toTop({ ...next, nextId: state.nextId + 1 }, action.threadId);
    }
    case 'confirmed': {
      // the form becomes a record, and the result is posted as the agent's next message in the same thread
      const id = `m${state.nextId}`;
      const background = state.activeId !== action.threadId;
      const next = update(state, action.threadId, (thread) => ({
        ...thread,
        messages: [
          ...thread.messages.map((message) =>
            message.id === action.messageId && message.kind === 'ui' ? { ...message, done: true } : message,
          ),
          { id, role: 'agent', kind: 'text', text: action.reply.lead, reply: action.reply },
        ],
        unread: background ? thread.unread + 1 : thread.unread,
      }));
      return toTop({ ...next, nextId: state.nextId + 1 }, action.threadId);
    }
  }
}

export const activeThread = (state: ChatState): Thread => state.threads.find((thread) => thread.id === state.activeId) ?? state.threads[0]!;

export function lastLine(thread: Thread): string {
  const last = thread.messages[thread.messages.length - 1];
  if (!last) return 'No messages yet';
  if (last.kind === 'ui') return `${last.intro} (form)`;
  return last.role === 'user' ? `You: ${last.text}` : last.text;
}
