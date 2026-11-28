// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeAll } from 'vite-plus/test';
import { act } from 'react';
import type { OperationPage } from '@aikitstudio/agul-core';
import type { AgulRuntime } from '../runtime.js';
import { chatPage, fakeMatchMedia, mountChat, openStream, server, sse } from './chat-view.test-helpers.js';

// ChatView in a live render: what a user sees and what the endpoint gets, for plain, failing and AG-UI endpoints.
beforeAll(fakeMatchMedia);

let view: ReturnType<typeof mountChat> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

function mount(page: OperationPage, fetch: AgulRuntime['fetch']) {
  view = mountChat(page, fetch);
}
const byTestId = (id: string) => view!.byTestId(id);
const allByTestId = (id: string) => view!.allByTestId(id);
const button = (label: string) => view!.button(label);
const settle = () => view!.settle();
const type = (text: string) => view!.type(text);
const press = (element: HTMLElement | null | undefined) => view!.press(element);
const say = (text: string) => view!.say(text);

describe('ChatView', () => {
  it('streams a reply, then sends the earlier turns as history with the session the server gave', async () => {
    const api = server([sse([{ delta: 'You asked: ' }, { delta: '"Will I find love?"', session_id: 's-9' }]), sse([{ delta: 'Career: good' }])]);
    mount(chatPage(), api.fetch);
    await say('Will I find love?');

    expect(allByTestId('agul-chat-message-assistant').at(-1)!.textContent).toContain('You asked: "Will I find love?"');
    expect(api.sent[0]).toMatchObject({ url: 'https://api.test/chat', method: 'POST', accept: 'text/event-stream', body: { message: 'Will I find love?', history: [] } });

    await say('And my career?');
    expect(allByTestId('agul-chat-message-user')).toHaveLength(2);
    expect(allByTestId('agul-chat-message-assistant').at(-1)!.textContent).toContain('Career: good');
    expect(api.sent[1]!.body).toEqual({
      message: 'And my career?',
      history: [
        { role: 'user', content: 'Will I find love?' },
        { role: 'assistant', content: 'You asked: "Will I find love?"' },
      ],
      session_id: 's-9',
    });
  });

  it("shows a failed request as AGUL's message where the reply would be", async () => {
    mount(chatPage(), server([new Response(JSON.stringify({ message: 'Quota used up' }), { status: 429 })]).fetch);
    await say('Hi');
    const reply = allByTestId('agul-chat-message-assistant').at(-1)!;
    expect(reply.textContent).toContain('Quota used up');
    expect(byTestId('agul-chat-error')).toBeTruthy();
    expect(byTestId('agul-chat-send')).toBeTruthy();
  });

  it('stops a reply: the partial answer stays, marked as stopped, and Send comes back', async () => {
    mount(chatPage(), server([openStream([{ delta: 'The cards say' }])]).fetch);
    await say('Tell me everything');
    expect(byTestId('agul-chat-stop')).toBeTruthy();

    await type('one more');
    await act(async () => {
      (byTestId('agul-chat-input') as HTMLTextAreaElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(view!.host.textContent).toContain('Still replying');

    await press(byTestId('agul-chat-stop'));
    expect(allByTestId('agul-chat-message-assistant').at(-1)!.textContent).toContain('The cards say');
    expect(byTestId('agul-chat-stopped')).toBeTruthy();
    expect(byTestId('agul-chat-send')).toBeTruthy();
  });

  it('starts over on New conversation, without the old session', async () => {
    const api = server([sse([{ delta: 'Hello', session_id: 's-1' }]), sse([{ delta: 'Fresh' }])]);
    mount(chatPage(), api.fetch);
    await say('Hi');
    await press(button('New conversation'));
    expect(allByTestId('agul-chat-message-user')).toHaveLength(0);

    await say('Again');
    expect(api.sent[1]!.body).toEqual({ message: 'Again', history: [] });
  });

  it('asks for the required settings before sending', async () => {
    const api = server([]);
    const page = chatPage({
      body: { type: 'object', properties: { message: { type: 'string' }, persona: { type: 'string', title: 'Persona' } }, required: ['message', 'persona'] },
    });
    mount(page, api.fetch);
    expect(byTestId('agul-chat-settings')).toBeTruthy();
    await say('Hi');
    await settle();
    expect(view!.host.textContent).toContain('Fill in the required settings first');
    expect(api.sent).toHaveLength(0);
  });

  it('AG-UI: shows the tool call and the reason, and sends the approval as a resume run', async () => {
    const run = (id: string) => ({ threadId: 'th', runId: id });
    const api = server([
      sse([
        { type: 'RUN_STARTED', ...run('r1') },
        { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"id":7}' },
        { type: 'TOOL_CALL_END', toolCallId: 'c1' },
        { type: 'RUN_FINISHED', ...run('r1'), outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1', message: 'Delete record 7?' }] } },
      ]),
      sse([
        { type: 'RUN_STARTED', ...run('r2') },
        { type: 'TOOL_CALL_RESULT', messageId: 'm2', toolCallId: 'c1', content: 'deleted' },
        { type: 'RUN_FINISHED', ...run('r2') },
      ]),
    ]);
    mount(chatPage({ stream: 'ag-ui' }), api.fetch);
    await say('Delete record 7');

    const tool = byTestId('agul-chat-tool')!;
    expect(tool.dataset.state).toBe('approval-requested');
    expect(tool.textContent).toContain('Delete record');
    expect(tool.querySelector('[data-tool-name]')!.getAttribute('data-tool-name')).toBe('delete_record');
    expect(byTestId('agul-chat-tool-input')!.textContent).toContain('"id": 7');
    expect(byTestId('agul-chat-approval')!.textContent).toContain('Delete record 7?');
    expect(api.sent[0]!.body).toMatchObject({ messages: [{ role: 'user', content: 'Delete record 7' }], forwardedProps: {} });

    await press(byTestId('agul-chat-approve'));
    expect(api.sent).toHaveLength(2);
    expect(api.sent[1]!.body).toMatchObject({ resume: [{ interruptId: 'i1', status: 'resolved', payload: { approved: true } }] });
    expect(byTestId('agul-chat-tool')!.dataset.state).toBe('output-available');
    expect(byTestId('agul-chat-tool-output')!.textContent).toContain('deleted');
    expect(byTestId('agul-chat-approval-answer')!.textContent).toBe('You approved this');
    expect(byTestId('agul-chat-approve')).toBeNull();
  });
});
