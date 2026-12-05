import { describe, it, expect } from 'vite-plus/test';
import agentSpec from '../public/examples/agent-chat.json' with { type: 'json' };
import { parseOpenAPISync, planUi } from '@aikitstudio/agul-core';
import { createChatClient, messageText, type ChatProtocol, type ToolPart } from '@aikitstudio/agul-chat';
import { EventSchemas } from '@ag-ui/core/schemas';
import { uiMessageChunkSchema } from 'ai';
import { deleteTarget, handleAgentMock } from './agent-mock.js';

/** Every event a mock sends must pass its protocol's own schema (@ag-ui/core 1.0.5, ai 7.0.184). */
async function checkEvents(protocol: ChatProtocol, response: Response): Promise<void> {
  const events = (await response.text()).split('\n\n').filter(Boolean).map((block) => JSON.parse(block.replace(/^data: /, '')) as unknown);
  const aiSdk = uiMessageChunkSchema();
  for (const event of events) {
    const ok = protocol === 'ag-ui' ? EventSchemas.safeParse(event).success : (await aiSdk.validate!(event)).success;
    if (!ok) throw new Error(`not a valid ${protocol} event: ${JSON.stringify(event)}`);
  }
}

// The sample agents, driven by the same agul-chat client ChatView uses: the e2e tests rely on these turns.
const agent = (protocol: ChatProtocol, path: string) =>
  createChatClient({
    url: `https://demo.dev/mock/agent/${path}`,
    protocol,
    fetch: async (input, init) => {
      const response = await handleAgentMock(new Request(input as string, init));
      await checkEvents(protocol, response.clone());
      return response;
    },
  });

const tool = (client: ReturnType<typeof createChatClient>) =>
  client.getState().messages.flatMap((message) => message.parts).find((part): part is ToolPart => part.type === 'tool');

describe('agent chat spec', () => {
  it('plans both agents as chat pages with their stream formats and nothing to fill in', () => {
    const plan = planUi(parseOpenAPISync(structuredClone(agentSpec)));
    expect(plan.pages.map((page) => [page.operationId, page.kind, page.stream])).toEqual([
      ['chatAgUi', 'chat', 'ag-ui'],
      ['chatAiSdk', 'chat', 'ai-sdk'],
    ]);
  });
});

describe.each([
  ['ag-ui', 'ag-ui'],
  ['ai-sdk', 'ai-sdk'],
] as const)('%s mock agent', (protocol, path) => {
  it('streams a text answer', async () => {
    const client = agent(protocol, path);
    await client.send('Hello');
    expect(client.getState()).toMatchObject({ status: 'ready' });
    expect(messageText(client.getState().messages.at(-1)!)).toContain('You said: "Hello"');
  });

  it('asks before a delete and runs it on approval', async () => {
    const client = agent(protocol, path);
    await client.send('Delete record 7');
    expect(tool(client)).toMatchObject({ toolName: 'delete_record', state: 'approval-requested', input: { id: 7 }, approval: { requestReason: 'Delete record 7? This cannot be undone.' } });

    await client.respondApproval(tool(client)!.approval!.id, true);
    expect(tool(client)).toMatchObject({ state: 'output-available', output: 'Record 7 deleted', approval: { approved: true } });
    expect(client.getState().status).toBe('ready');
  });

  it('keeps the record when the user denies', async () => {
    const client = agent(protocol, path);
    await client.send('please delete 12');
    await client.respondApproval(tool(client)!.approval!.id, false);
    // AG-UI has no denied event: the agent's result after a denial still ends the call as denied, with its words
    expect(tool(client)).toMatchObject({ state: 'output-denied' });
    if (protocol === 'ag-ui') expect(tool(client)!.output).toBe('Record 12 kept: you said no');
    expect(messageText(client.getState().messages.at(-1)!)).toContain('OK, record 12 stays.');
  });

  it('says in words that the delete ran', async () => {
    const client = agent(protocol, path);
    await client.send('Delete record 7');
    await client.respondApproval(tool(client)!.approval!.id, true);
    expect(messageText(client.getState().messages.at(-1)!)).toContain('Done, record 7 is deleted.');
  });

  it('asks again when the same delete comes after a denial, with a new tool call', async () => {
    const client = agent(protocol, path);
    await client.send('Delete record 7');
    const first = tool(client)!;
    await client.respondApproval(first.approval!.id, false);
    await client.send('Delete record 7');
    const calls = client.getState().messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.toolCallId).not.toBe(first.toolCallId);
    expect(calls[1]).toMatchObject({ state: 'approval-requested', input: { id: 7 } });
    expect(calls[0]!.state).toBe('output-denied');
  });
});

describe('agent mock requests', () => {
  it('finds the record to delete only in a delete request', () => {
    expect(deleteTarget('Delete record 7')).toBe(7);
    expect(deleteTarget('can you delete #42 now')).toBe(42);
    expect(deleteTarget('undelete 3')).toBeUndefined();
    expect(deleteTarget('what is record 7')).toBeUndefined();
    expect(deleteTarget("Never mind, don't delete record 7")).toBeUndefined();
    expect(deleteTarget('please do not delete 3')).toBeUndefined();
    expect(deleteTarget('Delete record 7. No rush.')).toBe(7);
  });

  it('answers 404 and 400 as JSON, and works under a base path', async () => {
    expect((await handleAgentMock(new Request('https://demo.dev/mock/agent/other', { method: 'POST', body: '{}' }))).status).toBe(404);
    expect((await handleAgentMock(new Request('https://demo.dev/mock/agent/ag-ui', { method: 'POST', body: 'nope' }))).status).toBe(400);
    const nested = await handleAgentMock(new Request('https://demo.dev/demo/mock/agent/ai-sdk', { method: 'POST', body: JSON.stringify({ id: 't', messages: [] }) }));
    expect(nested.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1');
  });
});
