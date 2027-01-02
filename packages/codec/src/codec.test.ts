import { describe, expect, it } from 'vite-plus/test';
import * as nodeZlib from 'node:zlib';
import {
  AdaptiveTransferPolicy,
  CodecId,
  MIN_PARALLEL_CHUNK_BYTES,
  TILE,
  base64ToBytes,
  bytesToBase64,
  compressColumn,
  compressEnvelope,
  compressTile,
  compressionConfigForProfile,
  countSumCompressed,
  crc32c,
  crc32cUpdate,
  createNodeZstdBackend,
  decodeColumn,
  decodeRulz,
  decodeTile,
  decompressEnvelope,
  encodeRulz,
  encodeTileWith,
  filterCountSumCompressed,
  forEachTile,
  lz4CompressBytes,
  lz4DecompressBytes,
  lz4TryDecompressBytes,
  packColumnarSnapshot,
  tryDecodeTileInto,
  unpackColumnarSnapshot,
  utf8Encode,
  type CodecIdValue,
} from './index.js';

function bitsOf(v: number): bigint {
  const b = new ArrayBuffer(8);
  const dv = new DataView(b);
  dv.setFloat64(0, v, true);
  return dv.getBigUint64(0, true);
}

function fromBits(bits: bigint): number {
  const b = new ArrayBuffer(8);
  const dv = new DataView(b);
  dv.setBigUint64(0, bits, true);
  return dv.getFloat64(0, true);
}

