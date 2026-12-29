/**
 * Columnar F1 tile compression & tamper-evident `RULB1`-style snapshot codec for
 * `@aikitstudio/agul-react/analytics`, wire-compatible with `rul-sqlite` (`crates/columns/src/codec.rs`).
 *
 * - Per-tile `Float64Array` codecs (`TILE = 1024`): `Raw (0)`, `Delta (1)`, `DoubleDelta (2)`,
 *   `Gorilla (3)` (bit-exact XOR), and `Lz4 (4)` (`lz4_flex` raw block format).
 * - Bit-exact across all IEEE-754 `f64` values including `-0.0`, `+0.0`, `NaN` payloads, `±Infinity`,
 *   and magnitudes `>= 2^53`.
 * - Streaming `forEachTile` uses a single reusable `Float64Array(TILE)` buffer (O(1024) decode RAM).
 * - Verified `RULB1` snapshot container with Castagnoli `CRC32C` integrity + fail-closed zip-bomb cap.
 * - Zero runtime dependencies; strictly isolated under `@aikitstudio/agul-react/analytics` so `ChatView`
 *   bundles never pay a single byte for analytics compression.
 */
import type { ColumnarDataset, FilterPred } from './engine.js';

export const TILE = 1024;
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
const BUNDLE_MAGIC = new Uint8Array([0x52, 0x55, 0x4c, 0x42, 0x31, 0x00, 0x00, 0x00]); // "RULB1\0\0\0"
const BUNDLE_TRAILER_LEN = 16; // magic(8) + indexLen(4) + indexCrc32c(4)
const MAX_SAFE_INT_ABS = 9_007_199_254_740_992; // 2^53

export const CodecId = {
  Raw: 0,
  Delta: 1,
  DoubleDelta: 2,
  Gorilla: 3,
  Lz4: 4,
} as const;

export type CodecIdValue = (typeof CodecId)[keyof typeof CodecId];

export type CompressionProfile = 'none' | 'fast' | 'balanced' | 'max-transfer' | 'ultra';
export type CompressionMode = 'off' | 'auto' | 'always';

export interface TileCompressionOptions {
  /** 'off' forces Raw; 'auto' (default) picks smallest per tile honoring minSavingsBytes; 'always' uses all codecs with 0 minSavings. */
  mode?: CompressionMode;
  /** Profile matching `rul-sqlite` presets (`none` disables compression). */
  profile?: CompressionProfile;
  /** Minimum byte savings required over Raw to choose a compressed codec (default depends on profile). */
  minSavingsBytes?: number;
  /** Restrict to one explicit codec (primarily for testing/benchmarking). */
  forceCodec?: CodecIdValue;
}

export interface SnapshotPackOptions extends TileCompressionOptions {
  /** Maximum uncompressed bytes allowed when packing/unpacking (zip-bomb guard, default 256 MiB). */
  maxDecompressedBytes?: number;
}

export interface SnapshotUnpackOptions {
  /** Maximum uncompressed bytes allowed when unpacking (zip-bomb guard, default 256 MiB). */
  maxDecompressedBytes?: number;
}

export interface CompressedTile {
  readonly codec: CodecIdValue;
  readonly data: Uint8Array;
  readonly len: number;
}

export interface CompressedColumn {
  readonly tiles: readonly CompressedTile[];
  readonly len: number;
  payloadBytes(): number;
  framedBytes(): number;
  codecHistogram(): Record<string, number>;
}

const CODEC_NAMES: Record<CodecIdValue, string> = {
  0: 'raw',
  1: 'delta',
  2: 'double-delta',
  3: 'gorilla',
  4: 'lz4',
};

// ---------------------------------------------------------------------------
// Castagnoli CRC32C (polynomial 0x82F63B78, matches rul-sqlite/wasm/lite)
// ---------------------------------------------------------------------------

