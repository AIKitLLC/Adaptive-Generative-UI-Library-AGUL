// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App as AntdApp } from 'antd';
import type { OperationPage, Resource } from '@aikitstudio/agul-core';
import type { ToolPart } from '@aikitstudio/agul-chat';
import { AgulRuntimeProvider, type AgulRuntime } from '../runtime.js';
import { ChatView } from './ChatView.js';
import { MarkdownContent } from './chat/MarkdownContent.js';
import { ToolCallCard } from './chat/ToolCallCard.js';
import { FormView } from './FormView.js';
import { DetailView } from './DetailView.js';
import { AppLayout } from './AppLayout.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
}

function setInputValue(el: HTMLTextAreaElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Issue #146 & #63: React perf isolation, Markdown fast path, ToolCallCard scroll, and a11y', () => {
  it('isolates ChatComposer draft keystrokes so typing does not re-render ChatView', () => {
    let labelReads = 0;
    const page: OperationPage = {
      kind: 'chat',
      operationId: 'ask',
      method: 'post',
      apiEndpoint: '/chat',
      path: '/chat',
      group: 'chat',
      label: 'Chat',
      stream: 'none',
      parameters: [],
      decidedBy: 'heuristic',
      chat: { messageField: 'message', replyPath: 'reply' },
    };
    Object.defineProperty(page, 'label', {
      configurable: true,
      enumerable: true,
      get() {
        labelReads += 1;
        return 'Chat';
      },
    });

    const runtime = {
      baseUrl: 'https://api.example.test',
      schemas: {},
      http: {} as AgulRuntime['http'],
      fetch: async () => new Response(JSON.stringify({ reply: 'ok' }), { headers: { 'Content-Type': 'application/json' } }),
      routeBase: '',
      resources: [],
    } satisfies AgulRuntime;

    mount(
      <MemoryRouter>
        <AntdApp>
          <AgulRuntimeProvider value={runtime}>
            <ChatView page={page} />
          </AgulRuntimeProvider>
        </AntdApp>
      </MemoryRouter>,
    );

    const rendersAfterMount = labelReads;
    const input = host!.querySelector('[data-testid="agul-chat-input"]') as HTMLTextAreaElement;
    expect(input).not.toBeNull();

    for (const ch of ['H', 'He', 'Hel', 'Hell', 'Hello', 'Hello world!']) {
      act(() => setInputValue(input, ch));
    }

    // Typing inside ChatComposer MUST trigger 0 re-renders of ChatView
    expect(labelReads).toBe(rendersAfterMount);
    expect(input.value).toBe('Hello world!');
  });

  it('uses pre-parser plain-text fast path for completed plain turns and full parser for markdown', () => {
    mount(
      <div>
        <div data-testid="plain">
          <MarkdownContent text="Simple reply with no markdown syntax." done />
        </div>
        <div data-testid="rich">
          <MarkdownContent text="Reply with **bold** and `code`." done />
        </div>
      </div>,
    );

    const plain = host!.querySelector('[data-testid="plain"]')!;
    expect(plain.querySelector('[data-testid="agul-chat-markdown"]')).toBeNull();
    expect(plain.querySelector('span')?.textContent).toBe('Simple reply with no markdown syntax.');

    const rich = host!.querySelector('[data-testid="rich"]')!;
    expect(rich.querySelector('[data-testid="agul-chat-markdown"]')).not.toBeNull();
    expect(rich.querySelector('strong')?.textContent).toBe('bold');
    expect(rich.querySelector('code')?.textContent).toBe('code');
  });

  it('quantizes ToolCallCard VirtualizedPre scroll updates to line boundaries on large diffs', () => {
    const bigDiff = Array.from({ length: 160 }, (_, i) =>
      i % 3 === 0 ? `+added line ${i}` : i % 3 === 1 ? `-removed line ${i}` : ` context line ${i}`,
    ).join('\n');
    const tool: ToolPart = {
      type: 'tool',
      toolCallId: 'tc-diff',
      toolName: 'edit_file',
      state: 'output-available',
      inputText: bigDiff,
      input: bigDiff,
      output: 'ok',
    };

    mount(<ToolCallCard tool={tool} onAnswer={() => {}} />);

    // Expand Arguments panel
    const header = host!.querySelector('.ant-collapse-header') as HTMLElement;
    expect(header).not.toBeNull();
    act(() => header.click());

    const pre = host!.querySelector('[data-testid="agul-chat-tool-input"]') as HTMLDivElement;
    expect(pre).not.toBeNull();
    expect(pre.textContent).toContain('+added line 0');

    // Scroll down to line ~60 (scrollTop = 1080px -> startLine = 50)
    Object.defineProperty(pre, 'scrollTop', { configurable: true, writable: true, value: 1080 });
    act(() => {
      pre.dispatchEvent(new Event('scroll'));
    });

    expect(pre.textContent).toContain('line 60');
    expect(pre.textContent).not.toContain('+added line 0');
  });

  it('provides accessible labels on icon-only Back buttons and sidebar menu search (Issue #63)', () => {
    const resource: Resource = {
      key: '/pets',
      tag: 'pets',
      label: 'Pets',
      idParam: 'id',
      paths: { list: '/pets', detail: '/pets/:id', create: '/pets/new' },
      detail: { method: 'get', apiEndpoint: '/pets/{id}', operationId: 'getPet' },
      create: {
        method: 'post',
        apiEndpoint: '/pets',
        operationId: 'createPet',
        schema: { type: 'object', properties: { firstName: { type: 'string' } } },
      },
    };
    const runtime = {
      baseUrl: 'https://api.example.test',
      schemas: {},
      http: { get: async () => ({ data: { id: '1', firstName: 'Rex' } }) } as unknown as AgulRuntime['http'],
      fetch: globalThis.fetch,
      routeBase: '',
      resources: [resource],
    } satisfies AgulRuntime;

    const manyMenuItems = [
      {
        key: 'all',
        label: 'All',
        children: Array.from({ length: 18 }, (_, i) => ({ key: `/r${i}`, label: `Resource ${i}` })),
      },
    ];

    mount(
      <MemoryRouter initialEntries={['/pets/1']}>
        <AntdApp>
          <AgulRuntimeProvider value={runtime}>
            <AppLayout menu={manyMenuItems} apiTitle="Pets API">
              <Routes>
                <Route
                  path="/pets/:id"
                  element={
                    <>
                      <DetailView resource={resource} />
                      <FormView resource={resource} mode="create" />
                    </>
                  }
                />
              </Routes>
            </AppLayout>
          </AgulRuntimeProvider>
        </AntdApp>
      </MemoryRouter>,
    );

    expect(host!.querySelector('[data-testid="agul-detail-back"]')?.getAttribute('aria-label')).toBe('Back');
    const formBack = host!.querySelector('[data-testid="agul-form-view"] button[aria-label="Back"]');
    expect(formBack).not.toBeNull();
    expect(host!.querySelector('[data-testid="agul-menu-search"]')?.getAttribute('aria-label')).toBe('Find a page');
    const siderToggle = host!.querySelector('.ant-layout-sider-trigger button[aria-label="Collapse sidebar"]');
    expect(siderToggle).not.toBeNull();
    // Issue #70 consistent sentence case rendered in FormView label
    expect(host!.querySelector('[data-testid="agul-form-view"]')?.textContent).toContain('First name');
  });
});
