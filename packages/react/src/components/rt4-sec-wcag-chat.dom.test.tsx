// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vite-plus/test';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { discoverOidc, isSafeReturnTo, startAuthorization, completeAuthorization, toSafeHttpUrl } from '../auth/oauth.js';
import { isSafeEmail, isSafeImageSrc, renderValue, safeJsonPreview } from './values.js';
import { CardGrid } from './present/CardGrid.js';
import { MarkdownContent } from './chat/MarkdownContent.js';
import { ChoiceCards } from '../primitives/ChoiceCards.js';
import { ProgressXp } from '../primitives/ProgressXp.js';
import { PromptChips } from '../primitives/PromptChips.js';
import { ThoughtChain } from '../primitives/ThoughtChain.js';
import { MessageActions } from '../primitives/MessageActions.js';
import { Callout } from '../primitives/Callout.js';
import {
  AGUL_DARK_TOKENS,
  AGUL_HIGH_CONTRAST_TOKENS,
  createAgulThemeVars,
} from '../primitives/themes.js';
import { chatPage, fakeMatchMedia, mountChat, server, sse } from './chat-view.test-helpers.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(fakeMatchMedia);

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  sessionStorage.clear();
});

function mount(node: ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
}

describe('RT-1b P0 Security Hardening (Issue #171)', () => {
  it('blocks non-http(s) authorizationUrl redirects and validates returnTo paths', async () => {
    expect(toSafeHttpUrl('https://idp.example.com/auth', 'https://app.example.com/')).not.toBeNull();
    expect(toSafeHttpUrl('javascript:alert(1)', 'https://app.example.com/')).toBeNull();
    expect(toSafeHttpUrl('data:text/html,<script>alert(1)</script>', 'https://app.example.com/')).toBeNull();
    expect(toSafeHttpUrl('file:///etc/passwd', 'https://app.example.com/')).toBeNull();

    await expect(
      startAuthorization({
        scheme: 'oidc',
        authorizationUrl: 'javascript:alert(1)',
        clientId: 'demo',
        scopes: ['openid'],
      }),
    ).rejects.toThrow(/http:\/\/ or https:\/\//);
    expect(sessionStorage.getItem('agul:oauth:pending')).toBeNull();

    expect(isSafeReturnTo('/pets?status=available')).toBe(true);
    expect(isSafeReturnTo('//evil.com/phish')).toBe(false);
    expect(isSafeReturnTo('/\\evil.com')).toBe(false);
    expect(isSafeReturnTo('https://evil.com/')).toBe(false);
    expect(isSafeReturnTo('/ok\r\nSet-Cookie: a=1')).toBe(false);
  });

  it('handles corrupt sessionStorage OAuth state gracefully and bounds OIDC discovery cache', async () => {
    sessionStorage.setItem('agul:oauth:pending', '{not-valid-json');
    await expect(completeAuthorization()).resolves.toBeUndefined();
    expect(sessionStorage.getItem('agul:oauth:pending')).toBeNull();

    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ authorization_endpoint: 'https://idp.example.test/auth' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    for (let i = 0; i < 70; i += 1) {
      await discoverOidc(`https://idp-${i}.example.test/.well-known/openid-configuration`, mockFetch);
    }
    expect(calls).toBe(70);
    // Entry 0 was evicted by 64-entry LRU, so fetching it again invokes fetch
    await discoverOidc('https://idp-0.example.test/.well-known/openid-configuration', mockFetch);
    expect(calls).toBe(71);
    // Entry 69 is still cached
    await discoverOidc('https://idp-69.example.test/.well-known/openid-configuration', mockFetch);
    expect(calls).toBe(71);
  });

  it('sanitizes img[src], mailto:, and circular/oversized JSON in values.tsx and CardGrid', () => {
    expect(isSafeImageSrc('https://cdn.example.com/cat.png')).toBe(true);
    expect(isSafeImageSrc('/assets/cat.png')).toBe(true);
    expect(isSafeImageSrc('javascript:alert(1)')).toBe(false);
    expect(isSafeImageSrc('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
    expect(isSafeImageSrc('file:///etc/passwd')).toBe(false);
    expect(isSafeImageSrc('//evil.com/x.png')).toBe(false);

    expect(isSafeEmail('alice@example.com')).toBe(true);
    expect(isSafeEmail('alice@example.com?subject=pwn')).toBe(false);
    expect(isSafeEmail('alice@example.com\r\nBcc: evil@example.com')).toBe(false);

    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    expect(safeJsonPreview(circular)).toContain('[Circular]');
    expect(safeJsonPreview({ big: 'x'.repeat(200) }, 64)).toContain('truncated');

    const badImgHtml = renderToStaticMarkup(<div>{renderValue('data:image/svg+xml,<svg/>', 'avatarUrl')}</div>);
    expect(badImgHtml).not.toContain('<img');
    const badMailHtml = renderToStaticMarkup(<div>{renderValue('a@b.com?bcc=evil', 'email')}</div>);
    expect(badMailHtml).not.toContain('mailto:');

    const opened: Record<string, unknown>[] = [];
    mount(
      <CardGrid
        rows={[{ title: 'Fluffy', image: 'javascript:alert(1)' }]}
        plan={{ kind: 'cards', title: 'title', image: 'image', extra: [], metrics: [] }}
        onOpen={(row) => opened.push(row)}
      />,
    );
    expect(host!.querySelector('img')).toBeNull();
    const card = host!.querySelector('[data-testid="agul-card"]') as HTMLElement;
    expect(card.getAttribute('role')).toBe('button');
    expect(card.getAttribute('tabindex')).toBe('0');
    act(() => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(opened).toHaveLength(1);
  });

  it('uses strict allowlist sanitizeUrl in MarkdownContent, renders code copy button & customTagRenderers', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    mount(
      <MarkdownContent
        text={[
          '[safe](https://example.com) [bad-file](file:///etc/passwd) [bad-blob](blob:https://x/1)',
          '',
          '```ts',
          'const x = 1;',
          '```',
          '',
          '<card>Hello custom</card>',
        ].join('\n')}
        done
        customTagRenderers={{
          card: (block) => <section data-testid="custom-card-tag">{block.text}</section>,
        }}
      />,
    );

    const anchors = Array.from(host!.querySelectorAll('a'));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://example.com']);
    expect(host!.querySelector('[data-testid="custom-card-tag"]')?.textContent).toBe('Hello custom');

    const copyBtn = host!.querySelector('[data-testid="agul-md-code-copy"]') as HTMLButtonElement;
    expect(copyBtn).not.toBeNull();
    act(() => copyBtn.click());
    expect(writeText).toHaveBeenCalledWith('const x = 1;');
    expect(copyBtn.textContent).toBe('Copied');

    const styleEl = document.getElementById('agul-md-styles');
    expect(styleEl?.textContent).toContain('--agul-md-comment');
    expect(styleEl?.textContent).not.toContain('#6e7781');
  });
});

describe('RT-4 Primitives v2, Dark/HC Tokens, Reduced Motion & Keyboard Nav (Issue #174)', () => {
  it('exposes WCAG AA dark & high-contrast theme vars and prefers-reduced-motion styles', () => {
    const dark = createAgulThemeVars('dark') as Record<string, string>;
    const hc = createAgulThemeVars('high-contrast', { '--agul-accent': '#38bdf8' }) as Record<string, string>;
    expect(dark['--agul-bg']).toBe(AGUL_DARK_TOKENS['--agul-bg']);
    expect(dark['--agul-md-comment']).toBe(AGUL_DARK_TOKENS['--agul-md-comment']);
    expect(hc['--agul-bg']).toBe(AGUL_HIGH_CONTRAST_TOKENS['--agul-bg']);
    expect(hc['--agul-accent']).toBe('#38bdf8');

    mount(<ProgressXp schema={{ type: 'number', title: 'XP' }} value={50} />);
    const styleEl = document.getElementById('agul-primitives-styles');
    expect(styleEl?.textContent).toContain('prefers-reduced-motion: reduce');
  });

  it('supports radiogroup/radio arrow-key navigation on ChoiceCards', () => {
    const selected: unknown[] = [];
    mount(
      <ChoiceCards
        ariaLabel="Size"
        value="s"
        onChange={(v) => selected.push(v)}
        choices={[
          { value: 's', label: 'Small' },
          { value: 'm', label: 'Medium' },
          { value: 'l', label: 'Large' },
        ]}
      />,
    );

    const group = host!.querySelector('[role="radiogroup"]');
    expect(group).not.toBeNull();
    const sBtn = host!.querySelector('[data-testid="agul-choice-s"]') as HTMLButtonElement;
    const mBtn = host!.querySelector('[data-testid="agul-choice-m"]') as HTMLButtonElement;
    expect(sBtn.getAttribute('role')).toBe('radio');
    expect(sBtn.getAttribute('aria-checked')).toBe('true');
    expect(sBtn.tabIndex).toBe(0);
    expect(mBtn.tabIndex).toBe(-1);

    act(() => {
      sBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(selected).toEqual(['m']);
    expect(document.activeElement).toBe(mBtn);
  });

  it('renders PromptChips, ThoughtChain, MessageActions (branching/copy/feedback), and Callout', () => {
    const picked: string[] = [];
    const feedback: string[] = [];
    const branches: number[] = [];

    mount(
      <div>
        <PromptChips
          title="Try asking"
          suggestions={[{ label: 'Summarize', prompt: 'Summarize the last run' }]}
          onSelect={(p) => picked.push(p)}
        />
        <ThoughtChain
          streaming
          steps={[{ id: 's1', title: 'Fetch schema', detail: '200 OK', status: 'done' }]}
        />
        <MessageActions
          copyText="Hello world"
          onFeedback={(f) => feedback.push(f)}
          branchIndex={1}
          branchCount={3}
          onBranchChange={(i) => branches.push(i)}
        />
        <Callout tone="danger" title="Blocked">
          Policy violation
        </Callout>
      </div>,
    );

    act(() => (host!.querySelector('[data-testid="agul-prompt-chip-0"]') as HTMLButtonElement).click());
    expect(picked).toEqual(['Summarize the last run']);

    const thoughtBtn = host!.querySelector('[data-testid="agul-thought-chain"] button') as HTMLButtonElement;
    expect(thoughtBtn.textContent).toContain('Thinking…');
    act(() => thoughtBtn.click());
    expect(host!.textContent).toContain('Fetch schema');

    act(() => (host!.querySelector('[data-testid="agul-action-thumb-up"]') as HTMLButtonElement).click());
    expect(feedback).toEqual(['up']);

    act(() => (host!.querySelector('button[aria-label="Next version"]') as HTMLButtonElement).click());
    expect(branches).toEqual([2]);

    const callout = host!.querySelector('[data-testid="agul-callout"]')!;
    expect(callout.getAttribute('role')).toBe('alert');
  });
});

describe('RT-4 Agentic ChatView (toolRenderers, ErrorBoundary, suggestions, attachments, observability, shortcuts)', () => {
  it('supports starter suggestions, ArrowUp recall, attachments, custom toolRenderers, ErrorBoundary, and observability', async () => {
    const run = (id: string) => ({ threadId: 'th', runId: id });
    const toolSse = sse([
      { type: 'RUN_STARTED', ...run('r1') },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'weather_card' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"city":"Austin"}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      { type: 'TOOL_CALL_RESULT', messageId: 'res1', toolCallId: 'c1', content: '72F' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'Sunny in Austin' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'RUN_FINISHED', ...run('r1') },
    ]);
    const crashToolSse = sse([
      { type: 'RUN_STARTED', ...run('r2') },
      { type: 'TOOL_CALL_START', toolCallId: 'c2', toolCallName: 'broken_tool' },
      { type: 'TOOL_CALL_END', toolCallId: 'c2' },
      { type: 'RUN_FINISHED', ...run('r2') },
    ]);

    const sentEvents: string[] = [];
    const feedbackEvents: Array<[string, string]> = [];
    const errorEvents: string[] = [];

    const api = server([toolSse, crashToolSse]);
    const view = mountChat(chatPage({ stream: 'ag-ui' }), api.fetch, (node) => node, {
      suggestions: [{ label: 'Check weather', prompt: 'Weather in Austin?' }],
      enableAttachments: true,
      maxAttachmentBytes: 64,
      toolRenderers: {
        weather_card: (tool) => <div data-testid="custom-weather">Weather tool: {tool.toolName}</div>,
        broken_tool: () => {
          throw new Error('boom in renderer');
        },
      },
      observability: {
        onMessageSent: (text) => sentEvents.push(text),
        onFeedback: (id, fb) => feedbackEvents.push([id, fb]),
        onError: (err) => errorEvents.push(typeof err === 'string' ? err : err.message),
      },
    });

    try {
      // 1. Click starter prompt suggestion
      await view.press(view.byTestId('agul-prompt-chip-0'));
      expect(sentEvents[0]).toBe('Weather in Austin?');
      expect(view.byTestId('custom-weather')?.textContent).toBe('Weather tool: weather_card');

      // 2. Per-message action bar feedback
      await view.press(view.byTestId('agul-action-thumb-up'));
      expect(feedbackEvents).toHaveLength(1);
      expect(feedbackEvents[0]![1]).toBe('up');

      // 3. ArrowUp recalls last sent prompt when draft is empty
      const input = view.byTestId('agul-chat-input') as HTMLTextAreaElement;
      expect(input.value).toBe('');
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      });
      expect(input.value).toBe('Weather in Austin?');

      // 4. Attachments: reject oversized file cleanly & attach valid small file
      const fileInput = view.byTestId('agul-chat-file-input') as HTMLInputElement;
      const smallFile = new File(['hello'], 'note.txt', { type: 'text/plain' });
      const bigFile = new File(['x'.repeat(120)], 'huge.bin', { type: 'application/octet-stream' });
      Object.defineProperty(fileInput, 'files', { configurable: true, value: [bigFile, smallFile] });
      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(view.host.textContent).toContain('exceeds');
      expect(view.byTestId('agul-chat-attachment-chip')?.textContent).toContain('note.txt');

      // 5. Throwing custom tool renderer is isolated by MessageErrorBoundary (never crashes thread)
      await view.say('Run broken');
      expect(view.byTestId('agul-chat-render-error')?.textContent).toContain('boom in renderer');
      expect(errorEvents).toContain('boom in renderer');
    } finally {
      view.unmount();
    }
  });
});
