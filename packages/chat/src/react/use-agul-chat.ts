import { useEffect, useState, useSyncExternalStore } from 'react';
import { createChatClient, type ChatClient, type ChatClientOptions } from '../client/client.js';
import type { ChatState } from '../model.js';
import { liveBox, liveOptions } from './live-options.js';

export interface UseAgulChatResult extends ChatState {
  send: ChatClient['send'];
  stop: ChatClient['stop'];
  respondApproval: ChatClient['respondApproval'];
  reset: ChatClient['reset'];
  /** The client behind the hook, e.g. to share one conversation between components. */
  client: ChatClient;
}

const isClient = (value: ChatClient | ChatClientOptions): value is ChatClient => typeof (value as ChatClient).subscribe === 'function';

/**
 * Chat state for React, with no UI attached. Pass options to get a client of the component's own, or a client
 * made with `createChatClient` to share one conversation. The actions are stable across renders.
 */
export function useAgulChat(input: ChatClient | ChatClientOptions): UseAgulChatResult {
  const [latest] = useState(() => liveBox(input as ChatClientOptions));
  // the client reads url, init, body and callbacks at request time, which is always after this commit
  useEffect(() => {
    if (!isClient(input)) latest.set(input);
  });
  const [own] = useState(() => (isClient(input) ? undefined : createChatClient(liveOptions(latest.get, input))));
  const client = isClient(input) ? input : own!;
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState);
  return { ...state, send: client.send, stop: client.stop, respondApproval: client.respondApproval, reset: client.reset, client };
}
