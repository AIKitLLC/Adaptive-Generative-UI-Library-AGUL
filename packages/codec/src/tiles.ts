/**
 * Columnar F1 tile compression (`TILE = 1024`) & tamper-evident `RULB1`-style snapshot codec,
 * 100% wire-compatible with `rul-sqlite` (`crates/columns/src/codec.rs`).
 *
 * Performance & Memory Guarantees:
 * - Zero `ArrayBuffer` slab retention: every compressed tile returns an exact `1.00×` tight buffer
 *   (fixes the 33.28× Gorilla / 2.07× LZ4 backing-buffer amplification).
 * - Zero-BigInt 32/53-bit fast paths for `Delta` & `DoubleDelta` (automatic BigInt fallback near ±2^53).
 * - Dual-u32 word-packed bit-exact `Gorilla` XOR (zero BigInt, bit-exact for `-0.0`, NaN payloads, `±Inf`, subnormals).
 * - Little-endian `Uint8Array` memcpy fast path for `Raw` tiles and zero-copy `rawView` during selection.
 * - Reusable scratch buffers for zero per-tile GC churn; streaming `forEachTile` uses O(1024) RAM.
 */

import {
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  type CompressionMode,
  type CompressionProfile,
} from './config.js';
import { crc32c } from './crc32c.js';
import { lz4CompressBytes, lz4TryDecompressInto } from './lz4.js';

export const TILE = 1024;
const BUNDLE_MAGIC = new Uint8Array([0x52, 0x55, 0x4c, 0x42, 0x31, 0x00, 0x00, 0x00]); // "RULB1\0\0\0"
const BUNDLE_TRAILER_LEN = 16; // magic(8) + indexLen(4) + indexCrc32c(4)
const MAX_SAFE_INT_ABS = 9_007_199_254_740_992; // 2^53
const FAST_DELTA_MAX_ABS = 70_368_744_177_664; // 2^46 (guarantees |d| < 2^47, |dd| < 2^48, range < 2^49 < 2^53)
const POW32 = 4_294_967_296;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;

export const CodecId = {
  Raw: 0,
  Delta: 1,
  DoubleDelta: 2,
  Gorilla: 3,
  Lz4: 4,
} as const;

export type CodecIdValue = (typeof CodecId)[keyof typeof CodecId];

export type TileFilterPred = 'gt' | 'lt' | 'eq';

export interface ColumnarDatasetLike {
  readonly names: readonly string[];
  readonly columns: readonly Float64Array[];
  readonly dictionaries: Record<number, string[]>;
  readonly rowCount: number;
}

export interface TileCompressionOptions {
  /** 'off' forces Raw; 'auto' (default) picks smallest per tile honoring minSavingsBytes; 'always' uses all codecs with 0 minSavings. */
  readonly mode?: CompressionMode;
  /** Profile matching `rul-sqlite` presets (`none` disables compression). */
  readonly profile?: CompressionProfile;
  /** Minimum byte savings required over Raw to choose a compressed codec (default depends on profile). */
  readonly minSavingsBytes?: number;
  /** Restrict to one explicit codec (primarily for testing/benchmarking). */
  readonly forceCodec?: CodecIdValue;
}

export interface SnapshotPackOptions extends TileCompressionOptions {
  /** Maximum uncompressed bytes allowed when packing/unpacking (zip-bomb guard, default 256 MiB). */
  readonly maxDecompressedBytes?: number;
}

export interface SnapshotUnpackOptions {
  /** Maximum uncompressed bytes allowed when unpacking (zip-bomb guard, default 256 MiB). */
  readonly maxDecompressedBytes?: number;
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

// Reusable module-level scratch buffers (single-threaded JS; NEVER returned directly without `.slice()`)
const f64ConvBuf = new ArrayBuffer(8);
const f64ConvF64 = new Float64Array(f64ConvBuf);
const f64ConvU32 = new Uint32Array(f64ConvBuf);
const f64ConvDV = new DataView(f64ConvBuf);

const deltaScratch = new Float64Array(TILE);
const doubleDeltaScratch = new Float64Array(TILE);
const gorillaScratch = new Uint8Array(8 + TILE * 10);
const lz4DecodeTileScratch = new Uint8Array(TILE * 8);

// ---------------------------------------------------------------------------
// Raw (0) — little-endian memcpy fast path
// ---------------------------------------------------------------------------

function rawBytesView(chunk: Float64Array): Uint8Array {
  if (IS_LITTLE_ENDIAN) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  const bytes = new Uint8Array(chunk.length * 8);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < chunk.length; i += 1) {
    view.setFloat64(i * 8, chunk[i]!, true);
  }
  return bytes;
}

