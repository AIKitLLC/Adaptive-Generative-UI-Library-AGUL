/**
 * Wire-compatible port of `rul-sqlite` (`crates/columns/src/codec.rs`) compression profiles,
 * validated memory-bounded configuration, and EWMA `AdaptiveTransferPolicy`.
 */

/** Default dictionary-free Zstd compression level (`Balanced` preset). */
export const ZSTD_LEVEL = 3;
/** Minimum valid Zstd compression level when compression is enabled. */
export const ZSTD_MIN_LEVEL = 1;
/** Maximum valid Zstd compression level. */
export const ZSTD_MAX_LEVEL = 22;
/** Minimum configurable Zstd `WindowLog` (`1 KiB`). */
export const ZSTD_MIN_WINDOW_LOG = 10;
/** Maximum configurable Zstd `WindowLog` (`128 MiB`). */
export const ZSTD_MAX_WINDOW_LOG = 27;
/** Default max single-entry in-memory buffer (`8 MiB`). */
export const DEFAULT_MAX_ENTRY_BUFFER_BYTES = 8 * 1024 * 1024;
/** Default max decompressed payload size guard (`256 MiB`, zip-bomb protection). */
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
/** Default decoder sliding-window RAM budget (`64 MiB`). */
export const DEFAULT_MAX_DECODE_MEMORY_BYTES = 64 * 1024 * 1024;
/** Default chunk size (`2 MiB`) for `RULZ` chunked parallel Zstd streams. */
export const DEFAULT_PARALLEL_CHUNK_BYTES = 2 * 1024 * 1024;
/** Minimum allowed chunk size (`64 KiB`) for `RULZ` chunked Zstd streams. */
export const MIN_PARALLEL_CHUNK_BYTES = 64 * 1024;
/** Maximum allowed chunk size (`64 MiB`) for `RULZ` chunked Zstd streams. */
export const MAX_PARALLEL_CHUNK_BYTES = 64 * 1024 * 1024;
/** Default minimum raw payload size before `'auto'` mode attempts compression. */
export const DEFAULT_MIN_BYTES = 256;
/** Default maximum compressed/raw ratio accepted in `'auto'` mode (strictly < 1 prevents expansion). */
export const DEFAULT_MAX_RATIO = 0.98;

/** Named compression profile balancing wire size, CPU speed, and memory vitals. */
export type CompressionProfile = 'none' | 'fast' | 'balanced' | 'max-transfer' | 'ultra';

/** Opt-in adapter mode: disabled (`'off'`), size/ratio-gated (`'auto'`), or always compress (`'always'`). */
export type CompressionMode = 'off' | 'auto' | 'always';

/** Composable, memory-bounded compression configuration mirroring `rulite-columns::codec::CompressionConfig`. */
export interface CompressionConfig {
  /** Preset label (`'none'` disables compression). */
  readonly profile: CompressionProfile;
  /** Zstd compression level (`0` for `'none'`, `1..=22` when enabled). */
  readonly zstdLevel: number;
  /** Base-2 logarithm of the Zstd sliding window (`10..=27`, bounding decoder RAM). */
  readonly windowLog: number;
  /** Minimum raw byte length before `'auto'` mode attempts compression. */
  readonly minBytes: number;
  /** Minimum byte savings required to prefer compressed output over raw bytes. */
  readonly minSavingsBytes: number;
  /** Maximum `compressed / raw` ratio accepted in `'auto'` mode (`(0, 1]`). */
  readonly maxRatio: number;
  /** Maximum allowed uncompressed byte length during decode (fail-closed zip-bomb guard). */
  readonly maxDecompressedBytes: number;
  /** Total RAM budget across concurrent decoder sliding windows (default `64 MiB`). */
  readonly maxDecodeMemoryBytes: number;
  /** Emit frame content checksums (CRC32C / Zstd frame checksum). */
  readonly includeChecksum: boolean;
  /** When `true`, allows Zstd to beat integer delta codecs on tile size. */
  readonly allowZstdOverDelta: boolean;
  /** Single-entry buffer threshold before streaming (`8 MiB` default). */
  readonly maxEntryBufferBytes: number;
  /** Independent chunk size for `RULZ` chunked Zstd (`0` = single frame, or `64 KiB..=64 MiB`). */
  readonly parallelChunkBytes: number;
}

