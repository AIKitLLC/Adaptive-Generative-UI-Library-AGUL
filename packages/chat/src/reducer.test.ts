import { describe, it, expect } from 'vite-plus/test';
import type { ChatAction } from './actions.js';
import { initialChatState, messageText, type ChatState, type ToolPart } from './model.js';
import { chatReducer } from './reducer.js';

const run = (actions: ChatAction[], from: ChatState = initialChatState) => actions.reduce(chatReducer, from);
const tool = (state: ChatState, id = 'call-1') =>
  state.messages.flatMap((message) => message.parts).find((part): part is ToolPart => part.type === 'tool' && part.toolCallId === id);

describe('chatReducer: text', () => {
  it('builds a turn from a user message and streamed text', () => {
    const state = run([
      { type: 'user-message', id: 'u1', text: 'Hi' },
      { type: 'run-start', runId: 'r1' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'Hel' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'lo' },
      { type: 'text-end', messageId: 'a1', partId: 't1' },
      { type: 'run-finish' },
    ]);
    expect(state.status).toBe('ready');
    expect(state.runId).toBe('r1');
    expect(state.messages.map((message) => [message.role, messageText(message)])).toEqual([
      ['user', 'Hi'],
      ['assistant', 'Hello'],
    ]);
  });

  it('ignores text after its part ended', () => {
    const state = run([
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'Done' },
      { type: 'text-end', messageId: 'a1', partId: 't1' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: ' late' },
    ]);
    expect(messageText(state.messages[0]!)).toBe('Done');
  });

  it('keeps reasoning apart from the answer text', () => {
    const state = run([
      { type: 'reasoning-delta', messageId: 'a1', partId: 'r1', delta: 'thinking' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'answer' },
    ]);
    expect(state.messages[0]!.parts.map((part) => part.type)).toEqual(['reasoning', 'text']);
    expect(messageText(state.messages[0]!)).toBe('answer');
  });

  it('does not change the state it was given', () => {
    const before = run([{ type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'a' }]);
    const snapshot = JSON.stringify(before);
    chatReducer(before, { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'b' });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe('chatReducer: tools and approvals', () => {
  const started: ChatAction[] = [
    { type: 'tool-start', messageId: 'a1', toolCallId: 'call-1', toolName: 'delete_record' },
    { type: 'tool-input-delta', toolCallId: 'call-1', delta: '{"id":' },
    { type: 'tool-input-delta', toolCallId: 'call-1', delta: '7}' },
    { type: 'tool-input', toolCallId: 'call-1' },
  ];

  it('parses streamed arguments when the input is complete', () => {
    expect(tool(run(started))).toMatchObject({ state: 'input-available', input: { id: 7 }, inputText: '{"id":7}' });
  });

  it('walks request, answer and result', () => {
    const state = run([
      ...started,
      { type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'ap-1' },
      { type: 'tool-approval-response', approvalId: 'ap-1', approved: true },
      { type: 'tool-output', toolCallId: 'call-1', output: { ok: true } },
    ]);
    expect(tool(state)).toMatchObject({ state: 'output-available', approval: { id: 'ap-1', approved: true }, output: { ok: true } });
  });

  it('records a denial', () => {
    const state = run([
      ...started,
      { type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'ap-1' },
      { type: 'tool-approval-response', approvalId: 'ap-1', approved: false, reason: 'not now' },
      { type: 'tool-denied', toolCallId: 'call-1' },
    ]);
    expect(tool(state)).toMatchObject({ state: 'output-denied', approval: { approved: false, reason: 'not now' } });
  });

  it('cannot answer an approval nobody asked for', () => {
    const state = run([...started, { type: 'tool-approval-response', approvalId: 'ap-1', approved: true }]);
    expect(tool(state)?.state).toBe('input-available');
    expect(tool(state)?.approval).toBeUndefined();
  });

  it('never reopens a finished call', () => {
    const state = run([
      ...started,
      { type: 'tool-error', toolCallId: 'call-1', errorText: 'boom' },
      { type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'ap-1' },
      { type: 'tool-output', toolCallId: 'call-1', output: 'late' },
    ]);
    expect(tool(state)).toMatchObject({ state: 'output-error', errorText: 'boom' });
    expect(tool(state)?.output).toBeUndefined();
  });

  it('ignores events for unknown tool calls and a second start of the same call', () => {
    const state = run([
      ...started,
      { type: 'tool-output', toolCallId: 'other', output: 1 },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'call-1', toolName: 'again' },
    ]);
    expect(state.messages[0]!.parts).toHaveLength(1);
    expect(tool(state)?.toolName).toBe('delete_record');
  });

  it('keeps arguments that are not valid JSON as text only', () => {
    const state = run([
      { type: 'tool-start', messageId: 'a1', toolCallId: 'call-1', toolName: 'search' },
      { type: 'tool-input-delta', toolCallId: 'call-1', delta: '{"q":' },
      { type: 'tool-input', toolCallId: 'call-1' },
    ]);
    expect(tool(state)).toMatchObject({ state: 'input-available', inputText: '{"q":' });
    expect(tool(state)?.input).toBeUndefined();
  });
});

describe('chatReducer: run state', () => {
  it('keeps the error and clears it on the next turn', () => {
    const failed = run([{ type: 'run-start' }, { type: 'run-error', message: 'offline' }]);
    expect(failed).toMatchObject({ status: 'error', error: { message: 'offline' } });
    expect(chatReducer(failed, { type: 'user-message', id: 'u2', text: 'again' }).error).toBeUndefined();
  });

  it('adds data parts and resets to empty', () => {
    const state = run([{ type: 'data', messageId: 'a1', name: 'citation', data: { url: 'x' } }]);
    expect(state.messages[0]!.parts[0]).toEqual({ type: 'data', name: 'citation', data: { url: 'x' } });
    expect(chatReducer(state, { type: 'reset' })).toEqual(initialChatState);
  });
});
