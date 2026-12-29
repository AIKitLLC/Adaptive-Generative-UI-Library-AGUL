import type { ChatClientOptions } from '../client/client.js';

/** Holds the latest options outside React state; the hook updates it after each commit. */
export function liveBox<T>(initial: T): { get: () => T; set: (next: T) => void } {
  let value = initial;
  return {
    get: () => value,
    set: (next) => {
      value = next;
    },
  };
}

/**
 * Options that always read the latest render's values, so a hook can create its client once and still follow
 * a new url, auth `init`, `body` or callbacks. `createId`, `history` and `threadId` count only at creation.
 */
export function liveOptions(latest: () => ChatClientOptions, initial: ChatClientOptions): ChatClientOptions {
  return {
    get url() {
      return latest().url;
    },
    get protocol() {
      return latest().protocol;
    },
    get fetch() {
      return latest().fetch;
    },
    get init() {
      return latest().init;
    },
    get body() {
      return latest().body;
    },
    get onChunk() {
      return latest().onChunk;
    },
    get replyText() {
      return latest().replyText;
    },
    get compactHistory() {
      return latest().compactHistory;
    },
    coalesceFrames: initial.coalesceFrames,
    createId: initial.createId,
    history: initial.history,
    threadId: initial.threadId,
  };
}