export type CompressionConfigOverrides = Partial<Omit<CompressionConfig, 'profile'>> & {
  readonly profile?: CompressionProfile;
};

const VALID_PROFILES: ReadonlySet<string> = new Set<CompressionProfile>([
  'none',
  'fast',
  'balanced',
  'max-transfer',
  'ultra',
]);

/** Immutable preset configs matching `rul-sqlite` (`CompressionConfig::none/fast/balanced/max_transfer/ultra`). */
export const COMPRESSION_PRESETS: Readonly<Record<CompressionProfile, CompressionConfig>> = Object.freeze({
  none: Object.freeze({
    profile: 'none',
    zstdLevel: 0,
    windowLog: ZSTD_MIN_WINDOW_LOG,
    minBytes: 0,
    minSavingsBytes: 0,
    maxRatio: 1,
    maxDecompressedBytes: DEFAULT_MAX_DECOMPRESSED_BYTES,
    maxDecodeMemoryBytes: DEFAULT_MAX_DECODE_MEMORY_BYTES,
    includeChecksum: true,
    allowZstdOverDelta: false,
    maxEntryBufferBytes: DEFAULT_MAX_ENTRY_BUFFER_BYTES,
    parallelChunkBytes: 0,
  }),
  fast: Object.freeze({
    profile: 'fast',
    zstdLevel: 1,
    windowLog: 20,
    minBytes: DEFAULT_MIN_BYTES,
    minSavingsBytes: 64,
    maxRatio: DEFAULT_MAX_RATIO,
    maxDecompressedBytes: DEFAULT_MAX_DECOMPRESSED_BYTES,
    maxDecodeMemoryBytes: DEFAULT_MAX_DECODE_MEMORY_BYTES,
    includeChecksum: true,
    allowZstdOverDelta: false,
    maxEntryBufferBytes: DEFAULT_MAX_ENTRY_BUFFER_BYTES,
    parallelChunkBytes: 0,
  }),
  balanced: Object.freeze({
    profile: 'balanced',
    zstdLevel: ZSTD_LEVEL,
    windowLog: 21,
    minBytes: DEFAULT_MIN_BYTES,
    minSavingsBytes: 0,
    maxRatio: DEFAULT_MAX_RATIO,
    maxDecompressedBytes: DEFAULT_MAX_DECOMPRESSED_BYTES,
    maxDecodeMemoryBytes: DEFAULT_MAX_DECODE_MEMORY_BYTES,
    includeChecksum: true,
    allowZstdOverDelta: false,
    maxEntryBufferBytes: DEFAULT_MAX_ENTRY_BUFFER_BYTES,
    parallelChunkBytes: 0,
  }),
  'max-transfer': Object.freeze({
    profile: 'max-transfer',
    zstdLevel: 19,
    windowLog: 22,
    minBytes: DEFAULT_MIN_BYTES,
    minSavingsBytes: 32,
    maxRatio: DEFAULT_MAX_RATIO,
    maxDecompressedBytes: DEFAULT_MAX_DECOMPRESSED_BYTES,
    maxDecodeMemoryBytes: DEFAULT_MAX_DECODE_MEMORY_BYTES,
    includeChecksum: true,
    allowZstdOverDelta: true,
    maxEntryBufferBytes: DEFAULT_MAX_ENTRY_BUFFER_BYTES,
    parallelChunkBytes: DEFAULT_PARALLEL_CHUNK_BYTES,
  }),
  ultra: Object.freeze({
    profile: 'ultra',
    zstdLevel: 22,
    windowLog: 23,
    minBytes: DEFAULT_MIN_BYTES,
    minSavingsBytes: 0,
    maxRatio: 1,
    maxDecompressedBytes: DEFAULT_MAX_DECOMPRESSED_BYTES,
    maxDecodeMemoryBytes: DEFAULT_MAX_DECODE_MEMORY_BYTES,
    includeChecksum: true,
    allowZstdOverDelta: true,
    maxEntryBufferBytes: DEFAULT_MAX_ENTRY_BUFFER_BYTES,
    parallelChunkBytes: 4 * 1024 * 1024,
  }),
});

