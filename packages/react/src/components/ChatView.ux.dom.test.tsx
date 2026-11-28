// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeAll } from 'vite-plus/test';
import { act, type ReactNode } from 'react';
import { ConfigProvider, theme } from 'antd';
import { chatPage, fakeMatchMedia, liveStream, mountChat, openStream, server, sse } from './chat-view.test-helpers.js';

// The fixes from the UX review of ChatView: expired approvals, theme colours, focus, retry, announcements, scroll.
beforeAll(fakeMatchMedia);

let view: ReturnType<typeof mountChat>;
afterEach(() => view?.unmount());

const run = (id: string) => ({ threadId: 'th', runId: id });
const askToDelete = () =>
  sse([
  { type: 'RUN_STARTED', ...run('r1') },
  { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_record' },
  { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"id":7}' },
  { type: 'TOOL_CALL_END', toolCallId: 'c1' },
  { type: 'RUN_FINISHED', ...run('r1'), outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'c1', message: 'Delete record 7?' }] } },
]);
const agUiText = (id: string, text: string) =>
  sse([
    { type: 'RUN_STARTED', ...run(id) },
    { type: 'TEXT_MESSAGE_START', messageId: `m-${id}`, role: 'assistant' },
    { type: 'TEXT_MESSAGE_CONTENT', messageId: `m-${id}`, delta: text },
    { type: 'TEXT_MESSAGE_END', messageId: `m-${id}` },
    { type: 'RUN_FINISHED', ...run(id) },
  ]);

/** Gives the list a layout that happy-dom lacks, with a scrollTop the test can read and set. */
function layout(box: HTMLElement, scrollHeight: number, clientHeight: number) {
  let top = 0;
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => scrollHeight });
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => clientHeight });
  Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => {
      top = value;
    },
  });
}

/** How the browser writes a colour back, so token values compare whatever their spelling. */
function cssColor(value: string) {
  const probe = document.createElement('div');
  probe.style.background = value;
  return probe.style.background;
}

