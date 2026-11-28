import { useEffect, useState, useSyncExternalStore } from 'react';
import { createChatClient, type ChatClient, type ChatClientOptions } from '../client/client.js';
import type { ChatState } from '../model.js';
import { liveBox, liveOptions } from './live-options.js';

export interface UseAgulChatResult extends ChatState {
  send: ChatClient['send'];
  stop: ChatClient['stop'];
  respondApproval: ChatClient['respondApproval'];
  retry: ChatClient['retry'];
  reset: ChatClient['reset'];
  /** False until stored history has loaded, so a UI can show a loading state instead of an empty chat. */
  loaded: boolean;
  /** The client behind the hook, e.g. to share one conversation between components. */
  client: ChatClient;
}

const isClient = (value: ChatClient | ChatClientOptions): value is ChatClient => typeof (value as ChatClient).subscribe === 'function';

const SWITCH_ERROR =
  'useAgulChat: the input switched between options and a client. Keep one kind for the life of the component, or give it a new key.';

/** True once `client.ready` has settled; follows a new client when the input changes to another one. */
function useLoaded(client: ChatClient): boolean {
  const [loadedFor, setLoadedFor] = useState<ChatClient | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const done = () => alive && setLoadedFor(client);
    client.ready.then(done, done);
    return () => {
      alive = false;
    };
  }, [client]);
  return loadedFor === client;
}

/**
 * Chat state for React, with no UI attached. Pass options to get a client of the component's own, or a client
 * made with `createChatClient` to share one conversation. The actions are stable across renders. A client the
 * hook made is stopped when the component unmounts; a shared client is left running.
 */
export function useAgulChat(input: ChatClient | ChatClientOptions): UseAgulChatResult {
  const [ownsClient] = useState(() => !isClient(input));
  // a client made from options can't become a shared one later without losing the conversation, so say so
  if (ownsClient === isClient(input)) throw new Error(SWITCH_ERROR);
  const [latest] = useState(() => liveBox(input as ChatClientOptions));
  // the client reads url, init, body and callbacks at request time, which is always after this commit
  useEffect(() => {
    if (!isClient(input)) latest.set(input);
  });
  const [own] = useState(() => (isClient(input) ? undefined : createChatClient(liveOptions(latest.get, input))));
  // an answer still streaming into an unmounted component would keep the connection open for nothing
  useEffect(() => () => own?.stop(), [own]);
  const client = isClient(input) ? input : own!;
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState);
  const loaded = useLoaded(client);
  return {
    ...state,
    send: client.send,
    stop: client.stop,
    respondApproval: client.respondApproval,
    retry: client.retry,
    reset: client.reset,
    loaded,
    client,
  };
}
