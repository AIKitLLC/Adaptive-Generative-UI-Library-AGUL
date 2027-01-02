import type { ChatPart } from './model.js';

const SHIFT = 6; // 64 elements per leaf chunk
const CHUNK_SIZE = 1 << SHIFT;
const MASK = CHUNK_SIZE - 1;
const PROMOTE_LEN = 128;
const CHUNKED = Symbol('c');

let lastShellLen = -1;
let lastShell: ChatPart[] = [];

function sparseTarget(len: number): ChatPart[] {
  if (len === lastShellLen) return lastShell;
  const t: ChatPart[] = [];
  (t as unknown as Record<number, unknown>)[1 << 24] = undefined;
  t.length = len;
  lastShellLen = len;
  lastShell = t;
  return t;
}

function parseIdx(prop: string | symbol, len: number): number {
  if (typeof prop !== 'string') return -1;
  const idx = +prop;
  return idx >= 0 && idx < len && (idx | 0) === idx && String(idx) === prop ? idx : -1;
}

class ChunkedPartsHandler implements ProxyHandler<ChatPart[]> {
  readonly chunks: ChatPart[][];
  readonly len: number;

  constructor(chunks: ChatPart[][], len: number) {
    this.chunks = chunks;
    this.len = len;
  }

  get(target: ChatPart[], prop: string | symbol, receiver: unknown): unknown {
    if (prop === CHUNKED) return this;
    if (prop === 'length') return this.len;
    const idx = parseIdx(prop, this.len);
    if (idx !== -1) return this.chunks[idx >> SHIFT]![idx & MASK];
    if (prop === Symbol.iterator) {
      const chunks = this.chunks;
      return () => {
        let ci = 0;
        let pi = 0;
        return {
          next(): IteratorResult<ChatPart> {
            while (ci < chunks.length) {
              const ch = chunks[ci]!;
              if (pi < ch.length) return { value: ch[pi++]!, done: false };
              ci += 1;
              pi = 0;
            }
            return { value: undefined, done: true };
          },
        };
      };
    }
    return Reflect.get(target, prop, receiver);
  }

  has(target: ChatPart[], prop: string | symbol): boolean {
    return parseIdx(prop, this.len) !== -1 || Reflect.has(target, prop);
  }

  set(): boolean {
    return false;
  }

  ownKeys(): (string | symbol)[] {
    const keys: string[] = [];
    for (let i = 0; i < this.len; i += 1) keys.push(String(i));
    keys.push('length');
    return keys;
  }

  getOwnPropertyDescriptor(target: ChatPart[], prop: string | symbol): PropertyDescriptor | undefined {
    if (prop === 'length') return { value: this.len, writable: true, enumerable: false, configurable: false };
    const idx = parseIdx(prop, this.len);
    if (idx !== -1) {
      return { value: this.chunks[idx >> SHIFT]![idx & MASK], writable: true, enumerable: true, configurable: true };
    }
    return Reflect.getOwnPropertyDescriptor(target, prop);
  }
}

const wrap = (chunks: ChatPart[][], len: number): ChatPart[] => new Proxy(sparseTarget(len), new ChunkedPartsHandler(chunks, len));
// Chunked Proxies only exist at length >= PROMOTE_LEN (128), so plain arrays skip the Symbol lookup in O(1)
const unwrap = (parts: ChatPart[]): ChunkedPartsHandler | undefined =>
  parts.length < PROMOTE_LEN ? undefined : (parts as unknown as { [CHUNKED]?: ChunkedPartsHandler })[CHUNKED];

/**
 * Batch-local structural-sharing draft over a plain or chunked `ChatPart[]`.
 * Clones the chunk directory and each touched 64-element leaf AT MOST ONCE per frame batch,
 * supporting both indexed `set` and amortized O(1) `push` with automatic chunk promotion.
 */
export interface PartsDraft {
  readonly length: number;
  get(index: number): ChatPart | undefined;
  set(index: number, item: ChatPart): void;
  push(item: ChatPart): number;
  finish(): ChatPart[];
}

class MonomorphicPartsDraft implements PartsDraft {
  private readonly orig: ChatPart[];
  private arr: ChatPart[] | undefined;
  private chunks: ChatPart[][] | undefined;
  private dirty: Uint8Array | undefined;
  private dirtyCap = 0;
  private len: number;

  constructor(parts: ChatPart[], h: ChunkedPartsHandler | undefined) {
    this.orig = parts;
    if (h) {
      this.len = h.len;
      this.chunks = h.chunks.slice();
      this.dirtyCap = this.chunks.length + 16;
      this.dirty = new Uint8Array(this.dirtyCap);
    } else {
      this.len = parts.length;
    }
  }

  get length(): number {
    return this.len;
  }

  private ensureDirty(ci: number): void {
    if (ci < this.dirtyCap) return;
    const nextCap = Math.max(ci + 16, this.dirtyCap * 2);
    const next = new Uint8Array(nextCap);
    if (this.dirty) next.set(this.dirty);
    this.dirty = next;
    this.dirtyCap = nextCap;
  }

  private promote(): void {
    const src = this.arr ?? this.orig;
    const chunks: ChatPart[][] = [];
    const cap = Math.max(32, (src.length >> SHIFT) + 16);
    const dirty = new Uint8Array(cap);
    for (let i = 0; i < src.length; i += CHUNK_SIZE) {
      dirty[chunks.length] = 1;
      chunks.push(src.slice(i, i + CHUNK_SIZE));
    }
    this.chunks = chunks;
    this.dirty = dirty;
    this.dirtyCap = cap;
    this.arr = undefined;
  }

