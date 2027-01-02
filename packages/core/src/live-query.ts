/**
 * `@aikitstudio/agul-core/live-query` (`S30`):
 * 1. Lossless, bounded, injection-safe URL table query codec (`encodeTableQuery` / `decodeTableQuery`).
 * 2. Leak-free bounded pub/sub invalidation channel (`createLiveChannel`).
 * Zero runtime dependencies; Browser, Node, and Hermes safe.
 */

export type SortDirection = 'asc' | 'desc';

export interface TableSort {
  readonly field: string;
  readonly dir: SortDirection;
}

export type TableFilterOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in';

export interface TableFilter {
  readonly field: string;
  readonly op: TableFilterOp;
  readonly value: string | readonly string[];
}

export interface TableQueryState {
  readonly page?: number;
  readonly limit?: number;
  readonly search?: string;
  readonly sort?: readonly TableSort[];
  readonly filters?: readonly TableFilter[];
}

export interface TableQueryCodecOptions {
  /** Maximum encoded/decoded query string length in chars (default: 4096). */
  readonly maxUrlLength?: number;
  /** Maximum page number accepted (default: 100_000). */
  readonly maxPage?: number;
  /** Maximum page size accepted (default: 500). */
  readonly maxLimit?: number;
  /** Maximum search string length (default: 256). */
  readonly maxSearchLength?: number;
  /** Maximum sort clauses (default: 8). */
  readonly maxSorts?: number;
  /** Maximum filter clauses (default: 32). */
  readonly maxFilters?: number;
  /** Maximum field identifier length (default: 64). */
  readonly maxFieldLength?: number;
  /** Maximum filter value length (default: 256). */
  readonly maxValueLength?: number;
  /** Maximum items inside an `in` filter value (default: 32). */
  readonly maxInValues?: number;
  /** Optional strict allowlist of permitted sort/filter field names. */
  readonly allowedFields?: readonly string[];
}

const FORBIDDEN_FIELDS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_OPS = new Set<TableFilterOp>(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'in']);
const DIGITS_RE = /^\d+$/;

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

function stripControlChars(s: string): string {
  if (!hasControlChars(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) out += s[i]!;
  }
  return out;
}

function isSafeField(field: string, maxFieldLength: number, allowed?: Set<string>): boolean {
  if (field.length === 0 || field.length > maxFieldLength) return false;
  if (FORBIDDEN_FIELDS.has(field)) return false;
  if (hasControlChars(field)) return false;
  // Reject delimiter/whitespace characters in field names
  for (let i = 0; i < field.length; i += 1) {
    const c = field.charCodeAt(i);
    if (c === 32 || c === 44 /* , */ || c === 58 /* : */ || c === 124 /* | */ || c === 38 /* & */ || c === 61 /* = */) {
      return false;
    }
  }
  if (allowed && !allowed.has(field)) return false;
  return true;
}

function safeDecode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function resolveCodecLimits(opts: TableQueryCodecOptions) {
  return {
    maxUrlLength: Math.max(64, Math.floor(opts.maxUrlLength ?? 4096)),
    maxPage: Math.max(1, Math.floor(opts.maxPage ?? 100_000)),
    maxLimit: Math.max(1, Math.floor(opts.maxLimit ?? 500)),
    maxSearchLength: Math.max(1, Math.floor(opts.maxSearchLength ?? 256)),
    maxSorts: Math.max(0, Math.floor(opts.maxSorts ?? 8)),
    maxFilters: Math.max(0, Math.floor(opts.maxFilters ?? 32)),
    maxFieldLength: Math.max(1, Math.floor(opts.maxFieldLength ?? 64)),
    maxValueLength: Math.max(1, Math.floor(opts.maxValueLength ?? 256)),
    maxInValues: Math.max(1, Math.floor(opts.maxInValues ?? 32)),
    allowed: opts.allowedFields ? new Set(opts.allowedFields) : undefined,
  };
}

