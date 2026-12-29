import { describe, expect, it } from 'vite-plus/test';
import type { ChatAction } from './actions.js';
import { initialChatState, messageText } from './model.js';
import { chatReducer, compactChatHistory, reduceChatBatch } from './reducer.js';

describe('chatReducer O(1) index, batching, and compaction', () => {
  it('stays pure when branching off an older state snapshot', () => {
    const s0 = chatReducer(initialChatState, { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: 'hello' });
    const s1 = chatReducer(s0, { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: ' world' });
    // Branch from s0 after s1 stole the linear index
    const s2 = chatReducer(s0, { type: 'text-delta', messageId: 'm1', partId: 'p1', delta: ' agul' });

    expect(messageText(s0.messages[0]!)).toBe('hello');
    expect(messageText(s1.messages[0]!)).toBe('hello world');
    expect(messageText(s2.messages[0]!)).toBe('hello agul');
  });

  it('reduceChatBatch produces identical state to sequential chatReducer', () => {
    const actions: ChatAction[] = [
      { type: 'user-message', id: 'u1', text: 'go' },
      { type: 'run-start', runId: 'r1' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'A' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'B' },
      { type: 'text-delta', messageId: 'a1', partId: 't1', delta: 'C' },
      { type: 'tool-start', messageId: 'a1', toolCallId: 'c1', toolName: 'read_file' },
      { type: 'tool-input-delta', toolCallId: 'c1', delta: '{"p":' },
      { type: 'tool-input-delta', toolCallId: 'c1', delta: '"a.ts"}' },
      { type: 'tool-input', toolCallId: 'c1' },
      { type: 'tool-output', toolCallId: 'c1', output: { ok: true } },
      { type: 'text-end', messageId: 'a1', partId: 't1' },
      { type: 'run-finish' },
    ];
    const seq = actions.reduce(chatReducer, initialChatState);
    const batched = reduceChatBatch(initialChatState, actions);
    expect(batched).toEqual(seq);
  });

  it('handles 5,000 tool calls with out-of-order updates via normalized O(1) lookup', () => {
    let state = chatReducer(initialChatState, { type: 'run-start', runId: 'storm' });
    const count = 5_000;
    const t0 = performance.now();
    for (let i = 0; i < count; i += 1) {
      state = chatReducer(state, { type: 'tool-start', messageId: 'm1', toolCallId: `c-${i}`, toolName: 'op' });
    }
    for (let i = count - 1; i >= 0; i -= 1) {
      state = chatReducer(state, { type: 'tool-output', toolCallId: `c-${i}`, output: i });
    }
    const elapsed = performance.now() - t0;
    expect(state.messages[0]!.parts).toHaveLength(count);
    expect(elapsed).toBeLessThan(1500);
  });

  it('compactChatHistory bounds retained messages while keeping the latest turn intact', () => {
    let state = initialChatState;
    for (let t = 0; t < 60; t += 1) {
      state = chatReducer(state, { type: 'user-message', id: `u-${t}`, text: `turn ${t}` });
      state = chatReducer(state, { type: 'text-delta', messageId: `a-${t}`, partId: `p-${t}`, delta: 'x'.repeat(1000) });
      state = chatReducer(state, { type: 'run-finish' });
    }
    const compacted = compactChatHistory(state, { maxMessages: 10, maxTotalChars: 5000 });
    expect(compacted.messages.length).toBeLessThanOrEqual(10);
    expect(compacted.messages.at(-1)?.id).toBe('a-59');
  });
});
