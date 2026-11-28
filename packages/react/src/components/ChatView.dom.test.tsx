// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeAll } from 'vite-plus/test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OperationPage } from '@aikitstudio/agul-core';
import { AgulRuntimeProvider, type AgulRuntime } from '../runtime.js';
import { agulHttp } from '../http/client.js';
import { ChatView } from './ChatView.js';

// ChatView in a live render: what a user sees and what the endpoint gets, for plain, failing and AG-UI endpoints.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // antd reads these; happy-dom has no layout
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
});

interface Sent {
  url: string;
  method?: string;
  accept: string | null;
  body: Record<string, unknown>;
}

type Reply = Response | ((signal: AbortSignal) => Response);

function server(replies: Reply[]) {
  const sent: Sent[] = [];
  const fetch: AgulRuntime['fetch'] = async (url, init = {}) => {
    sent.push({ url, method: init.method, accept: new Headers(init.headers).get('Accept'), body: JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown> });
    const reply = replies.shift();
    if (!reply) throw new TypeError('Failed to fetch');
    return typeof reply === 'function' ? reply(init.signal!) : reply;
  };
  return { fetch, sent };
}

const sse = (events: unknown[]) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

/** Sends `first`, then stays open until the request is stopped. */
const openStream = (first: unknown[]) => (signal: AbortSignal) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of first) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
        signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );

const chatPage = (over: Partial<OperationPage> = {}): OperationPage => ({
  operationId: 'chatWithReader',
  kind: 'chat',
  label: 'Chat with the reader',
  group: 'chat',
  path: '/_/chatWithReader',
  method: 'post',
  apiEndpoint: '/chat',
  parameters: [],
  stream: 'sse',
  decidedBy: 'spec',
  body: { type: 'object', properties: { message: { type: 'string' }, history: { type: 'array' }, session_id: { type: 'string' } }, required: ['message'] },
  chat: { messageField: 'message', historyField: 'history', sessionField: 'session_id' },
  ...over,
});

let root: Root | undefined;
let host: HTMLElement;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});

function mount(page: OperationPage, fetch: AgulRuntime['fetch']) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const runtime: AgulRuntime = { baseUrl: 'https://api.test', schemas: {}, http: agulHttp, routeBase: '', fetch };
  act(() =>
    root!.render(
      <AgulRuntimeProvider value={runtime}>
        <ChatView page={page} />
      </AgulRuntimeProvider>,
    ),
  );
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const allByTestId = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const button = (label: string) => [...host.querySelectorAll('button')].find((element) => element.textContent?.includes(label));

async function settle() {
  for (let index = 0; index < 5; index += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function type(text: string) {
  const input = byTestId('agul-chat-input') as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(element: HTMLElement | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => element!.click());
  await settle();
}

async function say(text: string) {
  await type(text);
  await press(byTestId('agul-chat-send'));
}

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
    expect(host.textContent).toContain('Still replying');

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
    expect(host.textContent).toContain('Fill in the required settings first');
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
    expect(tool.textContent).toContain('delete_record');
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