function encodeRaw(chunk: Float64Array): Uint8Array {
  if (IS_LITTLE_ENDIAN) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength).slice();
  }
  return rawBytesView(chunk);
}

function decodeRawInto(data: Uint8Array, len: number, out: Float64Array): boolean {
  const byteLen = len * 8;
  if (data.byteLength !== byteLen) return false;
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer, out.byteOffset, byteLen).set(data);
    return true;
  }
  const view = new DataView(data.buffer, data.byteOffset, byteLen);
  for (let i = 0; i < len; i += 1) {
    out[i] = view.getFloat64(i * 8, true);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Delta (1) & DoubleDelta (2) — Zero-BigInt fast path + BigInt edge fallback
// ---------------------------------------------------------------------------

/** Returns 0 = ineligible, 1 = fast-path eligible (|v| < 2^46), 2 = BigInt-path eligible (|v| < 2^53). */
function checkIntEligibility(chunk: Float64Array): 0 | 1 | 2 {
  const n = chunk.length;
  let needsBigInt = false;
  for (let i = 0; i < n; i += 1) {
    const v = chunk[i]!;
    if (!Number.isFinite(v) || Math.trunc(v) !== v) return 0;
    const abs = v < 0 ? -v : v;
    if (abs >= MAX_SAFE_INT_ABS) return 0;
    if (v === 0 && 1 / v < 0) return 0; // exclude -0.0 (bits differ from +0.0)
    if (abs >= FAST_DELTA_MAX_ABS) needsBigInt = true;
  }
  return needsBigInt ? 2 : 1;
}

function laneForNumber(range: number): number {
  if (range === 0) return 0;
  if (range < 256) return 1;
  if (range < 65_536) return 2;
  if (range < 4_294_967_296) return 4;
  return 8;
}

function laneForBigInt(range: bigint): number {
  if (range === 0n) return 0;
  if (range < 256n) return 1;
  if (range < 65_536n) return 2;
  if (range < 4_294_967_296n) return 4;
  return 8;
}

function writeSafeI64LE(view: DataView, offset: number, val: number): void {
  const lo = val >>> 0;
  const hi = Math.floor(val / POW32);
  view.setUint32(offset, lo, true);
  view.setInt32(offset + 4, hi, true);
}

function writeLaneBigInt(view: DataView, offset: number, lane: number, val: bigint): void {
  if (lane === 1) view.setUint8(offset, Number(val));
  else if (lane === 2) view.setUint16(offset, Number(val), true);
  else if (lane === 4) view.setUint32(offset, Number(val), true);
  else if (lane === 8) view.setBigUint64(offset, val, true);
}

function readLaneBigInt(view: DataView, offset: number, lane: number): bigint {
  if (lane === 0) return 0n;
  if (lane === 1) return BigInt(view.getUint8(offset));
  if (lane === 2) return BigInt(view.getUint16(offset, true));
  if (lane === 4) return BigInt(view.getUint32(offset, true));
  return view.getBigUint64(offset, true);
}

function encodeDeltaFast(chunk: Float64Array): Uint8Array {
  const n = chunk.length;
  if (n === 0) return new Uint8Array(0);
  if (n === 1) {
    const out = new Uint8Array(17);
    const v = new DataView(out.buffer);
    writeSafeI64LE(v, 0, chunk[0]!);
    v.setUint32(8, 0, true);
    v.setInt32(12, 0, true);
    out[16] = 1;
    return out;
  }
  const deltas = n - 1 <= TILE ? deltaScratch : new Float64Array(n - 1);
  let min = chunk[1]! - chunk[0]!;
  let max = min;
  deltas[0] = min;
  for (let i = 1; i < n - 1; i += 1) {
    const d = chunk[i + 1]! - chunk[i]!;
    deltas[i] = d;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  const lane = laneForNumber(max - min);
  const count = n - 1;
  const out = new Uint8Array(17 + count * lane);
  const v = new DataView(out.buffer);
  writeSafeI64LE(v, 0, chunk[0]!);
  writeSafeI64LE(v, 8, min);
  out[16] = lane;

  if (lane === 1) {
    for (let i = 0; i < count; i += 1) {
      out[17 + i] = deltas[i]! - min;
    }
  } else if (lane === 2) {
    let off = 17;
    for (let i = 0; i < count; i += 1) {
      const u = deltas[i]! - min;
      out[off] = u & 0xff;
      out[off + 1] = (u >>> 8) & 0xff;
      off += 2;
    }
  } else if (lane === 4) {
    for (let i = 0; i < count; i += 1) {
      v.setUint32(17 + i * 4, (deltas[i]! - min) >>> 0, true);
    }
  } else if (lane === 8) {
    for (let i = 0; i < count; i += 1) {
      const u = deltas[i]! - min;
      v.setUint32(17 + i * 8, u >>> 0, true);
      v.setUint32(17 + i * 8 + 4, Math.floor(u / POW32) >>> 0, true);
    }
  }
  return out;
}

function encodeDeltaBigInt(chunk: Float64Array): Uint8Array {
  const n = chunk.length;
  if (n === 0) return new Uint8Array(0);
  const ints = new BigInt64Array(n);
  for (let i = 0; i < n; i += 1) ints[i] = BigInt(chunk[i]!);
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
  const lane = laneForBigInt(max - min);
  const out = new Uint8Array(17 + (n - 1) * lane);
  const v = new DataView(out.buffer);
  v.setBigInt64(0, ints[0]!, true);
  v.setBigInt64(8, min, true);
  out[16] = lane;
  if (lane > 0) {
    for (let i = 0; i < n - 1; i += 1) {
      writeLaneBigInt(v, 17 + i * lane, lane, BigInt.asUintN(64, deltas[i]! - min));
    }
  }
  return out;
}

function encodeDeltaWithEligibility(chunk: Float64Array, elig: 0 | 1 | 2): Uint8Array | null {
  if (elig === 0) return null;
  return elig === 1 ? encodeDeltaFast(chunk) : encodeDeltaBigInt(chunk);
}

function encodeDoubleDeltaFast(chunk: Float64Array): Uint8Array | null {
  const n = chunk.length;
  if (n < 2) return null;
  const d0 = chunk[1]! - chunk[0]!;
  if (n === 2) {
    const out = new Uint8Array(25);
    const v = new DataView(out.buffer);
    writeSafeI64LE(v, 0, chunk[0]!);
    writeSafeI64LE(v, 8, d0);
    v.setUint32(16, 0, true);
    v.setInt32(20, 0, true);
    out[24] = 1;
    return out;
  }
  const count = n - 2;
  const dds = count <= TILE ? doubleDeltaScratch : new Float64Array(count);
  let prev = chunk[1]!;
  let prevD = d0;
  let min = 0;
  let max = 0;
  for (let i = 2; i < n; i += 1) {
    const cur = chunk[i]!;
    const d = cur - prev;
    const dd = d - prevD;
    dds[i - 2] = dd;
    if (i === 2) {
      min = dd;
      max = dd;
    } else {
      if (dd < min) min = dd;
      if (dd > max) max = dd;
    }
    prev = cur;
    prevD = d;
  }
  const lane = laneForNumber(max - min);
  const out = new Uint8Array(25 + count * lane);
  const v = new DataView(out.buffer);
  writeSafeI64LE(v, 0, chunk[0]!);
  writeSafeI64LE(v, 8, d0);
  writeSafeI64LE(v, 16, min);
  out[24] = lane;

  if (lane === 1) {
    for (let i = 0; i < count; i += 1) {
      out[25 + i] = dds[i]! - min;
    }
  } else if (lane === 2) {
    let off = 25;
    for (let i = 0; i < count; i += 1) {
      const u = dds[i]! - min;
      out[off] = u & 0xff;
      out[off + 1] = (u >>> 8) & 0xff;
      off += 2;
    }
  } else if (lane === 4) {
    for (let i = 0; i < count; i += 1) {
      v.setUint32(25 + i * 4, (dds[i]! - min) >>> 0, true);
    }
  } else if (lane === 8) {
    for (let i = 0; i < count; i += 1) {
      const u = dds[i]! - min;
      v.setUint32(25 + i * 8, u >>> 0, true);
      v.setUint32(25 + i * 8 + 4, Math.floor(u / POW32) >>> 0, true);
    }
  }
  return out;
}

function encodeDoubleDeltaBigInt(chunk: Float64Array): Uint8Array | null {
  const n = chunk.length;
  if (n < 2) return null;
  const ints = new BigInt64Array(n);
  for (let i = 0; i < n; i += 1) ints[i] = BigInt(chunk[i]!);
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
  const lane = laneForBigInt(max - min);
  const out = new Uint8Array(25 + (n - 2) * lane);
  const v = new DataView(out.buffer);
  v.setBigInt64(0, ints[0]!, true);
  v.setBigInt64(8, d0, true);
  v.setBigInt64(16, min, true);
  out[24] = lane;
  if (lane > 0) {
    for (let i = 0; i < n - 2; i += 1) {
      writeLaneBigInt(v, 25 + i * lane, lane, BigInt.asUintN(64, dds[i]! - min));
    }
  }
  return out;
}

function encodeDoubleDeltaWithEligibility(chunk: Float64Array, elig: 0 | 1 | 2): Uint8Array | null {
  if (elig === 0 || chunk.length < 2) return null;
  return elig === 1 ? encodeDoubleDeltaFast(chunk) : encodeDoubleDeltaBigInt(chunk);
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
  const firstLo = view.getUint32(0, true);
  const firstHi = view.getInt32(4, true);

  if (!double) {
    const minLo = view.getUint32(8, true);
    const minHi = view.getInt32(12, true);
    // Provably safe zero-BigInt fast path for len <= TILE when |first| < 2^44 and |min| < 2^40
    if (
      lane <= 4 &&
      len <= TILE &&
      firstHi > -0x1000 &&
      firstHi < 0x1000 &&
      minHi > -0x100 &&
      minHi < 0x100
    ) {
      let prev = firstHi * POW32 + firstLo;
      out[0] = prev;
      if (len === 1) return true;
      const min = minHi * POW32 + minLo;
      if (lane === 0) {
        for (let i = 0; i < count; i += 1) {
          prev += min;
          out[i + 1] = prev;
        }
      } else if (lane === 1) {
        for (let i = 0; i < count; i += 1) {
          prev += min + data[17 + i]!;
          out[i + 1] = prev;
        }
      } else if (lane === 2) {
        let off = 17;
        for (let i = 0; i < count; i += 1) {
          prev += min + (data[off]! | (data[off + 1]! << 8));
          out[i + 1] = prev;
          off += 2;
        }
      } else {
        for (let i = 0; i < count; i += 1) {
          prev += min + view.getUint32(17 + i * 4, true);
          out[i + 1] = prev;
        }
      }
      return true;
    }

    // Exact wrapping i64 BigInt fallback for lane 8 or values near ±2^53
    const first = view.getBigInt64(0, true);
    out[0] = Number(first);
    if (len === 1) return true;
    const min = view.getBigInt64(8, true);
    let prev = first;
    for (let i = 0; i < count; i += 1) {
      const u = readLaneBigInt(view, 17 + i * lane, lane);
      prev = BigInt.asIntN(64, prev + BigInt.asIntN(64, min + u));
      out[i + 1] = Number(prev);
    }
    return true;
  }

  // DoubleDelta
  const d0Lo = view.getUint32(8, true);
  const d0Hi = view.getInt32(12, true);
  const minLo = view.getUint32(16, true);
  const minHi = view.getInt32(20, true);
  if (
    lane <= 2 &&
    len <= TILE &&
    firstHi > -0x1000 &&
    firstHi < 0x1000 &&
    d0Hi > -0x100 &&
    d0Hi < 0x100 &&
    (minHi === 0 || minHi === -1)
  ) {
    const first = firstHi * POW32 + firstLo;
    const d0 = d0Hi * POW32 + d0Lo;
    let prev = first + d0;
    out[0] = first;
    out[1] = prev;
    if (len === 2) return true;
    const min = minHi * POW32 + minLo;
    let prevD = d0;
    if (lane === 0) {
      for (let i = 0; i < count; i += 1) {
        prevD += min;
        prev += prevD;
        out[i + 2] = prev;
      }
    } else if (lane === 1) {
      for (let i = 0; i < count; i += 1) {
        prevD += min + data[25 + i]!;
        prev += prevD;
        out[i + 2] = prev;
      }
    } else {
      let off = 25;
      for (let i = 0; i < count; i += 1) {
        prevD += min + (data[off]! | (data[off + 1]! << 8));
        prev += prevD;
        out[i + 2] = prev;
        off += 2;
      }
    }
    return true;
  }

  const first = view.getBigInt64(0, true);
  const d0 = view.getBigInt64(8, true);
  let prev = BigInt.asIntN(64, first + d0);
  out[0] = Number(first);
  out[1] = Number(prev);
  if (len === 2) return true;
  const min = view.getBigInt64(16, true);
  let prevD = d0;
  for (let i = 0; i < count; i += 1) {
    const u = readLaneBigInt(view, 25 + i * lane, lane);
    const d = BigInt.asIntN(64, prevD + BigInt.asIntN(64, min + u));
    prev = BigInt.asIntN(64, prev + d);
    prevD = d;
    out[i + 2] = Number(prev);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Gorilla XOR (3) — Dual-u32 Bit-Exact Word-Packed Encoder / Decoder (Zero BigInt)
// ---------------------------------------------------------------------------

function encodeGorilla(chunk: Float64Array): Uint8Array {
  const n = chunk.length;
  if (n === 0) return new Uint8Array(0);
  const need = 8 + n * 10;
  const out = need <= gorillaScratch.length ? gorillaScratch : new Uint8Array(need);
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  // Little-endian direct Uint32Array view over Float64Array for zero-DataView bit extraction
  let u32: Uint32Array | null = null;
  if (IS_LITTLE_ENDIAN && (chunk.byteOffset & 3) === 0) {
    u32 = new Uint32Array(chunk.buffer, chunk.byteOffset, n * 2);
  }

  let prevLo: number;
  let prevHi: number;
  if (u32 !== null) {
    prevLo = u32[0]!;
    prevHi = u32[1]!;
  } else {
    f64ConvDV.setFloat64(0, chunk[0]!, true);
    prevLo = f64ConvDV.getUint32(0, true);
    prevHi = f64ConvDV.getUint32(4, true);
  }

  // First 64 bits verbatim MSB-first: prevHi (32b) then prevLo (32b)
  out[0] = (prevHi >>> 24) & 0xff;
  out[1] = (prevHi >>> 16) & 0xff;
  out[2] = (prevHi >>> 8) & 0xff;
  out[3] = prevHi & 0xff;
  out[4] = (prevLo >>> 24) & 0xff;
  out[5] = (prevLo >>> 16) & 0xff;
  out[6] = (prevLo >>> 8) & 0xff;
  out[7] = prevLo & 0xff;
  bytePos = 8;

  let prevLead = 0;
  let prevTrail = 0;
  let windowSet = false;

  // Zero-closure register-resident bit writer: `bitBuf`, `bitCount`, `bytePos` stay in CPU registers
  // (eliminates V8 heap Context slots from prior `pushBits24`/`pushBits32` closures).
  for (let i = 1; i < n; i += 1) {
    let lo: number;
    let hi: number;
    if (u32 !== null) {
      lo = u32[i * 2]!;
      hi = u32[i * 2 + 1]!;
    } else {
      f64ConvDV.setFloat64(0, chunk[i]!, true);
      lo = f64ConvDV.getUint32(0, true);
      hi = f64ConvDV.getUint32(4, true);
    }

    const xorHi = (prevHi ^ hi) >>> 0;
    const xorLo = (prevLo ^ lo) >>> 0;

    if (xorHi === 0 && xorLo === 0) {
      bitBuf = bitBuf << 1;
      bitCount += 1;
      if (bitCount >= 8) {
        bitCount -= 8;
        out[bytePos++] = (bitBuf >>> bitCount) & 0xff;
        bitBuf &= (1 << bitCount) - 1;
      }
    } else {
      const leadRaw = xorHi !== 0 ? Math.clz32(xorHi) : 32 + Math.clz32(xorLo);
      const lead = leadRaw > 31 ? 31 : leadRaw;
      const trail =
        xorLo !== 0
          ? 31 - Math.clz32((xorLo & -xorLo) >>> 0)
          : 32 + (31 - Math.clz32((xorHi & -xorHi) >>> 0));

      let effTrail: number;
      let meaningful: number;
      if (windowSet && lead >= prevLead && trail >= prevTrail) {
        // Control bits '10' (2 bits)
        bitBuf = (bitBuf << 2) | 2;
        bitCount += 2;
        if (bitCount >= 8) {
          bitCount -= 8;
          out[bytePos++] = (bitBuf >>> bitCount) & 0xff;
          bitBuf &= (1 << bitCount) - 1;
        }
        effTrail = prevTrail;
        meaningful = 64 - prevLead - prevTrail;
      } else {
        // Control bits '11' + 5-bit lead + 6-bit (meaningful - 1) = 13 bits in one push
        effTrail = trail;
        meaningful = 64 - lead - trail;
        bitBuf = (bitBuf << 13) | (3 << 11) | (lead << 6) | (meaningful - 1);
        bitCount += 13;
        while (bitCount >= 8) {
          bitCount -= 8;
          out[bytePos++] = (bitBuf >>> bitCount) & 0xff;
        }
        bitBuf &= (1 << bitCount) - 1;
        prevLead = lead;
        prevTrail = trail;
        windowSet = true;
      }

      // Shift (xorHi, xorLo) >>> effTrail
      let sHi: number;
      let sLo: number;
      if (effTrail === 0) {
        sHi = xorHi;
        sLo = xorLo;
      } else if (effTrail < 32) {
        sHi = xorHi >>> effTrail;
        sLo = ((xorLo >>> effTrail) | (xorHi << (32 - effTrail))) >>> 0;
      } else {
        sHi = 0;
        sLo = xorHi >>> (effTrail - 32);
      }

      // Write meaningful bits MSB-first (up to 32 hi bits when meaningful > 32, then 32 lo bits)
      let rem = meaningful;
      let word = rem > 32 ? sHi : sLo;
      let bits = rem > 32 ? rem - 32 : rem;
      while (bits > 0) {
        const take = bits <= 24 ? bits : bits - 16;
        const part = bits <= 24 ? word & ((1 << take) - 1) : (word >>> 16) & ((1 << take) - 1);
        bitBuf = (bitBuf << take) | part;
        bitCount += take;
        while (bitCount >= 8) {
          bitCount -= 8;
          out[bytePos++] = (bitBuf >>> bitCount) & 0xff;
        }
        bitBuf &= (1 << bitCount) - 1;
        bits -= take;
        if (bits === 0 && rem > 32) {
          rem = 32;
          word = sLo;
          bits = 32;
        }
      }
    }

    prevLo = lo;
    prevHi = hi;
  }

  if (bitCount > 0) {
    out[bytePos++] = (bitBuf << (8 - bitCount)) & 0xff;
  }
  // Exact 1.00x backing ArrayBuffer — never retain gorillaScratch!
  return out.slice(0, bytePos);
}

function decodeGorillaInto(data: Uint8Array, len: number, out: Float64Array): boolean {
  if (len === 0) return data.byteLength === 0;
  const dataLen = data.byteLength;
  if (dataLen < 8) return false;

  let byteIdx = 8;
  let bitBuf = 0;
  let bitCount = 0;

  let outU32: Uint32Array | null = null;
  if (IS_LITTLE_ENDIAN && (out.byteOffset & 3) === 0) {
    outU32 = new Uint32Array(out.buffer, out.byteOffset, len * 2);
  }

  // First 64 bits directly from bytes 0..7 (MSB-first big-endian 64-bit word)
  let prevHi = ((data[0]! << 24) | (data[1]! << 16) | (data[2]! << 8) | data[3]!) >>> 0;
  let prevLo = ((data[4]! << 24) | (data[5]! << 16) | (data[6]! << 8) | data[7]!) >>> 0;

  if (outU32 !== null) {
    outU32[0] = prevLo;
    outU32[1] = prevHi;
  } else {
    f64ConvDV.setUint32(0, prevLo, true);
    f64ConvDV.setUint32(4, prevHi, true);
    out[0] = f64ConvDV.getFloat64(0, true);
  }

  let prevLead = 0;
  let prevTrail = 0;
  let hasWindow = false;

  // Zero-closure register-resident Gorilla bit reader
  for (let i = 1; i < len; i += 1) {
    if (bitCount === 0) {
      if (byteIdx >= dataLen) return false;
      bitBuf = data[byteIdx++]!;
      bitCount = 8;
    }
    bitCount -= 1;
    const b0 = (bitBuf >>> bitCount) & 1;
    bitBuf &= (1 << bitCount) - 1;

    if (b0 !== 0) {
      if (bitCount === 0) {
        if (byteIdx >= dataLen) return false;
        bitBuf = data[byteIdx++]!;
        bitCount = 8;
      }
      bitCount -= 1;
      const b1 = (bitBuf >>> bitCount) & 1;
      bitBuf &= (1 << bitCount) - 1;

      let meaningful: number;
      let trail: number;
      if (b1 === 0) {
        if (!hasWindow) return false;
        meaningful = 64 - prevLead - prevTrail;
        trail = prevTrail;
      } else {
        while (bitCount < 11) {
          if (byteIdx >= dataLen) return false;
          bitBuf = (bitBuf << 8) | data[byteIdx++]!;
          bitCount += 8;
        }
        bitCount -= 11;
        const meta = (bitBuf >>> bitCount) & 2047;
        bitBuf &= (1 << bitCount) - 1;
        const lead = meta >>> 6;
        meaningful = (meta & 63) + 1;
        trail = 64 - (lead + meaningful);
        if (trail < 0) return false;
        hasWindow = true;
        prevLead = lead;
        prevTrail = trail;
      }

      // Read `meaningful` bits (1..64) MSB-first into (valHi, valLo) in 16/24-bit chunks
      let valHi = 0;
      let valLo = 0;
      let rem = meaningful;
      while (rem > 0) {
        const take = rem > 32 ? (rem - 32 > 16 ? rem - 48 : rem - 32) : rem > 24 ? rem - 16 : rem;
        while (bitCount < take) {
          if (byteIdx >= dataLen) return false;
          bitBuf = (bitBuf << 8) | data[byteIdx++]!;
          bitCount += 8;
        }
        bitCount -= take;
        const chunkBits = (bitBuf >>> bitCount) & ((1 << take) - 1);
        bitBuf &= (1 << bitCount) - 1;
        if (rem > 32) {
          valHi = ((valHi << take) | chunkBits) >>> 0;
        } else {
          valLo = ((valLo << take) | chunkBits) >>> 0;
        }
        rem -= take;
      }

      let xorHi: number;
      let xorLo: number;
      if (trail === 0) {
        xorHi = valHi;
        xorLo = valLo;
      } else if (trail < 32) {
        xorHi = ((valHi << trail) | (valLo >>> (32 - trail))) >>> 0;
        xorLo = (valLo << trail) >>> 0;
      } else {
        xorHi = (valLo << (trail - 32)) >>> 0;
        xorLo = 0;
      }

      prevHi = (prevHi ^ xorHi) >>> 0;
      prevLo = (prevLo ^ xorLo) >>> 0;
    }

    if (outU32 !== null) {
      outU32[i * 2] = prevLo;
      outU32[i * 2 + 1] = prevHi;
    } else {
      f64ConvU32[0] = prevLo;
      f64ConvU32[1] = prevHi;
      out[i] = f64ConvF64[0]!;
    }
  }

  const totalBitsRead = byteIdx * 8 - bitCount;
  return ((totalBitsRead + 7) >>> 3) === dataLen;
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
      return encodeDeltaWithEligibility(chunk, checkIntEligibility(chunk));
    case CodecId.DoubleDelta:
      return encodeDoubleDeltaWithEligibility(chunk, checkIntEligibility(chunk));
    case CodecId.Gorilla:
      return encodeGorilla(chunk);
    case CodecId.Lz4:
      return lz4CompressBytes(rawBytesView(chunk));
  }
}

/** Compresses one tile (<= 1024 values), selecting the smallest bit-exact codec with zero slab retention. */
export function compressTile(chunk: Float64Array, options?: TileCompressionOptions): CompressedTile {
  if (options?.forceCodec !== undefined) {
    const forced = encodeTileWith(options.forceCodec, chunk);
    if (forced !== null) return { codec: options.forceCodec, data: forced, len: chunk.length };
  }
  if (options?.mode === 'off' || options?.profile === 'none') {
    return { codec: CodecId.Raw, data: encodeRaw(chunk), len: chunk.length };
  }

  const rawByteLen = chunk.length * 8;
  const minSavings = resolveMinSavings(options);
  const maxAllowed = rawByteLen - minSavings;

  let bestCodec: CodecIdValue = CodecId.Raw;
  let bestData: Uint8Array | null = null;
  let bestLen = rawByteLen;

  const consider = (codec: CodecIdValue, data: Uint8Array | null) => {
    if (!data) return;
    const threshold = bestCodec === CodecId.Raw ? maxAllowed : bestLen;
    if (data.byteLength < threshold) {
      bestCodec = codec;
      bestData = data;
      bestLen = data.byteLength;
    }
  };

  // Single eligibility scan shared by Delta and DoubleDelta
  const elig = checkIntEligibility(chunk);
  if (elig !== 0) {
    consider(CodecId.Delta, encodeDeltaWithEligibility(chunk, elig));
    consider(CodecId.DoubleDelta, encodeDoubleDeltaWithEligibility(chunk, elig));
  }
  consider(CodecId.Gorilla, encodeGorilla(chunk));
  consider(CodecId.Lz4, lz4CompressBytes(rawBytesView(chunk)));

  return {
    codec: bestCodec,
    data: bestData ?? encodeRaw(chunk),
    len: chunk.length,
  };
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
      const byteLen = len * 8;
      if (IS_LITTLE_ENDIAN) {
        const outBytes = new Uint8Array(out.buffer, out.byteOffset, byteLen);
        return lz4TryDecompressInto(data, outBytes) === byteLen;
      }
      const scratch =
        byteLen <= lz4DecodeTileScratch.length
          ? lz4DecodeTileScratch.subarray(0, byteLen)
          : new Uint8Array(byteLen);
      return lz4TryDecompressInto(data, scratch) === byteLen && decodeRawInto(scratch, len, out);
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
  let rowOffset = 0;
  for (let i = 0; i < column.tiles.length; i += 1) {
    const t = column.tiles[i]!;
    if (t.len > TILE || !tryDecodeTileInto(t.codec, t.data, t.len, out.subarray(rowOffset, rowOffset + t.len))) {
      throw new Error(`Corrupt tile ${i} (codec=${t.codec}, len=${t.len})`);
    }
    rowOffset += t.len;
  }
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
  pred: TileFilterPred,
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
    if (
      ft.len !== vt.len ||
      !tryDecodeTileInto(ft.codec, ft.data, ft.len, fBuf) ||
      !tryDecodeTileInto(vt.codec, vt.data, vt.len, vBuf)
    ) {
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
  let total = 8;
  for (let i = 0; i < col.tiles.length; i += 1) {
    total += 7 + col.tiles[i]!.data.byteLength;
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
 * Packs a `ColumnarDatasetLike` into a single tamper-evident `RULB1`-style binary snapshot:
 * `[column_0_tiles || ... || column_k_tiles || index_json || magic("RULB1\0\0\0") || index_len(u32) || index_crc32c(u32)]`.
 */
export function packColumnarSnapshot(dataset: ColumnarDatasetLike, options?: SnapshotPackOptions): Uint8Array {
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
): { names: string[]; columns: Float64Array[]; dictionaries: Record<number, string[]>; rowCount: number } {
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

  const totalUncompressed = index.rowCount * index.names.length * 8;
  if (!Number.isSafeInteger(totalUncompressed) || totalUncompressed > maxBytes) {
    throw new Error(
      `Snapshot declares ${totalUncompressed} uncompressed bytes exceeding maxDecompressedBytes (${maxBytes})`,
    );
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
