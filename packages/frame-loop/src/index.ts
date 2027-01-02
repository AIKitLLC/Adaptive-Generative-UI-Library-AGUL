/**
 * Re-entrant-safe, budget-bounded shared animation-frame scheduler modeled on Telegram Desktop's
 * `Ui::Animations::Manager` (`lib_ui/ui/effects/animations.cpp`).
 *
 * Guarantees:
 * - Pre-frame entries promote to the tail of the active queue (FIFO fairness across budget cutoffs).
 * - Callbacks queued during an active tick defer to the next frame (never infinite-loop in one tick).
 * - Siblings dequeued during an active tick are skipped immediately.
 * - Throwing callbacks never deadlock subsequent frames (`finally` restores ticking & reschedules).
 * - Zero runtime dependencies; transparently falls back to `setTimeout(16)` on SSR/Node/Hermes.
 */

export type FrameTask = () => void;

export interface FrameLoopOptions {
  /** Soft wall-clock budget per frame in ms (default: `Infinity` — unbounded). */
  readonly budgetMs?: number;
  /** Maximum tasks executed per frame before yielding to the next frame (default: `Infinity`). */
  readonly maxTasksPerFrame?: number | (() => number);
  /** Fallback timer delay in ms when `requestAnimationFrame` is unavailable (default: `16`). */
  readonly fallbackDelayMs?: number;
  /** Custom monotonic clock in ms (defaults to `performance.now()`). */
  readonly now?: () => number;
  /** Custom frame request hook (defaults to global `requestAnimationFrame` or `setTimeout`). */
  readonly requestFrame?: (cb: () => void) => number;
  /** Custom frame cancel hook (defaults to global `cancelAnimationFrame` or `clearTimeout`). */
  readonly cancelFrame?: (id: number) => void;
}

export interface FrameLoop {
  /** Schedule a task for the next animation frame (deduplicated by function identity). */
  enqueue(task: FrameTask): void;
  /** Cancel a scheduled task; cancels the underlying rAF/timer if no tasks remain. */
  dequeue(task: FrameTask): void;
  /** Run one budget-bounded tick synchronously right now. */
  flushNow(): void;
  /** Cancel any scheduled tick and drop all queued tasks. */
  clear(): void;
  /** Total distinct tasks currently waiting in active + pending queues. */
  pendingCount(): number;
  /** Whether a tick is currently executing on the call stack. */
  isTicking(): boolean;
}

function defaultNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Create an isolated re-entrant-safe frame loop with optional wall-clock and task-count fairness budgets.
 */
export function createFrameLoop(options: FrameLoopOptions = {}): FrameLoop {
  const budgetMs = options.budgetMs ?? Number.POSITIVE_INFINITY;
  const maxTasksPerFrame = options.maxTasksPerFrame ?? Number.POSITIVE_INFINITY;
  const fallbackDelayMs = options.fallbackDelayMs ?? 16;
  const now = options.now ?? defaultNow;
  const customRequest = options.requestFrame;
  const customCancel = options.cancelFrame;
  const hasTimeBudget = Number.isFinite(budgetMs);

  const activeSet = new Set<FrameTask>();
  const pendingSet = new Set<FrameTask>();
  let tickId: number | ReturnType<typeof setTimeout> | null = null;
  let tickMode: 'custom' | 'raf' | 'timeout' = 'raf';
  let ticking = false;

  function cancelTick(): void {
    if (tickId === null) return;
    if (tickMode === 'custom') {
      customCancel?.(tickId as number);
    } else if (tickMode === 'raf') {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(tickId as number);
      }
    } else {
      clearTimeout(tickId as ReturnType<typeof setTimeout>);
    }
    tickId = null;
  }

  function scheduleTick(): void {
    if (tickId !== null) return;
    if (customRequest) {
      tickMode = 'custom';
      tickId = customRequest(runFrame);
    } else if (typeof requestAnimationFrame === 'function') {
      tickMode = 'raf';
      tickId = requestAnimationFrame(runFrame);
    } else {
      tickMode = 'timeout';
      tickId = setTimeout(runFrame, fallbackDelayMs);
    }
  }

  function runFrame(): void {
    tickId = null;
    if (pendingSet.size > 0) {
      for (const fn of pendingSet) {
        activeSet.add(fn);
      }
      pendingSet.clear();
    }
    if (activeSet.size === 0) return;

    ticking = true;
    const start = hasTimeBudget ? now() : 0;
    const taskLimit = typeof maxTasksPerFrame === 'function' ? maxTasksPerFrame() : maxTasksPerFrame;
    let processed = 0;
    try {
      for (const fn of activeSet) {
        activeSet.delete(fn);
        fn();
        processed += 1;
        if (
          activeSet.size > 0 &&
          (processed >= taskLimit ||
            (hasTimeBudget && now() - start >= budgetMs))
        ) {
          return;
        }
      }
    } finally {
      ticking = false;
      if (activeSet.size > 0 || pendingSet.size > 0) {
        scheduleTick();
      }
    }
  }

  return {
    enqueue(task: FrameTask): void {
      if (ticking) {
        pendingSet.add(task);
        return;
      }
      if (activeSet.has(task) || pendingSet.has(task)) return;
      pendingSet.add(task);
      scheduleTick();
    },
    dequeue(task: FrameTask): void {
      const removedPending = pendingSet.delete(task);
      const removedActive = activeSet.delete(task);
      if (!removedPending && !removedActive) return;
      if (!ticking && activeSet.size === 0 && pendingSet.size === 0) {
        cancelTick();
      }
    },
    flushNow(): void {
      if (ticking) return;
      cancelTick();
      runFrame();
    },
    clear(): void {
      activeSet.clear();
      pendingSet.clear();
      if (!ticking) {
        cancelTick();
      }
    },
    pendingCount(): number {
      return activeSet.size + pendingSet.size;
    },
    isTicking(): boolean {
      return ticking;
    },
  };
}

/** Default module-level unbounded shared frame loop for coalescing streaming UI updates into one rAF tick. */
export const sharedFrameLoop: FrameLoop = createFrameLoop();

/** Enqueue a task on the default `sharedFrameLoop`. */
export function enqueueSharedFrame(task: FrameTask): void {
  sharedFrameLoop.enqueue(task);
}

/** Dequeue a task from the default `sharedFrameLoop`. */
export function dequeueSharedFrame(task: FrameTask): void {
  sharedFrameLoop.dequeue(task);
}