/** Create a validated `CompressionConfig` from a named preset plus optional overrides. */
export function compressionConfigForProfile(
  profile: CompressionProfile,
  overrides?: CompressionConfigOverrides,
): CompressionConfig {
  const base = COMPRESSION_PRESETS[profile];
  if (!base) {
    throw new RangeError(`Unknown compression profile: ${String(profile)}`);
  }
  const merged: CompressionConfig = overrides ? { ...base, ...overrides } : { ...base };
  validateCompressionConfig(merged);
  return merged;
}

/** Returns `true` when compression is enabled (`profile !== 'none' && zstdLevel > 0`). */
export function isCompressionEnabled(config: CompressionConfig): boolean {
  return config.profile !== 'none' && config.zstdLevel > 0;
}

/** Upper bound on decoder sliding-window memory in bytes (`1 << windowLog`). */
export function estimatedDecoderWindowBytes(config: CompressionConfig): number {
  if (!isCompressionEnabled(config)) return 0;
  const log = Math.min(Math.max(config.windowLog, ZSTD_MIN_WINDOW_LOG), ZSTD_MAX_WINDOW_LOG);
  return 2 ** log;
}

/** Effective per-worker window bound, clamped by `parallelChunkBytes` when chunked. */
export function effectiveChunkWindowBytes(config: CompressionConfig): number {
  const win = estimatedDecoderWindowBytes(config);
  return config.parallelChunkBytes > 0 && config.parallelChunkBytes < win ? config.parallelChunkBytes : win;
}

/**
 * Clamp `windowLog` to `ceil(log2(chunkSize))` so chunked encoders/decoders
 * never allocate a larger sliding window than the chunk itself (`rul-sqlite::chunked_window_log`).
 */
export function chunkedWindowLog(chunkSize: number, requested: number): number {
  let minLog: number;
  if (chunkSize <= 1) {
    minLog = ZSTD_MIN_WINDOW_LOG;
  } else {
    minLog = 32 - Math.clz32((chunkSize - 1) >>> 0);
  }
  const clamped = Math.min(Math.max(minLog, ZSTD_MIN_WINDOW_LOG), ZSTD_MAX_WINDOW_LOG);
  return Math.min(requested, clamped);
}