/**
 * Encodes a `TableQueryState` into a deterministic, lossless, injection-safe URL query string
 * (without leading `?`). Rejects prototype-pollution keys, strips control characters, and enforces
 * bounded counts/lengths.
 */
export function encodeTableQuery(state: TableQueryState, options: TableQueryCodecOptions = {}): string {
  const lim = resolveCodecLimits(options);
  const params = new URLSearchParams();

  if (state.page !== undefined && Number.isInteger(state.page) && state.page >= 1 && state.page <= lim.maxPage) {
    params.append('page', String(state.page));
  }
  if (state.limit !== undefined && Number.isInteger(state.limit) && state.limit >= 1 && state.limit <= lim.maxLimit) {
    params.append('limit', String(state.limit));
  }
  if (typeof state.search === 'string') {
    const clean = stripControlChars(state.search).slice(0, lim.maxSearchLength);
    if (clean.length > 0) {
      params.append('q', clean);
    }
  }
  if (Array.isArray(state.sort) && state.sort.length > 0 && lim.maxSorts > 0) {
    const encodedSorts: string[] = [];
    for (let i = 0; i < state.sort.length && encodedSorts.length < lim.maxSorts; i += 1) {
      const s = state.sort[i];
      if (!s || (s.dir !== 'asc' && s.dir !== 'desc')) continue;
      if (!isSafeField(s.field, lim.maxFieldLength, lim.allowed)) continue;
      encodedSorts.push(`${encodeURIComponent(s.field)}:${s.dir}`);
    }
    if (encodedSorts.length > 0) {
      params.append('sort', encodedSorts.join(','));
    }
  }
  if (Array.isArray(state.filters) && state.filters.length > 0 && lim.maxFilters > 0) {
    let added = 0;
    for (let i = 0; i < state.filters.length && added < lim.maxFilters; i += 1) {
      const f = state.filters[i];
      if (!f || !VALID_OPS.has(f.op)) continue;
      if (!isSafeField(f.field, lim.maxFieldLength, lim.allowed)) continue;
      const encField = encodeURIComponent(f.field);
      if (f.op === 'in') {
        const arr = Array.isArray(f.value) ? f.value : [f.value];
        const items: string[] = [];
        for (let j = 0; j < arr.length && items.length < lim.maxInValues; j += 1) {
          if (typeof arr[j] !== 'string') continue;
          const clean = stripControlChars(arr[j]!).slice(0, lim.maxValueLength);
          items.push(encodeURIComponent(clean));
        }
        params.append('f', `${encField}:in:${items.join(',')}`);
        added += 1;
      } else if (typeof f.value === 'string') {
        const clean = stripControlChars(f.value).slice(0, lim.maxValueLength);
        params.append('f', `${encField}:${f.op}:${encodeURIComponent(clean)}`);
        added += 1;
      }
    }
  }

  const encoded = params.toString();
  if (encoded.length > lim.maxUrlLength) {
    throw new RangeError(`Encoded table query exceeds maxUrlLength (${encoded.length} > ${lim.maxUrlLength})`);
  }
  return encoded;
}

/**
 * Decodes a URL query string (or `URLSearchParams`) into a sanitized, bounded `TableQueryState`.
 * Fails closed on oversized payloads, malformed percent-encoding, prototype keys, and control chars.
 */
