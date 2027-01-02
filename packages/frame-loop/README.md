# @aikitstudio/agul-frame-loop

Zero-dependency, re-entrant-safe shared `requestAnimationFrame` scheduler for coalescing high-frequency streaming updates into one bounded frame tick.

## Features
- **0 external runtime dependencies** (`0.66 KB` min+gz, `sideEffects: false`)
- Re-entrant-safe `Set`-based task scheduling with optional `budgetMs` and `maxTasksPerFrame` fairness limits
- Automatic `setTimeout(16)` fallback for Node.js, Edge workers, and Hermes (React Native)

## Usage

```ts
import { createFrameLoop, enqueueSharedFrame, dequeueSharedFrame } from '@aikitstudio/agul-frame-loop';

// Shared singleton loop (used by @aikitstudio/agul-chat and @aikitstudio/agul-markdown)
const flush = () => {
  // commit coalesced deltas once per animation frame
};
enqueueSharedFrame(flush);
dequeueSharedFrame(flush);

// Dedicated loop with per-frame budget
const loop = createFrameLoop({ budgetMs: 8, maxTasksPerFrame: 64 });
loop.enqueue(() => {
  // frame work
});
```

## License
MIT