/** Validates all `CompressionConfig` bounds fail-closed; throws `RangeError` on invalid values. */
export function validateCompressionConfig(config: CompressionConfig): void {
  if (!VALID_PROFILES.has(config.profile)) {
    throw new RangeError(`Invalid compression profile: ${String(config.profile)}`);
  }
  if (!Number.isInteger(config.zstdLevel)) {
    throw new RangeError('zstdLevel must be an integer');
  }
  if (config.profile === 'none') {
    if (config.zstdLevel !== 0) {
      throw new RangeError("CompressionProfile 'none' requires zstdLevel === 0");
    }
  } else if (config.zstdLevel < ZSTD_MIN_LEVEL || config.zstdLevel > ZSTD_MAX_LEVEL) {
    throw new RangeError(`zstdLevel must be in ${ZSTD_MIN_LEVEL}..=${ZSTD_MAX_LEVEL} when compression is enabled`);
  }
  if (!Number.isInteger(config.windowLog) || config.windowLog < ZSTD_MIN_WINDOW_LOG || config.windowLog > ZSTD_MAX_WINDOW_LOG) {
    throw new RangeError(`windowLog must be an integer in ${ZSTD_MIN_WINDOW_LOG}..=${ZSTD_MAX_WINDOW_LOG}`);
  }
  if (!Number.isInteger(config.minBytes) || config.minBytes < 0) {
    throw new RangeError('minBytes must be a non-negative integer');
  }
  if (!Number.isInteger(config.minSavingsBytes) || config.minSavingsBytes < 0) {
    throw new RangeError('minSavingsBytes must be a non-negative integer');
  }
  if (!Number.isFinite(config.maxRatio) || config.maxRatio <= 0 || config.maxRatio > 1) {
    throw new RangeError('maxRatio must be finite and in (0, 1]');
  }
  if (!Number.isSafeInteger(config.maxDecompressedBytes) || config.maxDecompressedBytes <= 0) {
    throw new RangeError('maxDecompressedBytes must be a positive safe integer');
  }
  if (!Number.isSafeInteger(config.maxDecodeMemoryBytes) || config.maxDecodeMemoryBytes <= 0) {
    throw new RangeError('maxDecodeMemoryBytes must be a positive safe integer');
  }
  if (!Number.isSafeInteger(config.maxEntryBufferBytes) || config.maxEntryBufferBytes <= 0) {
    throw new RangeError('maxEntryBufferBytes must be a positive safe integer');
  }
  if (
    !Number.isSafeInteger(config.parallelChunkBytes) ||
    (config.parallelChunkBytes !== 0 &&
      (config.parallelChunkBytes < MIN_PARALLEL_CHUNK_BYTES || config.parallelChunkBytes > MAX_PARALLEL_CHUNK_BYTES))
  ) {
    throw new RangeError(`parallelChunkBytes must be 0 or in ${MIN_PARALLEL_CHUNK_BYTES}..=${MAX_PARALLEL_CHUNK_BYTES}`);
  }
}

/**
 * Implicitly select a balanced `CompressionConfig` from observed link throughput (Mbps),
 * matching `rulite-columns::codec::CompressionConfig::for_link_mbps`.
 */
export function compressionConfigForLinkMbps(mbps: number): CompressionConfig {
  if (!Number.isFinite(mbps) || mbps <= 0) {
    return compressionConfigForProfile('balanced');
  }
  if (mbps < 25) {
    return compressionConfigForProfile('max-transfer');
  }
  if (mbps < 150) {
    return compressionConfigForProfile('balanced', {
      zstdLevel: 6,
      parallelChunkBytes: DEFAULT_PARALLEL_CHUNK_BYTES,
    });
  }
  if (mbps < 1_000) {
    return compressionConfigForProfile('fast', {
      parallelChunkBytes: DEFAULT_PARALLEL_CHUNK_BYTES,
    });
  }
  if (mbps < 4_000) {
    return compressionConfigForProfile('fast');
  }
  return compressionConfigForProfile('none');
}

export interface AdaptiveTransferPolicyOptions {
  /** EWMA smoothing factor in `(0, 1]` (default `0.3`, matching `rul-sqlite`). */
  readonly alpha?: number;
  /** Decoder sliding-window RAM budget (default `64 MiB`). */
  readonly maxDecodeMemoryBytes?: number;
  /** Zip-bomb guard limit (default `256 MiB`). */
  readonly maxDecompressedBytes?: number;
  /** Single-entry buffer threshold (default `8 MiB`). */
  readonly maxEntryBufferBytes?: number;
  /** Allow `RULZ` chunked Zstd frames (default `true`). */
  readonly allowChunked?: boolean;
  /** Optional override for `minBytes`. */
  readonly minBytes?: number;
  /** Optional override for `maxRatio`. */
  readonly maxRatio?: number;
}

/**
 * Implicit, non-interactive link-speed tracker that tunes `CompressionConfig`
 * from real transfer observations using an EWMA throughput estimator (`rul-sqlite::AdaptiveTransferPolicy`).
 */