const CRC32C_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32c(bytes: Uint8Array, seed = 0): number {
  let crc = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32C_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// Raw LZ4 Block Codec (wire-compatible with lz4_flex::block::compress/decompress)
// ---------------------------------------------------------------------------

const LZ4_HASH_LOG = 12;
const LZ4_HASH_SIZE = 1 << LZ4_HASH_LOG;
const LZ4_MIN_MATCH = 4;
const LZ4_MFLIMIT = 12;
const LZ4_LAST_LITERALS = 5;
const LZ4_MAX_DIST = 65_535;
const lz4HashTable = new Int32Array(LZ4_HASH_SIZE);

function lz4Hash4(src: Uint8Array, pos: number): number {
  const v = (src[pos]! | (src[pos + 1]! << 8) | (src[pos + 2]! << 16) | (src[pos + 3]! << 24)) >>> 0;
  return (Math.imul(v, 2654435761) >>> (32 - LZ4_HASH_LOG)) & (LZ4_HASH_SIZE - 1);
}

/** Compresses arbitrary bytes into a standard raw LZ4 block (`lz4_flex::block::compress`). */
export function lz4CompressBlock(src: Uint8Array): Uint8Array {
  const len = src.length;
  if (len === 0) return new Uint8Array([0]);
  const maxOut = len + ((len / 255) | 0) + 16;
  const out = new Uint8Array(maxOut);
  let op = 0;

  if (len < LZ4_MFLIMIT) {
    op = emitLz4Literals(src, 0, len, out, op);
    return out.subarray(0, op);
  }

  lz4HashTable.fill(-1);
  const limit = len - LZ4_MFLIMIT;
  const matchLimit = len - LZ4_LAST_LITERALS;
  let anchor = 0;
  let ip = 0;

  while (ip <= limit) {
    const h = lz4Hash4(src, ip);
    const ref = lz4HashTable[h]!;
    lz4HashTable[h] = ip;

    if (
      ref >= 0 &&
      ip - ref <= LZ4_MAX_DIST &&
      src[ref] === src[ip] &&
      src[ref + 1] === src[ip + 1] &&
      src[ref + 2] === src[ip + 2] &&
      src[ref + 3] === src[ip + 3]
    ) {
      let matchLen = LZ4_MIN_MATCH;
      while (ip + matchLen < matchLimit && src[ref + matchLen] === src[ip + matchLen]) {
        matchLen += 1;
      }
      const litLen = ip - anchor;
      const mlCode = matchLen - LZ4_MIN_MATCH;
      out[op++] = ((litLen < 15 ? litLen : 15) << 4) | (mlCode < 15 ? mlCode : 15);
      if (litLen >= 15) {
        let rem = litLen - 15;
        while (rem >= 255) {
          out[op++] = 255;
          rem -= 255;
        }
        out[op++] = rem;
      }
      if (litLen > 0) {
        out.set(src.subarray(anchor, ip), op);
        op += litLen;
      }
      const offset = ip - ref;
      out[op++] = offset & 0xff;
      out[op++] = (offset >>> 8) & 0xff;
      if (mlCode >= 15) {
        let rem = mlCode - 15;
        while (rem >= 255) {
          out[op++] = 255;
          rem -= 255;
        }
        out[op++] = rem;
      }
      ip += matchLen;
      anchor = ip;
      if (ip <= limit) {
        lz4HashTable[lz4Hash4(src, ip - 2)] = ip - 2;
      }
    } else {
      ip += 1;
    }
  }

  op = emitLz4Literals(src, anchor, len - anchor, out, op);
  return out.subarray(0, op);
}

function emitLz4Literals(src: Uint8Array, start: number, litLen: number, out: Uint8Array, op: number): number {
  out[op++] = (litLen < 15 ? litLen : 15) << 4;
  if (litLen >= 15) {
    let rem = litLen - 15;
    while (rem >= 255) {
      out[op++] = 255;
      rem -= 255;
    }
    out[op++] = rem;
  }
  if (litLen > 0) {
    out.set(src.subarray(start, start + litLen), op);
    op += litLen;
  }
  return op;
}

/**
 * Decompresses a raw LZ4 block (`lz4_flex::block::decompress`) fail-closed into an exact-length buffer.
 * Returns `null` on any truncation, invalid offset, or size mismatch.
 */
export function lz4DecompressBlock(src: Uint8Array, uncompressedLen: number): Uint8Array | null {
  if (uncompressedLen < 0) return null;
  if (uncompressedLen === 0) return src.length === 1 && src[0] === 0 ? new Uint8Array(0) : null;
  const out = new Uint8Array(uncompressedLen);
  let ip = 0;
  let op = 0;
  const srcLen = src.length;

  while (ip < srcLen) {
    const token = src[ip++]!;
    let litLen = token >>> 4;
    if (litLen === 15) {
      let b = 255;
      while (b === 255) {
        if (ip >= srcLen) return null;
        b = src[ip++]!;
        litLen += b;
        if (op + litLen > uncompressedLen) return null;
      }
    }
    if (ip + litLen > srcLen || op + litLen > uncompressedLen) return null;
    if (litLen > 0) {
      out.set(src.subarray(ip, ip + litLen), op);
      ip += litLen;
      op += litLen;
    }
    if (ip === srcLen) break;
    if (ip + 2 > srcLen) return null;
    const offset = src[ip]! | (src[ip + 1]! << 8);
    ip += 2;
    if (offset === 0 || offset > op) return null;

    let matchLen = (token & 0x0f) + LZ4_MIN_MATCH;
    if ((token & 0x0f) === 15) {
      let b = 255;
      while (b === 255) {
        if (ip >= srcLen) return null;
        b = src[ip++]!;
        matchLen += b;
        if (op + matchLen > uncompressedLen) return null;
      }
    }
    if (op + matchLen > uncompressedLen) return null;
    let ref = op - offset;
    for (let i = 0; i < matchLen; i += 1) {
      out[op++] = out[ref++]!;
    }
  }

  return op === uncompressedLen ? out : null;
}

// ---------------------------------------------------------------------------
// F1 Tile Codecs: Raw(0), Delta(1), DoubleDelta(2), Gorilla(3), Lz4(4)
// ---------------------------------------------------------------------------

const f64ScratchBuf = new ArrayBuffer(8);
const f64ScratchView = new DataView(f64ScratchBuf);

function f64ToBits(v: number): bigint {
  f64ScratchView.setFloat64(0, v, true);
  return f64ScratchView.getBigUint64(0, true);
}

function bitsToF64(bits: bigint): number {
  f64ScratchView.setBigUint64(0, bits, true);
  return f64ScratchView.getFloat64(0, true);
}

function encodeRaw(chunk: Float64Array): Uint8Array {
  const bytes = new Uint8Array(chunk.length * 8);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < chunk.length; i += 1) {
    view.setFloat64(i * 8, chunk[i]!, true);
  }
  return bytes;
}

