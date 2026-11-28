// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vite-plus/test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useStickToBottom } from './use-stick-to-bottom.js';

// The list's scrolling on its own: follow at the bottom, leave a reader alone, and only count real new content.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

interface Props {
  messages: unknown;
  status: string;
  userTurn?: string;
}

let top = 0;
function List(props: Props) {
  const { ref, onScroll, unseen } = useStickToBottom<HTMLDivElement>(props.messages, props.status, props.userTurn);
  const attach = (box: HTMLDivElement | null) => {
    if (box && !Object.getOwnPropertyDescriptor(box, 'scrollTop')) {
      Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 1000 });
      Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 200 });
      Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => {
          top = value;
        },
      });
    }
    ref.current = box;
  };
  return (
    <div ref={attach} onScroll={onScroll} data-testid="box">
      {unseen ? 'unseen' : 'caught-up'}
    </div>
  );
}

function render(props: Props) {
  act(() => {
    root!.render(<List {...props} />);
  });
}

function scrollUp() {
  top = 0;
  act(() => {
    host.querySelector('[data-testid="box"]')!.dispatchEvent(new Event('scroll'));
  });
}

describe('useStickToBottom', () => {
  it('ignores a status change with no new content, and counts new content', () => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const messages = ['a'];
    render({ messages, status: 'streaming', userTurn: 'u1' });
    expect(top).toBe(1000);
    scrollUp();
    render({ messages, status: 'ready', userTurn: 'u1' });
    expect(host.textContent).toBe('caught-up');
    expect(top).toBe(0);
    render({ messages: ['a', 'b'], status: 'ready', userTurn: 'u1' });
    expect(host.textContent).toBe('unseen');
  });

  it("follows again on the user's own new message", () => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    render({ messages: ['a'], status: 'ready', userTurn: 'u1' });
    scrollUp();
    render({ messages: ['a', 'u2'], status: 'submitted', userTurn: 'u2' });
    expect(top).toBe(1000);
    expect(host.textContent).toBe('caught-up');
  });
});
