import { describe, it, expect } from 'vite-plus/test';
import { EventSchemas } from '@ag-ui/core/schemas';
import { initialChatState, messageText, type ChatState, type ToolPart } from '../model.js';
import { chatReducer } from '../reducer.js';
import { createAgUiDecoder } from './ag-ui.js';

// What one AG-UI run looks like on screen: one reply, and every approval the agent waits on visible and bounded.
function play(events: Record<string, unknown>[], from: ChatState = initialChatState): ChatState {
  const decode = createAgUiDecoder();
  for (const event of events) if (!EventSchemas.safeParse(event).success) throw new Error(`not a valid AG-UI event: ${JSON.stringify(event)}`);
  return events.flatMap((event) => decode(event)).reduce(chatReducer, from);
}

const tools = (state: ChatState) => state.messages.flatMap((message) => message.parts).filter((part): part is ToolPart => part.type === 'tool');
const run = { threadId: 't1', runId: 'r1' };

describe('AG-UI decoder: one reply per run', () => {
  it('keeps reasoning, tool calls and later text of one run in one message', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'REASONING_MESSAGE_START', messageId: 'rs1', role: 'reasoning' },
      { type: 'REASONING_MESSAGE_CONTENT', messageId: 'rs1', delta: 'look it up' },
      { type: 'REASONING_MESSAGE_END', messageId: 'rs1' },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'search' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_START', toolCallId: 'c2', toolCallName: 'read' },
      { type: 'TOOL_CALL_END', toolCallId: 'c2' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Found it' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]!.parts.map((part) => part.type)).toEqual(['reasoning', 'tool', 'tool', 'text']);
    expect(messageText(state.messages[0]!)).toBe('Found it');
  });

  it('starts a new reply on the next run', () => {
    const first = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm1', role: 'assistant', delta: 'One' },
      { type: 'RUN_FINISHED', ...run },
    ]);
    const second = play([{ type: 'RUN_STARTED', threadId: 't1', runId: 'r2' }, { type: 'TEXT_MESSAGE_CHUNK', messageId: 'm2', role: 'assistant', delta: 'Two' }, { type: 'RUN_FINISHED', threadId: 't1', runId: 'r2' }], first);
    expect(second.messages.map(messageText)).toEqual(['One', 'Two']);
  });
});

describe('AG-UI decoder: approvals the agent waits on', () => {
  it('shows an approval for a tool call this UI never saw, so the user is not left waiting on nothing', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i9', reason: 'tool_call', toolCallId: 'c9', message: 'Send the invoice?' }] } },
    ]);
    expect(tools(state)).toEqual([expect.objectContaining({ toolCallId: 'c9', state: 'approval-requested', approval: { id: 'i9', requestReason: 'Send the invoice?' } })]);
    expect(state.status).toBe('ready');
  });

  it('carries expiresAt, and an answer after it does not count', () => {
    const state = play([
      { type: 'RUN_STARTED', ...run },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'RUN_FINISHED', ...run, outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1', expiresAt: '2026-11-28T12:00:00Z' }] } },
    ]);
    expect(tools(state)[0]!.approval).toEqual({ id: 'i1', expiresAt: '2026-11-28T12:00:00Z' });
    const late = chatReducer(state, { type: 'tool-approval-response', approvalId: 'i1', approved: true, at: Date.parse('2026-11-28T12:00:01Z') });
    expect(late).toBe(state);
    const onTime = chatReducer(state, { type: 'tool-approval-response', approvalId: 'i1', approved: true, at: Date.parse('2026-11-28T11:59:00Z') });
    expect(tools(onTime)[0]!.state).toBe('approval-responded');
  });
});
