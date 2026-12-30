/**
 * Size-gated, CRC32C-verified binary & base64 envelope (`AGUC` v1) uniting raw, LZ4 block,
 * single-frame Zstd, and `RULZ` chunked Zstd payloads with fail-closed tamper & zip-bomb guards.
 */

import {
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  MIN_PARALLEL_CHUNK_BYTES,
  compressionConfigForProfile,
  isCompressionEnabled,
  shouldKeepCompressed,
  validateCompressionConfig,
  type AdaptiveTransferPolicy,
  type CompressionConfig,
  type CompressionMode,
  type CompressionProfile,
} from './config.js';
import { crc32c } from './crc32c.js';
import { lz4CompressBytes, lz4DecompressBytes } from './lz4.js';
import { decodeRulz, encodeRulz, type ZstdBackend } from './rulz.js';

/** 4-byte binary envelope magic (`b"AGUC"`). */
export const ENVELOPE_MAGIC: Readonly<Uint8Array> = new Uint8Array([0x41, 0x47, 0x55, 0x43]);
/** Binary envelope format version. */
export const ENVELOPE_VERSION = 1;
/** String prefix for base64-encoded envelopes in JSON / `localStorage` (unambiguously non-JSON). */
export const ENVELOPE_TEXT_PREFIX = 'AGUC1:';

const FLAG_CRC32C = 0x01;

export type EnvelopeCodec = 'raw' | 'lz4' | 'zstd' | 'rulz';
export type EnvelopeCodecPreference = 'auto' | EnvelopeCodec;

const CODEC_TO_ID: Record<EnvelopeCodec, number> = {
  raw: 0,
  lz4: 1,
  zstd: 2,
  rulz: 3,
};

const ID_TO_CODEC: ReadonlyArray<EnvelopeCodec | undefined> = ['raw', 'lz4', 'zstd', 'rulz'];

/** Compression scope identifiers for fine-grained opt-in control. */
export type CompressionScope = 'history' | 'cold-archive' | 'tool-payload';

export interface ScopeControlOptions {
  /** Compression mode (`'off' | 'auto' | 'always'`; default `'auto'`). */
  readonly mode?: CompressionMode;
  /** Optional allowlist of active scopes; when set, scopes not listed run as `'off'`. */
  readonly scopes?: ReadonlyArray<CompressionScope> | ReadonlySet<CompressionScope>;
}

/** Resolve effective mode for a given compression scope. */
export function resolveScopeMode(
  options: ScopeControlOptions | undefined,
  scope: CompressionScope,
): CompressionMode {
  const mode = options?.mode ?? 'auto';
  if (mode === 'off') return 'off';
  const scopes = options?.scopes;
  if (!scopes) return mode;
  const enabled =
    scopes instanceof Set ? scopes.has(scope) : (scopes as readonly CompressionScope[]).includes(scope);
  return enabled ? mode : 'off';
}

export interface EnvelopeCompressOptions {
  readonly mode?: CompressionMode;
  readonly profile?: CompressionProfile;
  readonly config?: CompressionConfig;
  readonly policy?: AdaptiveTransferPolicy;
  readonly codec?: EnvelopeCodecPreference;
  readonly zstd?: ZstdBackend;
}

export interface EnvelopeCompressResult {
  readonly bytes: Uint8Array;
  readonly codec: EnvelopeCodec;
  readonly rawBytes: number;
  readonly payloadBytes: number;
  readonly encodedBytes: number;
  readonly ratio: number;
  readonly checksum?: number;
}

export interface EnvelopeDecompressOptions {
  readonly maxDecompressedBytes?: number;
  readonly config?: CompressionConfig;
  readonly zstd?: ZstdBackend;
}

