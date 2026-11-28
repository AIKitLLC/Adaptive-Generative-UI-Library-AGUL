import React from 'react';

/** How close to the bottom still counts as "reading the latest". */
const NEAR = 48;

const nearBottom = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR;

/**
 * Keeps the list at its newest message while the user is reading there, and leaves them alone when they have
 * scrolled up to reread: `unseen` then turns true until they come back down or press `jump`. Only the list
 * scrolls, never the page around it (which `scrollIntoView` did on every token).
 */
export function useStickToBottom<T extends HTMLElement>(messages: unknown, status: unknown) {
  const ref = React.useRef<T>(null);
  const following = React.useRef(true);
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
    following.current = nearBottom(box);
    if (following.current) setUnseen(false);
  }, []);

  React.useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (following.current) box.scrollTop = box.scrollHeight;
    else setUnseen(true);
  }, [messages, status]);

  return { ref, onScroll, unseen, jump };
}
