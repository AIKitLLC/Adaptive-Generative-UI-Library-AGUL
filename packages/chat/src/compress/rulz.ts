/**
 * Wire-compatible `RULZ` chunked Zstd codec matching `rul-sqlite` (`crates/columns/src/codec.rs`),
 * with an injectable `ZstdBackend` interface and a Node built-in `zlib.zstd*` adapter.
 *
 * Wire layout:
 *   `b"RULZ" (4 B) || chunk_size (u32 LE) || chunk_count (u32 LE) || raw_len (u64 LE) || [comp_len_i: u32 LE] || [zstd_frame_i]`
 */

import {
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  MAX_PARALLEL_CHUNK_BYTES,
  MIN_PARALLEL_CHUNK_BYTES,
  ZSTD_MAX_WINDOW_LOG,
  ZSTD_MIN_WINDOW_LOG,
  chunkedWindowLog,
  isCompressionEnabled,
  validateCompressionConfig,
  type CompressionConfig,
} from './config.js';

/** 4-byte ASCII magic prefix for independent chunked Zstd streams (`b"RULZ"`). */
export const RULZ_MAGIC: Readonly<Uint8Array> = new Uint8Array([0x52, 0x55, 0x4c, 0x5a]);

/** Injectable Zstd frame compressor/decompressor (e.g. Node `zlib.zstd*`, WASM, or native binding). */
export interface ZstdCompressOptions {
  readonly level?: number;
  readonly windowLog?: number;
  readonly includeChecksum?: boolean;
}

export interface ZstdDecompressOptions {
  readonly maxDecompressedBytes?: number;
  readonly maxWindowLog?: number;
}

export interface ZstdBackend {
  compress(input: Uint8Array, options?: ZstdCompressOptions): Uint8Array;
  decompress(input: Uint8Array, options?: ZstdDecompressOptions): Uint8Array;
}

/** Structural subset of Node's `node:zlib` module needed for built-in Zstd support (Node >= 22.15 / v26+). */
export interface NodeZlibZstdModule {
  readonly constants: {
    readonly ZSTD_c_compressionLevel?: number;
    readonly ZSTD_c_windowLog?: number;
    readonly ZSTD_c_checksumFlag?: number;
    readonly ZSTD_d_windowLogMax?: number;
  };
  readonly zstdCompressSync?: (
    buf: Uint8Array,
    options?: { readonly params?: Record<number, number> },
  ) => Uint8Array;
  readonly zstdDecompressSync?: (
    buf: Uint8Array,
    options?: { readonly maxOutputLength?: number; readonly params?: Record<number, number> },
  ) => Uint8Array;
}

/**
 * Synchronously wrap a Node `node:zlib` module into a `ZstdBackend`.
 * Throws if the provided module does not expose `zstdCompressSync`/`zstdDecompressSync`.
 */
export function createNodeZstdBackend(zlib: NodeZlibZstdModule): ZstdBackend {
  const compressFn = zlib.zstdCompressSync;
  const decompressFn = zlib.zstdDecompressSync;
  if (typeof compressFn !== 'function' || typeof decompressFn !== 'function') {
    throw new Error('Provided zlib module does not support zstdCompressSync / zstdDecompressSync');
  }
  const c = zlib.constants;
  return {
    compress(input: Uint8Array, options?: ZstdCompressOptions): Uint8Array {
      const params: Record<number, number> = {};
      if (options?.level !== undefined && c.ZSTD_c_compressionLevel !== undefined) {
        params[c.ZSTD_c_compressionLevel] = options.level;
      }
      if (options?.windowLog !== undefined && c.ZSTD_c_windowLog !== undefined) {
        params[c.ZSTD_c_windowLog] = options.windowLog;
      }
      if (options?.includeChecksum !== undefined && c.ZSTD_c_checksumFlag !== undefined) {
        params[c.ZSTD_c_checksumFlag] = options.includeChecksum ? 1 : 0;
      }
      const result = compressFn(input, { params });
      return new Uint8Array(result.buffer, result.byteOffset, result.byteLength);
    },
    decompress(input: Uint8Array, options?: ZstdDecompressOptions): Uint8Array {
      const maxOutputLength = options?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
      const params: Record<number, number> = {};
      if (options?.maxWindowLog !== undefined && c.ZSTD_d_windowLogMax !== undefined) {
        params[c.ZSTD_d_windowLogMax] = Math.min(
          Math.max(options.maxWindowLog, ZSTD_MIN_WINDOW_LOG),
          ZSTD_MAX_WINDOW_LOG,
        );
      }
      const result = decompressFn(input, { maxOutputLength, params });
      return new Uint8Array(result.buffer, result.byteOffset, result.byteLength);
    },
  };
}

