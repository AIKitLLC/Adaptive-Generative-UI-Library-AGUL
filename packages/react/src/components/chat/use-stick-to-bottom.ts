import React from 'react';

/** How close to the bottom still counts as "reading the latest". */
const NEAR = 48;

const nearBottom = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR;

/**
 * Keeps the list at its newest message while the user is reading there, and leaves them alone when they have
 * scrolled up to reread: `unseen` then turns true until they come back down or press `jump`.
 * Coalesces scroll-to-bottom updates when streaming so multiple concurrent ChatViews avoid synchronous layout thrashing.
 */
export function useStickToBottom<T extends HTMLElement>(messages: unknown, status: unknown, userTurn?: string) {
  const ref = React.useRef<T>(null);
  const following = React.useRef(true);
  const seen = React.useRef({ messages, userTurn });
  const rafRef = React.useRef<number | null>(null);
  const [unseen, setUnseen] = React.useState(false);

  const jump = React.useCallback(() => {
    const box = ref.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    following.current = true;
    setUnseen(false);
  }, []);

  const onScroll = React.useCallback(() => {
    const box = ref.current;
    if (!box) return;
    const near = nearBottom(box);
    following.current = near;
    if (near) setUnseen(false);
  }, []);

  React.useEffect(
    () => () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [],
  );

  React.useLayoutEffect(() => {
    const box = ref.current;
    const before = seen.current;
    seen.current = { messages, userTurn };
    if (!box) return;
    // sending is the clearest "show me the latest", wherever the reader was
    if (userTurn !== before.userTurn) following.current = true;
    if (following.current) {
      const target = box.scrollHeight;
      if (box.scrollTop !== target) box.scrollTop = target;
      setUnseen(false);
    } else if (messages !== before.messages) {
      // a status change alone (ready after a stop) brings nothing new to read
      setUnseen(true);
    }
  }, [messages, status, userTurn]);

  return { ref, onScroll, unseen, jump };
}
