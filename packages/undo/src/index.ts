/**
 * `@aikitstudio/agul-undo` — Zero-dependency bounded undoable/optimistic mutation queue (S28).
 *
 * Parity with `packages/undo/alien/undo_ring.aln`:
 * - Fixed O(capacity) ring buffer (`1..4096`) that releases references immediately on completion/eviction.
 * - Deterministic logical clock (`tick(deltaTicks)`) with zero `Date.now()` or hidden timers.
 * - Atomic batching (`batch(batchId, fn)` rolls back LIFO on throw) & `undoBatch(batchId)`.
 * - Fail-closed prototype-pollution key guards (`__proto__`, `constructor`, `prototype`).
 */

export const UNDO_MIN_CAPACITY = 1;
export const UNDO_MAX_CAPACITY = 4096;
export const UNDO_DEFAULT_CAPACITY = 64;
export const UNDO_MAX_TTL_TICKS = 86_400_000;

export type UndoEntryStatus = 'pending' | 'committed' | 'undone' | 'evicted';

export interface UndoEntrySnapshot<T = unknown> {
  readonly id: number;
  readonly label: string;
  readonly batchId: string | null;
  readonly createdTick: number;
  readonly expiresTick: number;
  readonly status: UndoEntryStatus;
  readonly payload: T | undefined;
}

export interface UndoMutationInput<T = unknown> {
  readonly label: string;
  readonly payload?: T;
  readonly ttlTicks?: number;
  readonly batchId?: string;
  readonly onCommit: (entry: UndoEntrySnapshot<T>) => void;
  readonly onRollback: (entry: UndoEntrySnapshot<T>) => void;
  readonly onEvict?: (entry: UndoEntrySnapshot<T>) => void;
}

export interface UndoQueueOptions {
  readonly capacity?: number;
  readonly defaultTtlTicks?: number;
  readonly initialTick?: number;
}

export interface UndoQueueStats {
  readonly capacity: number;
  readonly pending: number;
  readonly committed: number;
  readonly undone: number;
  readonly evicted: number;
  readonly totalEnqueued: number;
  readonly clock: number;
}

export interface IUndoableQueue<T = unknown> {
  enqueue(input: UndoMutationInput<T>): UndoEntrySnapshot<T>;
  batch<R>(batchId: string, fn: () => R): R;
  undo(id: number): boolean;
  undoBatch(batchId: string): number;
  commit(id: number): boolean;
  commitAll(): number;
  tick(deltaTicks?: number): number;
  getClock(): number;
  getPending(): readonly UndoEntrySnapshot<T>[];
  getStats(): UndoQueueStats;
  clear(): void;
}

interface InternalSlot<T> {
  id: number;
  label: string;
  batchId: string | null;
  createdTick: number;
  expiresTick: number;
  status: UndoEntryStatus;
  payload: T | undefined;
  onCommit: (entry: UndoEntrySnapshot<T>) => void;
  onRollback: (entry: UndoEntrySnapshot<T>) => void;
  onEvict: ((entry: UndoEntrySnapshot<T>) => void) | undefined;
}

/** Fail-closed guard against JS prototype-pollution keys. */
export function isForbiddenProtoKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function assertSafeString(value: string, field: string): void {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) {
    throw new RangeError(`${field} must be a non-empty string (<= 256 chars)`);
  }
  if (isForbiddenProtoKey(value)) {
    throw new RangeError(`${field} uses forbidden prototype key: ${value}`);
  }
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 32 || c === 127) {
      throw new RangeError(`${field} contains control character`);
    }
  }
}