let cachedNodeZstd: Promise<ZstdBackend | null> | null = null;

/**
 * Dynamically load Node's built-in `node:zlib` Zstd backend when running on Node >= 22.15 / v26+.
 * Returns `null` cleanly in browsers, Workers, Hermes, or older Node runtimes without bundler errors.
 */
export function loadNodeZstdBackend(): Promise<ZstdBackend | null> {
  if (cachedNodeZstd !== null) return cachedNodeZstd;
  cachedNodeZstd = (async () => {
    try {
      const specifier = 'node:zlib';
      const mod = (await import(/* @vite-ignore */ specifier)) as NodeZlibZstdModule;
      if (typeof mod.zstdCompressSync === 'function' && typeof mod.zstdDecompressSync === 'function') {
        return createNodeZstdBackend(mod);
      }
      return null;
    } catch {
      return null;
    }
  })();
  return cachedNodeZstd;
}

/** Parsed `RULZ` chunked Zstd header metadata. */
export interface RulzHeader {
  readonly chunkSize: number;
  readonly chunkCount: number;
  readonly rawLen: number;
}

/** Returns `true` if `data` starts with the 4-byte `RULZ` magic header. */
export function isRulzFrame(data: Uint8Array): boolean {
  return (
    data.length >= 4 &&
    data[0] === RULZ_MAGIC[0] &&
    data[1] === RULZ_MAGIC[1] &&
    data[2] === RULZ_MAGIC[2] &&
    data[3] === RULZ_MAGIC[3]
  );
}

/**
 * Parse and validate a `RULZ` header fail-closed, matching `rul-sqlite::parse_chunked_zstd_header`.
 */
export function parseRulzHeader(src: Uint8Array): RulzHeader {
  if (src.length < 20) {
    throw new RangeError('Truncated RULZ header');
  }
  if (!isRulzFrame(src)) {
    throw new RangeError('Invalid RULZ magic');
  }
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const chunkSize = view.getUint32(4, true);
  const chunkCount = view.getUint32(8, true);
  const rawLenBig = view.getBigUint64(12, true);

  if (chunkSize < MIN_PARALLEL_CHUNK_BYTES || chunkSize > MAX_PARALLEL_CHUNK_BYTES) {
    throw new RangeError(`RULZ chunk_size (${chunkSize}) out of bounds`);
  }
  if (rawLenBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('RULZ raw_len exceeds safe integer range');
  }
  const expectedChunks =
    rawLenBig === 0n ? 0n : (rawLenBig + BigInt(chunkSize) - 1n) / BigInt(chunkSize);
  if (expectedChunks !== BigInt(chunkCount)) {
    throw new RangeError(`RULZ chunk_count mismatch: header=${chunkCount}, expected=${expectedChunks}`);
  }
  return {
    chunkSize,
    chunkCount,
    rawLen: Number(rawLenBig),
  };
}

/**
 * Compress bytes into a deterministic `RULZ` chunked Zstd stream wire-compatible with
 * `rul-sqlite::zstd_compress_chunked_parallel`.
 */