export class AdaptiveTransferPolicy {
  private readonly alpha: number;
  private readonly maxDecodeMemoryBytes: number;
  private readonly maxDecompressedBytes: number;
  private readonly maxEntryBufferBytes: number;
  private readonly allowChunked: boolean;
  private readonly minBytes?: number;
  private readonly maxRatio?: number;
  private currentMbps: number | undefined;
  private sampleCount = 0;

  constructor(options: AdaptiveTransferPolicyOptions = {}) {
    const alpha = options.alpha ?? 0.3;
    if (!Number.isFinite(alpha) || alpha <= 0 || alpha > 1) {
      throw new RangeError('AdaptiveTransferPolicy alpha must be in (0, 1]');
    }
    this.alpha = alpha;
    this.maxDecodeMemoryBytes = options.maxDecodeMemoryBytes ?? DEFAULT_MAX_DECODE_MEMORY_BYTES;
    this.maxDecompressedBytes = options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
    this.maxEntryBufferBytes = options.maxEntryBufferBytes ?? DEFAULT_MAX_ENTRY_BUFFER_BYTES;
    this.allowChunked = options.allowChunked ?? true;
    this.minBytes = options.minBytes;
    this.maxRatio = options.maxRatio;
  }

  /** Record one completed transfer observation (`bytes` transferred in `elapsedMs` milliseconds). */
  observeTransfer(bytes: number, elapsedMs: number): void {
    if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0) {
      return;
    }
    // (bytes * 8 bits) / ((elapsedMs / 1000) * 1_000_000) = (bytes * 8) / (elapsedMs * 1_000)
    const sampleMbps = (bytes * 8) / (elapsedMs * 1_000);
    if (!Number.isFinite(sampleMbps) || sampleMbps <= 0) return;
    this.currentMbps =
      this.currentMbps === undefined
        ? sampleMbps
        : this.currentMbps * (1 - this.alpha) + sampleMbps * this.alpha;
    this.sampleCount += 1;
  }

  /** Current EWMA throughput estimate in Mbps, or `undefined` before any valid sample. */
  observedMbps(): number | undefined {
    return this.currentMbps;
  }

  /** Number of valid transfer samples recorded. */
  samples(): number {
    return this.sampleCount;
  }

  /** Reset all observed link samples. */
  reset(): void {
    this.currentMbps = undefined;
    this.sampleCount = 0;
  }

  /** Return the implicitly tuned `CompressionConfig` honoring caller clamps. */
  recommendConfig(): CompressionConfig {
    const base =
      this.currentMbps !== undefined
        ? compressionConfigForLinkMbps(this.currentMbps)
        : compressionConfigForProfile('balanced');
    const tuned: CompressionConfig = {
      ...base,
      maxDecodeMemoryBytes: this.maxDecodeMemoryBytes,
      maxDecompressedBytes: this.maxDecompressedBytes,
      maxEntryBufferBytes: this.maxEntryBufferBytes,
      parallelChunkBytes: this.allowChunked ? base.parallelChunkBytes : 0,
      ...(this.minBytes !== undefined ? { minBytes: this.minBytes } : {}),
      ...(this.maxRatio !== undefined ? { maxRatio: this.maxRatio } : {}),
    };
    validateCompressionConfig(tuned);
    return tuned;
  }
}

/**
 * Determine whether keeping compressed bytes meets the active mode's non-expansion and savings policy.
 */
export function shouldKeepCompressed(
  rawBytes: number,
  compressedBytes: number,
  config: CompressionConfig,
  mode: CompressionMode,
): boolean {
  if (mode === 'off' || !isCompressionEnabled(config)) return false;
  if (rawBytes === 0 || compressedBytes >= rawBytes) return false;
  if (mode === 'always') return true;
  if (rawBytes < config.minBytes) return false;
  if (rawBytes - compressedBytes < config.minSavingsBytes) return false;
  return compressedBytes <= rawBytes * config.maxRatio;
}
