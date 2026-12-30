import { describe, it, expect } from 'vite-plus/test';
import { readUIMessageStream, uiMessageChunkSchema, type UIMessage, type UIMessageChunk } from 'ai';
import { initialChatState, messageText, type ChatState, type ToolPart } from '../model.js';
import { chatReducer } from '../reducer.js';
import { createAiSdkDecoder } from './ai-sdk.js';

/** Every fixture must pass the AI SDK's own chunk schema. */
async function valid(chunks: Record<string, unknown>[]): Promise<UIMessageChunk[]> {
  const schema = uiMessageChunkSchema();
  for (const chunk of chunks) {
    const result = await schema.validate!(chunk);
    if (!result.success) throw new Error(`not a valid AI SDK chunk: ${JSON.stringify(chunk)}`);
  }
  return chunks as UIMessageChunk[];
}

function play(chunks: unknown[]): ChatState {
  const decode = createAiSdkDecoder({ messageId: 'fallback' });
  return chunks.flatMap((chunk) => decode(chunk)).reduce(chatReducer, initialChatState);
}

/** The message the AI SDK itself builds from the same chunks. */
async function reference(chunks: UIMessageChunk[]): Promise<UIMessage> {
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream })) last = message;
  return last!;
}

type RefTool = {
  toolCallId: string;
  state: string;
  title?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: Record<string, unknown>;
};
const refTools = (message: UIMessage) => message.parts.filter((part) => part.type.startsWith('tool-')) as unknown as RefTool[];
const refText = (message: UIMessage) => message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
const tools = (state: ChatState) => state.messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');

/** Our state must match what the AI SDK builds: same text, and per tool call the same state, input, output and whole approval. */
async function expectSameAsAiSdk(chunks: Record<string, unknown>[]) {
  const checked = await valid(chunks);
  const ours = play(checked);
  const theirs = await reference(checked);
  expect(messageText(ours.messages.at(-1)!)).toBe(refText(theirs));
  expect(
    tools(ours).map(({ toolCallId, state, title, input, output, errorText, approval }) => ({
      toolCallId,
      state,
      title,
      input,
      output,
      errorText,
      approval,
    })),
  ).toEqual(
    refTools(theirs).map(({ toolCallId, state, title, input, output, errorText, approval }) => ({
      toolCallId,
      state,
      title,
      input,
      output,
      errorText,
      approval,
    })),
  );
  return ours;
}

describe('AI SDK decoder, checked against the AI SDK itself', () => {
  it('streams text and reasoning', async () => {
    const state = await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: 'thinking' },
      { type: 'reasoning-end', id: 'r1' },
      { type: 'text-start', id: 't1' },
      { type: 'text-delta', id: 't1', delta: 'Hello' },
      { type: 'text-delta', id: 't1', delta: ' Tony' },
      { type: 'text-end', id: 't1' },
      { type: 'finish' },
    ]);
    expect(state.messages[0]).toMatchObject({ id: 'msg-1', role: 'assistant' });
    expect(state.messages[0]!.parts.map((part) => part.type)).toEqual(['reasoning', 'text']);
    expect(state.status).toBe('ready');
  });

  it('builds a tool call with streamed input and output', async () => {
    await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'start-step' },
      { type: 'tool-input-start', toolCallId: 'c1', toolName: 'get_weather' },
      { type: 'tool-input-delta', toolCallId: 'c1', inputTextDelta: '{"city":' },
      { type: 'tool-input-delta', toolCallId: 'c1', inputTextDelta: '"Moline"}' },
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'get_weather', input: { city: 'Moline' } },
      { type: 'tool-output-available', toolCallId: 'c1', output: { temp: 3 } },
      { type: 'finish-step' },
      { type: 'finish' },
    ]);
  });

  it('asks for approval and waits', async () => {
    const state = await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'tool-input-start', toolCallId: 'c1', toolName: 'delete_record', title: 'Delete record' },
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'ap-1', reason: 'Deletes cannot be undone' },
      { type: 'finish', finishReason: 'tool-calls' },
    ]);
    expect(tools(state)[0]).toMatchObject({
      state: 'approval-requested',
      title: 'Delete record',
      approval: { id: 'ap-1', requestReason: 'Deletes cannot be undone' },
    });
  });

  it('keeps the signature, descriptor and automatic flag, so the answer goes back as the server sent it', async () => {
    const state = await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'ap-1', reason: 'Hard delete', signature: 'hmac-abc', approvalDescriptor: { kind: 'delete' }, inputSchemaInput: { id: 7 } },
      { type: 'tool-input-available', toolCallId: 'c2', toolName: 'read_record', input: { id: 7 } },
      { type: 'tool-approval-request', toolCallId: 'c2', approvalId: 'ap-2', isAutomatic: true },
      { type: 'finish', finishReason: 'tool-calls' },
    ]);
    expect(tools(state)[0]!.approval).toEqual({ id: 'ap-1', requestReason: 'Hard delete', signature: 'hmac-abc', descriptor: { kind: 'delete' }, inputSchemaInput: { id: 7 } });
    expect(tools(state)[1]!.approval).toEqual({ id: 'ap-2', isAutomatic: true });
  });

  it('follows a denied call and a failed call', async () => {
    await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'delete_record', input: { id: 7 } },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'ap-1' },
      { type: 'tool-approval-response', approvalId: 'ap-1', approved: false, reason: 'no' },
      { type: 'tool-output-denied', toolCallId: 'c1' },
      { type: 'tool-input-available', toolCallId: 'c2', toolName: 'search', input: { q: 'x' } },
      { type: 'tool-output-error', toolCallId: 'c2', errorText: 'timeout' },
      { type: 'finish' },
    ]);
  });

  it('keeps invalid tool input as an error', async () => {
    await expectSameAsAiSdk([
      { type: 'start', messageId: 'msg-1' },
      { type: 'tool-input-error', toolCallId: 'c1', toolName: 'search', input: '{"q":', errorText: 'Invalid JSON' },
      { type: 'finish' },
    ]);
  });
});

