import { describe, it, expect } from 'vite-plus/test';
import { messageText, type ChatStatus } from '../model.js';
import { createChatClient } from './client.js';
import { CUT_SHORT } from './decode.js';
import { fakeFetch, ids, openStream, sse } from './fake-server.test-helpers.js';

const url = 'https://agent.test/chat';
const texts = (client: ReturnType<typeof createChatClient>) => client.getState().messages.map((message) => [message.role, messageText(message)]);

describe('createChatClient: plain endpoints', () => {
  it('sends history, streams the reply and walks submitted, streaming, ready', async () => {
    const server = fakeFetch([sse([{ delta: 'Hel' }, { delta: 'lo' }])]);
    const client = createChatClient({ url, fetch: server.fetch, createId: ids() });
    const seen: ChatStatus[] = [];
    client.subscribe(() => seen.push(client.getState().status));
    await client.send('Hi');
    expect(texts(client)).toEqual([['user', 'Hi'], ['assistant', 'Hello']]);
    expect([...new Set(seen)]).toEqual(['submitted', 'streaming', 'ready']);
    expect(server.requests[0]!.body).toEqual({ message: 'Hi', messages: [{ role: 'user', content: 'Hi' }] });
    expect(server.requests[0]!.init.method).toBe('POST');
    expect(server.requests[0]!.headers.get('Content-Type')).toBe('application/json');
  });

  it('reads a JSON answer with replyText, and passes chunks on', async () => {
    const chunks: unknown[] = [];
    const server = fakeFetch([Response.json({ data: { answer: 'Done' }, session_id: 's1' })]);
    const client = createChatClient({ url, fetch: server.fetch, replyText: (payload) => (payload as { data: { answer: string } }).data.answer, onChunk: (chunk) => chunks.push(chunk) });
    await client.send('go');
    expect(texts(client)[1]).toEqual(['assistant', 'Done']);
    expect(chunks).toEqual([{ data: { answer: 'Done' }, session_id: 's1' }]);
  });

  it('shows the server message and status code of a failed request', async () => {
    const server = fakeFetch([Response.json({ error: { message: 'Token expired' } }, { status: 401 })]);
    const client = createChatClient({ url, fetch: server.fetch });
    await client.send('go');
    expect(client.getState()).toMatchObject({ status: 'error', error: { message: 'Token expired', code: '401' } });
  });

  it('reports a network failure and a mid-stream error as errors, never as answers', async () => {
    const offline = createChatClient({ url, fetch: fakeFetch([]).fetch });
    await offline.send('go');
    expect(offline.getState()).toMatchObject({ status: 'error', error: { message: 'fetch failed' } });

    const broken = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'Hal' }, { type: 'error', errorText: 'rate limited' }])]).fetch });
    await broken.send('go');
    expect(broken.getState()).toMatchObject({ status: 'error', error: { message: 'rate limited' } });
  });

  it('stops a running reply: marked stopped, ready, and later chunks are ignored', async () => {
    const server = fakeFetch([openStream([{ delta: 'Half an' }])]);
    const client = createChatClient({ url, fetch: server.fetch });
    const sending = client.send('go');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(client.getState().status).toBe('streaming');
    client.stop();
    await sending;
    expect(client.getState()).toMatchObject({ status: 'ready', error: undefined });
    expect(client.getState().messages[1]).toMatchObject({ role: 'assistant', stopped: true });
    expect(texts(client)[1]).toEqual(['assistant', 'Half an']);
  });

  it('stops the running reply when a new message is sent', async () => {
    const server = fakeFetch([openStream([{ delta: 'old' }]), sse([{ delta: 'new' }])]);
    const client = createChatClient({ url, fetch: server.fetch });
    const first = client.send('one');
    await new Promise((resolve) => setTimeout(resolve, 10));
    await client.send('two');
    await first;
    expect(client.getState().messages.map((message) => message.stopped ?? false)).toEqual([false, true, false, false]);
    expect(texts(client).at(-1)).toEqual(['assistant', 'new']);
  });

  it('uses a custom body and per-request init, and keeps Accept from init', async () => {
    const server = fakeFetch([sse([{ delta: 'ok' }])]);
    const client = createChatClient({
      url,
      fetch: server.fetch,
      init: async () => ({ headers: { Authorization: 'Bearer t', Accept: 'text/event-stream' } }),
      body: (turn) => ({ prompt: turn.text, thread: turn.threadId }),
      threadId: 'th1',
    });
    await client.send('hi');
    expect(server.requests[0]!.body).toEqual({ prompt: 'hi', thread: 'th1' });
    expect(server.requests[0]!.headers.get('Authorization')).toBe('Bearer t');
    expect(server.requests[0]!.headers.get('Accept')).toBe('text/event-stream');
  });

  it('uses the method that init sets, and POST otherwise', async () => {
    const server = fakeFetch([sse([{ delta: 'ok' }])]);
    const client = createChatClient({ url, fetch: server.fetch, init: { method: 'PUT' } });
    await client.send('hi');
    expect(server.requests[0]!.init.method).toBe('PUT');
  });

  it('ignores an empty message and resets to a new thread', async () => {
    const server = fakeFetch([sse([{ delta: 'a' }]), sse([{ delta: 'b' }])]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui', createId: ids() });
    await client.send('   ');
    expect(server.requests).toHaveLength(0);
    client.reset();
    expect(client.getState().messages).toEqual([]);
  });
});

describe('createChatClient: protocols', () => {
  it('detects the AI SDK stream from its header', async () => {
    const server = fakeFetch([sse([{ type: 'start' }, { type: 'reasoning-delta', id: 'r', delta: 'hmm' }, { type: 'text-delta', id: 't', delta: 'Answer' }, { type: 'finish' }], { 'x-vercel-ai-ui-message-stream': 'v1' })]);
    const client = createChatClient({ url, fetch: server.fetch });
    await client.send('q');
    expect(texts(client)[1]).toEqual(['assistant', 'Answer']);
    expect(client.getState().messages[1]!.parts.map((part) => part.type)).toEqual(['reasoning', 'text']);
  });

  it('reports a protocol stream that stops without its end event as cut short', async () => {
    const server = fakeFetch([sse([{ type: 'RUN_STARTED', threadId: 't', runId: 'r' }, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Hal' }])]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui' });
    await client.send('q');
    expect(client.getState()).toMatchObject({ status: 'error', error: { message: CUT_SHORT } });
  });

  it('sends AG-UI RunAgentInput with thread and run ids', async () => {
    const server = fakeFetch([sse([{ type: 'RUN_STARTED', threadId: 'th', runId: 'r' }, { type: 'RUN_FINISHED', threadId: 'th', runId: 'r' }])]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui', threadId: 'th', createId: ids() });
    await client.send('hi');
    expect(server.requests[0]!.body).toMatchObject({ threadId: 'th', runId: 'id2', messages: [{ id: 'id1', role: 'user', content: 'hi' }], tools: [], context: [] });
    expect(server.requests[0]!.body.resume).toBeUndefined();
    expect(client.getState().status).toBe('ready');
  });
});
