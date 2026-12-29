/**
 * Opt-in chat compression adapters built on `@aikitstudio/agul-chat/compress`:
 * - `compressedHistory(inner, options)`
 * - `compressedLocalStorageHistory(key, options)`
 * - `createColdTurnArchive(options)` (with `compactAndArchive` + lazy page hydration)
 * - `compressToolPayload` / `decompressToolPayload` (and message-level helpers)
 */

import type { HistoryStore } from '../client/history.js';
import type { ChatMessage, ChatPart, ChatState, ToolPart } from '../model.js';
import type { CompactHistoryOptions } from '../reducer.js';
import {
  shouldKeepCompressed,
  type AdaptiveTransferPolicy,
  type CompressionConfig,
  type CompressionMode,
  type CompressionProfile,
} from './config.js';
import {
  ENVELOPE_TEXT_PREFIX,
  compressEnvelope,
  decodeEnvelopeFromText,
  decompressEnvelope,
  encodeEnvelopeToText,
  resolveCompressionConfig,
  resolveScopeMode,
  utf8Decode,
  utf8Encode,
  type CompressionScope,
  type EnvelopeCodec,
  type EnvelopeCodecPreference,
  type ScopeControlOptions,
} from './envelope.js';
import type { ZstdBackend } from './rulz.js';

const SENTINEL_MSG_ID = '__agul_compressed_history_v1__';
const SENTINEL_PART_NAME = 'agul:compressed-history:v1';

export interface BaseAdapterOptions extends ScopeControlOptions {
  readonly profile?: CompressionProfile;
  readonly config?: CompressionConfig;
  readonly policy?: AdaptiveTransferPolicy;
  readonly codec?: EnvelopeCodecPreference;
  readonly zstd?: ZstdBackend;
}

export interface CompressionAdapterStats {
  readonly saves: number;
  readonly loads: number;
  readonly skippedSaves: number;
  readonly lastCodec: EnvelopeCodec | 'legacy-json';
  readonly lastRawBytes: number;
  readonly lastStoredBytes: number;
  readonly lastRatio: number;
  readonly totalEncodeMs: number;
  readonly totalDecodeMs: number;
}

export interface CompressedHistoryStore extends HistoryStore {
  stats(): CompressionAdapterStats;
}

export interface SyncCompressedHistoryStore extends CompressedHistoryStore {
  load(): ChatMessage[];
  save(messages: ChatMessage[]): void;
}

export interface CompressedHistoryOptions extends BaseAdapterOptions {
  /** Called if a stored compressed frame fails integrity/zip-bomb checks on load. */
  readonly onError?: (error: unknown) => void;
  /** When `true`, rethrow decode/tamper/zip-bomb errors on `load()` instead of returning `[]`. */
  readonly strict?: boolean;
}

