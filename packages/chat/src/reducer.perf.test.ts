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

  it('reduceChatBatch matches sequential chatReducer across interleaved parallel tools without mutating input state', () => {
    const actions: ChatAction[] = [
      { type: 'user-message', id: 'u1', text: 'run' },
      { type: 'run-start', runId: 'r1' },
    ];
    for (let i = 0; i < 30; i += 1) {
      actions.push({ type: 'tool-start', messageId: 'a1', toolCallId: `t-${i}`, toolName: 'op' });
    }
    for (let i = 0; i < 30; i += 1) {
      actions.push({ type: 'tool-input-delta', toolCallId: `t-${i}`, delta: `{"n":` });
      actions.push({ type: 'tool-input-delta', toolCallId: `t-${i}`, delta: `${i}}` });
    }
    for (let i = 29; i >= 0; i -= 1) {
      actions.push({ type: 'tool-input', toolCallId: `t-${i}` });
      actions.push({ type: 'tool-output', toolCallId: `t-${i}`, output: { ok: i } });
    }
    actions.push({ type: 'text-delta', messageId: 'a1', partId: 'p1', delta: 'done' });
    actions.push({ type: 'text-end', messageId: 'a1', partId: 'p1' });
    actions.push({ type: 'run-finish' });

    const base = chatReducer(initialChatState, { type: 'user-message', id: 'u0', text: 'prev' });
    const baseSnapshot = structuredClone(base);
    const seq = actions.reduce(chatReducer, base);
    const batched = reduceChatBatch(base, actions);
    expect(batched).toEqual(seq);
    expect(base).toEqual(baseSnapshot);
  });

  it('promotes large tool messages (>=128 parts) to structural-sharing chunked arrays with full Array compatibility', () => {
    let state = chatReducer(initialChatState, { type: 'run-start', runId: 'big' });
    for (let i = 0; i < 200; i += 1) {
      state = chatReducer(state, { type: 'tool-start', messageId: 'm1', toolCallId: `c-${i}`, toolName: 'op' });
    }
    const before = state;
    const beforeParts = before.messages[0]!.parts;
    expect(Array.isArray(beforeParts)).toBe(true);
    expect(beforeParts).toHaveLength(200);

    const after = chatReducer(before, { type: 'tool-output', toolCallId: 'c-150', output: { ok: 150 } });
    const afterParts = after.messages[0]!.parts;
    expect(Array.isArray(afterParts)).toBe(true);
    expect(afterParts).not.toBe(beforeParts);
    // Immutability + structural sharing of untouched parts
    expect(beforeParts[150]).toMatchObject({ state: 'input-streaming' });
    expect(afterParts[150]).toMatchObject({ state: 'output-available', output: { ok: 150 } });
    expect(afterParts[0]).toBe(beforeParts[0]);
    expect(afterParts.at(-1)).toBe(beforeParts[199]);
    // Full JS array protocol compatibility
    expect([...afterParts]).toHaveLength(200);
    expect(afterParts.slice(149, 152)).toHaveLength(3);
    expect(afterParts.filter((p) => p.type === 'tool' && p.state === 'output-available')).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(afterParts))).toHaveLength(200);
  });

  it('reduceChatBatch batches interleaved parallel tool updates over chunked (>=128) parts without mutating prior snapshot', () => {
    let base = chatReducer(initialChatState, { type: 'run-start', runId: 'batch-big' });
    for (let i = 0; i < 160; i += 1) {
      base = chatReducer(base, { type: 'tool-start', messageId: 'm1', toolCallId: `t-${i}`, toolName: 'patch' });
    }
    const priorParts = base.messages[0]!.parts;
    const actions: ChatAction[] = [];
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 160; i += 7) {
        actions.push({ type: 'tool-input-delta', toolCallId: `t-${i}`, delta: round === 0 ? `{"k":` : round === 1 ? `${i}` : `}` });
      }
    }
    for (let i = 0; i < 160; i += 7) {
      actions.push({ type: 'tool-input', toolCallId: `t-${i}` });
      actions.push({ type: 'tool-output', toolCallId: `t-${i}`, output: { idx: i } });
    }
    const seq = actions.reduce(chatReducer, base);
    const batched = reduceChatBatch(base, actions);
    expect(batched).toEqual(seq);
    expect(priorParts[0]).toMatchObject({ state: 'input-streaming', inputText: '' });
    expect(batched.messages[0]!.parts[0]).toMatchObject({ state: 'output-available', input: { k: 0 }, output: { idx: 0 } });
    // Untouched chunk slot keeps exact object reference
    expect(batched.messages[0]!.parts[1]).toBe(priorParts[1]);
  });
});
