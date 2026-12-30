/**
 * Re-entrant-safe shared animation-frame scheduler modeled on Telegram Desktop's
 * `Ui::Animations::Manager` (`lib_ui/ui/effects/animations.cpp`): pre-frame entries promote to
 * the tail of the active queue (FIFO fairness across budget cutoffs), callbacks queued during an
 * active tick defer to the next frame, and dequeued siblings are skipped immediately.
 */
const FRAME_FLUSH_BUDGET_MS = 2.5;
const MAX_CLIENTS_PER_FRAME = 4;

const sharedActiveSet = new Set<() => void>();
const sharedPendingSet = new Set<() => void>();
let sharedTickId: number | ReturnType<typeof setTimeout> | null = null;
let sharedTickUsesRaf = false;
let sharedTicking = false;

function cancelSharedTick(): void {
  if (sharedTickId === null) return;
  if (sharedTickUsesRaf) {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(sharedTickId as number);
    }
  } else {
    clearTimeout(sharedTickId as ReturnType<typeof setTimeout>);
  }
  sharedTickId = null;
}

function scheduleSharedTick(): void {
  if (sharedTickId !== null) return;
  if (typeof requestAnimationFrame === 'function') {
    sharedTickUsesRaf = true;
    sharedTickId = requestAnimationFrame(runSharedFrame);
  } else {
    sharedTickUsesRaf = false;
    sharedTickId = setTimeout(runSharedFrame, 16);
  }
}

function runSharedFrame(): void {
  sharedTickId = null;
  for (const fn of sharedPendingSet) {
    sharedActiveSet.add(fn);
  }
  sharedPendingSet.clear();
  if (sharedActiveSet.size === 0) return;

  sharedTicking = true;
  const start = typeof performance !== 'undefined' ? performance.now() : 0;
  let processed = 0;
  try {
    for (const fn of sharedActiveSet) {
      sharedActiveSet.delete(fn);
      fn();
      processed += 1;
      if (
        sharedActiveSet.size > 0 &&
        (processed >= MAX_CLIENTS_PER_FRAME ||
          (typeof performance !== 'undefined' && performance.now() - start >= FRAME_FLUSH_BUDGET_MS))
      ) {
        return;
      }
    }
  } finally {
    sharedTicking = false;
    if (sharedActiveSet.size > 0 || sharedPendingSet.size > 0) {
      scheduleSharedTick();
    }
  }
}

export function enqueueSharedFrame(fn: () => void): void {
  if (sharedTicking) {
    sharedPendingSet.add(fn);
    return;
  }
  if (sharedActiveSet.has(fn) || sharedPendingSet.has(fn)) return;
  sharedPendingSet.add(fn);
  scheduleSharedTick();
}

export function dequeueSharedFrame(fn: () => void): void {
  const removedPending = sharedPendingSet.delete(fn);
  const removedActive = sharedActiveSet.delete(fn);
  if (!removedPending && !removedActive) return;
  if (!sharedTicking && sharedActiveSet.size === 0 && sharedPendingSet.size === 0) {
    cancelSharedTick();
  }
}