export interface CompressedLocalStorageOptions extends CompressedHistoryOptions {
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isCompressedSentinel(messages: readonly ChatMessage[]): string | null {
  if (messages.length !== 1) return null;
  const msg = messages[0]!;
  if (msg.id !== SENTINEL_MSG_ID || msg.role !== 'system' || msg.parts.length !== 1) return null;
  const part = msg.parts[0]!;
  if (
    part.type === 'data' &&
    part.name === SENTINEL_PART_NAME &&
    typeof part.data === 'string' &&
    part.data.startsWith(ENVELOPE_TEXT_PREFIX)
  ) {
    return part.data;
  }
  return null;
}

/**
 * Encode `ChatMessage[]` into a CRC32C-verified `AGUC` binary snapshot.
 */
export function encodeHistorySnapshot(
  messages: readonly ChatMessage[],
  options: BaseAdapterOptions = {},
): Uint8Array {
  const mode = resolveScopeMode(options, 'history');
  const raw = utf8Encode(JSON.stringify(messages));
  return compressEnvelope(raw, {
    mode,
    profile: options.profile,
    config: options.config,
    policy: options.policy,
    codec: options.codec,
    zstd: options.zstd,
  }).bytes;
}

/**
 * Decode and verify a binary `AGUC` history snapshot fail-closed (throws on tamper,
 * invalid schema, or zip-bomb overflow).
 */
export function decodeHistorySnapshot(
  frame: Uint8Array,
  options: Pick<BaseAdapterOptions, 'config' | 'policy' | 'profile' | 'zstd'> & {
    readonly maxDecompressedBytes?: number;
  } = {},
): ChatMessage[] {
  const config = resolveCompressionConfig(options);
  const raw = decompressEnvelope(frame, {
    config,
    maxDecompressedBytes: options.maxDecompressedBytes ?? config.maxDecompressedBytes,
    zstd: options.zstd,
  });
  const parsed: unknown = JSON.parse(utf8Decode(raw));
  if (!Array.isArray(parsed)) {
    throw new TypeError('Decoded history snapshot is not an array');
  }
  return parsed as ChatMessage[];
}

function encodeHistoryTextIfSmaller(
  messages: readonly ChatMessage[],
  options: BaseAdapterOptions,
): {
  readonly text: string;
  readonly compressed: boolean;
  readonly codec: EnvelopeCodec | 'legacy-json';
  readonly rawChars: number;
  readonly storedChars: number;
  readonly encodeMs: number;
} {
  const t0 = nowMs();
  const rawJson = JSON.stringify(messages);
  const rawChars = rawJson.length;
  const mode = resolveScopeMode(options, 'history');
  const config = resolveCompressionConfig(options);

  if (mode === 'off' || rawChars === 0 || (mode === 'auto' && rawChars < config.minBytes)) {
    return {
      text: rawJson,
      compressed: false,
      codec: 'legacy-json',
      rawChars,
      storedChars: rawChars,
      encodeMs: nowMs() - t0,
    };
  }

  const rawBytes = utf8Encode(rawJson);
  const env = compressEnvelope(rawBytes, {
    mode,
    config,
    codec: options.codec,
    zstd: options.zstd,
  });

  if (env.codec === 'raw') {
    return {
      text: rawJson,
      compressed: false,
      codec: 'legacy-json',
      rawChars,
      storedChars: rawChars,
      encodeMs: nowMs() - t0,
    };
  }

  const encodedText = encodeEnvelopeToText(env.bytes);
  // Strict non-expansion on UTF-16 string storage (e.g. localStorage 5 MB quota).
  if (!shouldKeepCompressed(rawChars, encodedText.length, config, mode)) {
    return {
      text: rawJson,
      compressed: false,
      codec: 'legacy-json',
      rawChars,
      storedChars: rawChars,
      encodeMs: nowMs() - t0,
    };
  }

  return {
    text: encodedText,
    compressed: true,
    codec: env.codec,
    rawChars,
    storedChars: encodedText.length,
    encodeMs: nowMs() - t0,
  };
}

/**
 * Wrap any `HistoryStore` with transparent CRC32C-verified compression.
 * - Transparently loads legacy uncompressed `ChatMessage[]`.
 * - Never expands small or incompressible histories (falls back to saving raw `messages`).
 * - Rejects tampered frames and zip-bombs fail-closed.
 */
export function compressedHistory(
  inner: HistoryStore,
  options: CompressedHistoryOptions = {},
): CompressedHistoryStore {
  let saves = 0;
  let loads = 0;
  let skippedSaves = 0;
  let lastCodec: EnvelopeCodec | 'legacy-json' = 'legacy-json';
  let lastRawBytes = 0;
  let lastStoredBytes = 0;
  let totalEncodeMs = 0;
  let totalDecodeMs = 0;

  const decodeLoaded = (loaded: ChatMessage[]): ChatMessage[] => {
    loads += 1;
    const encoded = isCompressedSentinel(loaded);
    if (encoded === null) {
      return loaded;
    }
    const t0 = nowMs();
    try {
      const config = resolveCompressionConfig(options);
      const raw = decodeEnvelopeFromText(encoded, {
        config,
        maxDecompressedBytes: config.maxDecompressedBytes,
        zstd: options.zstd,
      });
      const parsed: unknown = JSON.parse(utf8Decode(raw));
      if (!Array.isArray(parsed)) {
        throw new TypeError('Decoded compressed history payload is not an array');
      }
      totalDecodeMs += nowMs() - t0;
      return parsed as ChatMessage[];
    } catch (err) {
      totalDecodeMs += nowMs() - t0;
      options.onError?.(err);
      if (options.strict) throw err;
      return [];
    }
  };

  return {
    load() {
      const res = inner.load();
      if (res instanceof Promise) {
        return res.then(decodeLoaded);
      }
      return decodeLoaded(res);
    },
    save(messages: ChatMessage[]) {
      saves += 1;
      const encoded = encodeHistoryTextIfSmaller(messages, options);
      totalEncodeMs += encoded.encodeMs;
      lastCodec = encoded.codec;
      lastRawBytes = encoded.rawChars;

      // Account for sentinel JSON wrapper overhead (~110 chars) so wrapped store NEVER expands!
      const sentinelOverhead = 115;
      if (!encoded.compressed || encoded.storedChars + sentinelOverhead >= encoded.rawChars) {
        skippedSaves += 1;
        lastCodec = 'legacy-json';
        lastStoredBytes = encoded.rawChars;
        return inner.save(messages);
      }

      lastStoredBytes = encoded.storedChars + sentinelOverhead;
      const sentinel: ChatMessage = {
        id: SENTINEL_MSG_ID,
        role: 'system',
        parts: [{ type: 'data', name: SENTINEL_PART_NAME, data: encoded.text }],
      };
      return inner.save([sentinel]);
    },
    stats(): CompressionAdapterStats {
      return {
        saves,
        loads,
        skippedSaves,
        lastCodec,
        lastRawBytes,
        lastStoredBytes,
        lastRatio: lastRawBytes === 0 ? 1 : lastStoredBytes / lastRawBytes,
        totalEncodeMs,
        totalDecodeMs,
      };
    },
  };
}

/**
 * Browser `localStorage` history store with transparent CRC32C-verified LZ4/Zstd compression:
 * - Transparently reads legacy raw JSON written by `localStorageHistory(key)`.
 * - Writes `AGUC1:<base64>` ONLY when strictly smaller than raw JSON (never expands).
 * - Fits 3×–6× more ADE conversation turns within a 5 MB `localStorage` quota.
 * - Rejects tampered or zip-bomb payloads fail-closed (never returns corrupted messages).
 */
export function compressedLocalStorageHistory(
  key: string,
  options: CompressedLocalStorageOptions = {},
): SyncCompressedHistoryStore {
  const storage = options.storage ?? globalThis.localStorage;
  let saves = 0;
  let loads = 0;
  let skippedSaves = 0;
  let lastCodec: EnvelopeCodec | 'legacy-json' = 'legacy-json';
  let lastRawBytes = 0;
  let lastStoredBytes = 0;
  let totalEncodeMs = 0;
  let totalDecodeMs = 0;

  return {
    load(): ChatMessage[] {
      loads += 1;
      const t0 = nowMs();
      let stored: string | null | undefined;
      try {
        stored = storage?.getItem(key);
      } catch (err) {
        options.onError?.(err);
        if (options.strict) throw err;
        return [];
      }
      if (!stored) return [];

      try {
        if (stored.startsWith(ENVELOPE_TEXT_PREFIX)) {
          const config = resolveCompressionConfig(options);
          const raw = decodeEnvelopeFromText(stored, {
            config,
            maxDecompressedBytes: config.maxDecompressedBytes,
            zstd: options.zstd,
          });
          const parsed: unknown = JSON.parse(utf8Decode(raw));
          totalDecodeMs += nowMs() - t0;
          if (!Array.isArray(parsed)) {
            throw new TypeError('Decoded localStorage history payload is not an array');
          }
          return parsed as ChatMessage[];
        }
        const parsed: unknown = JSON.parse(stored);
        totalDecodeMs += nowMs() - t0;
        return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
      } catch (err) {
        totalDecodeMs += nowMs() - t0;
        options.onError?.(err);
        if (options.strict) throw err;
        return [];
      }
    },
    save(messages: ChatMessage[]): void {
      saves += 1;
      const encoded = encodeHistoryTextIfSmaller(messages, options);
      totalEncodeMs += encoded.encodeMs;
      lastCodec = encoded.codec;
      lastRawBytes = encoded.rawChars;
      lastStoredBytes = encoded.storedChars;
      if (!encoded.compressed) skippedSaves += 1;
      try {
        storage?.setItem(key, encoded.text);
      } catch (err) {
        options.onError?.(err);
        // storage full or blocked: keep chatting without breaking the session
      }
    },
    stats(): CompressionAdapterStats {
      return {
        saves,
        loads,
        skippedSaves,
        lastCodec,
        lastRawBytes,
        lastStoredBytes,
        lastRatio: lastRawBytes === 0 ? 1 : lastStoredBytes / lastRawBytes,
        totalEncodeMs,
        totalDecodeMs,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Compressed Cold Turn Archive (for S6 10M-token marathons + lazy hydration)
// ---------------------------------------------------------------------------

export interface ColdTurnArchiveOptions extends BaseAdapterOptions {
  /** Number of evicted messages grouped into each compressed cold page (default `8`). */
  readonly pageSize?: number;
  /** Maximum compressed bytes kept in RAM across cold pages before evicting oldest FIFO (default `16 MiB`). */
  readonly maxArchiveBytes?: number;
}

export interface ColdArchivePageMeta {
  readonly index: number;
  readonly messageCount: number;
  readonly rawBytes: number;
  readonly compressedBytes: number;
  readonly codec: EnvelopeCodec;
  readonly firstMessageId: string;
  readonly lastMessageId: string;
}

export interface ColdArchiveStats {
  readonly pages: number;
  readonly archivedMessages: number;
  readonly rawBytes: number;
  readonly compressedBytes: number;
  readonly ratio: number;
  readonly evictedPages: number;
  readonly totalEncodeMs: number;
  readonly totalDecodeMs: number;
}

export interface ColdTurnArchive {
  /** Archive evicted messages into compressed cold pages. Returns total messages archived. */
  archive(messages: readonly ChatMessage[]): number;
  /**
   * Compact `state` using the exact `compactChatHistory` eviction boundary and store evicted
   * turns in compressed cold pages so JS heap stays flat without losing earlier turns.
   */
  compactAndArchive(
    state: ChatState,
    compactOptions?: CompactHistoryOptions,
  ): { readonly state: ChatState; readonly archivedCount: number };
  /** Whether any archived earlier turns are available for lazy hydration (`MessageList.hasEarlier`). */
  hasEarlier(): boolean;
  /** Pop and decompress the most recent archived page (for `MessageList.onLoadEarlier`). */
  hydrateLatestPage(): ChatMessage[];
  /** Non-destructively decompress page at `pageIndex` (`0` = oldest). */
  hydratePage(pageIndex: number): ChatMessage[];
  /** Non-destructively decompress all cold pages in chronological order. */
  hydrateAll(): ChatMessage[];
  /** Inspect compressed page metadata without decompressing. */
  listPages(): readonly ColdArchivePageMeta[];
  /** Return current memory & compression telemetry. */
  stats(): ColdArchiveStats;
  /** Discard all archived pages. */
  clear(): void;
}

interface StoredColdPage {
  readonly frame: Uint8Array;
  readonly messageCount: number;
  readonly rawBytes: number;
  readonly codec: EnvelopeCodec;
  readonly firstMessageId: string;
  readonly lastMessageId: string;
}

function computeCompactionStart(messages: readonly ChatMessage[], options: CompactHistoryOptions = {}): number {
  const maxMessages = options.maxMessages ?? 40;
  const maxTotalChars = options.maxTotalChars ?? 2_000_000;
  if (messages.length <= 2) return 0;

  let start = Math.max(0, messages.length - maxMessages);
  let chars = 0;
  for (let i = messages.length - 1; i >= start; i -= 1) {
    const parts = messages[i]!.parts;
    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p]!;
      if (part.type === 'text' || part.type === 'reasoning') chars += part.text.length;
      else if (part.type === 'tool') chars += part.inputText.length;
    }
    if (chars > maxTotalChars && i < messages.length - 2) {
      start = i + 1;
      break;
    }
  }
  return start;
}

/**
 * Create a bounded-RAM compressed cold turn archive for long-running ADE marathons.
 * Evicted turns are packed into CRC32C-verified LZ4/Zstd pages and hydrated lazily on scroll-up.
 */
export function createColdTurnArchive(options: ColdTurnArchiveOptions = {}): ColdTurnArchive {
  const pageSize = options.pageSize ?? 8;
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) {
    throw new RangeError('ColdTurnArchive pageSize must be a positive integer');
  }
  const maxArchiveBytes = options.maxArchiveBytes ?? 16 * 1024 * 1024;
  if (maxArchiveBytes !== Number.POSITIVE_INFINITY && (!Number.isSafeInteger(maxArchiveBytes) || maxArchiveBytes <= 0)) {
    throw new RangeError('ColdTurnArchive maxArchiveBytes must be a positive integer or Infinity');
  }

  const pages: StoredColdPage[] = [];
  let totalRawBytes = 0;
  let totalCompressedBytes = 0;
  let totalArchivedMessages = 0;
  let evictedPages = 0;
  let totalEncodeMs = 0;
  let totalDecodeMs = 0;

  const decodeStoredPage = (page: StoredColdPage): ChatMessage[] => {
    const t0 = nowMs();
    const config = resolveCompressionConfig(options);
    const raw = decompressEnvelope(page.frame, {
      config,
      maxDecompressedBytes: config.maxDecompressedBytes,
      zstd: options.zstd,
    });
    const parsed: unknown = JSON.parse(utf8Decode(raw));
    totalDecodeMs += nowMs() - t0;
    if (!Array.isArray(parsed)) {
      throw new TypeError('Corrupted cold archive page: expected ChatMessage[]');
    }
    return parsed as ChatMessage[];
  };

  const archiveBatch = (messages: readonly ChatMessage[]): number => {
    if (messages.length === 0) return 0;
    const mode = resolveScopeMode(options, 'cold-archive');
    const config = resolveCompressionConfig(options);
    let archived = 0;

    for (let i = 0; i < messages.length; i += pageSize) {
      const slice = messages.slice(i, i + pageSize);
      const t0 = nowMs();
      const raw = utf8Encode(JSON.stringify(slice));
      const res = compressEnvelope(raw, {
        mode,
        config,
        codec: options.codec,
        zstd: options.zstd,
      });
      totalEncodeMs += nowMs() - t0;

      const page: StoredColdPage = {
        frame: res.bytes,
        messageCount: slice.length,
        rawBytes: res.rawBytes,
        codec: res.codec,
        firstMessageId: slice[0]!.id,
        lastMessageId: slice[slice.length - 1]!.id,
      };
      pages.push(page);
      totalRawBytes += page.rawBytes;
      totalCompressedBytes += page.frame.length;
      totalArchivedMessages += page.messageCount;
      archived += page.messageCount;

      while (totalCompressedBytes > maxArchiveBytes && pages.length > 1) {
        const dropped = pages.shift()!;
        totalRawBytes -= dropped.rawBytes;
        totalCompressedBytes -= dropped.frame.length;
        totalArchivedMessages -= dropped.messageCount;
        evictedPages += 1;
      }
    }
    return archived;
  };

  return {
    archive: archiveBatch,
    compactAndArchive(state: ChatState, compactOptions?: CompactHistoryOptions) {
      const start = computeCompactionStart(state.messages, compactOptions);
      if (start === 0) return { state, archivedCount: 0 };
      const evicted = state.messages.slice(0, start);
      const archivedCount = archiveBatch(evicted);
      return {
        state: { ...state, messages: state.messages.slice(start) },
        archivedCount,
      };
    },
    hasEarlier(): boolean {
      return pages.length > 0;
    },
    hydrateLatestPage(): ChatMessage[] {
      const page = pages.pop();
      if (!page) return [];
      totalRawBytes -= page.rawBytes;
      totalCompressedBytes -= page.frame.length;
      totalArchivedMessages -= page.messageCount;
      return decodeStoredPage(page);
    },
    hydratePage(pageIndex: number): ChatMessage[] {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pages.length) {
        throw new RangeError(`Cold archive page index ${pageIndex} out of bounds (0..${pages.length})`);
      }
      return decodeStoredPage(pages[pageIndex]!);
    },
    hydrateAll(): ChatMessage[] {
      const out: ChatMessage[] = [];
      for (const page of pages) {
        const msgs = decodeStoredPage(page);
        for (let i = 0; i < msgs.length; i += 1) {
          out.push(msgs[i]!);
        }
      }
      return out;
    },
    listPages(): readonly ColdArchivePageMeta[] {
      return pages.map((p, index) => ({
        index,
        messageCount: p.messageCount,
        rawBytes: p.rawBytes,
        compressedBytes: p.frame.length,
        codec: p.codec,
        firstMessageId: p.firstMessageId,
        lastMessageId: p.lastMessageId,
      }));
    },
    stats(): ColdArchiveStats {
      return {
        pages: pages.length,
        archivedMessages: totalArchivedMessages,
        rawBytes: totalRawBytes,
        compressedBytes: totalCompressedBytes,
        ratio: totalRawBytes === 0 ? 1 : totalCompressedBytes / totalRawBytes,
        evictedPages,
        totalEncodeMs,
        totalDecodeMs,
      };
    },
    clear(): void {
      pages.length = 0;
      totalRawBytes = 0;
      totalCompressedBytes = 0;
      totalArchivedMessages = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Large Collapsed Tool Payload Compression (diffs / build logs / file dumps)
// ---------------------------------------------------------------------------

export interface CompressedToolPayload {
  readonly __agulCompressed: 'v1';
  readonly codec: EnvelopeCodec;
  readonly rawBytes: number;
  readonly encodedBytes: number;
  readonly data: Uint8Array | string;
}

export interface ToolPayloadCompressOptions extends BaseAdapterOptions {
  /** Minimum serialized JSON byte length before `'auto'` mode compresses (default `1024`). */
  readonly minBytes?: number;
  /** Wire encoding: `'binary'` (`Uint8Array`, zero base64 overhead in RAM) or `'base64'` (JSON-safe). */
  readonly encoding?: 'binary' | 'base64';
}

export interface ToolPayloadDecompressOptions {
  readonly config?: CompressionConfig;
  readonly maxDecompressedBytes?: number;
  readonly zstd?: ZstdBackend;
}

/** Type guard for a compressed tool payload produced by `compressToolPayload`. */
export function isCompressedToolPayload(value: unknown): value is CompressedToolPayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.__agulCompressed === 'v1' &&
    typeof v.codec === 'string' &&
    typeof v.rawBytes === 'number' &&
    typeof v.encodedBytes === 'number' &&
    (v.data instanceof Uint8Array || typeof v.data === 'string')
  );
}

/**
 * Compress a large tool input/output payload (e.g. collapsed git diff or test output).
 * Returns the original `value` untouched when compression is off, below `minBytes`, or would expand.
 */
export function compressToolPayload<T>(
  value: T,
  options: ToolPayloadCompressOptions = {},
): T | CompressedToolPayload {
  if (value === undefined || isCompressedToolPayload(value)) return value;
  const mode = resolveScopeMode(options, 'tool-payload');
  if (mode === 'off') return value;

  const baseConfig = resolveCompressionConfig(options);
  const minBytes = options.minBytes ?? Math.max(baseConfig.minBytes, 1024);
  const config: CompressionConfig =
    minBytes === baseConfig.minBytes ? baseConfig : { ...baseConfig, minBytes };

  const json = JSON.stringify(value);
  if (json === undefined) return value;
  const raw = utf8Encode(json);
  if (mode === 'auto' && raw.length < config.minBytes) return value;

  const env = compressEnvelope(raw, {
    mode,
    config,
    codec: options.codec,
    zstd: options.zstd,
  });
  if (env.codec === 'raw') return value;

  const encoding = options.encoding ?? 'binary';
  if (encoding === 'base64') {
    const text = encodeEnvelopeToText(env.bytes);
    if (!shouldKeepCompressed(json.length, text.length, config, mode)) {
      return value;
    }
    return {
      __agulCompressed: 'v1',
      codec: env.codec,
      rawBytes: env.rawBytes,
      encodedBytes: text.length,
      data: text,
    };
  }

  if (!shouldKeepCompressed(raw.length, env.bytes.length, config, mode)) {
    return value;
  }
  return {
    __agulCompressed: 'v1',
    codec: env.codec,
    rawBytes: env.rawBytes,
    encodedBytes: env.bytes.length,
    data: env.bytes,
  };
}

/**
 * Decompress a `CompressedToolPayload` back to its exact original JSON value (or return
 * uncompressed values transparently). Fails closed on CRC32C tamper or zip-bomb overflow.
 */
export function decompressToolPayload<T = unknown>(
  payload: T | CompressedToolPayload,
  options: ToolPayloadDecompressOptions = {},
): T {
  if (!isCompressedToolPayload(payload)) return payload;
  const raw =
    typeof payload.data === 'string'
      ? decodeEnvelopeFromText(payload.data, options)
      : decompressEnvelope(payload.data, options);
  return JSON.parse(utf8Decode(raw)) as T;
}

/**
 * Compress large terminal tool outputs inside a `ChatMessage` (structural-sharing: returns the
 * original `message` reference when no tool output qualified for compression).
 */
export function compressMessageToolPayloads(
  message: ChatMessage,
  options: ToolPayloadCompressOptions = {},
): ChatMessage {
  let changed = false;
  const nextParts: ChatPart[] = [];
  for (let i = 0; i < message.parts.length; i += 1) {
    const part = message.parts[i]!;
    if (part.type === 'tool' && part.output !== undefined && !isCompressedToolPayload(part.output)) {
      const nextOutput = compressToolPayload(part.output, options);
      if (nextOutput !== part.output) {
        nextParts.push({ ...part, output: nextOutput } as ToolPart);
        changed = true;
        continue;
      }
    }
    nextParts.push(part);
  }
  return changed ? { ...message, parts: nextParts } : message;
}

/**
 * Restore any compressed tool outputs inside a `ChatMessage` (structural-sharing).
 */
export function decompressMessageToolPayloads(
  message: ChatMessage,
  options: ToolPayloadDecompressOptions = {},
): ChatMessage {
  let changed = false;
  const nextParts: ChatPart[] = [];
  for (let i = 0; i < message.parts.length; i += 1) {
    const part = message.parts[i]!;
    if (part.type === 'tool' && isCompressedToolPayload(part.output)) {
      nextParts.push({ ...part, output: decompressToolPayload(part.output, options) } as ToolPart);
      changed = true;
      continue;
    }
    nextParts.push(part);
  }
  return changed ? { ...message, parts: nextParts } : message;
}

export type { CompressionMode, CompressionScope };
