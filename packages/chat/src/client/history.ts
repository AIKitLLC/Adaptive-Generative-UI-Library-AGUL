import { TERMINAL_TOOL_STATES, TOOL_EXPIRED_TEXT, type ChatMessage } from '../model.js';

/** Where a conversation is kept between page loads. */
export interface HistoryStore {
  load(): ChatMessage[] | Promise<ChatMessage[]>;
  save(messages: ChatMessage[]): void | Promise<void>;
}

export function memoryHistory(initial: ChatMessage[] = []): HistoryStore {
  let messages = initial;
  return {
    load: () => messages,
    save: (next) => {
      messages = next;
    },
  };
}

/** Browser storage. Reading or writing fails quietly (private mode, quota), so a chat never breaks on it. */
export function localStorageHistory(key: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): HistoryStore {
  return {
    load: () => {
      try {
        const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '[]');
        return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
      } catch {
        return [];
      }
    },
    save: (messages) => {
      try {
        storage?.setItem(key, JSON.stringify(messages));
      } catch {
        // storage full or blocked: keep chatting without it
      }
    },
  };
}

/**
 * Makes loaded history safe to show. A stored approval is never trusted: a tool call that was not finished
 * when it was saved is closed as an error, so nothing can be approved or resent from storage. Only the server
 * can reopen it. Text that was still streaming is closed too.
 */
export function settleLoadedHistory(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      if ((part.type === 'text' || part.type === 'reasoning') && !part.done) return { ...part, done: true };
      if (part.type === 'tool' && part.state === 'approval-requested') {
        return { ...part, state: 'output-error' as const, errorText: TOOL_EXPIRED_TEXT, endReason: 'expired' as const };
      }
      if (part.type === 'tool' && !TERMINAL_TOOL_STATES.includes(part.state)) {
        return { ...part, state: 'output-error' as const, errorText: 'Not finished in an earlier session', endReason: 'run-failed' as const };
      }
      return part;
    }),
  }));
}
