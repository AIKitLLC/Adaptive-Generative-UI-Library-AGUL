import { parsePartialJson } from './tools.js';

/** Recursive partial view of a streaming structured JSON object. */
export type DeepPartial<T> = T extends readonly (infer U)[]
  ? DeepPartial<U>[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** Lightweight zero-dependency structural schema used to allowlist and type-guard streaming fields. */
export interface PartialObjectSchema {
  readonly type?: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  readonly properties?: Readonly<Record<string, PartialObjectSchema>>;
  readonly items?: PartialObjectSchema;
  /** When `properties` is defined, undeclared keys are stripped unless `allowAdditionalProperties: true`. */
  readonly allowAdditionalProperties?: boolean;
}

export interface PartialObjectMeta {
  readonly done: boolean;
  readonly bytes: number;
  readonly deltas: number;
  readonly overflowed: boolean;
}

export interface PartialObjectSnapshot<T> extends PartialObjectMeta {
  readonly value: DeepPartial<T> | undefined;
  readonly disposed: boolean;
}

export interface PartialObjectStreamOptions<T> {
  /** Optional structural field allowlist & type filter (drops undeclared keys & proto keys). */
  readonly schema?: PartialObjectSchema;
  /** Maximum UTF-8 bytes accepted across the stream (default: 262_144 = 256 KiB). */
  readonly maxBytes?: number;
  /** Maximum container nesting depth (default: 32). */
  readonly maxDepth?: number;
  /** Maximum `push()` deltas accepted before failing closed (default: 100_000). */
  readonly maxDeltas?: number;
  /** Optional listener invoked whenever the parsed partial object changes. */
  readonly onUpdate?: (value: DeepPartial<T>, meta: PartialObjectMeta) => void;
}

export interface PartialObjectStream<T> {
  /** Append a streaming JSON delta and return the latest sanitized `DeepPartial<T>`. */
  push(delta: string): DeepPartial<T> | undefined;
  /** Finalize the stream and perform one strict parse pass against the buffered payload. */
  complete(): DeepPartial<T> | undefined;
  /** Latest sanitized partial object value (or `undefined` if not yet parseable / disposed). */
  getValue(): DeepPartial<T> | undefined;
  /** Snapshot of stream value, progress counters, and overflow/disposal flags. */
  getSnapshot(): PartialObjectSnapshot<T>;
  /** Subscribe to value updates; returns an idempotent unsubscribe function. */
  subscribe(listener: (value: DeepPartial<T> | undefined, meta: PartialObjectMeta) => void): () => void;
  /** Reset buffers and counters for reuse without detaching subscribers. */
  reset(): void;
  /** Release all buffered strings, parsed values, and listeners (idempotent). */
  dispose(): void;
}

const DEFAULT_MAX_BYTES = 262_144;
const DEFAULT_MAX_DEPTH = 32;
const DEFAULT_MAX_DELTAS = 100_000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function utf8ByteLength(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Recursively strips prototype-pollution keys (`__proto__`, `constructor`, `prototype`),
 * enforces `maxDepth`, and applies optional `PartialObjectSchema` field allowlisting & type checks.
 */
export function sanitizePartialObject(
  value: unknown,
  schema?: PartialObjectSchema,
  maxDepth = DEFAULT_MAX_DEPTH,
  depth = 0,
): unknown {
  if (depth > maxDepth) return undefined;
  if (value === null) {
    return !schema?.type || schema.type === 'null' ? null : undefined;
  }
  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') {
    return !schema?.type || schema.type === kind ? value : undefined;
  }
  if (kind === 'number') {
    if (!Number.isFinite(value)) return undefined;
    return !schema?.type || schema.type === 'number' ? value : undefined;
  }
  if (Array.isArray(value)) {
    if (schema?.type && schema.type !== 'array') return undefined;
    const itemSchema = schema?.items;
    const out: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const clean = sanitizePartialObject(value[i], itemSchema, maxDepth, depth + 1);
      if (clean !== undefined) out.push(clean);
    }
    return out;
  }
  if (kind === 'object') {
    if (schema?.type && schema.type !== 'object') return undefined;
    const src = value as Record<string, unknown>;
    const props = schema?.properties;
    const allowExtra = props ? schema.allowAdditionalProperties === true : true;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(src)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      const hasDeclared = props !== undefined && Object.hasOwn(props, key);
      if (props && !hasDeclared && !allowExtra) continue;
      const childSchema = hasDeclared ? props[key] : undefined;
      const clean = sanitizePartialObject(src[key], childSchema, maxDepth, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  return undefined;
}

/**
 * Streaming partial JSON object parser (`S27`) built on UTF-8-bounded zero-throw `parsePartialJson`.
 * Enforces strict UTF-8 byte caps, nesting depth caps, delta caps, prototype-key rejection, and
 * optional structural field allowlisting with leak-free `dispose()`.
 */
export function createPartialObjectStream<T extends object = Record<string, unknown>>(
  options: PartialObjectStreamOptions<T> = {},
): PartialObjectStream<T> {
  const schema = options.schema;
  const maxBytes = Math.max(1, Math.floor(options.maxBytes ?? DEFAULT_MAX_BYTES));
  const maxDepth = Math.max(1, Math.floor(options.maxDepth ?? DEFAULT_MAX_DEPTH));
  const maxDeltas = Math.max(1, Math.floor(options.maxDeltas ?? DEFAULT_MAX_DELTAS));

  let onUpdate = options.onUpdate;
  const listeners = new Set<(value: DeepPartial<T> | undefined, meta: PartialObjectMeta) => void>();
  let chunks: string[] = [];
  let bufferedText = '';
  let dirty = false;
  let bytes = 0;
  let deltas = 0;
  let done = false;
  let overflowed = false;
  let disposed = false;
  let current: DeepPartial<T> | undefined;

  const getBuffer = (): string => {
    if (dirty) {
      bufferedText = chunks.length === 1 ? chunks[0]! : chunks.join('');
      chunks = bufferedText ? [bufferedText] : [];
      dirty = false;
    }
    return bufferedText;
  };

  const emit = (val: DeepPartial<T> | undefined) => {
    const meta: PartialObjectMeta = { done, bytes, deltas, overflowed };
    if (val !== undefined) onUpdate?.(val, meta);
    for (const fn of listeners) fn(val, meta);
  };

  return {
    push(delta: string): DeepPartial<T> | undefined {
      if (disposed || done || overflowed || delta.length === 0) return current;
      if (deltas >= maxDeltas) {
        overflowed = true;
        chunks = [];
        bufferedText = '';
        dirty = false;
        return current;
      }
      const nextBytes = bytes + utf8ByteLength(delta);
      if (nextBytes > maxBytes) {
        overflowed = true;
        chunks = [];
        bufferedText = '';
        dirty = false;
        return current;
      }
      deltas += 1;
      bytes = nextBytes;
      chunks.push(delta);
      dirty = true;

      const parsed = parsePartialJson(getBuffer(), { maxBytes, maxDepth });
      if (parsed !== undefined) {
        const sanitized = sanitizePartialObject(parsed, schema, maxDepth);
        if (sanitized !== undefined) {
          current = sanitized as DeepPartial<T>;
          emit(current);
        }
      }
      return current;
    },

    complete(): DeepPartial<T> | undefined {
      if (disposed) return undefined;
      done = true;
      if (!overflowed && bytes > 0) {
        const parsed = parsePartialJson(getBuffer(), { maxBytes, maxDepth });
        if (parsed !== undefined) {
          const sanitized = sanitizePartialObject(parsed, schema, maxDepth);
          if (sanitized !== undefined) {
            current = sanitized as DeepPartial<T>;
          }
        }
      }
      // Release raw string buffer once complete so heap retains only the final object
      chunks = [];
      bufferedText = '';
      dirty = false;
      emit(current);
      return current;
    },

    getValue(): DeepPartial<T> | undefined {
      return disposed ? undefined : current;
    },

    getSnapshot(): PartialObjectSnapshot<T> {
      return {
        value: disposed ? undefined : current,
        done,
        bytes,
        deltas,
        overflowed,
        disposed,
      };
    },

    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset(): void {
      if (disposed) return;
      chunks = [];
      bufferedText = '';
      dirty = false;
      bytes = 0;
      deltas = 0;
      done = false;
      overflowed = false;
      current = undefined;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      chunks = [];
      bufferedText = '';
      dirty = false;
      current = undefined;
      onUpdate = undefined;
      listeners.clear();
    },
  };
}