export function encodeRulz(src: Uint8Array, config: CompressionConfig, zstd: ZstdBackend): Uint8Array {
  validateCompressionConfig(config);
  if (!isCompressionEnabled(config)) {
    throw new RangeError('RULZ chunked Zstd requires compression to be enabled');
  }
  const chunkSize = config.parallelChunkBytes;
  if (chunkSize < MIN_PARALLEL_CHUNK_BYTES) {
    throw new RangeError(`parallelChunkBytes must be >= ${MIN_PARALLEL_CHUNK_BYTES} for RULZ encoding`);
  }
  const rawLen = src.length;
  const chunkCount = rawLen === 0 ? 0 : Math.ceil(rawLen / chunkSize);
  if (chunkCount > 0xffffffff) {
    throw new RangeError('RULZ chunk_count exceeds u32');
  }
  const effectiveWindowLog = chunkedWindowLog(chunkSize, config.windowLog);
  const frames: Uint8Array[] = [];
  let bodyLen = 0;

  for (let off = 0; off < rawLen; off += chunkSize) {
    const end = Math.min(off + chunkSize, rawLen);
    const frame = zstd.compress(src.subarray(off, end), {
      level: config.zstdLevel,
      windowLog: effectiveWindowLog,
      includeChecksum: config.includeChecksum,
    });
    if (frame.length > 0xffffffff) {
      throw new RangeError('Compressed RULZ chunk exceeds u32');
    }
    frames.push(frame);
    bodyLen += frame.length;
  }

  const headerLen = 20 + chunkCount * 4;
  const out = new Uint8Array(headerLen + bodyLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  out.set(RULZ_MAGIC, 0);
  view.setUint32(4, chunkSize, true);
  view.setUint32(8, chunkCount, true);
  view.setBigUint64(12, BigInt(rawLen), true);

  for (let i = 0; i < chunkCount; i += 1) {
    view.setUint32(20 + i * 4, frames[i]!.length, true);
  }
  let cursor = headerLen;
  for (let i = 0; i < chunkCount; i += 1) {
    const frame = frames[i]!;
    out.set(frame, cursor);
    cursor += frame.length;
  }
  return out;
}

/**
 * Decompress a `RULZ` chunked Zstd stream fail-closed, matching
 * `rul-sqlite::zstd_decompress_chunked_parallel`.
 */
export function decodeRulz(
  src: Uint8Array,
  zstd: ZstdBackend,
  options?: { readonly maxDecompressedBytes?: number; readonly config?: CompressionConfig },
): Uint8Array {
  if (options?.config) {
    validateCompressionConfig(options.config);
  }
  const maxBytes =
    options?.maxDecompressedBytes ?? options?.config?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('maxDecompressedBytes must be a positive safe integer');
  }

  const { chunkSize, chunkCount, rawLen } = parseRulzHeader(src);
  if (rawLen > maxBytes) {
    throw new RangeError(`RULZ declares ${rawLen} bytes exceeding maxDecompressedBytes (${maxBytes})`);
  }

  const tableEnd = 20 + chunkCount * 4;
  if (tableEnd > src.length) {
    throw new RangeError('Truncated RULZ length table');
  }

  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const slices: Uint8Array[] = [];
  let off = tableEnd;
  for (let i = 0; i < chunkCount; i += 1) {
    const clen = view.getUint32(20 + i * 4, true);
    const end = off + clen;
    if (end > src.length) {
      throw new RangeError('Truncated RULZ chunk payload');
    }
    slices.push(src.subarray(off, end));
    off = end;
  }
  if (off !== src.length) {
    throw new RangeError('Trailing bytes after RULZ payload');
  }
  if (rawLen === 0) {
    return new Uint8Array(0);
  }

  const maxWindowLog = options?.config ? chunkedWindowLog(chunkSize, options.config.windowLog) : undefined;
  const out = new Uint8Array(rawLen);
  let outOff = 0;
  for (let i = 0; i < chunkCount; i += 1) {
    const expectedChunkLen = Math.min(chunkSize, rawLen - outOff);
    const decoded = zstd.decompress(slices[i]!, {
      maxDecompressedBytes: expectedChunkLen,
      maxWindowLog,
    });
    if (decoded.length !== expectedChunkLen) {
      throw new RangeError(
        `RULZ chunk ${i} decompressed length mismatch: got ${decoded.length}, expected ${expectedChunkLen}`,
      );
    }
    out.set(decoded, outOff);
    outOff += expectedChunkLen;
  }
  return out;
}
