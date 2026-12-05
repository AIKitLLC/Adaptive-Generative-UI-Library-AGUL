// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeAll, beforeEach } from 'vite-plus/test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AGULRenderer } from '@aikitstudio/agul-react';
import agentSpec from '../public/examples/agent-chat.json' with { type: 'json' };
import { handleAgentMock } from '../worker/agent-mock.js';

// The whole demo app (AGULRenderer, router, antd) on the sample agents, in a DOM without a browser: the same
// flow as e2e/agent-chat.spec.ts, so it is checked where Playwright cannot run.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const realFetch = globalThis.fetch;

beforeAll(() => {
  // antd reads matchMedia; happy-dom has no layout
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});

let root: Root | undefined;
let host: HTMLElement;
let requests: string[];

beforeEach(() => {
  requests = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    requests.push(url);
    return handleAgentMock(new Request(url, init));
  }) as typeof fetch;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  globalThis.fetch = realFetch;
});

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

async function waitFor(check: () => boolean, what: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (check()) return;
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function open(operationId: string) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <MemoryRouter initialEntries={[`/_/${operationId}`]}>
        <AGULRenderer spec={structuredClone(agentSpec)} baseUrl="https://demo.dev/mock/agent" cacheDecisions={false} />
      </MemoryRouter>,
    ),
  );
  await waitFor(() => byTestId('agul-chat-input') !== null, 'the chat view');
}

async function say(text: string) {
  const input = byTestId('agul-chat-input') as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => byTestId('agul-chat-send')!.click());
}

describe.each([
  ['chatAgUi', 'ag-ui', 7],
  ['chatAiSdk', 'ai-sdk', 8],
] as const)('demo app: %s', (operationId, path, record) => {
  it('streams an answer, with no Settings to fill in', async () => {
    await open(operationId);
    expect(byTestId('agul-chat-settings')).toBeNull();
    await say('Hello');
    await waitFor(() => byTestId('agul-chat-send') !== null && (host.textContent ?? '').includes('You said: "Hello"'), 'the answer');
    expect(requests).toEqual([`https://demo.dev/mock/agent/${path}`]);
  });

  it('asks before the delete and runs it after Approve', async () => {
    await open(operationId);
    await say(`Delete record ${record}`);
    await waitFor(() => byTestId('agul-chat-approval') !== null, 'the approval card');
    expect(byTestId('agul-chat-approval')!.textContent).toContain(`Delete record ${record}? This cannot be undone.`);
    expect(byTestId('agul-chat-tool-input')!.textContent).toContain(`"id": ${record}`);

    await act(async () => byTestId('agul-chat-approve')!.click());
    await waitFor(() => byTestId('agul-chat-tool')?.dataset.state === 'output-available', 'the tool result');
    expect(byTestId('agul-chat-tool-output')!.textContent).toContain(`Record ${record} deleted`);
    await waitFor(() => (host.textContent ?? '').includes(`Done, record ${record} is deleted.`), 'the confirmation in words');
    expect(requests).toHaveLength(2);
  });

  it('keeps the record after Deny', async () => {
    await open(operationId);
    await say(`Delete record ${record}`);
    await waitFor(() => byTestId('agul-chat-deny') !== null, 'the approval card');
    await act(async () => byTestId('agul-chat-deny')!.click());
    await waitFor(() => byTestId('agul-chat-approval-answer') !== null && byTestId('agul-chat-send') !== null, 'the answer to Deny');
    await waitFor(() => byTestId('agul-chat-tool')!.dataset.state === 'output-denied', 'the denied call to end');
    expect(byTestId('agul-chat-approval-answer')!.textContent).toBe('You denied this');
    expect(byTestId('agul-chat-tool')!.textContent).toContain('Denied');
    expect(host.textContent).not.toContain(`Record ${record} deleted`);
    expect(host.textContent).toContain(`OK, record ${record} stays.`);
  });

  it('asks again when the same delete is sent after a denial', async () => {
    await open(operationId);
    await say(`Delete record ${record}`);
    await waitFor(() => byTestId('agul-chat-deny') !== null, 'the approval card');
    await act(async () => byTestId('agul-chat-deny')!.click());
    await waitFor(() => byTestId('agul-chat-send') !== null && byTestId('agul-chat-tool')!.dataset.state === 'output-denied', 'the denial');
    await say(`Delete record ${record}`);
    await waitFor(() => byTestId('agul-chat-approve') !== null, 'a new approval card');
    const tools = [...host.querySelectorAll<HTMLElement>('[data-testid="agul-chat-tool"]')].map((card) => card.dataset.state);
    expect(tools).toEqual(['output-denied', 'approval-requested']);
  });

  it('shows the hint on what to ask before the first message', async () => {
    await open(operationId);
    expect(byTestId('agul-chat-empty')!.textContent).toContain(`Try "Delete record ${record}".`);
  });
});
