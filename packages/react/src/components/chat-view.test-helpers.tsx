// Test helpers only (imported by ChatView *.dom.test.tsx): a scripted endpoint and a mounted ChatView.
import type { ReactNode } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect } from 'vite-plus/test';
import type { OperationPage } from '@aikitstudio/agul-core';
import { AgulRuntimeProvider, type AgulRuntime } from '../runtime.js';
import { agulHttp } from '../http/client.js';
import { ChatView, type ChatViewProps } from './ChatView.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** antd reads these; happy-dom has no layout. */
export function fakeMatchMedia() {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
}

export interface Sent {
  url: string;
  method?: string;
  accept: string | null;
  body: Record<string, unknown>;
}

export type Reply = Response | ((signal: AbortSignal) => Response);

export function server(replies: Reply[]) {
  const sent: Sent[] = [];
  const fetch: AgulRuntime['fetch'] = async (url, init = {}) => {
    sent.push({ url, method: init.method, accept: new Headers(init.headers).get('Accept'), body: JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown> });
    const reply = replies.shift();
    if (!reply) throw new TypeError('Failed to fetch');
    return typeof reply === 'function' ? reply(init.signal!) : reply;
  };
  return { fetch, sent };
}

const frame = (event: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);

export const sse = (events: unknown[]) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

/** Sends `first`, then stays open until the request is stopped. */
export const openStream = (first: unknown[]) => (signal: AbortSignal) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of first) controller.enqueue(frame(event));
        signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );

/** A stream the test feeds by hand: `push` an event, `end` the reply. */
export function liveStream() {
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined;
  const reply = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          feed = controller;
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );
  return { reply, push: (event: unknown) => feed!.enqueue(frame(event)), end: () => feed!.close() };
}

export const chatPage = (over: Partial<OperationPage> = {}): OperationPage => ({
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

/** One mounted ChatView, with the queries a test needs. Call `unmount` in afterEach. */
export function mountChat(
  page: OperationPage,
  fetch: AgulRuntime['fetch'],
  wrap: (node: ReactNode) => ReactNode = (node) => node,
  extraProps?: Omit<ChatViewProps, 'page'>,
) {
  const host = document.createElement('div');
  document.body.append(host);
  const root: Root = createRoot(host);
  const runtime: AgulRuntime = { baseUrl: 'https://api.test', schemas: {}, http: agulHttp, routeBase: '', fetch };
  act(() => root.render(wrap(<AgulRuntimeProvider value={runtime}><ChatView page={page} {...extraProps} /></AgulRuntimeProvider>)));

  const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const allByTestId = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  const button = (label: string) => [...host.querySelectorAll('button')].find((element) => element.textContent?.includes(label));
  const settle = async () => {
    for (let index = 0; index < 5; index += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  };
  const type = async (text: string) => {
    const input = byTestId('agul-chat-input') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const press = async (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy();
    await act(async () => element!.click());
    await settle();
  };
  const say = async (text: string) => {
    await type(text);
    await press(byTestId('agul-chat-send'));
  };
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return { host, byTestId, allByTestId, button, settle, type, press, say, unmount };
}
