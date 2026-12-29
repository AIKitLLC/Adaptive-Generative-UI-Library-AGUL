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
 * Clones the chunk directory and each touched 64-element leaf AT MOST ONCE per frame batch.
 */
export interface PartsDraft {
  get(index: number): ChatPart | undefined;
  set(index: number, item: ChatPart): void;
  finish(): ChatPart[];
}

export function createPartsDraft(parts: ChatPart[]): PartsDraft {
  const h = unwrap(parts);
  if (!h) {
    let arr: ChatPart[] | undefined;
    return {
      get: (i) => (arr ?? parts)[i],
      set: (i, item) => {
        (arr ??= parts.slice())[i] = item;
      },
      finish: () => arr ?? parts,
    };
  }
  let chunks: ChatPart[][] | undefined;
  let dirty: Set<number> | undefined;
  return {
    get: (i) => (i >= 0 && i < h.len ? (chunks ?? h.chunks)[i >> SHIFT]![i & MASK] : undefined),
    set: (i, item) => {
      const ci = i >> SHIFT;
      chunks ??= h.chunks.slice();
      dirty ??= new Set();
      if (!dirty.has(ci)) {
        chunks[ci] = chunks[ci]!.slice();
        dirty.add(ci);
      }
      chunks[ci]![i & MASK] = item;
    },
    finish: () => (chunks ? wrap(chunks, h.len) : parts),
  };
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
