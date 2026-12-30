import { describe, it, expect } from 'vite-plus/test';
import { columnarizeRows, createJsAnalyticsEngine } from './engine.js';
import {
  TILE,
  CodecId,
  crc32c,
  lz4CompressBlock,
  lz4DecompressBlock,
  encodeTileWith,
  compressTile,
  tryDecodeTileInto,
  decodeTile,
  compressColumn,
  forEachTile,
  decodeColumn,
  countSumCompressed,
  filterCountSumCompressed,
  packColumnarSnapshot,
  unpackColumnarSnapshot,
  type CodecIdValue,
  type CompressionProfile,
} from './compress.js';

function f64Bits(values: Float64Array): BigUint64Array {
  const copy = new Float64Array(values);
  return new BigUint64Array(copy.buffer);
}

function expectBitExact(actual: Float64Array, expected: Float64Array) {
  expect(actual.length).toBe(expected.length);
  const a = f64Bits(actual);
  const b = f64Bits(expected);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      throw new Error(
        `Bit mismatch at index ${i}: actual=0x${a[i]!.toString(16)} (${actual[i]}) != expected=0x${b[i]!.toString(16)} (${expected[i]})`,
      );
    }
  }
}

function f64FromBits(bits: bigint[]): Float64Array {
  const u64 = new BigUint64Array(bits);
  return new Float64Array(u64.buffer.slice(0));
}

