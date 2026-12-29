import React from 'react';

/** How close to the bottom still counts as "reading the latest". */
const NEAR = 48;

const nearBottom = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR;

/**
 * Shared two-phase microtask scroll coordinator: when multiple concurrent ChatViews commit in the same
 * frame (e.g. 20 parallel agents), all `scrollHeight` reads happen in one single layout pass after React
 * finishes mutating the DOM, followed by all `scrollTop` writes — eliminating interleaved forced reflows.
 */
const pendingScrollBoxes = new Set<HTMLElement>();
let scrollFlushScheduled = false;

function flushBatchedScrolls(): void {
  scrollFlushScheduled = false;
  if (pendingScrollBoxes.size === 0) return;
  const targets: Array<[HTMLElement, number]> = [];
  for (const box of pendingScrollBoxes) {
    if (box.isConnected) {
      targets.push([box, box.scrollHeight]);
    }
  }
  pendingScrollBoxes.clear();
  for (let i = 0; i < targets.length; i += 1) {
    const [box, target] = targets[i]!;
    if (box.scrollTop !== target) box.scrollTop = target;
  }
}

function scheduleBatchedScroll(box: HTMLElement): void {
  pendingScrollBoxes.add(box);
  if (!scrollFlushScheduled) {
    scrollFlushScheduled = true;
    queueMicrotask(flushBatchedScrolls);
  }
}

/**
 * Keeps the list at its newest message while the user is reading there, and leaves them alone when they have
 * scrolled up to reread: `unseen` then turns true until they come back down or press `jump`.
 * Coalesces scroll-to-bottom updates via a shared two-phase microtask batcher so multiple concurrent
 * ChatViews avoid synchronous layout thrashing.
 */
export function useStickToBottom<T extends HTMLElement>(messages: unknown, status: unknown, userTurn?: string) {
  const ref = React.useRef<T>(null);
  const following = React.useRef(true);
  const mountedRef = React.useRef(false);
  const unseenRef = React.useRef(false);
  const seen = React.useRef<{ messages: unknown; userTurn?: string }>({ messages, userTurn });
  const [unseen, setUnseen] = React.useState(false);

  const jump = React.useCallback(() => {
    const box = ref.current;
    if (!box) return;
    pendingScrollBoxes.delete(box);
    box.scrollTop = box.scrollHeight;
    following.current = true;
    if (unseenRef.current) {
      unseenRef.current = false;
      setUnseen(false);
    }
  }, []);

  const onScroll = React.useCallback(() => {
    const box = ref.current;
    if (!box) return;
    const near = nearBottom(box);
    following.current = near;
    if (!near) {
      pendingScrollBoxes.delete(box);
    } else if (unseenRef.current) {
      unseenRef.current = false;
      setUnseen(false);
    }
  }, []);

  React.useEffect(
    () => () => {
      const box = ref.current;
      if (box) pendingScrollBoxes.delete(box);
      seen.current = { messages: undefined, userTurn: undefined };
      mountedRef.current = false;
    },
    [],
  );

  React.useLayoutEffect(() => {
    const box = ref.current;
    const before = seen.current;
    seen.current = { messages, userTurn };
    const isMount = !mountedRef.current;
    mountedRef.current = true;
    if (!box) return;
    const userSent = userTurn !== before.userTurn;
    const wasFollowing = following.current;
    // sending is the clearest "show me the latest", wherever the reader was
    if (userSent) following.current = true;
    if (following.current) {
      if (isMount || (userSent && !wasFollowing)) {
        pendingScrollBoxes.delete(box);
        const target = box.scrollHeight;
        if (box.scrollTop !== target) box.scrollTop = target;
      } else if (messages !== before.messages || status !== undefined) {
        scheduleBatchedScroll(box);
      }
      if (unseenRef.current) {
        unseenRef.current = false;
        setUnseen(false);
      }
    } else if (messages !== before.messages) {
      // a status change alone (ready after a stop) brings nothing new to read
      if (!unseenRef.current) {
        unseenRef.current = true;
        setUnseen(true);
      }
    }
  }, [messages, status, userTurn]);

  return { ref, onScroll, unseen, jump };
}
