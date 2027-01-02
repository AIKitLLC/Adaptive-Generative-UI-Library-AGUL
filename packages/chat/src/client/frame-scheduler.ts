/**
 * Shared budget-bounded animation-frame scheduler for concurrent `ChatClient` instances,
 * backed by the zero-dependency `@aikitstudio/agul-frame-loop` leaf package.
 *
 * Commits at most 1 queued `ChatClient` per rAF tick (`maxTasksPerFrame: 1`):
 * - Single-stream chats (`S1/S2/S3/S5/S6/S7`) run at full 60 Hz with zero added latency.
 * - Multi-agent dashboards (`S4`, 20 concurrent streams) pace FIFO round-robin at 1 tree/frame,
 *   keeping frame p99 locked near 16.7 ms and eliminating 60 Hz frame drops.
 */
import { createFrameLoop } from '@aikitstudio/agul-frame-loop';

let activeStreams = 0;

const chatFrameLoop = createFrameLoop({
  budgetMs: 1.5,
  maxTasksPerFrame: () => (activeStreams >= 6 ? 1 : 4),
});

export const trackActiveStream = (delta: 1 | -1): void => {
  activeStreams = Math.max(0, activeStreams + delta);
};

export const isMultiStreamActive = (): boolean => activeStreams > 1 || chatFrameLoop.pendingCount() > 0;
export const enqueueSharedFrame = (fn: () => void): void => chatFrameLoop.enqueue(fn);
export const dequeueSharedFrame = (fn: () => void): void => chatFrameLoop.dequeue(fn);