describe('AI SDK decoder, other chunks', () => {
  it('keeps data parts by id, drops transient ones, and keeps sources', async () => {
    const state = play(
      await valid([
        { type: 'start' },
        { type: 'data-weather', id: 'w1', data: { status: 'loading' } },
        { type: 'data-weather', id: 'w1', data: { status: 'done' } },
        { type: 'data-toast', data: 'saved', transient: true },
        { type: 'source-url', sourceId: 's1', url: 'https://example.com', title: 'Example' },
        { type: 'finish' },
      ]),
    );
    expect(state.messages[0]!.id).toBe('fallback');
    expect(state.messages[0]!.parts).toEqual([
      { type: 'data', name: 'weather', id: 'w1', data: { status: 'done' } },
      { type: 'data', name: 'source-url', id: 's1', data: { url: 'https://example.com', title: 'Example' } },
    ]);
  });

  it('reports a stream error and an abort', async () => {
    expect(play(await valid([{ type: 'start', messageId: 'm1' }, { type: 'error', errorText: 'rate limited' }]))).toMatchObject({
      status: 'error',
      error: { message: 'rate limited', messageId: 'm1' },
    });
    const stopped = play(await valid([{ type: 'start' }, { type: 'text-delta', id: 't', delta: 'par' }, { type: 'abort', reason: 'user' }]));
    expect(stopped.status).toBe('ready');
    expect(stopped.messages[0]).toMatchObject({ stopped: true, parts: [{ done: true }] });
  });

  it('skips preliminary output until the final one', async () => {
    const state = play(
      await valid([
        { type: 'start' },
        { type: 'tool-input-available', toolCallId: 'c1', toolName: 'long_job', input: {} },
        { type: 'tool-output-available', toolCallId: 'c1', output: { progress: 50 }, preliminary: true },
        { type: 'tool-output-available', toolCallId: 'c1', output: { progress: 100 } },
        { type: 'finish' },
      ]),
    );
    expect(tools(state)[0]).toMatchObject({ state: 'output-available', output: { progress: 100 } });
  });

  it('gives a reply with no message id a random one, so it never merges into a stored message', () => {
    const idOf = () => (createAiSdkDecoder()({ type: 'start' }).find((action) => action.type === 'message-start') as { messageId: string }).messageId;
    expect(idOf()).not.toBe(idOf());
  });

  it('starts one run for several start chunks and drops malformed chunks', () => {
    const decode = createAiSdkDecoder({ messageId: 'm' });
    const actions = [
      { type: 'start' },
      { type: 'start' },
      null,
      'x',
      { type: 'text-delta', id: 't' },
      { type: 'tool-approval-response', approvalId: 'a', approved: 'yes' },
      { type: 'data-' },
      { type: 'message-metadata', messageMetadata: {} },
      { type: 'toString' },
      { type: 'valueOf' },
      { type: '__proto__' },
      { type: 'constructor' },
    ].flatMap((chunk) => decode(chunk));
    expect(actions.filter((action) => action.type === 'run-start')).toHaveLength(1);
    expect(actions.map((action) => action.type)).toEqual(['run-start', 'message-start', 'message-start']);
  });

  it('clears tracked tool ids on new-message start across multi-turn marathons without leaking', () => {
    const decode = createAiSdkDecoder();
    for (let i = 0; i < 500; i += 1) {
      decode({ type: 'start', messageId: `msg-${i}` });
      decode({ type: 'tool-input-start', toolCallId: `tc-${i}`, toolName: 'search' });
      decode({ type: 'finish' });
    }
    decode({ type: 'start', messageId: 'msg-final' });
    // Reusing an earlier toolCallId in a fresh message emits tool-start cleanly (Set was cleared)
    const actions = decode({ type: 'tool-input-start', toolCallId: 'tc-0', toolName: 'search' });
    expect(actions).toEqual([{ type: 'tool-start', messageId: 'msg-final', toolCallId: 'tc-0', toolName: 'search' }]);
  });
});
