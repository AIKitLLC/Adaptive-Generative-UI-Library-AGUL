import { describe, it, expect } from 'vite-plus/test';
import type { ChatAction } from './actions.js';
import { initialChatState, TOOL_EXPIRED_TEXT, type ChatState, type ToolPart } from './model.js';
import { chatReducer } from './reducer.js';

// An approval is the user saying "act in my name", so it must only count while it is still the open question.
const run = (actions: ChatAction[], from: ChatState = initialChatState) => actions.reduce(chatReducer, from);
const tools = (state: ChatState) => state.messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const ask = (turn: string, call: string, approval: string): ChatAction[] => [
  { type: 'user-message', id: `u-${turn}`, text: 'Delete record 7' },
  { type: 'tool-start', messageId: `a-${turn}`, toolCallId: call, toolName: 'delete_record' },
  { type: 'tool-input', toolCallId: call, input: { id: 7 } },
  { type: 'tool-approval-request', toolCallId: call, approvalId: approval },
  { type: 'run-finish' },
];

describe('chatReducer: a new message abandons open approvals', () => {
  it('expires the old card when the user moves on, so a later Approve changes nothing', () => {
    const moved = run([
      ...ask('1', 'c1', 'p1'),
      { type: 'user-message', id: 'u2', text: 'never mind' },
      { type: 'text-delta', messageId: 'a2', partId: 't', delta: 'OK, not deleting' },
      { type: 'run-finish' },
    ]);
    expect(tools(moved)[0]).toMatchObject({ state: 'output-error', errorText: TOOL_EXPIRED_TEXT, endReason: 'expired' });
    const late = chatReducer(moved, { type: 'tool-approval-response', approvalId: 'p1', approved: true });
    expect(late).toBe(moved);
  });

  it('keeps an answer the server already has, and expires one it never got', () => {
    const answered = run([...ask('1', 'c1', 'p1'), { type: 'tool-approval-response', approvalId: 'p1', approved: true }]);
    const sent = run([{ type: 'tool-approval-sent', approvalIds: ['p1'] }, { type: 'user-message', id: 'u2', text: 'thanks' }], answered);
    expect(tools(sent)[0]).toMatchObject({ state: 'approval-responded', approval: { approved: true, sent: true } });
    const unsent = chatReducer(answered, { type: 'user-message', id: 'u2', text: 'never mind' });
    expect(tools(unsent)[0]).toMatchObject({ state: 'output-error', endReason: 'expired' });
  });
});

describe('chatReducer: reused tool call ids', () => {
  it('shows a call that reuses an id from an earlier turn as a new call, with its own approval', () => {
    const state = run([
      ...ask('1', 'call-7', 'ask-call-7'),
      { type: 'tool-approval-response', approvalId: 'ask-call-7', approved: false },
      { type: 'tool-denied', toolCallId: 'call-7' },
      ...ask('2', 'call-7', 'ask-call-7'),
    ]);
    expect(tools(state).map((part) => part.state)).toEqual(['output-denied', 'approval-requested']);
    const approved = chatReducer(state, { type: 'tool-approval-response', approvalId: 'ask-call-7', approved: true });
    expect(tools(approved).map((part) => part.state)).toEqual(['output-denied', 'approval-responded']);
  });

  it('ignores the same id again within one reply', () => {
    const once = run(ask('1', 'c1', 'p1').slice(0, 2));
    expect(chatReducer(once, { type: 'tool-start', messageId: 'a-1', toolCallId: 'c1', toolName: 'other' })).toBe(once);
  });
});

describe('chatReducer: a denial stays a denial', () => {
  it('keeps output-denied when the server reports on a call the user denied (AG-UI sends a plain result)', () => {
    const state = run([...ask('1', 'c1', 'p1'), { type: 'tool-approval-response', approvalId: 'p1', approved: false }, { type: 'tool-output', toolCallId: 'c1', output: 'Record 7 kept' }]);
    expect(tools(state)[0]).toMatchObject({ state: 'output-denied', output: 'Record 7 kept' });
  });
});
