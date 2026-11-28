import { describe, it, expect } from 'vite-plus/test';
import type { ChatAction } from './actions.js';
import { initialChatState, type ChatState, type TextPart, type ToolPart } from './model.js';
import { chatReducer } from './reducer.js';

const run = (actions: ChatAction[], from: ChatState = initialChatState) => actions.reduce(chatReducer, from);
const parts = (state: ChatState) => state.messages.flatMap((message) => message.parts);

describe('chatReducer edge cases', () => {
  it('closes text and reasoning still open when the run ends or fails', () => {
    for (const end of [{ type: 'run-finish' }, { type: 'run-error', message: 'x' }] as ChatAction[]) {
      const state = run([
        { type: 'run-start' },
        { type: 'reasoning-delta', messageId: 'a1', partId: 'r1', delta: 'hmm' },
        { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'cut' },
        end,
      ]);
      expect(parts(state).map((part) => (part as TextPart).done)).toEqual([true, true]);
    }
  });

  it('keeps the same state object when a run ends with nothing open', () => {
    const done = run([{ type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'x' }, { type: 'text-end', messageId: 'a1', partId: 't1' }]);
    expect(chatReducer(done, { type: 'run-finish' }).messages).toBe(done.messages);
  });

  it('replaces a data part that has the same name and id, and appends one without an id', () => {
    const state = run([
      { type: 'data', messageId: 'a1', name: 'weather', id: 'w1', data: { status: 'loading' } },
      { type: 'data', messageId: 'a1', name: 'weather', id: 'w1', data: { status: 'done' } },
      { type: 'data', messageId: 'a1', name: 'weather', id: 'w2', data: 1 },
      { type: 'data', messageId: 'a1', name: 'log', data: 'a' },
      { type: 'data', messageId: 'a1', name: 'log', data: 'b' },
    ]);
    expect(parts(state)).toEqual([
      { type: 'data', name: 'weather', id: 'w1', data: { status: 'done' } },
      { type: 'data', name: 'weather', id: 'w2', data: 1 },
      { type: 'data', name: 'log', data: 'a' },
      { type: 'data', name: 'log', data: 'b' },
    ]);
  });

  it('keeps invalid arguments on a failed call', () => {
    const state = run([
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'search' },
      { type: 'tool-error', toolCallId: 'c1', errorText: 'bad input', input: { q: 1 } },
    ]);
    expect(parts(state)[0]).toMatchObject({ state: 'output-error', errorText: 'bad input', input: { q: 1 } });
  });

  it('answers only the approval with that id when two calls wait', () => {
    const state = run([
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'a' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c2', toolName: 'b' },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1' },
      { type: 'tool-approval-request', toolCallId: 'c2', approvalId: 'p2' },
      { type: 'tool-approval-response', approvalId: 'p2', approved: false },
    ]);
    expect(parts(state).map((part) => (part as ToolPart).state)).toEqual(['approval-requested', 'approval-responded']);
  });

  it('ignores a second answer to the same approval', () => {
    const state = run([
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'a' },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1' },
      { type: 'tool-approval-response', approvalId: 'p1', approved: false },
      { type: 'tool-approval-response', approvalId: 'p1', approved: true },
    ]);
    expect((parts(state)[0] as ToolPart).approval).toEqual({ id: 'p1', approved: false, reason: undefined });
  });

  it('lets the server finish a call while its approval is still open', () => {
    const state = run([
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'a' },
      { type: 'tool-approval-request', toolCallId: 'c1', approvalId: 'p1' },
      { type: 'tool-error', toolCallId: 'c1', errorText: 'expired' },
      { type: 'tool-approval-response', approvalId: 'p1', approved: true },
    ]);
    expect(parts(state)[0]).toMatchObject({ state: 'output-error', approval: { id: 'p1' } });
    expect((parts(state)[0] as ToolPart).approval?.approved).toBeUndefined();
  });

  it('keeps the role of an existing message on a later message-start', () => {
    const state = run([
      { type: 'user-message', id: 'm1', text: 'hi' },
      { type: 'message-start', messageId: 'm1', role: 'assistant' },
      { type: 'message-start', messageId: 'm2', role: 'system' },
    ]);
    expect(state.messages.map((message) => message.role)).toEqual(['user', 'system']);
  });
});