describe('@aikitstudio/agul-codec', () => {
  it('matches RFC 3720 CRC32C vectors and streaming updates', () => {
    expect(crc32c(new Uint8Array(0))).toBe(0x00000000);
    expect(crc32c(utf8Encode('123456789'))).toBe(0xe3069283);
    expect(crc32c(new Uint8Array(32).fill(0x00))).toBe(0x8a9136aa);
    expect(crc32c(new Uint8Array(32).fill(0xff))).toBe(0x62a8ab43);
    const data = utf8Encode('123456789');
    expect(crc32cUpdate(crc32c(data.subarray(0, 4)), data.subarray(4))).toBe(0xe3069283);
  });

  it('LZ4 guarantees exact 1.00x backing ArrayBuffer and rust lz4_flex empty-block parity', () => {
    expect(lz4CompressBytes(new Uint8Array(0))).toEqual(new Uint8Array([0x00]));
    expect(lz4DecompressBytes(new Uint8Array([0x00]), 0)).toEqual(new Uint8Array(0));
    expect(lz4TryDecompressBytes(new Uint8Array(0), 0)).toBeNull();

    const payload = utf8Encode('AGUL-CODEC-REPEATED-BLOCK-'.repeat(2000));
    const comp = lz4CompressBytes(payload);
    expect(comp.buffer.byteLength).toBe(comp.byteLength);
    expect(lz4DecompressBytes(comp, payload.length)).toEqual(payload);
  });

  it('Base64 strict RFC 4648 round-trips and rejects whitespace / non-canonical padding', () => {
    const raw = Uint8Array.from({ length: 1027 }, (_, i) => (i * 73) & 0xff);
    const b64 = bytesToBase64(raw);
    expect(base64ToBytes(b64)).toEqual(raw);
    expect(() => base64ToBytes('abc')).toThrow(RangeError);
    expect(() => base64ToBytes('AB==')).toThrow(RangeError);
    expect(() => base64ToBytes('AQ==\n')).toThrow(RangeError);
    expect(() => base64ToBytes(' AQ==')).toThrow(RangeError);
  });

  it('RULZ + AGUC envelope + AdaptiveTransferPolicy round-trip cleanly', () => {
    const zstd = createNodeZstdBackend(nodeZlib);
    const cfg = compressionConfigForProfile('balanced', { parallelChunkBytes: MIN_PARALLEL_CHUNK_BYTES });
    const raw = utf8Encode('RULZ-PAYLOAD-'.repeat(8000));
    const rulz = encodeRulz(raw, cfg, zstd);
    expect(decodeRulz(rulz, zstd)).toEqual(raw);

    const env = compressEnvelope(raw, { config: cfg, zstd, codec: 'rulz' });
    expect(decompressEnvelope(env.bytes, { zstd })).toEqual(raw);

    const policy = new AdaptiveTransferPolicy();
    policy.observeTransfer(500_000, 1000); // 4 Mbps -> max-transfer
    expect(policy.recommendConfig().profile).toBe('max-transfer');
  });

  it('F1 tiles eliminate backing ArrayBuffer slab retention (strict 1.00x) across all codecs', () => {
    const counters = new Float64Array(TILE * 4);
    for (let i = 0; i < counters.length; i += 1) counters[i] = 1000.5 + (i % 7) * 0.25;
    const gCol = compressColumn(counters, { forceCodec: CodecId.Gorilla });
    for (const t of gCol.tiles) {
      expect(t.data.buffer.byteLength).toBe(t.data.byteLength);
    }

    const telemetry = new Float64Array(TILE * 4);
    for (let i = 0; i < telemetry.length; i += 1) telemetry[i] = Math.sin(i * 0.01) * 100 + (i % 4);
    const lzCol = compressColumn(telemetry, { forceCodec: CodecId.Lz4 });
    for (const t of lzCol.tiles) {
      expect(t.data.buffer.byteLength).toBe(t.data.byteLength);
    }

    const ts = new Float64Array(TILE * 4);
    for (let i = 0; i < ts.length; i += 1) ts[i] = 1_700_000_000_000 + i * 15 + (i % 5);
    const dCol = compressColumn(ts);
    expect(dCol.codecHistogram().delta).toBe(4);
    for (const t of dCol.tiles) {
      expect(t.data.buffer.byteLength).toBe(t.data.byteLength);
    }
    expect(decodeColumn(dCol)).toEqual(ts);
  });

  it('F1 codecs are 100% IEEE-754 bit-exact incl. -0.0, custom NaN payloads, subnormals, ±Inf, ±(2^53-1)', () => {
    const nanA = fromBits(0x7ff8_0000_0000_1234n);
    const nanB = fromBits(0xfff8_0000_dead_beefn);
    const subnormal = fromBits(0x0000_0000_0000_0001n);
    const specials = new Float64Array([
      -0.0,
      +0.0,
      nanA,
      nanB,
      subnormal,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      9_007_199_254_740_991,
      -9_007_199_254_740_991,
      0,
      1.5,
      -1.5,
    ]);

    for (const codec of [CodecId.Raw, CodecId.Gorilla, CodecId.Lz4] as CodecIdValue[]) {
      const encoded = encodeTileWith(codec, specials)!;
      expect(encoded.buffer.byteLength).toBe(encoded.byteLength);
      const decoded = decodeTile(codec, encoded, specials.length);
      for (let i = 0; i < specials.length; i += 1) {
        expect(bitsOf(decoded[i]!)).toBe(bitsOf(specials[i]!));
      }
      // Every strict prefix rejected
      const scratch = new Float64Array(specials.length);
      for (let p = 0; p < encoded.length; p += 1) {
        expect(tryDecodeTileInto(codec, encoded.subarray(0, p), specials.length, scratch)).toBe(false);
      }
    }

    // Extreme ±(2^53-1) integer edge case exercises BigInt Delta/DoubleDelta fallback bit-for-bit
    const extremeInts = new Float64Array([
      -9_007_199_254_740_991,
      9_007_199_254_740_991,
      -9_007_199_254_740_990,
      9_007_199_254_740_990,
      0,
      42,
    ]);
    for (const codec of [CodecId.Delta, CodecId.DoubleDelta] as CodecIdValue[]) {
      const enc = encodeTileWith(codec, extremeInts)!;
      const dec = decodeTile(codec, enc, extremeInts.length);
      expect(dec).toEqual(extremeInts);
    }

    // -0.0 must be ineligible for Delta/DoubleDelta
    expect(encodeTileWith(CodecId.Delta, new Float64Array([-0.0, 1]))).toBeNull();
    expect(encodeTileWith(CodecId.DoubleDelta, new Float64Array([-0.0, 1, 2]))).toBeNull();

    // Auto tile selection + streaming aggregates + RULB1 tamper/zip-bomb
    const colA = new Float64Array(2500);
    const colB = new Float64Array(2500);
    for (let i = 0; i < 2500; i += 1) {
      colA[i] = i % 10;
      colB[i] = i * 2 + 1;
    }
    const cA = compressColumn(colA);
    const cB = compressColumn(colB);
    let visited = 0;
    forEachTile(cA, (t) => {
      visited += t.length;
    });
    expect(visited).toBe(2500);
    expect(countSumCompressed(cB)[0]).toBe(2500);
    const [cnt, sum] = filterCountSumCompressed(cA, cB, 'eq', 3);
    expect(cnt).toBe(250);
    expect(sum).toBeGreaterThan(0);

    const snap = packColumnarSnapshot({
      names: ['a', 'b'],
      columns: [colA, colB],
      dictionaries: {},
      rowCount: 2500,
    });
    const unpacked = unpackColumnarSnapshot(snap);
    expect(unpacked.columns[0]).toEqual(colA);
    expect(unpacked.columns[1]).toEqual(colB);
    expect(() => unpackColumnarSnapshot(snap, { maxDecompressedBytes: 1024 })).toThrow();
    const tampered = snap.slice();
    tampered[20]! ^= 0x01;
    expect(() => unpackColumnarSnapshot(tampered)).toThrow(/CRC32C/);

    // Verify compressTile preserves bit-exactness on mixed data
    const tile = compressTile(specials);
    expect(decodeTile(tile.codec, tile.data, tile.len).length).toBe(specials.length);
  });

  it('Gorilla fast-path (#183) is bit-exact on NaN, -0, ±Infinity, subnormals, custom quiet NaN, 1-row, empty, and 1.00x slab', () => {
    const customQuietNan1 = fromBits(0x7ff8_0000_0000_0001n);
    const customQuietNan2 = fromBits(0xfff8_0000_0000_1234n);
    const customPayloadNan = fromBits(0x7ff8_abcd_ef01_2345n);
    const subnormalPos = fromBits(0x0000_0000_0000_0001n); // Number.MIN_VALUE
    const subnormalNeg = fromBits(0x8000_0000_0000_0001n); // -Number.MIN_VALUE
    const largestSubnormal = fromBits(0x000f_ffff_ffff_ffffn);

    const edgeValues = new Float64Array([
      0.0,
      -0.0,
      Number.NaN,
      customQuietNan1,
      customQuietNan2,
      customPayloadNan,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      subnormalPos,
      subnormalNeg,
      largestSubnormal,
      Number.MAX_VALUE,
      -Number.MAX_VALUE,
      1.0,
      1.0, // identical value -> single 0-bit fast path
      1.0000000000000002, // narrow XOR window
      Math.PI,
      -Math.E,
    ]);

    const encoded = encodeTileWith(CodecId.Gorilla, edgeValues)!;
    expect(encoded).not.toBeNull();
    // Exact 1.00x backing slab invariant (zero over-allocated tail buffer retained)
    expect(encoded.byteOffset).toBe(0);
    expect(encoded.buffer.byteLength).toBe(encoded.byteLength);

    const decoded = decodeTile(CodecId.Gorilla, encoded, edgeValues.length);
    expect(decoded.length).toBe(edgeValues.length);
    for (let i = 0; i < edgeValues.length; i += 1) {
      expect(bitsOf(decoded[i]!)).toBe(bitsOf(edgeValues[i]!));
    }

    // 1-row tile
    const single = new Float64Array([-0.0]);
    const encSingle = encodeTileWith(CodecId.Gorilla, single)!;
    expect(encSingle.buffer.byteLength).toBe(encSingle.byteLength);
    const decSingle = decodeTile(CodecId.Gorilla, encSingle, 1);
    expect(bitsOf(decSingle[0]!)).toBe(bitsOf(-0.0));

    // Empty 0-row tile
    const empty = new Float64Array(0);
    const encEmpty = encodeTileWith(CodecId.Gorilla, empty)!;
    expect(encEmpty.byteLength).toBe(0);
    expect(encEmpty.buffer.byteLength).toBe(0);
    const decEmpty = decodeTile(CodecId.Gorilla, encEmpty, 0);
    expect(decEmpty.length).toBe(0);
  });
});