export interface EnvelopeHeader {
  readonly version: number;
  readonly codec: EnvelopeCodec;
  readonly hasChecksum: boolean;
  readonly rawLen: number;
  readonly checksum?: number;
  readonly headerBytes: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function utf8Encode(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

/** Resolve `CompressionConfig` from explicit config, adaptive policy, or profile preset. */
export function resolveCompressionConfig(options?: {
  readonly config?: CompressionConfig;
  readonly policy?: AdaptiveTransferPolicy;
  readonly profile?: CompressionProfile;
}): CompressionConfig {
  if (options?.config) {
    validateCompressionConfig(options.config);
    return options.config;
  }
  if (options?.policy) {
    return options.policy.recommendConfig();
  }
  return compressionConfigForProfile(options?.profile ?? 'balanced');
}

function chooseCodec(
  rawLen: number,
  config: CompressionConfig,
  pref: EnvelopeCodecPreference,
  zstd: ZstdBackend | undefined,
): EnvelopeCodec {
  if (pref === 'raw') return 'raw';
  if (pref === 'lz4') return 'lz4';
  if (pref === 'zstd') {
    if (!zstd) throw new Error("Codec 'zstd' requires a ZstdBackend");
    return 'zstd';
  }
  if (pref === 'rulz') {
    if (!zstd) throw new Error("Codec 'rulz' requires a ZstdBackend");
    return 'rulz';
  }
  if (!zstd) return 'lz4';
  if (
    config.parallelChunkBytes >= MIN_PARALLEL_CHUNK_BYTES &&
    rawLen > config.parallelChunkBytes
  ) {
    return 'rulz';
  }
  if (config.profile === 'fast') return 'lz4';
  return 'zstd';
}

/**
 * Compress bytes into a size-gated, CRC32C-verified `AGUC` v1 envelope.
 * Guarantees payload never expands beyond raw bytes (falls back to `codec: 'raw'`).
 */
export function compressEnvelope(
  raw: Uint8Array,
  options: EnvelopeCompressOptions = {},
): EnvelopeCompressResult {
  const rawLen = raw.length;
  if (rawLen > 0xffffffff) {
    throw new RangeError('Envelope payload exceeds u32 max byte length');
  }
  const mode = options.mode ?? 'auto';
  const config = resolveCompressionConfig(options);
  const pref = options.codec ?? 'auto';

  let codec: EnvelopeCodec = 'raw';
  let payload: Uint8Array = raw;

  const canAttempt =
    mode !== 'off' &&
    isCompressionEnabled(config) &&
    rawLen > 0 &&
    (mode === 'always' || rawLen >= config.minBytes);

  if (canAttempt) {
    const candidate = chooseCodec(rawLen, config, pref, options.zstd);
    let compressed: Uint8Array | null = null;
    if (candidate === 'lz4') {
      compressed = lz4CompressBytes(raw);
    } else if (candidate === 'zstd' && options.zstd) {
      compressed = options.zstd.compress(raw, {
        level: config.zstdLevel,
        windowLog: config.windowLog,
        includeChecksum: config.includeChecksum,
      });
    } else if (candidate === 'rulz' && options.zstd) {
      const chunkedConfig: CompressionConfig =
        config.parallelChunkBytes >= MIN_PARALLEL_CHUNK_BYTES
          ? config
          : { ...config, parallelChunkBytes: MIN_PARALLEL_CHUNK_BYTES };
      compressed = encodeRulz(raw, chunkedConfig, options.zstd);
    }

    if (compressed !== null && shouldKeepCompressed(rawLen, compressed.length, config, mode)) {
      codec = candidate;
      payload = compressed;
    }
  }

  const hasChecksum = config.includeChecksum;
  const headerBytes = hasChecksum ? 16 : 12;
  const out = new Uint8Array(headerBytes + payload.length);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  out.set(ENVELOPE_MAGIC, 0);
  out[4] = ENVELOPE_VERSION;
  out[5] = CODEC_TO_ID[codec];
  out[6] = hasChecksum ? FLAG_CRC32C : 0;
  out[7] = 0;
  view.setUint32(8, rawLen, true);

  let checksum: number | undefined;
  if (hasChecksum) {
    checksum = crc32c(raw);
    view.setUint32(12, checksum, true);
  }
  out.set(payload, headerBytes);

  return {
    bytes: out,
    codec,
    rawBytes: rawLen,
    payloadBytes: payload.length,
    encodedBytes: out.length,
    ratio: rawLen === 0 ? 1 : out.length / rawLen,
    checksum,
  };
}

/** Parse and validate an `AGUC` v1 envelope header fail-closed. */
export function parseEnvelopeHeader(frame: Uint8Array): EnvelopeHeader {
  if (frame.length < 12) {
    throw new RangeError('Truncated AGUC envelope header');
  }
  if (
    frame[0] !== ENVELOPE_MAGIC[0] ||
    frame[1] !== ENVELOPE_MAGIC[1] ||
    frame[2] !== ENVELOPE_MAGIC[2] ||
    frame[3] !== ENVELOPE_MAGIC[3]
  ) {
    throw new RangeError('Invalid AGUC envelope magic');
  }
  const version = frame[4]!;
  if (version !== ENVELOPE_VERSION) {
    throw new RangeError(`Unsupported AGUC envelope version: ${version}`);
  }
  const codec = ID_TO_CODEC[frame[5]!];
  if (!codec) {
    throw new RangeError(`Unknown AGUC codec id: ${frame[5]}`);
  }
  const flags = frame[6]!;
  if ((flags & ~FLAG_CRC32C) !== 0) {
    throw new RangeError(`Unsupported AGUC envelope flags: 0x${flags.toString(16)}`);
  }
  if (frame[7] !== 0) {
    throw new RangeError('Non-zero AGUC reserved header byte');
  }
  const hasChecksum = (flags & FLAG_CRC32C) !== 0;
  const headerBytes = hasChecksum ? 16 : 12;
  if (frame.length < headerBytes) {
    throw new RangeError('Truncated AGUC envelope checksum header');
  }
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const rawLen = view.getUint32(8, true);
  const checksum = hasChecksum ? view.getUint32(12, true) : undefined;
  return { version, codec, hasChecksum, rawLen, checksum, headerBytes };
}

/**
 * Decompress and verify an `AGUC` v1 envelope fail-closed (enforcing `maxDecompressedBytes`
 * zip-bomb guard and exact CRC32C checksum verification).
 */
export function decompressEnvelope(
  frame: Uint8Array,
  options: EnvelopeDecompressOptions = {},
): Uint8Array {
  const header = parseEnvelopeHeader(frame);
  const maxBytes =
    options.maxDecompressedBytes ??
    options.config?.maxDecompressedBytes ??
    DEFAULT_MAX_DECOMPRESSED_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('maxDecompressedBytes must be a positive safe integer');
  }
  if (header.rawLen > maxBytes) {
    throw new RangeError(
      `AGUC envelope declares ${header.rawLen} bytes exceeding maxDecompressedBytes (${maxBytes})`,
    );
  }

  const payload = frame.subarray(header.headerBytes);
  let out: Uint8Array;

  switch (header.codec) {
    case 'raw':
      if (payload.length !== header.rawLen) {
        throw new RangeError(
          `AGUC raw payload length mismatch: got ${payload.length}, expected ${header.rawLen}`,
        );
      }
      out = payload.slice();
      break;
    case 'lz4':
      out = lz4DecompressBytes(payload, header.rawLen, maxBytes);
      break;
    case 'zstd': {
      if (!options.zstd) {
        throw new Error('Cannot decode Zstd AGUC envelope without a ZstdBackend');
      }
      out = options.zstd.decompress(payload, {
        maxDecompressedBytes: header.rawLen,
        maxWindowLog: options.config?.windowLog,
      });
      if (out.length !== header.rawLen) {
        throw new RangeError(
          `AGUC zstd decompressed length mismatch: got ${out.length}, expected ${header.rawLen}`,
        );
      }
      break;
    }
    case 'rulz': {
      if (!options.zstd) {
        throw new Error('Cannot decode RULZ AGUC envelope without a ZstdBackend');
      }
      out = decodeRulz(payload, options.zstd, {
        maxDecompressedBytes: header.rawLen,
        config: options.config,
      });
      if (out.length !== header.rawLen) {
        throw new RangeError(
          `AGUC rulz decompressed length mismatch: got ${out.length}, expected ${header.rawLen}`,
        );
      }
      break;
    }
  }

  if (header.hasChecksum) {
    const actual = crc32c(out);
    if (actual !== header.checksum) {
      throw new Error(
        `AGUC CRC32C checksum mismatch: expected 0x${header.checksum!.toString(16)}, got 0x${actual.toString(16)}`,
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// High-speed strict RFC 4648 Base64 codec (TC39 native fast path + Latin1 fallback)
// ---------------------------------------------------------------------------

interface NativeBase64Uint8Array extends Uint8Array {
  toBase64?: () => string;
}

interface NativeBase64Constructor {
  fromBase64?: (
    input: string,
    options?: { readonly lastChunkHandling?: 'loose' | 'strict' | 'stop-before-partial' },
  ) => Uint8Array;
}

const HAS_NATIVE_TO_BASE64 =
  typeof (Uint8Array.prototype as NativeBase64Uint8Array).toBase64 === 'function';
const NATIVE_FROM_BASE64 = (Uint8Array as unknown as NativeBase64Constructor).fromBase64;
const HAS_NATIVE_FROM_BASE64 = typeof NATIVE_FROM_BASE64 === 'function';
const WHITESPACE_RE = /\s/;

const B64_CODES = new Uint8Array(64);
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_DECODE = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i += 1) {
  const code = B64_ALPHABET.charCodeAt(i);
  B64_CODES[i] = code;
  B64_DECODE[code] = i;
}

let latin1Decoder: TextDecoder | null = null;
function getLatin1Decoder(): TextDecoder {
  if (latin1Decoder === null) latin1Decoder = new TextDecoder('latin1');
  return latin1Decoder;
}

/**
 * Encode bytes to standard RFC 4648 base64.
 * Uses native TC39 `Uint8Array.prototype.toBase64()` when available (>2 GB/s),
 * falling back to single-allocation `Uint8Array` + `TextDecoder('latin1')` on older runtimes/Hermes.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  if (HAS_NATIVE_TO_BASE64) {
    return (bytes as NativeBase64Uint8Array).toBase64!();
  }

  const outLen = Math.ceil(len / 3) * 4;
  const out = new Uint8Array(outLen);
  const fullLen = len - (len % 3);
  let op = 0;

  for (let i = 0; i < fullLen; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out[op++] = B64_CODES[(n >>> 18) & 63]!;
    out[op++] = B64_CODES[(n >>> 12) & 63]!;
    out[op++] = B64_CODES[(n >>> 6) & 63]!;
    out[op++] = B64_CODES[n & 63]!;
  }

  const rem = len - fullLen;
  if (rem === 1) {
    const n = bytes[fullLen]! << 16;
    out[op++] = B64_CODES[(n >>> 18) & 63]!;
    out[op++] = B64_CODES[(n >>> 12) & 63]!;
    out[op++] = 61;
    out[op++] = 61;
  } else if (rem === 2) {
    const n = (bytes[fullLen]! << 16) | (bytes[fullLen + 1]! << 8);
    out[op++] = B64_CODES[(n >>> 18) & 63]!;
    out[op++] = B64_CODES[(n >>> 12) & 63]!;
    out[op++] = B64_CODES[(n >>> 6) & 63]!;
    out[op++] = 61;
  }

  return getLatin1Decoder().decode(out);
}

/** Decode standard RFC 4648 base64 fail-closed on invalid characters, whitespace, or non-canonical padding. */
export function base64ToBytes(str: string): Uint8Array {
  const len = str.length;
  if (len === 0) return new Uint8Array(0);
  if ((len & 3) !== 0) {
    throw new RangeError('Invalid base64 length');
  }
  if (HAS_NATIVE_FROM_BASE64) {
    if (WHITESPACE_RE.test(str)) {
      throw new RangeError('Invalid base64 character');
    }
    try {
      return NATIVE_FROM_BASE64!(str, { lastChunkHandling: 'strict' });
    } catch (err) {
      throw new RangeError(err instanceof Error ? err.message : 'Invalid base64 input');
    }
  }

  let pad = 0;
  if (str.charCodeAt(len - 1) === 61) pad += 1;
  if (str.charCodeAt(len - 2) === 61) pad += 1;

  const outLen = ((len >>> 2) * 3) - pad;
  const out = new Uint8Array(outLen);
  let op = 0;
  const mainEnd = pad > 0 ? len - 4 : len;

  for (let i = 0; i < mainEnd; i += 4) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const c2 = str.charCodeAt(i + 2);
    const c3 = str.charCodeAt(i + 3);
    if ((c0 | c1 | c2 | c3) >= 128) throw new RangeError('Invalid base64 character');
    const v0 = B64_DECODE[c0]!;
    const v1 = B64_DECODE[c1]!;
    const v2 = B64_DECODE[c2]!;
    const v3 = B64_DECODE[c3]!;
    if ((v0 | v1 | v2 | v3) < 0) throw new RangeError('Invalid base64 character');
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[op++] = (n >>> 16) & 0xff;
    out[op++] = (n >>> 8) & 0xff;
    out[op++] = n & 0xff;
  }

  if (pad > 0) {
    const c0 = str.charCodeAt(mainEnd);
    const c1 = str.charCodeAt(mainEnd + 1);
    if ((c0 | c1) >= 128) throw new RangeError('Invalid base64 character');
    const v0 = B64_DECODE[c0]!;
    const v1 = B64_DECODE[c1]!;
    if ((v0 | v1) < 0) throw new RangeError('Invalid base64 character');
    if (pad === 2) {
      if ((v1 & 0x0f) !== 0) throw new RangeError('Non-canonical base64 padding bits');
      out[op++] = (v0 << 2) | (v1 >>> 4);
    } else {
      const c2 = str.charCodeAt(mainEnd + 2);
      if (c2 >= 128) throw new RangeError('Invalid base64 character');
      const v2 = B64_DECODE[c2]!;
      if (v2 < 0) throw new RangeError('Invalid base64 character');
      if ((v2 & 0x03) !== 0) throw new RangeError('Non-canonical base64 padding bits');
      const n = (v0 << 18) | (v1 << 12) | (v2 << 6);
      out[op++] = (n >>> 16) & 0xff;
      out[op++] = (n >>> 8) & 0xff;
    }
  }

  return out;
}

/** Encode an `AGUC` binary envelope into an `AGUC1:<base64>` text string. */
export function encodeEnvelopeToText(frame: Uint8Array): string {
  return ENVELOPE_TEXT_PREFIX + bytesToBase64(frame);
}

/** Decode an `AGUC1:<base64>` text string back into raw verified bytes. */
export function decodeEnvelopeFromText(
  text: string,
  options?: EnvelopeDecompressOptions,
): Uint8Array {
  if (!text.startsWith(ENVELOPE_TEXT_PREFIX)) {
    throw new RangeError('Missing AGUC1: text envelope prefix');
  }
  const frame = base64ToBytes(text.slice(ENVELOPE_TEXT_PREFIX.length));
  return decompressEnvelope(frame, options);
}