function decodeRawInto(data: Uint8Array, len: number, out: Float64Array): boolean {
  if (data.byteLength !== len * 8) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < len; i += 1) {
    out[i] = view.getFloat64(i * 8, true);
  }
  return true;
}

/** Eligibility matching `rul-sqlite::codec::int_eligible`: finite integer, |v| < 2^53, no -0.0. */
function intEligible(chunk: Float64Array): BigInt64Array | null {
  const n = chunk.length;
  const ints = new BigInt64Array(n);
  for (let i = 0; i < n; i += 1) {
    const v = chunk[i]!;
    if (!Number.isFinite(v) || Math.trunc(v) !== v || Math.abs(v) >= MAX_SAFE_INT_ABS || Object.is(v, -0)) {
      return null;
    }
    ints[i] = BigInt(v);
  }
  return ints;
}

function laneFor(range: bigint): number {
  if (range === 0n) return 0;
  if (range < 256n) return 1;
  if (range < 65_536n) return 2;
  if (range < 4_294_967_296n) return 4;
  return 8;
}

function writeLane(view: DataView, offset: number, lane: number, val: bigint): void {
  if (lane === 1) view.setUint8(offset, Number(val));
  else if (lane === 2) view.setUint16(offset, Number(val), true);
  else if (lane === 4) view.setUint32(offset, Number(val), true);
  else if (lane === 8) view.setBigUint64(offset, val, true);
}

function readLane(view: DataView, offset: number, lane: number): bigint {
  if (lane === 0) return 0n;
  if (lane === 1) return BigInt(view.getUint8(offset));
  if (lane === 2) return BigInt(view.getUint16(offset, true));
  if (lane === 4) return BigInt(view.getUint32(offset, true));
  return view.getBigUint64(offset, true);
}

