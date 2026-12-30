/**
 * Shared budget-bounded animation-frame scheduler for concurrent `ChatClient` instances,
 * backed by the zero-dependency `@aikitstudio/agul-frame-loop` leaf package.
 */
import { createFrameLoop } from '@aikitstudio/agul-frame-loop';

const chatFrameLoop = createFrameLoop({
  budgetMs: 2.5,
  maxTasksPerFrame: 4,
});

export function enqueueSharedFrame(fn: () => void): void {
  chatFrameLoop.enqueue(fn);
}

export function dequeueSharedFrame(fn: () => void): void {
  chatFrameLoop.dequeue(fn);
}
