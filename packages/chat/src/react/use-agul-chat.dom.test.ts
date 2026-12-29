// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vite-plus/test';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createChatClient, type ChatClient, type ChatClientOptions } from '../client/client.js';
import { fakeFetch, openStream, sse } from '../client/fake-server.test-helpers.js';
import { messageText } from '../model.js';
import { useAgulChat, type UseAgulChatResult } from './use-agul-chat.js';

// Live renders in a DOM: the hook must follow the client's updates, keep its actions and pick up new options.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const url = 'https://agent.test/chat';
let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});

function mount(node: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

/** A component that records every render's result. */
function probe(seen: UseAgulChatResult[]) {
  return function Probe(props: { input: ChatClient | ChatClientOptions }) {
    const chat = useAgulChat(props.input);
    seen.push(chat);
    return createElement('p', null, `${chat.status}:${chat.messages.map(messageText).join('|')}`);
  };
}

describe('useAgulChat in a live render', () => {
  it('re-renders as the reply streams and ends ready', async () => {
    const seen: UseAgulChatResult[] = [];
    const Probe = probe(seen);
    mount(createElement(Probe, { input: { url, fetch: fakeFetch([sse([{ delta: 'Hel' }, { delta: 'lo' }])]).fetch } }));
    await act(() => seen.at(-1)!.send('Hi'));
    expect(host!.textContent).toBe('ready:Hi|Hello');
    expect(seen.map((chat) => chat.status)).toContain('submitted');
  });

  it('keeps the same actions and client across renders, and uses new options from the next request', async () => {
    const first = fakeFetch([]);
    const second = fakeFetch([sse([{ delta: 'ok' }])]);
    const seen: UseAgulChatResult[] = [];
    const Probe = probe(seen);
    mount(createElement(Probe, { input: { url, fetch: first.fetch } }));
    act(() => root!.render(createElement(Probe, { input: { url: `${url}/v2`, fetch: second.fetch, init: { headers: { 'X-Key': 'new' } } } })));
    const [initial, latest] = [seen[0]!, seen.at(-1)!];
    expect(latest.client).toBe(initial.client);
    expect(latest.send).toBe(initial.send);
    expect(latest.stop).toBe(initial.stop);
    await act(() => latest.send('go'));
    expect(first.requests).toHaveLength(0);
    expect(second.requests[0]!.url).toBe(`${url}/v2`);
    expect(second.requests[0]!.headers.get('X-Key')).toBe('new');
  });

  it('shows one shared conversation in two components', async () => {
    const client = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'Both see this' }])]).fetch });
    const left: UseAgulChatResult[] = [];
    const right: UseAgulChatResult[] = [];
    const [Left, Right] = [probe(left), probe(right)];
    mount(createElement('div', null, createElement(Left, { input: client }), createElement(Right, { input: client })));
    await act(() => client.send('Hi'));
    expect(left.at(-1)!.messages.map(messageText)).toEqual(['Hi', 'Both see this']);
    expect(right.at(-1)!.messages).toBe(left.at(-1)!.messages);
  });

  it('shows a stopped reply after stop', async () => {
    const seen: UseAgulChatResult[] = [];
    const Probe = probe(seen);
    mount(createElement(Probe, { input: { url, fetch: fakeFetch([openStream([{ delta: 'Partial' }])]).fetch } }));
    let sending: Promise<void> | undefined;
    act(() => {
      sending = seen.at(-1)!.send('Long one');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      seen.at(-1)!.stop();
      await sending;
    });
    const last = seen.at(-1)!;
    expect(last.status).toBe('ready');
    expect(last.messages.at(-1)).toMatchObject({ role: 'assistant', stopped: true });
    expect(messageText(last.messages.at(-1)!)).toBe('Partial');
  });

  it('stops listening after unmount', async () => {
    const client = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'late' }])]).fetch });
    const seen: UseAgulChatResult[] = [];
    mount(createElement(probe(seen), { input: client }));
    act(() => root!.unmount());
    root = undefined;
    const renders = seen.length;
    await client.send('after unmount');
    expect(seen).toHaveLength(renders);
    expect(client.getState().messages).toHaveLength(2);
  });

  it('forwards compactHistory through liveOptions so long multi-turn sessions stay bounded', async () => {
    const server = fakeFetch([
      sse([{ delta: 'a'.repeat(100) }]),
      sse([{ delta: 'b'.repeat(100) }]),
      sse([{ delta: 'c'.repeat(100) }]),
      sse([{ delta: 'd'.repeat(100) }]),
    ]);
    const seen: UseAgulChatResult[] = [];
    mount(
      createElement(probe(seen), {
        input: {
          url,
          fetch: server.fetch,
          coalesceFrames: false,
          compactHistory: { maxMessages: 4, maxTotalChars: 250 },
        },
      }),
    );
    for (let i = 0; i < 4; i += 1) {
      await act(() => seen.at(-1)!.send(`turn ${i}`));
    }
    expect(seen.at(-1)!.messages.length).toBeLessThanOrEqual(4);
  });
});
