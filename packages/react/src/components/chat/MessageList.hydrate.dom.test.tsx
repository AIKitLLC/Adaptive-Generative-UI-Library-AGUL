// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vite-plus/test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ChatMessage } from '@aikitstudio/agul-chat';
import { MessageList } from './MessageList.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function makeMessages(start: number, count: number): ChatMessage[] {
  return Array.from({ length: count }, (_, i) => {
    const idx = start + i;
    return {
      id: `m-${idx}`,
      role: idx % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', id: `p-${idx}`, text: `Turn ${idx}`, done: true }],
    };
  });
}

function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
}

describe('MessageList cold-archive hydration', () => {
  it('omits the load-earlier control when hasEarlier/onLoadEarlier are not provided and messages <= 16', () => {
    mount(
      <MessageList
        messages={makeMessages(1, 4)}
        status="ready"
        emptyText="Empty"
        onAnswer={() => {}}
      />,
    );
    expect(host!.querySelector('[data-testid="agul-chat-load-earlier"]')).toBeNull();
  });

  it('renders load-earlier control when hasEarlier & onLoadEarlier are set, and deduplicates in-flight async calls', async () => {
    let resolveLoad!: () => void;
    const onLoadEarlier = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    mount(
      <MessageList
        messages={makeMessages(10, 4)}
        status="ready"
        emptyText="Empty"
        onAnswer={() => {}}
        hasEarlier
        onLoadEarlier={onLoadEarlier}
      />,
    );

    const btn = host!.querySelector('[data-testid="agul-chat-load-earlier"]') as HTMLButtonElement | null;
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('Show earlier messages');

    // Rapid clicks while first promise is pending must trigger only once
    act(() => {
      btn!.click();
      btn!.click();
    });
    expect(onLoadEarlier).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveLoad();
      await Promise.resolve();
    });

    // After settlement, a subsequent click can trigger the next page
    act(() => {
      btn!.click();
    });
    expect(onLoadEarlier).toHaveBeenCalledTimes(2);
  });

  it('triggers onLoadEarlier on scroll near top and preserves scrollTop anchor when prepending past virtualization threshold', () => {
    let currentMessages = makeMessages(17, 16); // 16 visible (hiddenCount === 0)
    let scrollHeight = 1600;
    let scrollTop = 50;

    function Harness() {
      const [msgs, setMsgs] = React.useState(currentMessages);
      const [hasEarlier, setHasEarlier] = React.useState(true);
      return (
        <MessageList
          messages={msgs}
          status="ready"
          emptyText="Empty"
          onAnswer={() => {}}
          hasEarlier={hasEarlier}
          onLoadEarlier={() => {
            // Prepend 8 older turns (total 24 > VIRTUALIZE_THRESHOLD=16)
            scrollHeight = 2400; // +800px taller after prepend
            currentMessages = [...makeMessages(9, 8), ...msgs];
            setMsgs(currentMessages);
            setHasEarlier(false);
          }}
        />
      );
    }

    mount(<Harness />);
    const box = host!.querySelector('[data-testid="agul-chat-messages"]') as HTMLDivElement;
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 400 });
    Object.defineProperty(box, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (v: number) => {
        scrollTop = v;
      },
    });

    // Scrolling near top (< 120px) hydrates earlier turns
    act(() => {
      box.dispatchEvent(new Event('scroll'));
    });

    // All 24 messages (8 newly hydrated + 16 existing) must be rendered, not sliced off
    expect(host!.textContent).toContain('Turn 9');
    expect(host!.textContent).toContain('Turn 32');
    // Scroll anchor shifted by exact height delta (+800px): 50 + 800 = 850
    expect(scrollTop).toBe(850);
    // hasEarlier is now false and hiddenCount is 0 -> button hidden
    expect(host!.querySelector('[data-testid="agul-chat-load-earlier"]')).toBeNull();
  });

  it('recovers cleanly if onLoadEarlier rejects or throws', async () => {
    let attempts = 0;
    const onLoadEarlier = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new Error('network blip'));
      return Promise.resolve();
    });

    mount(
      <MessageList
        messages={makeMessages(5, 3)}
        status="ready"
        emptyText="Empty"
        onAnswer={() => {}}
        hasEarlier
        onLoadEarlier={onLoadEarlier}
      />,
    );

    const btn = host!.querySelector('[data-testid="agul-chat-load-earlier"]') as HTMLButtonElement;
    await act(async () => {
      btn.click();
      await Promise.resolve();
    });
    expect(onLoadEarlier).toHaveBeenCalledTimes(1);

    await act(async () => {
      btn.click();
      await Promise.resolve();
    });
    expect(onLoadEarlier).toHaveBeenCalledTimes(2);
  });
});
