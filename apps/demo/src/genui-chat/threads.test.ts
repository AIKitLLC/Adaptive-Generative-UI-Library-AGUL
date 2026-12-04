import { describe, expect, it } from 'vite-plus/test';
import { activeThread, chatReducer, createChat, lastLine, NEW_TITLE, titleFrom } from './threads.js';
import { answer, seededChat } from './agent.js';

const reply = { lead: 'Done. All 3 are taken care of.', lines: [] };

describe('chat threads', () => {
  it('names a thread after its first message', () => {
    let state = createChat();
    state = chatReducer(state, { type: 'user', threadId: 't1', text: '  Move dinner   with Priya ' });
    expect(activeThread(state).title).toBe('Move dinner with Priya');
    expect(activeThread(state).typing).toBe(true);
    expect(titleFrom('x'.repeat(80))).toHaveLength(40);
  });

  it('counts unread replies only in the threads you are not looking at', () => {
    let state = createChat();
    state = chatReducer(state, { type: 'user', threadId: 't1', text: 'hi' });
    state = chatReducer(state, { type: 'new' });
    const other = state.activeId;
    expect(other).not.toBe('t1');
    state = chatReducer(state, { type: 'agent', threadId: 't1', message: answer('hi') });
    expect(state.threads.find((thread) => thread.id === 't1')?.unread).toBe(1);
    expect(state.threads[0]?.id).toBe('t1'); // the thread that changed moves up
    state = chatReducer(state, { type: 'open', threadId: 't1' });
    expect(activeThread(state).unread).toBe(0);
  });

  it('keeps each thread’s draft and reuses an empty thread', () => {
    let state = createChat();
    state = chatReducer(state, { type: 'draft', threadId: 't1', text: 'half typed' });
    state = chatReducer(state, { type: 'new' });
    expect(state.threads).toHaveLength(1); // t1 is still empty, so it is reused
    state = chatReducer(state, { type: 'user', threadId: 't1', text: 'hello' });
    state = chatReducer(state, { type: 'new' });
    expect(state.threads).toHaveLength(2);
    expect(activeThread(state).title).toBe(NEW_TITLE);
  });

  it('puts a confirmed form’s result back into the same thread', () => {
    let state = createChat();
    state = chatReducer(state, { type: 'user', threadId: 't1', text: 'I am sick' });
    state = chatReducer(state, { type: 'agent', threadId: 't1', message: answer('I am sick') });
    const form = activeThread(state).messages[1]!;
    expect(form).toMatchObject({ kind: 'ui', scenarioId: 'sick-day', done: false });
    state = chatReducer(state, { type: 'confirmed', threadId: 't1', messageId: form.id, reply });
    const messages = activeThread(state).messages;
    expect(messages[1]).toMatchObject({ kind: 'ui', done: true });
    expect(messages[2]).toMatchObject({ role: 'agent', kind: 'text', text: reply.lead });
    expect(lastLine(activeThread(state))).toBe(reply.lead);
  });
});

describe('mock agent', () => {
  it('answers known tasks with a form and anything else with text', () => {
    expect(answer('Book me time off next week')).toMatchObject({ kind: 'ui', scenarioId: 'time-off' });
    expect(answer('dinner with priya on friday')).toMatchObject({ kind: 'ui', scenarioId: 'dinner' });
    expect(answer('what is the weather')).toMatchObject({ kind: 'text' });
  });

  it('starts with three threads, each holding a form', () => {
    const state = seededChat();
    expect(state.threads).toHaveLength(3);
    expect(state.threads.every((thread) => thread.messages.some((message) => message.kind === 'ui'))).toBe(true);
    expect(state.threads.every((thread) => thread.unread === 0)).toBe(true);
    expect(activeThread(state).title).toMatch(/sick/i);
  });
});
