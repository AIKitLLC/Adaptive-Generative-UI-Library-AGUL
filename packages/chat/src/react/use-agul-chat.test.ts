import { describe, it, expect } from 'vite-plus/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createChatClient, type ChatClientOptions } from '../client/client.js';
import { fakeFetch, sse } from '../client/fake-server.test-helpers.js';
import { messageText } from '../model.js';
import { liveBox, liveOptions } from './live-options.js';
import { useAgulChat, type UseAgulChatResult } from './use-agul-chat.js';

const url = 'https://agent.test/chat';

/** Renders a component that uses the hook and hands back what it saw. */
function renderHook(input: Parameters<typeof useAgulChat>[0]): UseAgulChatResult {
  let seen: UseAgulChatResult | undefined;
  const Probe = () => {
    seen = useAgulChat(input);
    return createElement('p', null, seen.messages.map(messageText).join('|'));
  };
  renderToStaticMarkup(createElement(Probe));
  return seen!;
}

describe('useAgulChat', () => {
  it('starts ready and empty with options, with the client actions', () => {
    const result = renderHook({ url, fetch: fakeFetch([]).fetch });
    expect(result).toMatchObject({ status: 'ready', messages: [] });
    expect(result.send).toBe(result.client.send);
    expect(typeof result.respondApproval).toBe('function');
  });

  it('shows the state of a shared client', async () => {
    const client = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'Hi there' }])]).fetch });
    await client.send('Hi');
    const result = renderHook(client);
    expect(result.client).toBe(client);
    expect(result.messages.map(messageText)).toEqual(['Hi', 'Hi there']);
  });
});

describe('liveOptions', () => {
  it('reads url, fetch and init of the latest render at request time', async () => {
    const first = fakeFetch([]);
    const second = fakeFetch([sse([{ delta: 'ok' }])]);
    const latest = liveBox<ChatClientOptions>({ url, fetch: first.fetch });
    const client = createChatClient(liveOptions(latest.get, latest.get()));
    latest.set({ url: 'https://agent.test/v2', fetch: second.fetch, init: { headers: { Authorization: 'Bearer new' } } });
    await client.send('go');
    expect(first.requests).toHaveLength(0);
    expect(second.requests[0]).toMatchObject({ url: 'https://agent.test/v2' });
    expect(second.requests[0]!.headers.get('Authorization')).toBe('Bearer new');
  });
});