describe('@aikitstudio/agul-react/analytics/compress', () => {
  describe('crc32c', () => {
    it('matches the canonical Castagnoli RFC 3720 / rul-sqlite test vector', () => {
      const vec = new TextEncoder().encode('123456789');
      expect(crc32c(vec)).toBe(0xe3069283);
      expect(crc32c(new Uint8Array(0))).toBe(0);

      // Incremental chaining
      const part1 = crc32c(vec.subarray(0, 4));
      expect(crc32c(vec.subarray(4), part1)).toBe(0xe3069283);
    });
  });

  describe('lz4 raw block codec', () => {
    it('round-trips empty, tiny, repetitive, long-run, and random payloads', () => {
      const cases: Uint8Array[] = [
        new Uint8Array(0),
        new Uint8Array([42]),
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
        new Uint8Array(4096).fill(0xab), // long match > 255
        (() => {
          // Mixed long incompressible literals (> 300B) followed by a repeated block
          const out = new Uint8Array(1200);
          let x = 0x12345678;
          for (let i = 0; i < 400; i += 1) {
            x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
            out[i] = x >>> 24;
          }
          for (let i = 400; i < 1200; i += 1) out[i] = out[i - 400]!;
          return out;
        })(),
        (() => {
          // Pure high-entropy incompressible data
          const out = new Uint8Array(2048);
          let x = 0xdeadbeef;
          for (let i = 0; i < out.length; i += 1) {
            x ^= x << 13;
            x ^= x >>> 17;
            x ^= x << 5;
            out[i] = x & 0xff;
          }
          return out;
        })(),
      ];

      for (const src of cases) {
        const packed = lz4CompressBlock(src);
        const restored = lz4DecompressBlock(packed, src.byteLength);
        expect(restored).not.toBeNull();
        expect(restored!).toEqual(src);
      }

      // Repetitive 4 KiB payload compresses dramatically
      expect(lz4CompressBlock(cases[3]!).byteLength).toBeLessThan(64);
      // Empty block matches Rust lz4_flex::block::compress(&[]) wire format ([0x00])
      expect(Array.from(lz4CompressBlock(new Uint8Array(0)))).toEqual([0x00]);
      expect(lz4DecompressBlock(new Uint8Array([0x00]), 0)).toEqual(new Uint8Array(0));
      expect(lz4DecompressBlock(new Uint8Array(0), 0)).toBeNull();
      expect(lz4DecompressBlock(new Uint8Array([0x01]), 0)).toBeNull();
      expect(Array.from(encodeTileWith(CodecId.Lz4, new Float64Array(0))!)).toEqual([0x00]);
      expect(tryDecodeTileInto(CodecId.Lz4, new Uint8Array(0), 0, new Float64Array(0))).toBe(false);
    });

    it('rejects malformed, zero-offset, truncated, and oversized blocks fail-closed', () => {
      const sample = new Uint8Array(512);
      for (let i = 0; i < sample.length; i += 1) sample[i] = i % 13;
      const packed = lz4CompressBlock(sample);

      // Every strict prefix fails
      for (let cut = 0; cut < packed.byteLength; cut += 1) {
        expect(lz4DecompressBlock(packed.subarray(0, cut), sample.byteLength)).toBeNull();
      }
      // Wrong expected size fails
      expect(lz4DecompressBlock(packed, sample.byteLength - 1)).toBeNull();
      expect(lz4DecompressBlock(packed, sample.byteLength + 1)).toBeNull();
      // Zero match offset (token=0x40 -> 4 literals, match len 4, offset=0)
      expect(lz4DecompressBlock(new Uint8Array([0x40, 1, 2, 3, 4, 0, 0]), 8)).toBeNull();
      // Out-of-bounds match offset (offset=10 when only 4 bytes written)
      expect(lz4DecompressBlock(new Uint8Array([0x40, 1, 2, 3, 4, 10, 0]), 8)).toBeNull();
    });
  });

  describe('rul-sqlite F1 wire format compatibility', () => {
    it('encodes exact Delta, DoubleDelta, and Gorilla wire bytes matching crates/columns/src/codec.rs', () => {
      // Delta constant-stride sequence [100, 101, 102, 103]:
      // first=100 (i64 LE) || min=1 (i64 LE) || lane=0 (u8) => 17 bytes total
      const seq = new Float64Array([100, 101, 102, 103]);
      const deltaBytes = encodeTileWith(CodecId.Delta, seq)!;
      expect(deltaBytes.byteLength).toBe(17);
      const dv = new DataView(deltaBytes.buffer, deltaBytes.byteOffset, deltaBytes.byteLength);
      expect(dv.getBigInt64(0, true)).toBe(100n);
      expect(dv.getBigInt64(8, true)).toBe(1n);
      expect(deltaBytes[16]).toBe(0);

      // DoubleDelta triangular numbers [0, 1, 3, 6, 10]:
      // d = [1, 2, 3, 4], dd = [1, 1, 1] -> first=0, d0=1, min=1, lane=0 => 25 bytes total
      const quad = new Float64Array([0, 1, 3, 6, 10]);
      const ddBytes = encodeTileWith(CodecId.DoubleDelta, quad)!;
      expect(ddBytes.byteLength).toBe(25);
      const ddv = new DataView(ddBytes.buffer, ddBytes.byteOffset, ddBytes.byteLength);
      expect(ddv.getBigInt64(0, true)).toBe(0n);
      expect(ddv.getBigInt64(8, true)).toBe(1n);
      expect(ddv.getBigInt64(16, true)).toBe(1n);
      expect(ddBytes[24]).toBe(0);

      // Gorilla identical values [1.0, 1.0, 1.0]:
      // 64-bit IEEE-754 1.0 (0x3ff0000000000000) big-endian MSB-first + two '0' bits => 9 bytes
      const ones = new Float64Array([1.0, 1.0, 1.0]);
      const gorBytes = encodeTileWith(CodecId.Gorilla, ones)!;
      expect(Array.from(gorBytes)).toEqual([0x3f, 0xf0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    });

    it('round-trips bit-exactly across all 5 codecs and boundary tile lengths', () => {
      const lengths = [0, 1, 2, 3, 17, TILE];
      const allCodecs: CodecIdValue[] = [
        CodecId.Raw,
        CodecId.Delta,
        CodecId.DoubleDelta,
        CodecId.Gorilla,
        CodecId.Lz4,
      ];

      for (const n of lengths) {
        const ints = new Float64Array(n);
        for (let i = 0; i < n; i += 1) ints[i] = 1_000_000 + i * 7 + (i % 5);
        for (const codec of allCodecs) {
          const encoded = encodeTileWith(codec, ints);
          if (codec === CodecId.DoubleDelta && n < 2) {
            expect(encoded).toBeNull();
            continue;
          }
          expect(encoded).not.toBeNull();
          const decoded = decodeTile(codec, encoded!, n);
          expectBitExact(decoded, ints);
        }
      }

      // Exercise all Delta lane widths: 0 (constant stride), 1 (u8), 2 (u16), 4 (u32), 8 (u64)
      const laneSeries: Float64Array[] = [
        new Float64Array([10, 15, 20, 25, 30]), // lane 0
        new Float64Array([10, 11, 20, 25, 200]), // lane 1 (span <= 255)
        new Float64Array([10, 11, 5000, 5001, 10000]), // lane 2 (span <= 65535)
        new Float64Array([0, 1, 100_000, 100_001, 5_000_000]), // lane 4 (span <= 2^32-1)
        new Float64Array([-9_007_199_254_740_991, 9_007_199_254_740_991, -9_007_199_254_740_991, 0]), // lane 8 wrapping
      ];
      for (const series of laneSeries) {
        for (const codec of [CodecId.Delta, CodecId.DoubleDelta, CodecId.Gorilla, CodecId.Lz4] as const) {
          const encoded = encodeTileWith(codec, series)!;
          expect(encoded).not.toBeNull();
          expectBitExact(decodeTile(codec, encoded, series.length), series);
        }
      }
    });

    it('preserves exact IEEE-754 bit patterns for -0.0, +0.0, custom NaN payloads, ±Infinity, subnormals, and >= 2^53', () => {
      const special = f64FromBits([
        0x0000_0000_0000_0000n, // +0.0
        0x8000_0000_0000_0000n, // -0.0
        0x7ff0_0000_0000_0000n, // +Infinity
        0xfff0_0000_0000_0000n, // -Infinity
        0x7ff8_0000_0000_0001n, // quiet NaN payload 1
        0x7ff8_0000_0000_0042n, // quiet NaN payload 0x42
        0x0000_0000_0000_0001n, // smallest positive subnormal
        0x8000_0000_0000_0001n, // smallest negative subnormal
        0x7fef_ffff_ffff_ffffn, // Number.MAX_VALUE
        0xffef_ffff_ffff_ffffn, // -Number.MAX_VALUE
        0x4340_0000_0000_0000n, // +2^53 (ineligible for Delta)
        0xc340_0000_0000_0000n, // -2^53 (ineligible for Delta)
      ]);

      // Delta & DoubleDelta MUST refuse -0.0 and >= 2^53 and non-finites
      expect(encodeTileWith(CodecId.Delta, new Float64Array([-0.0, 1, 2]))).toBeNull();
      expect(encodeTileWith(CodecId.DoubleDelta, new Float64Array([-0.0, 1, 2]))).toBeNull();
      expect(encodeTileWith(CodecId.Delta, new Float64Array([2 ** 53, 2 ** 53 + 2]))).toBeNull();
      expect(encodeTileWith(CodecId.Delta, special)).toBeNull();

      // Raw, Gorilla, Lz4, and auto MUST preserve every bit
      for (const codec of [CodecId.Raw, CodecId.Gorilla, CodecId.Lz4] as const) {
        const bytes = encodeTileWith(codec, special)!;
        expectBitExact(decodeTile(codec, bytes, special.length), special);
      }
      const autoTile = compressTile(special);
      expectBitExact(decodeTile(autoTile.codec, autoTile.data, special.length), special);
    });

    it('auto-selects optimal codecs and honors mode, profile, and minSavingsBytes', () => {
      // 1. Sequential IDs -> Delta wins (17 bytes vs 8192 bytes raw = 481x)
      const seq = Float64Array.from({ length: TILE }, (_, i) => 10_000 + i);
      const seqTile = compressTile(seq);
      expect(seqTile.codec).toBe(CodecId.Delta);
      expect(seqTile.data.byteLength).toBe(17);

      // 2. Smoothly accelerating quadratic integers -> DoubleDelta wins (25 bytes)
      const quad = Float64Array.from({ length: TILE }, (_, i) => i * i);
      const quadTile = compressTile(quad);
      expect(quadTile.codec).toBe(CodecId.DoubleDelta);
      expect(quadTile.data.byteLength).toBe(25);

      // 3. Smooth float telemetry -> Gorilla or Lz4 beats Raw significantly
      const telemetry = Float64Array.from({ length: TILE }, (_, i) => 22.5 + Math.sin(i * 0.01) * 0.001);
      const telTile = compressTile(telemetry);
      expect(telTile.data.byteLength).toBeLessThan(TILE * 8);
      expectBitExact(decodeTile(telTile.codec, telTile.data, TILE), telemetry);

      // 4. High-entropy incompressible floats -> never expands beyond Raw
      const rand = new Float64Array(TILE);
      const rv = new Uint32Array(rand.buffer);
      let s = 0x9e3779b9;
      for (let i = 0; i < rv.length; i += 1) {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        rv[i] = s >>> 0;
      }
      const randTile = compressTile(rand);
      expect(randTile.codec).toBe(CodecId.Raw);
      expect(randTile.data.byteLength).toBe(TILE * 8);

      // 5. Mode 'off' and profile 'none' force Raw
      expect(compressTile(seq, { mode: 'off' }).codec).toBe(CodecId.Raw);
      expect(compressTile(seq, { profile: 'none' }).codec).toBe(CodecId.Raw);

      // 6. All profiles decode bit-exactly
      const profiles: CompressionProfile[] = ['none', 'fast', 'balanced', 'max-transfer', 'ultra'];
      for (const profile of profiles) {
        const t = compressTile(seq, { profile });
        expectBitExact(decodeTile(t.codec, t.data, TILE), seq);
      }

      // 7. Huge minSavingsBytes forces Raw fallback
      expect(compressTile(seq, { minSavingsBytes: TILE * 8 }).codec).toBe(CodecId.Raw);

      // 8. Tight 1.00x ArrayBuffer backing (zero slab retention across Gorilla/LZ4/Delta/DoubleDelta)
      for (const t of [seqTile, quadTile, telTile]) {
        expect(t.data.buffer.byteLength).toBe(t.data.byteLength);
      }
      const gorOnly = encodeTileWith(CodecId.Gorilla, telemetry)!;
      const lz4Only = encodeTileWith(CodecId.Lz4, telemetry)!;
      expect(gorOnly.buffer.byteLength).toBe(gorOnly.byteLength);
      expect(lz4Only.buffer.byteLength).toBe(lz4Only.byteLength);
    });

    it('rejects every truncated prefix and malformed payload across all 5 codecs', () => {
      const sample = Float64Array.from({ length: 64 }, (_, i) => i * 3 + (i % 7));
      const scratch = new Float64Array(64);
      const codecs: CodecIdValue[] = [CodecId.Raw, CodecId.Delta, CodecId.DoubleDelta, CodecId.Gorilla, CodecId.Lz4];

      for (const codec of codecs) {
        const data = encodeTileWith(codec, sample)!;
        for (let cut = 0; cut < data.byteLength; cut += 1) {
          expect(tryDecodeTileInto(codec, data.subarray(0, cut), sample.length, scratch)).toBe(false);
        }
        expect(() => decodeTile(codec, data.subarray(0, Math.max(0, data.byteLength - 1)), sample.length)).toThrow();
      }

      // Invalid Delta lane width (3)
      const badDelta = encodeTileWith(CodecId.Delta, sample)!.slice();
      badDelta[16] = 3;
      expect(tryDecodeTileInto(CodecId.Delta, badDelta, sample.length, scratch)).toBe(false);

      // Gorilla reuse-window ('10') when no previous window exists
      const badGorilla = new Uint8Array(9);
      badGorilla[8] = 0b1000_0000;
      expect(tryDecodeTileInto(CodecId.Gorilla, badGorilla, 2, scratch)).toBe(false);
    });
  });

  describe('streaming compressed column analytics', () => {
    it('streams multi-tile columns with O(TILE) scratch reuse and matches JS analytics engine exactly', () => {
      const n = 2_500;
      const rows = Array.from({ length: n }, (_, i) => ({
        id: 1000 + i,
        price: 10 + (i % 97) * 0.25,
        qty: (i % 5) + 1,
      }));
      const ds = columnarizeRows(rows, ['id', 'price', 'qty']);
      const eng = createJsAnalyticsEngine(ds);

      const cId = compressColumn(ds.columns[0]!);
      const cPrice = compressColumn(ds.columns[1]!);
      const cQty = compressColumn(ds.columns[2]!);

      expect(cId.tiles.length).toBe(3);
      expect(cId.payloadBytes()).toBeLessThan(n * 8 * 0.05); // > 20x compression on sequential IDs
      expect(cId.framedBytes()).toBeGreaterThan(cId.payloadBytes());
      expect(cId.codecHistogram()).toEqual({ delta: 3 });

      // Verify single reusable ArrayBuffer across tiles in forEachTile
      const buffers = new Set<ArrayBufferLike>();
      const offsets: number[] = [];
      forEachTile(cId, (tile, idx, rowOffset) => {
        buffers.add(tile.buffer);
        offsets.push(rowOffset);
        expect(tile.length).toBe(idx < 2 ? TILE : n - 2 * TILE);
      });
      expect(buffers.size).toBe(1);
      expect(offsets).toEqual([0, TILE, TILE * 2]);

      expectBitExact(decodeColumn(cId), ds.columns[0]!);
      expectBitExact(decodeColumn(cPrice), ds.columns[1]!);
      expectBitExact(decodeColumn(cQty), ds.columns[2]!);

      expect(countSumCompressed(cPrice)).toEqual(eng.countSum('price'));
      expect(filterCountSumCompressed(cQty, cPrice, 'gt', 3)).toEqual(eng.filterCountSum('qty', 'gt', 3, 'price'));
      expect(filterCountSumCompressed(cQty, cPrice, 'lt', 3)).toEqual(eng.filterCountSum('qty', 'lt', 3, 'price'));
      expect(filterCountSumCompressed(cQty, cPrice, 'eq', 3)).toEqual(eng.filterCountSum('qty', 'eq', 3, 'price'));
      eng.dispose();
    });
  });

  describe('RULB1 ColumnarDataset snapshot pack/unpack', () => {
    it('round-trips a full ColumnarDataset (including dictionaries and empty datasets) with strong compression', () => {
      const n = 4_096;
      const rows = Array.from({ length: n }, (_, i) => ({
        ts: 1_700_000_000 + i * 60,
        region: i % 3 === 0 ? 'us' : i % 3 === 1 ? 'eu' : 'ap',
        latency: 12.5 + (i % 16) * 0.125,
      }));
      const ds = columnarizeRows(rows, ['ts', { name: 'region', kind: 'category' }, 'latency']);

      const packed = packColumnarSnapshot(ds);
      const rawBytes = n * ds.columns.length * 8;
      expect(packed.byteLength).toBeLessThan(rawBytes / 5);

      const unpacked = unpackColumnarSnapshot(packed);
      expect(unpacked.rowCount).toBe(ds.rowCount);
      expect(unpacked.names).toEqual(ds.names);
      expect(unpacked.dictionaries).toEqual(ds.dictionaries);
      for (let c = 0; c < ds.columns.length; c += 1) {
        expectBitExact(unpacked.columns[c]!, ds.columns[c]!);
      }

      // Empty 0-row dataset round-trip
      const empty = columnarizeRows([], ['a', { name: 'b', kind: 'category' }]);
      const emptyUnpacked = unpackColumnarSnapshot(packColumnarSnapshot(empty));
      expect(emptyUnpacked.rowCount).toBe(0);
      expect(emptyUnpacked.names).toEqual(['a', 'b']);
      expect(emptyUnpacked.columns.map((c) => c.length)).toEqual([0, 0]);
    });

    it('rejects any 1-bit tamper in trailer magic, index length, index CRC32C, index JSON, or column payload', () => {
      const ds = columnarizeRows(
        Array.from({ length: 128 }, (_, i) => ({ id: i, val: i * 1.5 })),
        ['id', 'val'],
      );
      const packed = packColumnarSnapshot(ds);

      const flipAndExpectThrow = (byteOffset: number) => {
        const tampered = packed.slice();
        tampered[byteOffset] = tampered[byteOffset]! ^ 0x01;
        expect(() => unpackColumnarSnapshot(tampered)).toThrow();
      };

      // Column payload byte
      flipAndExpectThrow(10);
      // Index JSON byte (right before 16-byte trailer)
      flipAndExpectThrow(packed.byteLength - 20);
      // Trailer magic ("RULB1\0\0\0")
      flipAndExpectThrow(packed.byteLength - 16);
      // Trailer indexLen
      flipAndExpectThrow(packed.byteLength - 8);
      // Trailer indexCrc32c
      flipAndExpectThrow(packed.byteLength - 4);
    });

    it('enforces fail-closed maxDecompressedBytes zip-bomb cap on both pack and unpack', () => {
      // 10,000 constant zeros compress down to ~300 bytes, representing 80,000 uncompressed bytes
      const ds = {
        rowCount: 10_000,
        names: ['zeros'],
        columns: [new Float64Array(10_000)],
        dictionaries: {} as Record<number, string[]>,
      };

      expect(() => packColumnarSnapshot(ds, { maxDecompressedBytes: 1024 })).toThrow(/maxDecompressedBytes/i);

      const packed = packColumnarSnapshot(ds);
      expect(packed.byteLength).toBeLessThan(1024);
      expect(() => unpackColumnarSnapshot(packed, { maxDecompressedBytes: 1024 })).toThrow(/maxDecompressedBytes/i);
    });
  });
});
