import { describe, it, expect } from 'vite-plus/test';
import { protocolEvent, readProtocolReply, replyProtocol } from './protocol-reply.js';

const sse = (events: unknown[], headers?: Record<string, string>) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers });

async function read(response: Response, protocol: 'ag-ui' | 'ai-sdk') {
  let text = '';
  const result = await readProtocolReply(response, protocol, { onText: (t) => (text += t) }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { text, error: result };
}

describe('protocol replies in ChatView and ActionView', () => {
  it('AG-UI: shows only message text, never tool arguments, tool results or reasoning', async () => {
    const { text, error } = await read(
      sse([
        { type: 'RUN_STARTED', threadId: 't', runId: 'r' },
        { type: 'REASONING_MESSAGE_CONTENT', messageId: 'x', delta: 'thinking' },
        { type: 'TOOL_CALL_START', toolCallId: 'c', toolCallName: 'search' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c', delta: '{"q":"7"}' },
        { type: 'TOOL_CALL_RESULT', messageId: 'm2', toolCallId: 'c', content: 'row 7' },
        { type: 'TEXT_MESSAGE_START', messageId: 'm', role: 'assistant' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Found ' },
        { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm', delta: 'it' },
        { type: 'RUN_FINISHED', threadId: 't', runId: 'r' },
      ]),
      'ag-ui',
    );
    expect({ text, error }).toEqual({ text: 'Found it', error: undefined });
  });

  it('AG-UI: a failed run is an error, not an answer', async () => {
    expect(await read(sse([{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Hal' }, { type: 'RUN_ERROR', message: 'Token expired' }]), 'ag-ui')).toEqual({
      text: 'Hal',
      error: 'Token expired',
    });
  });

  it('AI SDK: shows only text deltas and surfaces error chunks', async () => {
    expect(
      await read(
        sse([
          { type: 'start' },
          { type: 'reasoning-delta', id: 'r', delta: 'thinking' },
          { type: 'tool-input-delta', toolCallId: 'c', inputTextDelta: '{"q"' },
          { type: 'tool-output-available', toolCallId: 'c', output: 'row 7' },
          { type: 'text-delta', id: 't', delta: 'Partial' },
          { type: 'error', errorText: 'rate limited' },
          { type: 'text-delta', id: 't', delta: ' after' },
        ]),
        'ai-sdk',
      ),
    ).toEqual({ text: 'Partial', error: 'rate limited' });
  });

  it('picks the protocol from x-agul-stream, or from the AI SDK response header', () => {
    expect(replyProtocol('ag-ui', new Response(''))).toBe('ag-ui');
    expect(replyProtocol('sse', sse([], { 'x-vercel-ai-ui-message-stream': 'v1' }))).toBe('ai-sdk');
    expect(replyProtocol('sse', new Response(''))).toBeUndefined();
  });

  it('ignores values that are not events', () => {
    expect(protocolEvent('ag-ui', 'TEXT')).toEqual({});
    expect(protocolEvent('ai-sdk', null)).toEqual({});
  });
});