describe('ChatView after the UX review', () => {
  it('closes an old approval when the user moves on, so pressing it can no longer run the tool', async () => {
    const api = server([askToDelete(), agUiText('r2', 'OK, nothing deleted')]);
    view = mountChat(chatPage({ stream: 'ag-ui' }), api.fetch);
    await view.say('Delete record 7');
    expect(view.byTestId('agul-chat-approve')).toBeTruthy();

    await view.say('Never mind');
    expect(view.byTestId('agul-chat-approve')).toBeNull();
    expect(view.byTestId('agul-chat-approval-expired')!.textContent).toContain('nothing was done');
    expect(view.byTestId('agul-chat-tool')!.textContent).toContain('Not run');
    expect(api.sent[1]!.body).not.toHaveProperty('resume');
  });

  it('gives Approve and Deny the same weight', async () => {
    view = mountChat(chatPage({ stream: 'ag-ui' }), server([askToDelete()]).fetch);
    await view.say('Delete record 7');
    for (const id of ['agul-chat-approve', 'agul-chat-deny']) expect(view.byTestId(id)!.className).not.toContain('ant-btn-primary');
  });

  it('folds the raw arguments and shows a readable summary', async () => {
    view = mountChat(chatPage({ stream: 'ag-ui' }), server([askToDelete()]).fetch);
    await view.say('Delete record 7');
    const tool = view.byTestId('agul-chat-tool')!;
    expect(view.byTestId('agul-chat-tool-summary')!.textContent).toBe('id: 7');
    expect(tool.querySelector('.ant-collapse-item-active')).toBeNull();
  });

  it('takes bubble colours from the theme, so dark mode stays readable', async () => {
    const dark = (node: ReactNode) => <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>{node}</ConfigProvider>;
    view = mountChat(chatPage(), server([sse([{ delta: 'Hi' }])]).fetch, dark);
    await view.say('Hello');
    const bubble = view.allByTestId('agul-chat-message-assistant').at(-1)!.lastElementChild as HTMLElement;
    const token = theme.getDesignToken({ algorithm: theme.darkAlgorithm });
    expect(bubble.style.background).toBe(cssColor(token.colorFillTertiary));
    expect(bubble.style.background).not.toBe(cssColor('#f5f5f5'));
  });

  it('keeps keyboard focus on the send button while it turns into Stop and back', async () => {
    view = mountChat(chatPage(), server([openStream([{ delta: 'Long' }])]).fetch);
    await view.type('Tell me');
    const action = view.byTestId('agul-chat-send')!;
    action.focus();
    await view.press(action);
    expect(view.byTestId('agul-chat-stop')).toBe(action);
    await view.press(action);
    expect(view.byTestId('agul-chat-send')).toBe(action);
    expect(document.activeElement).toBe(action);
  });

  it('stops a reply on Esc in the message box', async () => {
    view = mountChat(chatPage(), server([openStream([{ delta: 'The cards say' }])]).fetch);
    await view.say('Tell me everything');
    await act(async () => {
      view.byTestId('agul-chat-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await view.settle();
    expect(view.byTestId('agul-chat-stopped')).toBeTruthy();
  });

  it('offers Retry on a failed send, which sends it again', async () => {
    const api = server([new Response('down', { status: 503 }), sse([{ delta: 'Back again' }])]);
    view = mountChat(chatPage(), api.fetch);
    await view.say('Hi');
    await view.press(view.byTestId('agul-chat-retry'));
    expect(api.sent).toHaveLength(2);
    expect(api.sent[1]!.body).toMatchObject({ message: 'Hi' });
    expect(view.byTestId('agul-chat-error')).toBeNull();
    expect(view.allByTestId('agul-chat-message-assistant').at(-1)!.textContent).toContain('Back again');
  });

  it('announces the reply once it is done, not token by token', async () => {
    const stream = liveStream();
    view = mountChat(chatPage(), server([stream.reply]).fetch);
    await view.say('Hi');
    await act(async () => stream.push({ delta: 'Hel' }));
    await view.settle();
    const log = view.byTestId('agul-chat-messages')!;
    expect(log.getAttribute('role')).toBe('log');
    expect(log.getAttribute('aria-live')).toBe('off');
    expect(view.allByTestId('agul-chat-message-assistant').at(-1)!.getAttribute('aria-busy')).toBe('true');
    expect(view.byTestId('agul-chat-announce')!.textContent).toBe('');

    await act(async () => {
      stream.push({ delta: 'lo' });
      stream.end();
    });
    await view.settle();
    expect(view.byTestId('agul-chat-announce')!.textContent).toBe('Hello');
    expect(view.byTestId('agul-chat-announce')!.getAttribute('aria-live')).toBe('polite');
  });

  it('follows new text at the bottom, and leaves a reader who scrolled up alone', async () => {
    const stream = liveStream();
    view = mountChat(chatPage(), server([stream.reply]).fetch);
    const box = view.byTestId('agul-chat-messages')!;
    layout(box, 1000, 200);
    await view.say('Hi');
    await act(async () => stream.push({ delta: 'One' }));
    await view.settle();
    expect(box.scrollTop).toBe(1000);

    box.scrollTop = 100;
    await act(async () => box.dispatchEvent(new Event('scroll')));
    await act(async () => stream.push({ delta: ' two' }));
    await view.settle();
    expect(box.scrollTop).toBe(100);
    await view.press(view.byTestId('agul-chat-new-messages'));
    expect(box.scrollTop).toBe(1000);
    expect(view.byTestId('agul-chat-new-messages')).toBeNull();
    await act(async () => stream.end());
  });

  it('says so when a reply ends with nothing to show', async () => {
    view = mountChat(chatPage({ stream: 'ag-ui' }), server([sse([{ type: 'RUN_STARTED', ...run('r1') }, { type: 'RUN_FINISHED', ...run('r1') }])]).fetch);
    await view.say('Hi');
    expect(view.byTestId('agul-chat-empty-reply')).toBeTruthy();
  });

  it('shows the summary and the hint from the description before the first message', () => {
    view = mountChat(chatPage({ summary: 'AG-UI agent', description: 'Try "Delete record 7".' }), server([]).fetch);
    expect(view.byTestId('agul-chat-empty')!.textContent).toContain('AG-UI agentTry "Delete record 7".');
    expect(view.byTestId('agul-chat-keys')!.textContent).toContain('Esc to stop');
    expect(view.byTestId('agul-chat-input')!.getAttribute('placeholder')).toBe('Type a message');
  });

  it('shows the result text of a denied call', async () => {
    const denied = sse([
      { type: 'RUN_STARTED', ...run('r2') },
      { type: 'TOOL_CALL_RESULT', messageId: 'res', toolCallId: 'c1', content: 'Record 7 kept' },
      { type: 'RUN_FINISHED', ...run('r2') },
    ]);
    view = mountChat(chatPage({ stream: 'ag-ui' }), server([askToDelete(), denied]).fetch);
    await view.say('Delete record 7');
    await view.press(view.byTestId('agul-chat-deny'));
    expect(view.byTestId('agul-chat-tool')!.dataset.state).toBe('output-denied');
    expect(view.byTestId('agul-chat-tool-output')!.textContent).toBe('Record 7 kept');
    expect(view.byTestId('agul-chat-tool')!.textContent).toContain('Denied');
  });

  it('warns when the agent asks to approve a call it never showed', async () => {
    const blind = sse([
      { type: 'RUN_STARTED', ...run('r1') },
      { type: 'RUN_FINISHED', ...run('r1'), outcome: { type: 'interrupt', interrupts: [{ id: 'i9', reason: 'tool_call', toolCallId: 'ghost' }] } },
    ]);
    view = mountChat(chatPage({ stream: 'ag-ui' }), server([blind]).fetch);
    await view.say('Go');
    const warning = view.byTestId('agul-chat-approval-unknown')!;
    expect(warning.textContent).toContain('did not say which tool');
    expect(warning.style.color).toBe(cssColor(theme.getDesignToken().colorText));
    expect(warning.querySelector('.anticon-warning')).toBeTruthy();
    expect(view.byTestId('agul-chat-tool')!.textContent).toContain('Tool call');
  });

  it('writes the error in the body colour, which stays readable on the error fill', async () => {
    view = mountChat(chatPage(), server([new Response(JSON.stringify({ message: 'Quota used up' }), { status: 429 })]).fetch);
    await view.say('Hi');
    const error = view.byTestId('agul-chat-error')!;
    expect(error.style.color).toBe(cssColor(theme.getDesignToken().colorText));
    expect(error.querySelector('.anticon-exclamation-circle')).toBeTruthy();
  });

  it("jumps to the newest message on the user's own send, even when scrolled up", async () => {
    const first = liveStream();
    view = mountChat(chatPage(), server([first.reply, sse([{ delta: 'Second' }])]).fetch);
    const box = view.byTestId('agul-chat-messages')!;
    layout(box, 1000, 200);
    await view.say('One');
    await act(async () => {
      first.push({ delta: 'Reply' });
      first.end();
    });
    await view.settle();
    box.scrollTop = 0;
    await act(async () => box.dispatchEvent(new Event('scroll')));
    await view.say('Two');
    expect(box.scrollTop).toBe(1000);
    expect(view.byTestId('agul-chat-new-messages')).toBeNull();
  });
});
