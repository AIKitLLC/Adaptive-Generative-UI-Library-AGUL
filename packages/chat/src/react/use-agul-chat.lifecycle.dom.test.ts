// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vite-plus/test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createChatClient, type ChatClient, type ChatClientOptions } from '../client/client.js';
import { fakeFetch, openStream, sse } from '../client/fake-server.test-helpers.js';
import type { ChatMessage } from '../model.js';
import { messageText } from '../model.js';
import { useAgulChat, type UseAgulChatResult } from './use-agul-chat.js';

// What the hook does around the client's life: loading, unmount, and a wrong change of input.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const url = 'https://agent.test/chat';
let root: Root | undefined;
let host: HTMLElement | undefined;
let thrown: unknown[] = [];

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  thrown = [];
});

function mount(seen: UseAgulChatResult[], input: ChatClient | ChatClientOptions) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host, { onUncaughtError: (error) => thrown.push(error) });
  act(() => root!.render(createElement(Probe, { seen, input })));
}

function Probe(props: { seen: UseAgulChatResult[]; input: ChatClient | ChatClientOptions }) {
  const chat = useAgulChat(props.input);
  props.seen.push(chat);
  return createElement('p', null, chat.messages.map(messageText).join('|'));
}

const stored: ChatMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', id: 't1', text: 'Earlier', done: true }] },
  { id: 'a1', role: 'assistant', parts: [{ type: 'text', id: 't2', text: 'Reply', done: true }] },
];

describe('useAgulChat lifecycle', () => {
  it('reports loaded only after stored history has arrived', async () => {
    let finish: (messages: ChatMessage[]) => void = () => {};
    const history = { load: () => new Promise<ChatMessage[]>((resolve) => (finish = resolve)), save: () => {} };
    const seen: UseAgulChatResult[] = [];
    mount(seen, { url, fetch: fakeFetch([]).fetch, history });
    expect(seen.at(-1)!.loaded).toBe(false);
    await act(async () => finish(stored));
    expect(seen.at(-1)!.loaded).toBe(true);
    expect(host!.textContent).toBe('Earlier|Reply');
  });

  it('reports loaded when history fails to load, so the UI does not wait forever', async () => {
    const history = { load: () => Promise.reject(new Error('disk')), save: () => {} };
    const seen: UseAgulChatResult[] = [];
    mount(seen, { url, fetch: fakeFetch([]).fetch, history });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(seen.at(-1)!.loaded).toBe(true);
  });

  it('gives retry, which sends the last text again', async () => {
    const server = fakeFetch([new Response('down', { status: 503 }), sse([{ delta: 'Back' }])]);
    const seen: UseAgulChatResult[] = [];
    mount(seen, { url, fetch: server.fetch });
    await act(() => seen.at(-1)!.send('Hello'));
    expect(seen.at(-1)!.status).toBe('error');
    await act(() => seen.at(-1)!.retry());
    expect(server.requests).toHaveLength(2);
    expect(messageText(seen.at(-1)!.messages.at(-1)!)).toBe('Back');
  });

  it('stops its own client on unmount, so the stream closes', async () => {
    let signal: AbortSignal | undefined;
    const stream = openStream([{ delta: 'Partial' }]);
    const seen: UseAgulChatResult[] = [];
    mount(seen, {
      url,
      fetch: fakeFetch([
        (s) => {
          signal = s;
          return stream(s);
        },
      ]).fetch,
    });
    const client = seen.at(-1)!.client;
    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = client.send('Long one');
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    act(() => root!.unmount());
    root = undefined;
    await sending;
    expect(signal!.aborted).toBe(true);
    expect(client.getState().status).toBe('ready');
  });

  it('leaves a shared client running on unmount', async () => {
    let signal: AbortSignal | undefined;
    const stream = openStream([{ delta: 'Partial' }]);
    const client = createChatClient({
      url,
      fetch: fakeFetch([
        (s) => {
          signal = s;
          return stream(s);
        },
      ]).fetch,
    });
    mount([], client);
    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = client.send('Long one');
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    act(() => root!.unmount());
    root = undefined;
    expect(signal!.aborted).toBe(false);
    client.stop();
    await sending;
  });

  it('throws a clear error when the input switches from options to a client', () => {
    const seen: UseAgulChatResult[] = [];
    mount(seen, { url, fetch: fakeFetch([]).fetch });
    const client = createChatClient({ url, fetch: fakeFetch([]).fetch });
    const render = () => act(() => root!.render(createElement(Probe, { seen, input: client })));
    // act rethrows what the render threw; the root's handler sees it too where act does not
    let caught: unknown;
    try {
      render();
    } catch (error) {
      caught = error;
    }
    expect(String(caught ?? thrown[0])).toContain('switched between options and a client');
  });
});