function assertIntInRange(value: number, min: number, max: number, field: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${field} must be an integer in [${min}..${max}]`);
  }
  return value;
}

function toSnapshot<T>(slot: InternalSlot<T>, status: UndoEntryStatus): UndoEntrySnapshot<T> {
  return Object.freeze({
    id: slot.id,
    label: slot.label,
    batchId: slot.batchId,
    createdTick: slot.createdTick,
    expiresTick: slot.expiresTick,
    status,
    payload: slot.payload,
  });
}

function isExpired(nowTick: number, expiresTick: number): boolean {
  return expiresTick > 0 && nowTick >= expiresTick;
}

/** Create a bounded, deterministic, zero-dep undoable mutation queue (`IUndoableQueue`). */
export function createUndoableQueue<T = unknown>(options: UndoQueueOptions = {}): IUndoableQueue<T> {
  const capacity = assertIntInRange(
    options.capacity ?? UNDO_DEFAULT_CAPACITY,
    UNDO_MIN_CAPACITY,
    UNDO_MAX_CAPACITY,
    'capacity',
  );
  const defaultTtlTicks = assertIntInRange(
    options.defaultTtlTicks ?? 0,
    0,
    UNDO_MAX_TTL_TICKS,
    'defaultTtlTicks',
  );
  let clock = assertIntInRange(
    options.initialTick ?? 0,
    0,
    Number.MAX_SAFE_INTEGER,
    'initialTick',
  );

  // Fixed pre-allocated ring buffer; slots are nulled immediately upon resolution.
  const ring: (InternalSlot<T> | null)[] = Array.from({ length: capacity }, () => null);
  let head = 0;
  let size = 0;
  let nextId = 1;
  let committed = 0;
  let undone = 0;
  let evicted = 0;
  let totalEnqueued = 0;
  let activeBatchId: string | null = null;
  let activeBatchIds: number[] | null = null;

  function compactHead(): void {
    while (size > 0 && ring[head] === null) {
      head = head + 1 === capacity ? 0 : head + 1;
      size -= 1;
    }
    if (size === 0) head = 0;
  }

  function findSlotIndex(id: number): number {
    if (!Number.isInteger(id) || id <= 0 || size === 0) return -1;
    for (let i = 0; i < size; i++) {
      const idx = head + i >= capacity ? head + i - capacity : head + i;
      const s = ring[idx];
      if (s !== null && s.id === id) return idx;
    }
    return -1;
  }

  function countPending(): number {
    let n = 0;
    for (let i = 0; i < size; i++) {
      const idx = head + i >= capacity ? head + i - capacity : head + i;
      if (ring[idx] !== null) n += 1;
    }
    return n;
  }

  function releaseSlot(idx: number): InternalSlot<T> | null {
    const slot = ring[idx];
    ring[idx] = null;
    if (idx === head) compactHead();
    return slot;
  }

  function evictOldest(): void {
    compactHead();
    if (size === 0) return;
    const slot = releaseSlot(head);
    if (slot === null) return;
    slot.status = 'evicted';
    evicted += 1;
    const snap = toSnapshot(slot, 'evicted');
    if (slot.onEvict) {
      slot.onEvict(snap);
    } else {
      slot.onRollback(snap);
    }
  }

  function enqueue(input: UndoMutationInput<T>): UndoEntrySnapshot<T> {
    if (!input || typeof input !== 'object') {
      throw new TypeError('mutation input must be an object');
    }
    assertSafeString(input.label, 'label');
    if (typeof input.onCommit !== 'function' || typeof input.onRollback !== 'function') {
      throw new TypeError('onCommit and onRollback callbacks are required');
    }
    if (input.onEvict !== undefined && typeof input.onEvict !== 'function') {
      throw new TypeError('onEvict must be a function when provided');
    }
    const batchId = input.batchId ?? activeBatchId;
    if (batchId !== null) assertSafeString(batchId, 'batchId');
    const ttl = assertIntInRange(
      input.ttlTicks ?? defaultTtlTicks,
      0,
      UNDO_MAX_TTL_TICKS,
      'ttlTicks',
    );

    compactHead();
    if (size === capacity) {
      // Check if an interior null exists so we only evict when truly full of pending items.
      let packed = 0;
      for (let i = 0; i < size; i++) {
        const idx = head + i >= capacity ? head + i - capacity : head + i;
        const s = ring[idx];
        if (s !== null) {
          const dst = head + packed >= capacity ? head + packed - capacity : head + packed;
          if (dst !== idx) {
            ring[dst] = s;
            ring[idx] = null;
          }
          packed += 1;
        }
      }
      size = packed;
      if (size === capacity) {
        evictOldest();
      }
    }

    const id = nextId++;
    totalEnqueued += 1;
    const expiresTick = ttl > 0 ? clock + ttl : 0;
    const slot: InternalSlot<T> = {
      id,
      label: input.label,
      batchId,
      createdTick: clock,
      expiresTick,
      status: 'pending',
      payload: input.payload,
      onCommit: input.onCommit,
      onRollback: input.onRollback,
      onEvict: input.onEvict,
    };
    const tail = head + size >= capacity ? head + size - capacity : head + size;
    ring[tail] = slot;
    size += 1;
    if (activeBatchIds !== null) activeBatchIds.push(id);
    return toSnapshot(slot, 'pending');
  }

  function undo(id: number): boolean {
    const idx = findSlotIndex(id);
    if (idx === -1) return false;
    const slot = ring[idx]!;
    if (isExpired(clock, slot.expiresTick)) return false;
    releaseSlot(idx);
    slot.status = 'undone';
    undone += 1;
    slot.onRollback(toSnapshot(slot, 'undone'));
    return true;
  }

  function commit(id: number): boolean {
    const idx = findSlotIndex(id);
    if (idx === -1) return false;
    const slot = releaseSlot(idx)!;
    slot.status = 'committed';
    committed += 1;
    slot.onCommit(toSnapshot(slot, 'committed'));
    return true;
  }

  function undoBatch(batchId: string): number {
    assertSafeString(batchId, 'batchId');
    const targets: number[] = [];
    for (let i = size - 1; i >= 0; i--) {
      const idx = head + i >= capacity ? head + i - capacity : head + i;
      const s = ring[idx];
      if (s !== null && s.batchId === batchId && !isExpired(clock, s.expiresTick)) {
        targets.push(idx);
      }
    }
    let count = 0;
    for (let i = 0; i < targets.length; i++) {
      const idx = targets[i]!;
      const slot = ring[idx];
      if (slot !== null) {
        ring[idx] = null;
        slot.status = 'undone';
        undone += 1;
        count += 1;
        slot.onRollback(toSnapshot(slot, 'undone'));
      }
    }
    compactHead();
    return count;
  }

  function batch<R>(batchId: string, fn: () => R): R {
    assertSafeString(batchId, 'batchId');
    if (activeBatchId !== null) {
      throw new Error('Nested undo batches are not supported');
    }
    activeBatchId = batchId;
    const createdIds: number[] = [];
    activeBatchIds = createdIds;
    try {
      return fn();
    } catch (err) {
      // Atomic LIFO rollback of every mutation enqueued inside the failed batch.
      for (let i = createdIds.length - 1; i >= 0; i--) {
        undo(createdIds[i]!);
      }
      throw err;
    } finally {
      activeBatchId = null;
      activeBatchIds = null;
    }
  }

  function commitAll(): number {
    let count = 0;
    const currentSize = size;
    const startHead = head;
    for (let i = 0; i < currentSize; i++) {
      const idx = startHead + i >= capacity ? startHead + i - capacity : startHead + i;
      const slot = ring[idx];
      if (slot !== null) {
        ring[idx] = null;
        slot.status = 'committed';
        committed += 1;
        count += 1;
        slot.onCommit(toSnapshot(slot, 'committed'));
      }
    }
    compactHead();
    return count;
  }

  function tick(deltaTicks = 1): number {
    const delta = assertIntInRange(deltaTicks, 0, UNDO_MAX_TTL_TICKS, 'deltaTicks');
    clock += delta;
    let autoCommitted = 0;
    const currentSize = size;
    const startHead = head;
    for (let i = 0; i < currentSize; i++) {
      const idx = startHead + i >= capacity ? startHead + i - capacity : startHead + i;
      const slot = ring[idx];
      if (slot !== null && isExpired(clock, slot.expiresTick)) {
        ring[idx] = null;
        slot.status = 'committed';
        committed += 1;
        autoCommitted += 1;
        slot.onCommit(toSnapshot(slot, 'committed'));
      }
    }
    compactHead();
    return autoCommitted;
  }

  function getClock(): number {
    return clock;
  }

  function getPending(): readonly UndoEntrySnapshot<T>[] {
    const out: UndoEntrySnapshot<T>[] = [];
    for (let i = 0; i < size; i++) {
      const idx = head + i >= capacity ? head + i - capacity : head + i;
      const slot = ring[idx];
      if (slot !== null) out.push(toSnapshot(slot, 'pending'));
    }
    return Object.freeze(out);
  }

  function getStats(): UndoQueueStats {
    return Object.freeze({
      capacity,
      pending: countPending(),
      committed,
      undone,
      evicted,
      totalEnqueued,
      clock,
    });
  }

  function clear(): void {
    ring.fill(null);
    head = 0;
    size = 0;
  }

  return {
    enqueue,
    batch,
    undo,
    undoBatch,
    commit,
    commitAll,
    tick,
    getClock,
    getPending,
    getStats,
    clear,
  };
}