function encodeDelta(chunk: Float64Array): Uint8Array | null {
  const ints = intEligible(chunk);
  if (!ints) return null;
  const n = ints.length;
  if (n === 0) return new Uint8Array(0);
  if (n === 1) {
    const out = new Uint8Array(17);
    const v = new DataView(out.buffer);
    v.setBigInt64(0, ints[0]!, true);
    v.setBigInt64(8, 0n, true);
    out[16] = 1;
    return out;
  }
  const deltas = new BigInt64Array(n - 1);
  let min = BigInt.asIntN(64, ints[1]! - ints[0]!);
  let max = min;
  deltas[0] = min;
  for (let i = 1; i < n - 1; i += 1) {
    const d = BigInt.asIntN(64, ints[i + 1]! - ints[i]!);
    deltas[i] = d;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  const lane = laneFor(max - min);
  const out = new Uint8Array(17 + (n - 1) * lane);
  const v = new DataView(out.buffer);
  v.setBigInt64(0, ints[0]!, true);
  v.setBigInt64(8, min, true);
  out[16] = lane;
  if (lane > 0) {
    for (let i = 0; i < n - 1; i += 1) {
      writeLane(v, 17 + i * lane, lane, BigInt.asUintN(64, deltas[i]! - min));
    }
  }
  return out;
}

function encodeDoubleDelta(chunk: Float64Array): Uint8Array | null {
  const ints = intEligible(chunk);
  if (!ints || ints.length < 2) return null;
  const n = ints.length;
  const d0 = BigInt.asIntN(64, ints[1]! - ints[0]!);
  if (n === 2) {
    const out = new Uint8Array(25);
    const v = new DataView(out.buffer);
    v.setBigInt64(0, ints[0]!, true);
    v.setBigInt64(8, d0, true);
    v.setBigInt64(16, 0n, true);
    out[24] = 1;
    return out;
  }
  const dds = new BigInt64Array(n - 2);
  let prev = ints[1]!;
  let prevD = d0;
  let min = 0n;
  let max = 0n;
  for (let i = 2; i < n; i += 1) {
    const d = BigInt.asIntN(64, ints[i]! - prev);
    const dd = BigInt.asIntN(64, d - prevD);
    dds[i - 2] = dd;
    if (i === 2) {
      min = dd;
      max = dd;
    } else {
      if (dd < min) min = dd;
      if (dd > max) max = dd;
    }
    prev = ints[i]!;
    prevD = d;
  }
  const lane = laneFor(max - min);
  const out = new Uint8Array(25 + (n - 2) * lane);
  const v = new DataView(out.buffer);
  v.setBigInt64(0, ints[0]!, true);
  v.setBigInt64(8, d0, true);
  v.setBigInt64(16, min, true);
  out[24] = lane;
  if (lane > 0) {
    for (let i = 0; i < n - 2; i += 1) {
      writeLane(v, 25 + i * lane, lane, BigInt.asUintN(64, dds[i]! - min));
    }
  }
  return out;
}

function decodeDeltaInto(data: Uint8Array, len: number, double: boolean, out: Float64Array): boolean {
  if (len === 0) return data.byteLength === 0;
  const header = double ? 25 : 17;
  const initial = double ? 2 : 1;
  if (len < initial || data.byteLength < header) return false;
  const lane = data[header - 1]!;
  if (lane !== 0 && lane !== 1 && lane !== 2 && lane !== 4 && lane !== 8) return false;
  const count = len - initial;
  if (data.byteLength !== header + count * lane) return false;

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const first = view.getBigInt64(0, true);
  out[0] = Number(first);
  if (len === 1) return true;

  if (double) {
    const d0 = view.getBigInt64(8, true);
    let prev = BigInt.asIntN(64, first + d0);
    out[1] = Number(prev);
    if (len === 2) return true;
    const min = view.getBigInt64(16, true);
    let prevD = d0;
    for (let i = 0; i < count; i += 1) {
      const u = readLane(view, 25 + i * lane, lane);
      const d = BigInt.asIntN(64, prevD + BigInt.asIntN(64, min + u));
      prev = BigInt.asIntN(64, prev + d);
      prevD = d;
      out[i + 2] = Number(prev);
    }
    return true;
  }

  const min = view.getBigInt64(8, true);
  let prev = first;
  for (let i = 0; i < count; i += 1) {
    const u = readLane(view, 17 + i * lane, lane);
    prev = BigInt.asIntN(64, prev + BigInt.asIntN(64, min + u));
    out[i + 1] = Number(prev);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Gorilla XOR Bit-Exact Encoder / Decoder (MSB-first, matches rul-sqlite)
// ---------------------------------------------------------------------------

function clz64(v: bigint): number {
  const hi = Number((v >> 32n) & 0xffffffffn);
  if (hi !== 0) return Math.clz32(hi);
  const lo = Number(v & 0xffffffffn);
  return 32 + Math.clz32(lo);
}

function ctz64(v: bigint): number {
  const lo = Number(v & 0xffffffffn);
  if (lo !== 0) return 31 - Math.clz32((lo & -lo) >>> 0);
  const hi = Number((v >> 32n) & 0xffffffffn);
  if (hi !== 0) return 32 + (31 - Math.clz32((hi & -hi) >>> 0));
  return 64;
}

function encodeGorilla(chunk: Float64Array): Uint8Array {
  const n = chunk.length;
  if (n === 0) return new Uint8Array(0);
  // Worst case per f64 after first is 1 + 1 + 5 + 6 + 64 = 77 bits (~10 bytes)
  const out = new Uint8Array(8 + n * 10);
  let bytePos = 0;
  let cur = 0;
  let nbits = 0;

  const writeBit = (b: number) => {
    cur = (cur << 1) | b;
    nbits += 1;
    if (nbits === 8) {
      out[bytePos++] = cur;
      cur = 0;
      nbits = 0;
    }
  };
  const writeBits = (v: bigint, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      writeBit(Number((v >> BigInt(i)) & 1n));
    }
  };

  let prev = f64ToBits(chunk[0]!);
  writeBits(prev, 64);
  let prevLead = 0;
  let prevTrail = 0;
  let windowSet = false;

  for (let i = 1; i < n; i += 1) {
    const bits = f64ToBits(chunk[i]!);
    const xor = prev ^ bits;
    if (xor === 0n) {
      writeBit(0);
    } else {
      writeBit(1);
      const lead = Math.min(clz64(xor), 31);
      const trail = ctz64(xor);
      if (windowSet && lead >= prevLead && trail >= prevTrail) {
        writeBit(0);
        const meaningful = 64 - prevLead - prevTrail;
        writeBits(xor >> BigInt(prevTrail), meaningful);
      } else {
        writeBit(1);
        writeBits(BigInt(lead), 5);
        const meaningful = 64 - lead - trail;
        writeBits(BigInt(meaningful - 1), 6);
        writeBits(xor >> BigInt(trail), meaningful);
        prevLead = lead;
        prevTrail = trail;
        windowSet = true;
      }
    }
    prev = bits;
  }
  if (nbits > 0) {
    out[bytePos++] = cur << (8 - nbits);
  }
  return out.subarray(0, bytePos);
}

function decodeGorillaInto(data: Uint8Array, len: number, out: Float64Array): boolean {
  if (len === 0) return data.byteLength === 0;
  const totalBits = data.byteLength * 8;
  let pos = 0;

  const readBit = (): number => {
    if (pos >= totalBits) return -1;
    const b = (data[pos >>> 3]! >>> (7 - (pos & 7))) & 1;
    pos += 1;
    return b;
  };
  const readBits = (count: number): bigint | null => {
    if (pos + count > totalBits) return null;
    let v = 0n;
    for (let i = 0; i < count; i += 1) {
      const b = (data[pos >>> 3]! >>> (7 - (pos & 7))) & 1;
      pos += 1;
      v = (v << 1n) | BigInt(b);
    }
    return v;
  };

  let prev = readBits(64);
  if (prev === null) return false;
  out[0] = bitsToF64(prev);
  let prevLead = 0;
  let prevTrail = 0;
  let hasWindow = false;

  for (let i = 1; i < len; i += 1) {
    const b0 = readBit();
    if (b0 < 0) return false;
    if (b0 === 0) {
      out[i] = bitsToF64(prev);
      continue;
    }
    const b1 = readBit();
    if (b1 < 0) return false;
    let xor: bigint;
    if (b1 === 0) {
      if (!hasWindow) return false;
      const meaningful = 64 - prevLead - prevTrail;
      const val = readBits(meaningful);
      if (val === null) return false;
      xor = val << BigInt(prevTrail);
    } else {
      const leadB = readBits(5);
      const meanB = readBits(6);
      if (leadB === null || meanB === null) return false;
      const lead = Number(leadB);
      const meaningful = Number(meanB) + 1;
      const trail = 64 - (lead + meaningful);
      if (trail < 0) return false;
      const val = readBits(meaningful);
      if (val === null) return false;
      hasWindow = true;
      prevLead = lead;
      prevTrail = trail;
      xor = val << BigInt(trail);
    }
    prev ^= xor;
    out[i] = bitsToF64(prev);
  }

  return ((pos + 7) >>> 3) === data.byteLength;
}

// ---------------------------------------------------------------------------
// Public Tile & Column API
// ---------------------------------------------------------------------------

function resolveMinSavings(opts?: TileCompressionOptions): number {
  if (opts?.minSavingsBytes !== undefined) return opts.minSavingsBytes;
  if (opts?.mode === 'always') return 0;
  if (opts?.profile === 'fast') return 64;
  if (opts?.profile === 'max-transfer') return 32;
  return 0;
}

/** Encodes a single tile with an explicit codec (returns `null` if ineligible, e.g. non-integer Delta). */
export function encodeTileWith(codec: CodecIdValue, chunk: Float64Array): Uint8Array | null {
  switch (codec) {
    case CodecId.Raw:
      return encodeRaw(chunk);
    case CodecId.Delta:
      return encodeDelta(chunk);
    case CodecId.DoubleDelta:
      return encodeDoubleDelta(chunk);
    case CodecId.Gorilla:
      return encodeGorilla(chunk);
    case CodecId.Lz4:
      return lz4CompressBlock(encodeRaw(chunk));
  }
}

/** Compresses one tile (<= 1024 values), selecting the smallest bit-exact codec. */
export function compressTile(chunk: Float64Array, options?: TileCompressionOptions): CompressedTile {
  if (options?.forceCodec !== undefined) {
    const forced = encodeTileWith(options.forceCodec, chunk);
    if (forced !== null) return { codec: options.forceCodec, data: forced, len: chunk.length };
  }
  const raw = encodeRaw(chunk);
  if (options?.mode === 'off' || options?.profile === 'none') {
    return { codec: CodecId.Raw, data: raw, len: chunk.length };
  }
  const minSavings = resolveMinSavings(options);
  let bestCodec: CodecIdValue = CodecId.Raw;
  let bestData = raw;
  const maxAllowed = raw.byteLength - minSavings;

  const consider = (codec: CodecIdValue, data: Uint8Array | null) => {
    if (!data) return;
    const threshold = bestCodec === CodecId.Raw ? maxAllowed : bestData.byteLength;
    if (data.byteLength < threshold) {
      bestCodec = codec;
      bestData = data;
    }
  };

  consider(CodecId.Delta, encodeDelta(chunk));
  consider(CodecId.DoubleDelta, encodeDoubleDelta(chunk));
  consider(CodecId.Gorilla, encodeGorilla(chunk));
  consider(CodecId.Lz4, lz4CompressBlock(raw));

  return { codec: bestCodec, data: bestData, len: chunk.length };
}

/** Decodes one serialized tile into `out` (length >= `len`). Returns `false` on any corruption or truncation. */
export function tryDecodeTileInto(
  codec: CodecIdValue,
  data: Uint8Array,
  len: number,
  out: Float64Array,
): boolean {
  if (len < 0 || len > out.length) return false;
  switch (codec) {
    case CodecId.Raw:
      return decodeRawInto(data, len, out);
    case CodecId.Delta:
      return decodeDeltaInto(data, len, false, out);
    case CodecId.DoubleDelta:
      return decodeDeltaInto(data, len, true, out);
    case CodecId.Gorilla:
      return decodeGorillaInto(data, len, out);
    case CodecId.Lz4: {
      const raw = lz4DecompressBlock(data, len * 8);
      return raw !== null && decodeRawInto(raw, len, out);
    }
    default:
      return false;
  }
}

/** Decodes one serialized tile into a fresh `Float64Array`, throwing on corruption. */
export function decodeTile(codec: CodecIdValue, data: Uint8Array, len: number): Float64Array {
  const out = new Float64Array(len);
  if (!tryDecodeTileInto(codec, data, len, out)) {
    throw new Error(`Corrupt compressed tile (codec=${codec}, len=${len}, bytes=${data.byteLength})`);
  }
  return out;
}

function makeCompressedColumn(tiles: CompressedTile[], len: number): CompressedColumn {
  return {
    tiles,
    len,
    payloadBytes() {
      let sum = 0;
      for (let i = 0; i < tiles.length; i += 1) sum += tiles[i]!.data.byteLength;
      return sum;
    },
    framedBytes() {
      let sum = 21;
      for (let i = 0; i < tiles.length; i += 1) sum += 5 + tiles[i]!.data.byteLength;
      return sum;
    },
    codecHistogram() {
      const hist: Record<string, number> = {};
      for (let i = 0; i < tiles.length; i += 1) {
        const name = CODEC_NAMES[tiles[i]!.codec];
        hist[name] = (hist[name] ?? 0) + 1;
      }
      return hist;
    },
  };
}

/** Compresses a full `Float64Array` column into `TILE = 1024`-row tiles. */
export function compressColumn(column: Float64Array, options?: TileCompressionOptions): CompressedColumn {
  const n = column.length;
  const tiles: CompressedTile[] = [];
  for (let off = 0; off < n; off += TILE) {
    const end = Math.min(n, off + TILE);
    tiles.push(compressTile(column.subarray(off, end), options));
  }
  return makeCompressedColumn(tiles, n);
}

/**
 * Streams a `CompressedColumn` one tile at a time into a single reusable `Float64Array(TILE)` buffer
 * (O(1024) RAM, never materializing the full column).
 */
export function forEachTile(
  column: CompressedColumn,
  fn: (tileValues: Float64Array, tileIndex: number, rowOffset: number) => void,
): void {
  const scratch = new Float64Array(TILE);
  let rowOffset = 0;
  for (let i = 0; i < column.tiles.length; i += 1) {
    const t = column.tiles[i]!;
    if (t.len > TILE || !tryDecodeTileInto(t.codec, t.data, t.len, scratch)) {
      throw new Error(`Corrupt tile ${i} (codec=${t.codec}, len=${t.len})`);
    }
    fn(scratch.subarray(0, t.len), i, rowOffset);
    rowOffset += t.len;
  }
}

/** Full materialization of a `CompressedColumn` into a `Float64Array`. */
export function decodeColumn(column: CompressedColumn): Float64Array {
  const out = new Float64Array(column.len);
  forEachTile(column, (tileValues, _idx, rowOffset) => {
    out.set(tileValues, rowOffset);
  });
  return out;
}

/** Streaming COUNT + SUM over a `CompressedColumn` using O(1024) decode memory. */
export function countSumCompressed(column: CompressedColumn): [number, number] {
  let sum = 0;
  forEachTile(column, (tile) => {
    for (let i = 0; i < tile.length; i += 1) sum += tile[i]!;
  });
  return [column.len, sum];
}

/** Streaming lockstep filtered COUNT + SUM over two `CompressedColumn`s using O(1024) decode memory. */
export function filterCountSumCompressed(
  filterCol: CompressedColumn,
  valueCol: CompressedColumn,
  pred: FilterPred,
  threshold: number,
): [number, number] {
  if (filterCol.len !== valueCol.len || filterCol.tiles.length !== valueCol.tiles.length) {
    throw new Error('CompressedColumn length mismatch');
  }
  const fBuf = new Float64Array(TILE);
  const vBuf = new Float64Array(TILE);
  let count = 0;
  let sum = 0;
  for (let t = 0; t < filterCol.tiles.length; t += 1) {
    const ft = filterCol.tiles[t]!;
    const vt = valueCol.tiles[t]!;
    if (ft.len !== vt.len || !tryDecodeTileInto(ft.codec, ft.data, ft.len, fBuf) || !tryDecodeTileInto(vt.codec, vt.data, vt.len, vBuf)) {
      throw new Error(`Corrupt tile pair at index ${t}`);
    }
    for (let i = 0; i < ft.len; i += 1) {
      const fv = fBuf[i]!;
      const hit = pred === 'gt' ? fv > threshold : pred === 'lt' ? fv < threshold : fv === threshold;
      if (hit) {
        count += 1;
        sum += vBuf[i]!;
      }
    }
  }
  return [count, sum];
}

// ---------------------------------------------------------------------------
// Verified RULB1-style ColumnarDataset Snapshot Pack / Unpack
// ---------------------------------------------------------------------------

interface SnapshotEntryMeta {
  name: string;
  offset: number;
  len: number;
  crc32c: number;
}

interface SnapshotIndex {
  version: 1;
  rowCount: number;
  names: string[];
  dictionaries: Record<number, string[]>;
  entries: SnapshotEntryMeta[];
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

function serializeCompressedColumn(col: CompressedColumn): Uint8Array {
  let total = 8; // rowCount(u32) + tileCount(u32)
  for (let i = 0; i < col.tiles.length; i += 1) {
    total += 7 + col.tiles[i]!.data.byteLength; // codec(1) + tileLen(2) + dataLen(4) + payload
  }
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  view.setUint32(0, col.len, true);
  view.setUint32(4, col.tiles.length, true);
  let off = 8;
  for (let i = 0; i < col.tiles.length; i += 1) {
    const t = col.tiles[i]!;
    buf[off] = t.codec;
    view.setUint16(off + 1, t.len, true);
    view.setUint32(off + 3, t.data.byteLength, true);
    buf.set(t.data, off + 7);
    off += 7 + t.data.byteLength;
  }
  return buf;
}

function deserializeCompressedColumn(bytes: Uint8Array, expectedRows: number): CompressedColumn {
  if (bytes.byteLength < 8) throw new Error('Corrupt column payload: truncated header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = view.getUint32(0, true);
  const tileCount = view.getUint32(4, true);
  if (len !== expectedRows) throw new Error(`Corrupt column payload: row count ${len} != ${expectedRows}`);
  const tiles: CompressedTile[] = [];
  let off = 8;
  let totalRows = 0;
  for (let i = 0; i < tileCount; i += 1) {
    if (off + 7 > bytes.byteLength) throw new Error('Corrupt column payload: truncated tile header');
    const codec = bytes[off]! as CodecIdValue;
    if (codec > 4) throw new Error(`Unknown tile codec id ${codec}`);
    const tileLen = view.getUint16(off + 1, true);
    const dataLen = view.getUint32(off + 3, true);
    if (tileLen > TILE || off + 7 + dataLen > bytes.byteLength) {
      throw new Error('Corrupt column payload: invalid tile length');
    }
    tiles.push({
      codec,
      len: tileLen,
      data: bytes.subarray(off + 7, off + 7 + dataLen),
    });
    totalRows += tileLen;
    off += 7 + dataLen;
  }
  if (off !== bytes.byteLength || totalRows !== expectedRows) {
    throw new Error('Corrupt column payload: trailing bytes or row sum mismatch');
  }
  return makeCompressedColumn(tiles, len);
}

/**
 * Packs a `ColumnarDataset` into a single tamper-evident `RULB1`-style binary snapshot:
 * `[column_0_tiles || ... || column_k_tiles || index_json || magic("RULB1\0\0\0") || index_len(u32) || index_crc32c(u32)]`.
 */
export function packColumnarSnapshot(dataset: ColumnarDataset, options?: SnapshotPackOptions): Uint8Array {
  const maxBytes = options?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const rawEstimate = dataset.rowCount * dataset.columns.length * 8;
  if (rawEstimate > maxBytes) {
    throw new Error(`Snapshot raw size ${rawEstimate} exceeds maxDecompressedBytes (${maxBytes})`);
  }

  const payloads: Uint8Array[] = [];
  const entries: SnapshotEntryMeta[] = [];
  let offset = 0;

  for (let c = 0; c < dataset.columns.length; c += 1) {
    const compressed = compressColumn(dataset.columns[c]!, options);
    const serialized = serializeCompressedColumn(compressed);
    entries.push({
      name: `col:${c}`,
      offset,
      len: serialized.byteLength,
      crc32c: crc32c(serialized),
    });
    payloads.push(serialized);
    offset += serialized.byteLength;
  }

  const indexObj: SnapshotIndex = {
    version: 1,
    rowCount: dataset.rowCount,
    names: [...dataset.names],
    dictionaries: dataset.dictionaries,
    entries,
  };
  const indexBytes = textEncoder.encode(JSON.stringify(indexObj));
  const indexCrc = crc32c(indexBytes);

  const out = new Uint8Array(offset + indexBytes.byteLength + BUNDLE_TRAILER_LEN);
  for (let i = 0; i < payloads.length; i += 1) {
    out.set(payloads[i]!, entries[i]!.offset);
  }
  out.set(indexBytes, offset);
  const trailerOff = offset + indexBytes.byteLength;
  out.set(BUNDLE_MAGIC, trailerOff);
  const view = new DataView(out.buffer);
  view.setUint32(trailerOff + 8, indexBytes.byteLength, true);
  view.setUint32(trailerOff + 12, indexCrc, true);
  return out;
}

/**
 * Unpacks and verifies a `RULB1` columnar snapshot fail-closed:
 * validates trailer magic, index CRC32C, zip-bomb `maxDecompressedBytes` cap, and every entry's CRC32C
 * before decoding any tile.
 */
export function unpackColumnarSnapshot(
  bytes: Uint8Array,
  options?: SnapshotUnpackOptions,
): ColumnarDataset {
  const maxBytes = options?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  if (bytes.byteLength < BUNDLE_TRAILER_LEN) {
    throw new Error('Corrupt snapshot: truncated RULB1 trailer');
  }
  const trailerOff = bytes.byteLength - BUNDLE_TRAILER_LEN;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[trailerOff + i] !== BUNDLE_MAGIC[i]) {
      throw new Error('Corrupt snapshot: bad RULB1 magic');
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const indexLen = view.getUint32(trailerOff + 8, true);
  const expectedIndexCrc = view.getUint32(trailerOff + 12, true);
  if (indexLen === 0 || indexLen > trailerOff) {
    throw new Error('Corrupt snapshot: invalid index length');
  }
  const indexOff = trailerOff - indexLen;
  const indexSlice = bytes.subarray(indexOff, trailerOff);
  if (crc32c(indexSlice) !== expectedIndexCrc) {
    throw new Error('Corrupt snapshot: index CRC32C mismatch (tampered)');
  }

  let index: SnapshotIndex;
  try {
    index = JSON.parse(textDecoder.decode(indexSlice)) as SnapshotIndex;
  } catch {
    throw new Error('Corrupt snapshot: malformed index JSON');
  }
  if (
    index.version !== 1 ||
    !Number.isInteger(index.rowCount) ||
    index.rowCount < 0 ||
    !Array.isArray(index.names) ||
    !Array.isArray(index.entries) ||
    index.entries.length !== index.names.length
  ) {
    throw new Error('Corrupt snapshot: invalid index schema');
  }

  // Zip-bomb guard checked BEFORE allocating any Float64Array
  const totalUncompressed = index.rowCount * index.names.length * 8;
  if (!Number.isSafeInteger(totalUncompressed) || totalUncompressed > maxBytes) {
    throw new Error(`Snapshot declares ${totalUncompressed} uncompressed bytes exceeding maxDecompressedBytes (${maxBytes})`);
  }

  const columns: Float64Array[] = [];
  for (let c = 0; c < index.entries.length; c += 1) {
    const meta = index.entries[c]!;
    if (
      !Number.isInteger(meta.offset) ||
      !Number.isInteger(meta.len) ||
      meta.offset < 0 ||
      meta.len < 0 ||
      meta.offset + meta.len > indexOff
    ) {
      throw new Error(`Corrupt snapshot: entry ${c} out of bounds`);
    }
    const slice = bytes.subarray(meta.offset, meta.offset + meta.len);
    if (crc32c(slice) !== (meta.crc32c >>> 0)) {
      throw new Error(`Corrupt snapshot: entry ${meta.name} CRC32C mismatch (tampered)`);
    }
    const compressed = deserializeCompressedColumn(slice, index.rowCount);
    columns.push(decodeColumn(compressed));
  }

  return {
    names: index.names,
    columns,
    dictionaries: index.dictionaries ?? {},
    rowCount: index.rowCount,
  };
}
