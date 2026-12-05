import { describe, it, expect } from 'vite-plus/test';
import type { ToolPart } from '../model.js';
import { createChatClient } from './client.js';
import { fakeFetch, sse } from './fake-server.test-helpers.js';

// When an answer leaves the browser: never lost while a reply streams, never for a step the server decided.
const url = 'https://agent.test/chat';
const AI = { 'x-vercel-ai-ui-message-stream': 'v1' };
const tools = (client: ReturnType<typeof createChatClient>) =>
  client.getState().messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An AI SDK reply the test finishes by hand, so the user can answer while it still streams. */
function heldReply(first: unknown[]) {
  let finish!: () => void;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (chunk: unknown) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
        for (const chunk of first) send(chunk);
        finish = () => {
          send({ type: 'finish' });
          controller.close();
        };
      },
    }),
    { headers: { 'content-type': 'text/event-stream', ...AI } },
  );
  return { response, finish: () => finish() };
}

describe('createChatClient: when answers are sent', () => {
  it('sends an answer given while the reply still streams as soon as the reply ends', async () => {
    const held = heldReply([
      { type: 'start', messageId: 'a1' },
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1' },
    ]);
    const done = sse([{ type: 'start', messageId: 'a1' }, { type: 'tool-output-available', toolCallId: 'c1', output: 'ok' }, { type: 'finish' }], AI);
    const server = fakeFetch([held.response, done]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ai-sdk' });
    const sending = client.send('Delete 7');
    for (let index = 0; index < 5 && tools(client)[0]?.state !== 'approval-requested'; index += 1) await tick();

    await client.respondApproval('p1', true);
    expect(server.requests).toHaveLength(1);
    held.finish();
    await sending;
    expect(server.requests).toHaveLength(2);
    expect(tools(client)[0]).toMatchObject({ state: 'output-available', approval: { approved: true, sent: true } });
  });

  it('ignores an answer to an approval the server decided itself', async () => {
    const asks = sse(
      [
        { type: 'start', messageId: 'a1' },
        { type: 'tool-input-available', toolCallId: 'c1', toolName: 'read_record', input: { id: 7 } },
        { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1', isAutomatic: true },
        { type: 'finish' },
      ],
      AI,
    );
    const server = fakeFetch([asks]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ai-sdk' });
    await client.send('Read 7');
    await client.respondApproval('p1', false);
    expect(tools(client)[0]).toMatchObject({ state: 'approval-requested', approval: { isAutomatic: true } });
    expect(server.requests).toHaveLength(1);
  });

  it('sends the signature back with the answer', async () => {
    const asks = sse(
      [
        { type: 'start', messageId: 'a1' },
        { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
        { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1', signature: 'hmac-abc' },
        { type: 'finish' },
      ],
      AI,
    );
    const server = fakeFetch([asks, sse([{ type: 'start', messageId: 'a1' }, { type: 'finish' }], AI)]);
    const client = createChatClient({ url, fetch: server.fetch, protocol: 'ai-sdk' });
    await client.send('Delete 7');
    await client.respondApproval('p1', true);
    const parts = (server.requests[1]!.body.messages as { parts: Record<string, unknown>[] }[]).at(-1)!.parts;
    expect(parts[0]).toMatchObject({ state: 'approval-responded', approval: { id: 'p1', approved: true, signature: 'hmac-abc' } });
  });

  it('retries a failed message with the same text', async () => {
    const server = fakeFetch([Response.json({ message: 'Busy' }, { status: 503 }), sse([{ delta: 'Hello' }])]);
    const client = createChatClient({ url, fetch: server.fetch });
    await client.send('Hi');
    expect(client.getState().status).toBe('error');
    await client.retry();
    expect(server.requests.map((request) => request.body.message)).toEqual(['Hi', 'Hi']);
    expect(client.getState().status).toBe('ready');
    await client.retry();
    expect(server.requests).toHaveLength(2);
  });
});