  get(i: number): ChatPart | undefined {
    if (i < 0 || i >= this.len) return undefined;
    const chunks = this.chunks;
    return chunks ? chunks[i >> SHIFT]![i & MASK] : (this.arr ?? this.orig)[i];
  }

  set(i: number, item: ChatPart): void {
    const chunks = this.chunks;
    if (chunks) {
      const ci = i >> SHIFT;
      const dirty = this.dirty!;
      if (ci >= this.dirtyCap || dirty[ci] === 0) {
        this.ensureDirty(ci);
        chunks[ci] = chunks[ci]!.slice();
        this.dirty![ci] = 1;
      }
      chunks[ci]![i & MASK] = item;
    } else {
      (this.arr ??= this.orig.slice())[i] = item;
    }
  }

  push(item: ChatPart): number {
    if (!this.chunks && this.len + 1 >= PROMOTE_LEN) this.promote();
    const idx = this.len;
    const chunks = this.chunks;
    if (chunks) {
      const ci = idx >> SHIFT;
      if ((idx & MASK) === 0) {
        this.ensureDirty(ci);
        chunks.push([item]);
        this.dirty![ci] = 1;
      } else {
        if (ci >= this.dirtyCap || this.dirty![ci] === 0) {
          this.ensureDirty(ci);
          chunks[ci] = chunks[ci]!.slice();
          this.dirty![ci] = 1;
        }
        chunks[ci]!.push(item);
      }
    } else {
      (this.arr ??= this.orig.slice()).push(item);
    }
    this.len = idx + 1;
    return idx;
  }

  finish(): ChatPart[] {
    return this.chunks ? wrap(this.chunks, this.len) : (this.arr ?? this.orig);
  }
}

export function createPartsDraft(parts: ChatPart[]): PartsDraft {
  return new MonomorphicPartsDraft(parts, unwrap(parts));
}

/** O(1) direct read bypassing Proxy traps when `parts` is chunked. */
export function partAt(parts: ChatPart[], index: number): ChatPart | undefined {
  const h = unwrap(parts);
  if (!h) return parts[index];
  return index >= 0 && index < h.len ? h.chunks[index >> SHIFT]![index & MASK] : undefined;
}

/** Structural-sharing append: plain array below 128 items, 64-item persistent chunks at >= 128. */
export function partPush(parts: ChatPart[], item: ChatPart): ChatPart[] {
  const h = unwrap(parts);
  if (!h) {
    const len = parts.length;
    if (len + 1 < PROMOTE_LEN) return [...parts, item];
    const chunks: ChatPart[][] = [];
    for (let i = 0; i < len; i += CHUNK_SIZE) chunks.push(parts.slice(i, i + CHUNK_SIZE));
    const last = chunks[chunks.length - 1];
    if (last && last.length < CHUNK_SIZE) last.push(item);
    else chunks.push([item]);
    return wrap(chunks, len + 1);
  }
  const nextChunks = h.chunks.slice();
  const last = nextChunks[nextChunks.length - 1];
  if (last && last.length < CHUNK_SIZE) nextChunks[nextChunks.length - 1] = [...last, item];
  else nextChunks.push([item]);
  return wrap(nextChunks, h.len + 1);
}

/** Structural-sharing indexed update: clones only 1 leaf chunk (<=64 items) + chunk index for large messages. */
export function partSet(parts: ChatPart[], index: number, item: ChatPart): ChatPart[] {
  const h = unwrap(parts);
  if (!h) {
    if (parts.length === 1 && index === 0) return [item];
    const next = parts.slice();
    next[index] = item;
    return next;
  }
  const ci = index >> SHIFT;
  const nextChunks = h.chunks.slice();
  const leaf = nextChunks[ci]!.slice();
  leaf[index & MASK] = item;
  nextChunks[ci] = leaf;
  return wrap(nextChunks, h.len);
}

/** Fast structural-sharing map over plain or chunked parts without Proxy trap overhead. */
export function partMap(parts: ChatPart[], fn: (part: ChatPart) => ChatPart): ChatPart[] {
  const h = unwrap(parts);
  const chunks = h ? h.chunks : [parts];
  let nextChunks: ChatPart[][] | undefined;
  for (let c = 0; c < chunks.length; c += 1) {
    const ch = chunks[c]!;
    let nextCh: ChatPart[] | undefined;
    for (let j = 0; j < ch.length; j += 1) {
      const p = ch[j]!;
      const mapped = fn(p);
      if (mapped !== p) {
        if (!nextCh) nextCh = ch.slice();
        nextCh[j] = mapped;
      }
    }
    if (nextCh) {
      if (!nextChunks) nextChunks = chunks.slice();
      nextChunks[c] = nextCh;
    }
  }
  if (!nextChunks) return parts;
  return h ? wrap(nextChunks, h.len) : nextChunks[0]!;
}

/** Direct iteration helper avoiding Proxy traps when scanning all parts of a message. */
export function forEachPart(parts: ChatPart[], fn: (part: ChatPart, index: number) => void): void {
  const h = unwrap(parts);
  if (!h) {
    for (let i = 0; i < parts.length; i += 1) fn(parts[i]!, i);
    return;
  }
  let idx = 0;
  for (const ch of h.chunks) {
    for (let j = 0; j < ch.length; j += 1) fn(ch[j]!, idx++);
  }
}
