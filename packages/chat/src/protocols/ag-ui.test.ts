import { describe, it, expect } from 'vite-plus/test';
import { EventSchemas } from '@ag-ui/core/schemas';
import type { ChatAction } from '../actions.js';
import { initialChatState, messageText, type ChatState, type ToolPart } from '../model.js';
import { chatReducer } from '../reducer.js';
import { agUiResume, createAgUiDecoder } from './ag-ui.js';

/** Every fixture must be a valid AG-UI event per @ag-ui/core's own schema, so the decoder is tested against the real protocol. */
function valid(events: Record<string, unknown>[]): Record<string, unknown>[] {
  for (const event of events) {
    const result = EventSchemas.safeParse(event);
    if (!result.success) throw new Error(`not a valid AG-UI event: ${JSON.stringify(event)}\n${result.error.message}`);
  }
  return events;
}

function play(events: Record<string, unknown>[], from: ChatState = initialChatState): ChatState {
  const decode = createAgUiDecoder();
  return valid(events).flatMap((event) => decode(event)).reduce(chatReducer, from);
}

const tools = (state: ChatState) => state.messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const run = { threadId: 't1', runId: 'r1' };

describe('AG-UI decoder', () => {
  it('streams an assistant message', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Hello' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: ' Tony' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    expect(state).toMatchObject({ status: 'ready', runId: 'r1' });
    expect(state.messages).toHaveLength(1);
    expect(messageText(state.messages[0]!)).toBe('Hello Tony');
  });

  it('builds a tool call from start, args, end and result, inside its parent message', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather', parentMessageId: 'm1' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"city":' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '"Moline"}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_RESULT', messageId: 'tool-1', toolCallId: 'c1', content: '{"temp":3}', role: 'tool' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    expect(state.messages).toHaveLength(1);
    expect(tools(state)[0]).toMatchObject({ toolName: 'get_weather', state: 'output-available', input: { city: 'Moline' }, output: '{"temp":3}' });
  });

  it('turns a tool-call interrupt into an approval request and never approves it', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"id":7}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1', message: 'Delete 7?' }] } },
    ]);
    expect(tools(state)[0]).toMatchObject({ state: 'approval-requested', approval: { id: 'i1', requestReason: 'Delete 7?' } });
    expect(tools(state)[0]!.approval!.approved).toBeUndefined();
    expect(state.status).toBe('ready');
  });

  it('expires an approval when the resumed run fails, so Approve no longer counts', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1' }] } },
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r2' },
      { type: 'RUN_ERROR', message: 'offline' },
    ]);
    const after = chatReducer(state, { type: 'tool-approval-response', approvalId: 'i1', approved: true });
    expect(tools(after)[0]).toMatchObject({ state: 'output-error' });
    expect(tools(after)[0]!.approval!.approved).toBeUndefined();
  });

  it('reads a cancelled run as a stop, not a finished answer', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Half' },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'cancelled' } },
    ]);
    expect(state.status).toBe('ready');
    expect(state.messages[0]).toMatchObject({ id: 'm1', stopped: true });
  });

  it('keeps an interrupt with no tool call as a data part', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i2', reason: 'input_required', message: 'Which account?' }] } },
    ]);
    expect(state.messages[0]!.parts[0]).toMatchObject({ type: 'data', name: 'interrupt', id: 'i2', data: { message: 'Which account?' } });
  });

  it('follows chunk events that leave out ids, and closes them when another event comes', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm1', role: 'assistant', delta: 'Lo' },
      { type: 'TEXT_MESSAGE_CHUNK', delta: 'oking' },
      { type: 'TOOL_CALL_CHUNK', toolCallId: 'c1', toolCallName: 'search', parentMessageId: 'm1', delta: '{"q":' },
      { type: 'TOOL_CALL_CHUNK', delta: '"x"}' },
      { type: 'STEP_FINISHED', stepName: 'plan' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    expect(messageText(state.messages[0]!)).toBe('Looking');
    expect(state.messages[0]!.parts[0]).toMatchObject({ done: true });
    expect(tools(state)[0]).toMatchObject({ state: 'input-available', input: { q: 'x' } });
  });

  it('puts reasoning into the assistant message it belongs to', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'REASONING_MESSAGE_START', messageId: 'r1', role: 'reasoning' },
      { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r1', delta: 'thinking' },
      { type: 'REASONING_MESSAGE_END', messageId: 'r1' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'answer' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]!.parts.map((part) => part.type)).toEqual(['reasoning', 'text']);
  });

  it('reports a run error and custom events', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'CUSTOM', name: 'citation', value: { url: 'https://example.com' } },
      { type: 'RUN_ERROR', message: 'model overloaded', code: '529' },
    ]);
    expect(state).toMatchObject({ status: 'error', error: { message: 'model overloaded', code: '529', messageId: 'm1' } });
    expect(state.messages[0]!.parts[0]).toMatchObject({ type: 'data', name: 'citation' });
  });

  it('ignores events it does not use and malformed input', () => {
    const decode = createAgUiDecoder();
    const ignored = valid([
      { type: 'STATE_SNAPSHOT', snapshot: { step: 1 } },
      { type: 'STEP_STARTED', stepName: 'plan' },
      { type: 'RAW', event: { anything: true } },
    ]);
    expect(ignored.flatMap((event) => decode(event))).toEqual([]);
    expect(
      [
        null,
        'text',
        42,
        {},
        { type: 'TEXT_MESSAGE_CONTENT', delta: 'no id' },
        { type: 'NEW_EVENT_V2' },
        { type: 'toString' },
        { type: 'valueOf' },
        { type: '__proto__' },
        { type: 'constructor' },
      ].flatMap((event) => decode(event)),
    ).toEqual([]);
  });

  it('answers an approval with a resume entry', () => {
    expect(agUiResume('i1', true)).toEqual({ interruptId: 'i1', status: 'resolved', payload: { approved: true } });
    expect(agUiResume('i1', false, 'not now')).toEqual({ interruptId: 'i1', status: 'resolved', payload: { approved: false, reason: 'not now' } });
    expect(agUiResume('i1', true, undefined, { editedArgs: { id: 8 } }).payload).toEqual({ editedArgs: { id: 8 } });
  });

  it('continues a run after the answer: the next run reports the result', () => {
    const decode = createAgUiDecoder();
    const first = valid([
      { type: 'RUN_STARTED', ...run },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1' }] } },
    ]);
    let state = first.flatMap((event) => decode(event)).reduce(chatReducer, initialChatState);
    state = chatReducer(state, { type: 'tool-approval-response', approvalId: 'i1', approved: true } satisfies ChatAction);
    const second = valid([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r2' },
      { type: 'TOOL_CALL_RESULT', messageId: 'tool-1', toolCallId: 'c1', content: 'deleted' },
      { type: 'RUN_FINISHED', threadId: 't1', runId: 'r2' },
    ]);
    state = second.flatMap((event) => decode(event)).reduce(chatReducer, state);
    expect(tools(state)[0]).toMatchObject({ state: 'output-available', output: 'deleted', approval: { approved: true } });
  });

  it('clears per-run textHost mapping across multi-run marathons so prior messageIds are not leaked', () => {
    const decode = createAgUiDecoder();
    for (let i = 0; i < 500; i += 1) {
      decode({ type: 'RUN_STARTED', threadId: 't1', runId: `r-${i}` });
      decode({ type: 'TEXT_MESSAGE_START', messageId: `m-${i}`, role: 'user' });
      decode({ type: 'TEXT_MESSAGE_CONTENT', messageId: `m-${i}`, delta: 'hi' });
      decode({ type: 'TEXT_MESSAGE_END', messageId: `m-${i}` });
      decode({ type: 'RUN_FINISHED', threadId: 't1', runId: `r-${i}` });
    }
    // After RUN_STARTED clears textHost, an old user messageId must resolve to the new run's reply, not stale host
    decode({ type: 'RUN_STARTED', threadId: 't1', runId: 'r-final' });
    const actions = decode({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm-0', delta: 'fresh' });
    expect(actions).toEqual([{ type: 'text-delta', messageId: 'r-final:reply', partId: 'm-0', delta: 'fresh' }]);
  });
});