export function decodeTableQuery(
  input: string | URLSearchParams,
  options: TableQueryCodecOptions = {},
): TableQueryState {
  const lim = resolveCodecLimits(options);
  let params: URLSearchParams;
  if (typeof input === 'string') {
    const rawStr = input.startsWith('?') ? input.slice(1) : input;
    if (rawStr.length === 0 || rawStr.length > lim.maxUrlLength) return {};
    // Pre-check malformed percent escapes in raw string (e.g. %ZZ) per parameter
    params = new URLSearchParams();
    const pairs = rawStr.split('&');
    for (let i = 0; i < pairs.length; i += 1) {
      const pair = pairs[i]!;
      if (pair.length === 0) continue;
      const eq = pair.indexOf('=');
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      const rawVal = eq === -1 ? '' : pair.slice(eq + 1);
      const dk = safeDecode(rawKey.replace(/\+/g, ' '));
      const dv = safeDecode(rawVal.replace(/\+/g, ' '));
      if (dk !== null && dv !== null) params.append(dk, dv);
    }
  } else {
    const serialized = input.toString();
    if (serialized.length === 0 || serialized.length > lim.maxUrlLength) return {};
    params = input;
  }

  let page: number | undefined;
  let limit: number | undefined;
  let search: string | undefined;
  const sorts: TableSort[] = [];
  const filters: TableFilter[] = [];

  for (const [key, val] of params.entries()) {
    if (key === 'page' && page === undefined && DIGITS_RE.test(val)) {
      const n = Number(val);
      if (Number.isSafeInteger(n) && n >= 1 && n <= lim.maxPage) page = n;
    } else if (key === 'limit' && limit === undefined && DIGITS_RE.test(val)) {
      const n = Number(val);
      if (Number.isSafeInteger(n) && n >= 1 && n <= lim.maxLimit) limit = n;
    } else if (key === 'q' && search === undefined) {
      const clean = stripControlChars(val).slice(0, lim.maxSearchLength);
      if (clean.length > 0) search = clean;
    } else if (key === 'sort' && sorts.length < lim.maxSorts) {
      const chunks = val.split(',');
      for (let j = 0; j < chunks.length && sorts.length < lim.maxSorts; j += 1) {
        const c = chunks[j]!;
        const sep = c.indexOf(':');
        if (sep <= 0) continue;
        const field = safeDecode(c.slice(0, sep));
        const dir = c.slice(sep + 1);
        if (field !== null && (dir === 'asc' || dir === 'desc') && isSafeField(field, lim.maxFieldLength, lim.allowed)) {
          sorts.push({ field, dir });
        }
      }
    } else if (key === 'f' && filters.length < lim.maxFilters) {
      const c1 = val.indexOf(':');
      if (c1 <= 0) continue;
      const c2 = val.indexOf(':', c1 + 1);
      if (c2 <= c1 + 1) continue;
      const field = safeDecode(val.slice(0, c1));
      const op = val.slice(c1 + 1, c2) as TableFilterOp;
      const rawVal = val.slice(c2 + 1);
      if (field === null || !VALID_OPS.has(op) || !isSafeField(field, lim.maxFieldLength, lim.allowed)) continue;
      if (op === 'in') {
        const items: string[] = [];
        if (rawVal.length > 0) {
          const rawItems = rawVal.split(',');
          for (let j = 0; j < rawItems.length && items.length < lim.maxInValues; j += 1) {
            const dec = safeDecode(rawItems[j]!);
            if (dec !== null) items.push(stripControlChars(dec).slice(0, lim.maxValueLength));
          }
        }
        filters.push({ field, op, value: items });
      } else {
        const dec = safeDecode(rawVal);
        if (dec !== null) {
          filters.push({ field, op, value: stripControlChars(dec).slice(0, lim.maxValueLength) });
        }
      }
    }
  }

  return {
    ...(page !== undefined ? { page } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(search !== undefined ? { search } : {}),
    ...(sorts.length > 0 ? { sort: sorts } : {}),
    ...(filters.length > 0 ? { filters } : {}),
  };
}

export type LiveAction = 'created' | 'updated' | 'deleted' | 'invalidated';

export interface LiveEvent<T = unknown> {
  readonly channel: string;
  readonly resource: string;
  readonly action: LiveAction;
  readonly ids?: readonly string[];
  readonly payload?: T;
  readonly seq: number;
}

export interface LiveEventInput<T = unknown> {
  readonly channel: string;
  readonly resource: string;
  readonly action: LiveAction;
  readonly ids?: readonly string[];
  readonly payload?: T;
}

export interface LiveSubscriptionFilter {
  readonly channel?: string;
  readonly resource?: string;
}

export interface LiveChannelOptions {
  /** Hard cap on concurrent active subscribers (default: 128). */
  readonly maxSubscribers?: number;
  /** Coalesce publishes into a microtask batch when true (default: false — synchronous delivery). */
  readonly batch?: boolean;
  /** Optional error hook so a throwing listener never breaks sibling subscribers. */
  readonly onError?: (error: unknown) => void;
}

export interface LiveChannel<T = unknown> {
  subscribe(listener: (event: LiveEvent<T>) => void, filter?: LiveSubscriptionFilter): () => void;
  publish(input: LiveEventInput<T>): number;
  flush(): void;
  subscriberCount(): number;
  isDisposed(): boolean;
  dispose(): void;
}

interface SubscriptionEntry<T> {
  readonly listener: (event: LiveEvent<T>) => void;
  readonly channel?: string;
  readonly resource?: string;
}

/**
 * Creates a leak-free, bounded pub/sub invalidation channel (`S30`) for live data-table sync.
 * Enforces `maxSubscribers`, deduplicates identical subscriptions, isolates listener errors, and
 * releases all references deterministically on `dispose()`.
 */
export function createLiveChannel<T = unknown>(options: LiveChannelOptions = {}): LiveChannel<T> {
  const maxSubscribers = Math.max(1, Math.floor(options.maxSubscribers ?? 128));
  const batchMode = options.batch === true;
  let onError = options.onError;

  const subs = new Set<SubscriptionEntry<T>>();
  const byListener = new Map<(event: LiveEvent<T>) => void, SubscriptionEntry<T>>();
  let pending: LiveEvent<T>[] = [];
  let scheduled = false;
  let seq = 0;
  let disposed = false;

  const deliver = (event: LiveEvent<T>) => {
    for (const entry of subs) {
      if (entry.channel !== undefined && entry.channel !== event.channel) continue;
      if (entry.resource !== undefined && entry.resource !== event.resource) continue;
      try {
        entry.listener(event);
      } catch (err) {
        onError?.(err);
      }
    }
  };

  const flush = () => {
    scheduled = false;
    if (disposed || pending.length === 0) {
      pending = [];
      return;
    }
    const batch = pending;
    pending = [];
    for (let i = 0; i < batch.length; i += 1) {
      if (disposed) break;
      deliver(batch[i]!);
    }
  };

  return {
    subscribe(listener, filter) {
      if (disposed) return () => {};
      const existing = byListener.get(listener);
      if (existing) {
        if (existing.channel === filter?.channel && existing.resource === filter?.resource) {
          return () => {
            if (byListener.get(listener) === existing) {
              byListener.delete(listener);
              subs.delete(existing);
            }
          };
        }
        subs.delete(existing);
        byListener.delete(listener);
      }
      if (subs.size >= maxSubscribers) {
        throw new RangeError(`LiveChannel subscriber cap exceeded (maxSubscribers=${maxSubscribers})`);
      }
      const entry: SubscriptionEntry<T> = {
        listener,
        channel: filter?.channel,
        resource: filter?.resource,
      };
      subs.add(entry);
      byListener.set(listener, entry);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        subs.delete(entry);
        if (byListener.get(listener) === entry) byListener.delete(listener);
      };
    },

    publish(input) {
      if (disposed) return 0;
      seq += 1;
      const event: LiveEvent<T> = {
        channel: input.channel,
        resource: input.resource,
        action: input.action,
        ...(input.ids ? { ids: input.ids } : {}),
        ...(input.payload !== undefined ? { payload: input.payload } : {}),
        seq,
      };
      if (batchMode) {
        pending.push(event);
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(flush);
        }
      } else {
        deliver(event);
      }
      return seq;
    },

    flush,

    subscriberCount() {
      return subs.size;
    },

    isDisposed() {
      return disposed;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      subs.clear();
      byListener.clear();
      pending = [];
      scheduled = false;
      onError = undefined;
    },
  };
}
