# `@aikitstudio/agul-undo`

Zero-dependency bounded undoable & optimistic mutation queue (`IUndoableQueue`) with a Pure-Alien (`--strict-types --caps none`) state-machine kernel (`alien/undo_ring.aln`).

## Highlights

- **Bounded O(capacity) ring buffer** (`1..4096` slots): evicted entries release references immediately for flat post-GC heap retention.
- **Deterministic logical clock**: zero `Date.now()` or hidden timers in core; advance time explicitly via `tick(deltaTicks)` to auto-commit expired optimistic mutations.
- **Atomic batching & rollback**: `batch(batchId, fn)` tags grouped mutations and atomically rolls back in LIFO order if `fn()` throws; `undoBatch(batchId)` rolls back all pending entries in a batch.
- **Prototype-pollution guards**: rejects `__proto__`, `constructor`, and `prototype` labels and batch IDs fail-closed.
- **Pure-Alien verified core**: `alien/undo_ring.aln` passes `--strict-types --caps none`, dual-GC (`-O2` + `gc64k`), and `alien-pit --kinds standard = 100.00%` with `0` `pit:ignore` and `0` unviable mutants.

## Usage

```ts
import { createUndoableQueue } from '@aikitstudio/agul-undo';

const queue = createUndoableQueue<{ id: string }>({ capacity: 64, defaultTtlTicks: 5000 });

const entry = queue.enqueue({
  label: 'delete-item',
  payload: { id: 'doc-1' },
  onCommit: (snap) => console.log('Committed', snap.payload?.id),
  onRollback: (snap) => console.log('Restored', snap.payload?.id),
});

// User clicks Undo before TTL expires:
queue.undo(entry.id);

// Or advance logical clock to auto-commit expired entries:
queue.tick(5000);
```
