import { describe, it, expect } from 'vite-plus/test';
import type { ChatMessage, ToolPart } from '../model.js';
import { createChatClient } from './client.js';
import { fakeFetch, ids, sse } from './fake-server.test-helpers.js';
import { localStorageHistory, memoryHistory } from './history.js';

const url = 'https://agent.test/chat';
const tools = (client: ReturnType<typeof createChatClient>) =>
  client.getState().messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const run = (id: string) => ({ threadId: 'th', runId: id });

const agUiAsks = () => sse([
  { type: 'RUN_STARTED', ...run('r1') },
  { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
  { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"id":7}' },
  { type: 'TOOL_CALL_END', toolCallId: 'c1' },
  { type: 'RUN_FINISHED', ...run('r1'), outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1', message: 'Delete 7?' }] } },
]);

describe('createChatClient: approvals', () => {
  it('AG-UI: answers an interrupt with a resume run and shows the result', async () => {
    const server = fakeFetch([
      agUiAsks(),
      sse([
        { type: 'RUN_STARTED', ...run('r2') },
        { type: 'TOOL_CALL_RESULT', messageId: 'm2', toolCallId: 'c1', content: 'deleted' },
        { type: 'RUN_FINISHED', ...run('r2') },
      ]),
    ]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui', threadId: 'th', createId: ids() });
    await client.send('Delete 7');
    expect(tools(client)[0]).toMatchObject({ state: 'approval-requested', approval: { requestReason: 'Delete 7?' } });
    expect(server.requests).toHaveLength(1);

    await client.respondApproval('i1', true);
    expect(server.requests).toHaveLength(2);
    expect(server.requests[1]!.body).toMatchObject({ threadId: 'th', resume: [{ interruptId: 'i1', status: 'resolved', payload: { approved: true } }] });
    expect(tools(client)[0]).toMatchObject({ state: 'output-available', output: 'deleted', approval: { approved: true } });
  });

  it('AI SDK: sends the answer inside the tool part, once all waiting calls are answered', async () => {
    const asks = sse(
      [
        { type: 'start', messageId: 'a1' },
        { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
        { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1' },
        { type: 'tool-input-available', toolCallId: 'c2', toolName: 'delete_record', input: { id: 8 } },
        { type: 'tool-approval-request', toolCallId: 'c2', approvalId: 'p2' },
        { type: 'finish' },
      ],
      { 'x-vercel-ai-ui-message-stream': 'v1' },
    );
    const done = sse([{ type: 'start', messageId: 'a1' }, { type: 'tool-output-available', toolCallId: 'c1', output: 'ok' }, { type: 'tool-output-denied', toolCallId: 'c2' }, { type: 'finish' }]);
    const server = fakeFetch([asks, done]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ai-sdk', threadId: 'th' });
    await client.send('Delete 7 and 8');

    await client.respondApproval('p1', true);
    expect(server.requests).toHaveLength(1);
    await client.respondApproval('p2', false, 'not 8');
    expect(server.requests).toHaveLength(2);
    const parts = (server.requests[1]!.body.messages as { parts: Record<string, unknown>[] }[]).at(-1)!.parts;
    expect(parts).toMatchObject([
      { type: 'tool-delete_record', toolCallId: 'c1', state: 'approval-responded', approval: { id: 'p1', approved: true } },
      { type: 'tool-delete_record', toolCallId: 'c2', state: 'approval-responded', approval: { id: 'p2', approved: false, reason: 'not 8' } },
    ]);
    expect(tools(client).map((part) => part.state)).toEqual(['output-available', 'output-denied']);
  });

  it('sends nothing for an approval nobody asked for, or answered twice', async () => {
    const server = fakeFetch([agUiAsks(), sse([{ type: 'RUN_STARTED', ...run('r2') }, { type: 'RUN_FINISHED', ...run('r2') }])]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui' });
    await client.send('Delete 7');
    await client.respondApproval('nope', true);
    expect(server.requests).toHaveLength(1);
    await client.respondApproval('i1', false);
    await client.respondApproval('i1', true);
    expect(server.requests).toHaveLength(2);
    expect(tools(client)[0]!.approval!.approved).toBe(false);
  });

  it('keeps the answer when the resumed run fails before the server got it, and retry sends it again', async () => {
    const done = sse([{ type: 'RUN_STARTED', ...run('r3') }, { type: 'TOOL_CALL_RESULT', messageId: 'm3', toolCallId: 'c1', content: 'deleted' }, { type: 'RUN_FINISHED', ...run('r3') }]);
    const server = fakeFetch([agUiAsks(), Response.json({ message: 'Session expired' }, { status: 401 }), done]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui' });
    await client.send('Delete 7');
    await client.respondApproval('i1', true);
    expect(client.getState()).toMatchObject({ status: 'error', error: { message: 'Session expired', code: '401' } });
    expect(tools(client)[0]).toMatchObject({ state: 'approval-responded', approval: { approved: true } });
    expect(tools(client)[0]!.approval!.sent).toBeUndefined();

    await client.retry();
    expect(server.requests).toHaveLength(3);
    expect(server.requests[2]!.body).toMatchObject({ resume: [{ interruptId: 'i1', payload: { approved: true } }] });
    expect(tools(client)[0]).toMatchObject({ state: 'output-available', output: 'deleted', approval: { sent: true } });
  });

  it('ends an answered call as failed when the run breaks after the server got it', async () => {
    const broken = sse([{ type: 'RUN_STARTED', ...run('r2') }, { type: 'RUN_ERROR', message: 'agent crashed' }]);
    const server = fakeFetch([agUiAsks(), broken]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui' });
    await client.send('Delete 7');
    await client.respondApproval('i1', true);
    expect(tools(client)[0]).toMatchObject({ state: 'output-error', endReason: 'run-failed' });
    await client.respondApproval('i1', true);
    expect(server.requests).toHaveLength(2);
  });

  it('never sends an old card after the user moved on', async () => {
    const server = fakeFetch([agUiAsks(), sse([{ type: 'RUN_STARTED', ...run('r2') }, { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm2', role: 'assistant', delta: 'OK, not deleting' }, { type: 'RUN_FINISHED', ...run('r2') }])]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ag-ui' });
    await client.send('Delete 7');
    await client.send('never mind');
    await client.respondApproval('i1', true);
    expect(server.requests).toHaveLength(2);
    expect(server.requests[1]!.body).not.toHaveProperty('resume');
    expect(tools(client)[0]).toMatchObject({ state: 'output-error', endReason: 'expired' });
  });
});

describe('createChatClient: history', () => {
  it('saves after a reply and never trusts a stored approval', async () => {
    const stored: ChatMessage[] = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', id: 'u1', text: 'Delete 7', done: true }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'tool', toolCallId: 'c1', toolName: 'delete_record', state: 'approval-requested', inputText: '', approval: { id: 'i1' } }] },
    ];
    const items = new Map([['chat', JSON.stringify(stored)]]);
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
    const server = fakeFetch([sse([{ delta: 'hi' }])]);
    const client = createChatClient({ url, fetch: server.fetch, history: localStorageHistory('chat', storage) });
    await client.ready;
    expect(tools(client)[0]).toMatchObject({ state: 'output-error' });
    await client.respondApproval('i1', true);
    expect(server.requests).toHaveLength(0);

    await client.send('hello');
    expect(JSON.parse(items.get('chat')!)).toHaveLength(4);
  });

  it('survives storage that throws, and memory history keeps the conversation', async () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    const client = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'x' }])]).fetch, history: localStorageHistory('k', broken) });
    await client.send('a');
    expect(client.getState().status).toBe('ready');

    const memory = memoryHistory();
    const first = createChatClient({ url, fetch: fakeFetch([sse([{ delta: 'one' }])]).fetch, history: memory });
    await first.send('a');
    const second = createChatClient({ url, fetch: fakeFetch([]).fetch, history: memory });
    await second.ready;
    expect(second.getState().messages).toHaveLength(2);
  });
});
