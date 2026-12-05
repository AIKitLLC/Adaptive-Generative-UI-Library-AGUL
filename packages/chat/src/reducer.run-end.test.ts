import { describe, it, expect } from 'vite-plus/test';
import type { ChatAction } from './actions.js';
import { initialChatState, TOOL_EXPIRED_TEXT, TOOL_STOPPED_TEXT, type ChatState, type ToolPart } from './model.js';
import { chatReducer } from './reducer.js';

const run = (actions: ChatAction[], from: ChatState = initialChatState) => actions.reduce(chatReducer, from);
const tools = (state: ChatState) => state.messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const waitingApproval: ChatAction[] = [
  { type: 'user-message', id: 'u1', text: 'Delete 7' },
  { type: 'run-start' },
  { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'delete_record', title: 'Delete record' },
  { type: 'tool-input', toolCallId: 'c1', input: { id: 7 } },
  { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1', reason: 'Deletes cannot be undone' },
];

describe('chatReducer: status', () => {
  it('goes submitted on send, streaming on the first content, ready at the end', () => {
    const statuses: string[] = [];
    let state = initialChatState;
    for (const action of [
      { type: 'user-message', id: 'u1', text: 'Hi' },
      { type: 'run-start', runId: 'r1' },
      { type: 'message-start', messageId: 'a1' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'Hel' },
      { type: 'run-start', runId: 'r1' },
      { type: 'run-finish' },
    ] as ChatAction[]) {
      state = chatReducer(state, action);
      statuses.push(state.status);
    }
    expect(statuses).toEqual(['submitted', 'submitted', 'submitted', 'streaming', 'streaming', 'ready']);
  });

  it('does not change status when the user answers an approval', () => {
    const state = run([...waitingApproval, { type: 'run-finish' }, { type: 'tool-approval-response', approvalId: 'p1', approved: true }]);
    expect(state.status).toBe('ready');
  });
});

describe('chatReducer: approvals carry what the card needs', () => {
  it('keeps the server reason and title, and the user answer next to them', () => {
    const state = run([...waitingApproval, { type: 'tool-approval-response', approvalId: 'p1', approved: false, reason: 'wrong record' }]);
    expect(tools(state)[0]).toMatchObject({
      title: 'Delete record',
      approval: { id: 'p1', requestReason: 'Deletes cannot be undone', approved: false, reason: 'wrong record' },
    });
  });

  it('stays answerable after a run that finished normally (AG-UI asks at RUN_FINISHED)', () => {
    const state = run([...waitingApproval, { type: 'run-finish' }, { type: 'tool-approval-response', approvalId: 'p1', approved: true }]);
    expect(tools(state)[0]?.state).toBe('approval-responded');
  });

  it('expires after a failed run: marked expired, never as a failed step, and an answer no longer counts', () => {
    const state = run([...waitingApproval, { type: 'run-error', message: 'offline' }, { type: 'tool-approval-response', approvalId: 'p1', approved: true }]);
    expect(tools(state)[0]).toMatchObject({ state: 'output-error', errorText: TOOL_EXPIRED_TEXT, endReason: 'expired' });
    expect(tools(state)[0]?.approval?.approved).toBeUndefined();
  });
});

describe('chatReducer: run-error', () => {
  it('keeps code and message id, and ends every open call of the turn', () => {
    const state = run([
      { type: 'user-message', id: 'u1', text: 'go' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'search' },
      { type: 'tool-input-delta', toolCallId: 'c1', delta: '{"q":' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c2', toolName: 'read' },
      { type: 'tool-input', toolCallId: 'c2', input: {} },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c3', toolName: 'done' },
      { type: 'tool-output', toolCallId: 'c3', output: 1 },
      { type: 'run-error', message: 'Token expired', code: 'unauthorized', messageId: 'a1' },
    ]);
    expect(state).toMatchObject({ status: 'error', error: { message: 'Token expired', code: 'unauthorized', messageId: 'a1' } });
    expect(tools(state).map((part) => part.state)).toEqual(['output-error', 'output-error', 'output-available']);
    expect(tools(state).map((part) => part.endReason)).toEqual(['run-failed', 'run-failed', undefined]);
  });

  it('leaves calls of earlier turns alone', () => {
    const state = run([
      { type: 'user-message', id: 'u1', text: 'go' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'search' },
      { type: 'tool-input', toolCallId: 'c1', input: {} },
      { type: 'run-finish' },
      { type: 'user-message', id: 'u2', text: 'show 8' },
      { type: 'run-error', message: 'offline' },
    ]);
    expect(tools(state)[0]?.state).toBe('input-available');
  });
});

describe('chatReducer: run-abort', () => {
  it('marks the reply stopped, closes its text and calls, and goes back to ready', () => {
    const state = run([
      { type: 'user-message', id: 'u1', text: 'go' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'Half an ans' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'search' },
      { type: 'run-abort', reason: 'user' },
    ]);
    expect(state.status).toBe('ready');
    expect(state.error).toBeUndefined();
    expect(state.messages[1]).toMatchObject({ id: 'a1', stopped: true, parts: [{ type: 'text', done: true }, { state: 'output-error', errorText: TOOL_STOPPED_TEXT }] });
    expect(state.messages[0]?.stopped).toBeUndefined();
  });

  it('keeps a record when stopped before any reply: an empty reply marked stopped', () => {
    const sent = run([{ type: 'user-message', id: 'u1', text: 'go' }]);
    const state = chatReducer(sent, { type: 'run-abort' });
    expect(state.status).toBe('ready');
    expect(state.messages).toEqual([sent.messages[0], { id: 'u1:stopped', role: 'assistant', parts: [], stopped: true }]);
  });
});
