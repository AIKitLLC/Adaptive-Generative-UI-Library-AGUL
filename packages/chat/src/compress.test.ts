import { describe, expect, it } from 'vite-plus/test';
import * as nodeZlib from 'node:zlib';
import {
  AdaptiveTransferPolicy,
  COMPRESSION_PRESETS,
  DEFAULT_PARALLEL_CHUNK_BYTES,
  ENVELOPE_TEXT_PREFIX,
  MIN_PARALLEL_CHUNK_BYTES,
  RULZ_MAGIC,
  base64ToBytes,
  bytesToBase64,
  chunkedWindowLog,
  compressEnvelope,
  compressMessageToolPayloads,
  compressToolPayload,
  compressedHistory,
  compressedLocalStorageHistory,
  compressionConfigForLinkMbps,
  compressionConfigForProfile,
  crc32c,
  crc32cUpdate,
  createColdTurnArchive,
  createNodeZstdBackend,
  decodeEnvelopeFromText,
  decodeHistorySnapshot,
  decodeRulz,
  decompressEnvelope,
  decompressMessageToolPayloads,
  decompressToolPayload,
  encodeEnvelopeToText,
  encodeHistorySnapshot,
  encodeRulz,
  isCompressedToolPayload,
  isRulzFrame,
  loadNodeZstdBackend,
  lz4CompressBytes,
  lz4DecompressBytes,
  lz4DecompressInto,
  parseRulzHeader,
  utf8Encode,
  validateCompressionConfig,
  type CompressionProfile,
} from './compress.js';
import { localStorageHistory, memoryHistory, type HistoryStore } from './client/history.js';
import type { ChatMessage, ChatState } from './model.js';

function xorshift32(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x >>> 0;
  };
}

function randomBytes(len: number, seed = 0x12345678): Uint8Array {
  const next = xorshift32(seed);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = next() & 0xff;
  }
  return out;
}

function makeAdeConversation(turns: number): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (let i = 0; i < turns; i += 1) {
    messages.push({
      id: `user-${i}`,
      role: 'user',
      parts: [
        {
          type: 'text',
          id: `u-t-${i}`,
          text: `Refactor module packages/chat/src/worker_${i % 5}.ts to eliminate allocations in turn #${i} and verify zero regressions.`,
          done: true,
        },
      ],
    });
    messages.push({
      id: `asst-${i}`,
      role: 'assistant',
      parts: [
        {
          type: 'reasoning',
          id: `r-${i}`,
          text: `Analyzing call graph for worker_${i % 5}.ts: checking hot loop bounds, structural sharing, and unit test coverage.`,
          done: true,
        },
        {
          type: 'tool',
          toolCallId: `tc-${i}`,
          toolName: 'run_tests',
          state: 'output-available',
          inputText: JSON.stringify({ file: `packages/chat/src/worker_${i % 5}.ts`, turn: i }),
          input: { file: `packages/chat/src/worker_${i % 5}.ts`, turn: i },
          output: {
            passed: 42,
            failed: 0,
            summary: `All 42 tests passed in packages/chat/src/worker_${i % 5}.ts (turn ${i})`,
          },
        },
        {
          type: 'text',
          id: `a-t-${i}`,
          text: `Updated \`packages/chat/src/worker_${i % 5}.ts\` for turn #${i}. Benchmark throughput improved by 3.2× with zero API changes.\n\n\`\`\`ts\nexport function step_${i % 5}(buf: Uint8Array): number {\n  let acc = 0;\n  for (let j = 0; j < buf.length; j += 1) acc = (acc + buf[j]!) | 0;\n  return acc;\n}\n\`\`\``,
          done: true,
        },
      ],
    });
  }
  return messages;
}

function createFakeStorage(maxChars = 5_000_000): Pick<Storage, 'getItem' | 'setItem'> & {
  readonly map: Map<string, string>;
} {
  const map = new Map<string, string>();
  return {
    map,
    getItem(k: string): string | null {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string): void {
      let total = 0;
      for (const [ek, ev] of map) {
        if (ek !== k) total += ev.length;
      }
      if (total + v.length > maxChars) {
        throw new Error('QuotaExceededError');
      }
      map.set(k, v);
    },
  };
}

describe('Castagnoli CRC32C (RFC 3720 / rul-sqlite parity)', () => {
  it('matches all RFC 3720 reference vectors', () => {
    expect(crc32c(new Uint8Array(0))).toBe(0x00000000);
    expect(crc32c(utf8Encode('123456789'))).toBe(0xe3069283);
    expect(crc32c(new Uint8Array(32).fill(0x00))).toBe(0x8a9136aa);
    expect(crc32c(new Uint8Array(32).fill(0xff))).toBe(0x62a8ab43);
    const asc = Uint8Array.from({ length: 32 }, (_, i) => i);
    expect(crc32c(asc)).toBe(0x46dd794e);
    const desc = Uint8Array.from({ length: 32 }, (_, i) => 31 - i);
    expect(crc32c(desc)).toBe(0x113fdb5c);
  });

  it('matches across streaming chunk splits and detects single-bit flips', () => {
    const data = randomBytes(4099, 0xdeadbeef);
    const single = crc32c(data);
    let streamed = 0;
    streamed = crc32cUpdate(streamed, data.subarray(0, 17));
    streamed = crc32cUpdate(streamed, data.subarray(17, 1029));
    streamed = crc32cUpdate(streamed, data.subarray(1029, 2500));
    streamed = crc32cUpdate(streamed, data.subarray(2500));
    expect(streamed).toBe(single);

    const flipped = data.slice();
    flipped[2048]! ^= 0x01;
    expect(crc32c(flipped)).not.toBe(single);
  });
});

describe('CompressionProfile, CompressionConfig & AdaptiveTransferPolicy', () => {
  it('validates all 5 rul-sqlite presets and rejects invalid configurations fail-closed', () => {
    const profiles: CompressionProfile[] = ['none', 'fast', 'balanced', 'max-transfer', 'ultra'];
    for (const p of profiles) {
      const cfg = compressionConfigForProfile(p);
      expect(() => validateCompressionConfig(cfg)).not.toThrow();
    }
    expect(COMPRESSION_PRESETS.none.zstdLevel).toBe(0);
    expect(COMPRESSION_PRESETS.fast.zstdLevel).toBe(1);
    expect(COMPRESSION_PRESETS.balanced.zstdLevel).toBe(3);
    expect(COMPRESSION_PRESETS['max-transfer'].zstdLevel).toBe(19);
    expect(COMPRESSION_PRESETS['max-transfer'].parallelChunkBytes).toBe(DEFAULT_PARALLEL_CHUNK_BYTES);
    expect(COMPRESSION_PRESETS.ultra.zstdLevel).toBe(22);
    expect(COMPRESSION_PRESETS.ultra.parallelChunkBytes).toBe(4 * 1024 * 1024);

    expect(() => compressionConfigForProfile('none', { zstdLevel: 1 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { zstdLevel: 0 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { zstdLevel: 23 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { windowLog: 9 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { windowLog: 28 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { maxRatio: 0 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { maxRatio: 1.5 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { maxDecompressedBytes: 0 })).toThrow(RangeError);
    expect(() => compressionConfigForProfile('balanced', { parallelChunkBytes: 1024 })).toThrow(RangeError);

    expect(chunkedWindowLog(64 * 1024, 23)).toBe(16);
    expect(chunkedWindowLog(2 * 1024 * 1024, 22)).toBe(21);
    expect(chunkedWindowLog(2 * 1024 * 1024, 18)).toBe(18);
  });

  it('selects link-speed profiles and converges EWMA throughput in AdaptiveTransferPolicy', () => {
    expect(compressionConfigForLinkMbps(Number.NaN).profile).toBe('balanced');
    expect(compressionConfigForLinkMbps(0).profile).toBe('balanced');
    expect(compressionConfigForLinkMbps(10).profile).toBe('max-transfer');
    expect(compressionConfigForLinkMbps(80)).toMatchObject({
      profile: 'balanced',
      zstdLevel: 6,
      parallelChunkBytes: DEFAULT_PARALLEL_CHUNK_BYTES,
    });
    expect(compressionConfigForLinkMbps(500)).toMatchObject({
      profile: 'fast',
      parallelChunkBytes: DEFAULT_PARALLEL_CHUNK_BYTES,
    });
    expect(compressionConfigForLinkMbps(2_000)).toMatchObject({
      profile: 'fast',
      parallelChunkBytes: 0,
    });
    expect(compressionConfigForLinkMbps(5_000).profile).toBe('none');

    const policy = new AdaptiveTransferPolicy({
      maxDecodeMemoryBytes: 16 * 1024 * 1024,
      maxDecompressedBytes: 32 * 1024 * 1024,
      allowChunked: false,
    });
    expect(policy.observedMbps()).toBeUndefined();
    expect(policy.recommendConfig().profile).toBe('balanced');

    // Ignores invalid samples
    policy.observeTransfer(0, 100);
    policy.observeTransfer(1000, 0);
    policy.observeTransfer(Number.NaN, 100);
    expect(policy.samples()).toBe(0);

    // 1 MB in 1000 ms = 8 Mbps -> max-transfer, clamped allowChunked=false
    policy.observeTransfer(1_000_000, 1_000);
    expect(policy.observedMbps()).toBeCloseTo(8, 5);
    expect(policy.samples()).toBe(1);
    const slowCfg = policy.recommendConfig();
    expect(slowCfg.profile).toBe('max-transfer');
    expect(slowCfg.parallelChunkBytes).toBe(0);
    expect(slowCfg.maxDecodeMemoryBytes).toBe(16 * 1024 * 1024);
    expect(slowCfg.maxDecompressedBytes).toBe(32 * 1024 * 1024);

    // Ramp up to very fast local link -> converges past 4000 Mbps -> 'none'
    for (let i = 0; i < 15; i += 1) {
      policy.observeTransfer(10_000_000, 10); // 8000 Mbps
    }
    expect(policy.recommendConfig().profile).toBe('none');
  });
});

describe('Raw LZ4 Block Codec (wire-compatible with rulite-columns)', () => {
  it('round-trips empty, tiny, RLE, overlapping, >64KiB, and random payloads', () => {
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      new Uint8Array([42]),
      utf8Encode('hello'),
      utf8Encode('0123456789abcdef'),
      new Uint8Array(4096).fill(0xaa), // offset = 1 RLE
      utf8Encode('abc'.repeat(2000)), // overlapping offset = 3
      utf8Encode('The quick brown fox jumps over the lazy dog.\n'.repeat(500)),
      randomBytes(8192, 0x99887766), // incompressible high-entropy
      utf8Encode(JSON.stringify(makeAdeConversation(25))), // realistic >64 KiB JSON with backrefs
    ];

    // Empty block wire parity with Rust lz4_flex::block::compress(&[]) -> [0x00]
    expect(lz4CompressBytes(new Uint8Array(0))).toEqual(new Uint8Array([0]));
    expect(lz4DecompressBytes(new Uint8Array([0]), 0)).toEqual(new Uint8Array(0));

    for (const raw of cases) {
      const comp = lz4CompressBytes(raw);
      const back = lz4DecompressBytes(comp, raw.length);
      expect(back).toEqual(raw);
    }

    // Verify large > 65535 distance boundary
    const big = new Uint8Array(150_000);
    const seedBytes = utf8Encode('AGUL-LZ4-WINDOW-CHECK-0123456789-');
    for (let i = 0; i < big.length; i += 1) {
      big[i] = i > 70_000 && i < 80_000 ? (i * 31) & 0xff : seedBytes[i % seedBytes.length]!;
    }
    const compBig = lz4CompressBytes(big);
    expect(compBig.length).toBeLessThan(big.length / 4);
    expect(lz4DecompressBytes(compBig, big.length)).toEqual(big);
  });

  it('rejects zip-bombs, truncated blocks, invalid offsets, and fuzzed inputs fail-closed', () => {
    const valid = lz4CompressBytes(utf8Encode('A'.repeat(2000)));

    // Zip-bomb guard rejects BEFORE allocating
    expect(() => lz4DecompressBytes(valid, 1024 * 1024, 65536)).toThrow(RangeError);
    // Exact uncompressed length mismatch
    expect(() => lz4DecompressBytes(valid, 1999)).toThrow(RangeError);
    expect(() => lz4DecompressBytes(valid, 2001)).toThrow(RangeError);
    // Every strict prefix of a valid block fails
    for (let n = 0; n < valid.length; n += 1) {
      expect(() => lz4DecompressBytes(valid.subarray(0, n), 2000)).toThrow(RangeError);
    }
    // Trailing garbage rejected
    const withTrail = new Uint8Array(valid.length + 1);
    withTrail.set(valid, 0);
    withTrail[valid.length] = 0x00;
    expect(() => lz4DecompressBytes(withTrail, 2000)).toThrow(RangeError);

    // Crafted malicious blocks:
    // 1. offset === 0
    expect(() => lz4DecompressInto(new Uint8Array([0x10, 0x41, 0x00, 0x00]), new Uint8Array(10))).toThrow(RangeError);
    // 2. offset > output cursor
    expect(() => lz4DecompressInto(new Uint8Array([0x10, 0x41, 0x05, 0x00]), new Uint8Array(10))).toThrow(RangeError);
    // 3. infinite-looking literal extension 0xf0 0xff 0xff ...
    const bombLit = new Uint8Array(64).fill(0xff);
    bombLit[0] = 0xf0;
    expect(() => lz4DecompressBytes(bombLit, 128)).toThrow(RangeError);
    // 4. zero-length output rejects empty [], non-zero token, and trailing bytes (exact lz4_flex parity)
    expect(() => lz4DecompressBytes(new Uint8Array(0), 0)).toThrow(RangeError);
    expect(() => lz4DecompressBytes(new Uint8Array([0x01]), 0)).toThrow(RangeError);
    expect(() => lz4DecompressBytes(new Uint8Array([0x00, 0x00]), 0)).toThrow(RangeError);

    // Deterministic fuzz: 200 mutated frames never hang and never mis-decode to wrong length
    const rand = xorshift32(0xcafebabe);
    for (let t = 0; t < 200; t += 1) {
      const len = (rand() % 64) + 1;
      const buf = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) buf[i] = rand() & 0xff;
      try {
        const out = lz4DecompressBytes(buf, 256, 256);
        expect(out.length).toBe(256);
      } catch (err) {
        expect(err).toBeInstanceOf(RangeError);
      }
    }
  });
});

describe('Wire-compatible RULZ Chunked Zstd Codec (Node zlib backend)', () => {
  it('encodes exact RULZ binary header and round-trips multi-chunk streams across profiles', async () => {
    const zstd = (await loadNodeZstdBackend()) ?? createNodeZstdBackend(nodeZlib);
    const chunkSize = MIN_PARALLEL_CHUNK_BYTES; // 64 KiB
    const payload = utf8Encode(JSON.stringify(makeAdeConversation(180))); // > 150 KiB -> >= 3 chunks
    expect(payload.length).toBeGreaterThan(chunkSize * 2);

    for (const profile of ['fast', 'balanced', 'max-transfer', 'ultra'] as const) {
      const cfg = compressionConfigForProfile(profile, { parallelChunkBytes: chunkSize });
      const encoded = encodeRulz(payload, cfg, zstd);
      expect(isRulzFrame(encoded)).toBe(true);
      expect(encoded.subarray(0, 4)).toEqual(RULZ_MAGIC);

      const header = parseRulzHeader(encoded);
      expect(header.chunkSize).toBe(chunkSize);
      expect(header.rawLen).toBe(payload.length);
      expect(header.chunkCount).toBe(Math.ceil(payload.length / chunkSize));

      const decoded = decodeRulz(encoded, zstd, { config: cfg });
      expect(decoded).toEqual(payload);
    }

    // Empty RULZ stream
    const cfg = compressionConfigForProfile('balanced', { parallelChunkBytes: chunkSize });
    const emptyRulz = encodeRulz(new Uint8Array(0), cfg, zstd);
    expect(emptyRulz.length).toBe(20);
    expect(decodeRulz(emptyRulz, zstd)).toEqual(new Uint8Array(0));
  }, 15_000);

  it('rejects RULZ zip-bombs, corrupt chunks, bad headers, and trailing bytes fail-closed', () => {
    const zstd = createNodeZstdBackend(nodeZlib);
    const cfg = compressionConfigForProfile('balanced', { parallelChunkBytes: MIN_PARALLEL_CHUNK_BYTES });
    const raw = utf8Encode('AGUL-RULZ-PAYLOAD-'.repeat(6000));
    const encoded = encodeRulz(raw, cfg, zstd);

    // Zip-bomb guard (rawLen > maxDecompressedBytes)
    expect(() => decodeRulz(encoded, zstd, { maxDecompressedBytes: 1024 })).toThrow(RangeError);

    // Forged huge raw_len in header (10 GiB) rejected before allocation
    const forged = encoded.slice();
    const dv = new DataView(forged.buffer, forged.byteOffset, forged.byteLength);
    dv.setBigUint64(12, 10n * 1024n * 1024n * 1024n, true);
    dv.setUint32(8, Number((10n * 1024n * 1024n * 1024n) / BigInt(MIN_PARALLEL_CHUNK_BYTES)), true);
    expect(() => decodeRulz(forged, zstd, { maxDecompressedBytes: 1024 * 1024 })).toThrow(RangeError);

    // Corrupted Zstd chunk payload (bit flip detected by Zstd frame checksum)
    const tampered = encoded.slice();
    tampered[tampered.length - 5]! ^= 0x80;
    expect(() => decodeRulz(tampered, zstd)).toThrow();

    // Trailing byte rejected
    const trailing = new Uint8Array(encoded.length + 1);
    trailing.set(encoded, 0);
    expect(() => decodeRulz(trailing, zstd)).toThrow(RangeError);

    // Bad magic / truncated / out-of-range chunk_size
    expect(() => parseRulzHeader(new Uint8Array(10))).toThrow(RangeError);
    const badMagic = encoded.slice();
    badMagic[0] = 0x00;
    expect(() => parseRulzHeader(badMagic)).toThrow(RangeError);
    const badChunk = encoded.slice();
    new DataView(badChunk.buffer).setUint32(4, 1024, true);
    expect(() => parseRulzHeader(badChunk)).toThrow(RangeError);
  });
});

describe('AGUC Envelope & Base64 integrity', () => {
  it('round-trips all 5 profiles, guarantees non-expansion, and rejects tampering & zip-bombs', () => {
    const zstd = createNodeZstdBackend(nodeZlib);
    const raw = utf8Encode(JSON.stringify(makeAdeConversation(20)));

    for (const profile of ['none', 'fast', 'balanced', 'max-transfer', 'ultra'] as const) {
      const env = compressEnvelope(raw, { profile, zstd });
      const back = decompressEnvelope(env.bytes, { zstd });
      expect(back).toEqual(raw);
      if (profile === 'none') {
        expect(env.codec).toBe('raw');
      } else {
        expect(env.encodedBytes).toBeLessThan(raw.length);
      }
    }

    // Incompressible random bytes -> non-expansion bailout stores 'raw'
    const incompressible = randomBytes(4096, 0x55aa55aa);
    const bailout = compressEnvelope(incompressible, { profile: 'balanced', codec: 'lz4' });
    expect(bailout.codec).toBe('raw');
    expect(bailout.payloadBytes).toBe(incompressible.length);
    expect(decompressEnvelope(bailout.bytes)).toEqual(incompressible);

    // CRC32C tamper detection on any flipped bit
    const envLz4 = compressEnvelope(raw, { profile: 'fast', codec: 'lz4' });
    const tamperedChecksum = envLz4.bytes.slice();
    tamperedChecksum[13]! ^= 0x01;
    expect(() => decompressEnvelope(tamperedChecksum)).toThrow(/CRC32C/);

    // Zip-bomb header forgery rejected before allocation
    const zipBomb = envLz4.bytes.slice();
    new DataView(zipBomb.buffer).setUint32(8, 250 * 1024 * 1024, true);
    expect(() => decompressEnvelope(zipBomb, { maxDecompressedBytes: 1024 * 1024 })).toThrow(RangeError);

    // Base64 strict round-trip & malformed rejection
    const text = encodeEnvelopeToText(envLz4.bytes);
    expect(text.startsWith(ENVELOPE_TEXT_PREFIX)).toBe(true);
    expect(decodeEnvelopeFromText(text)).toEqual(raw);
    expect(base64ToBytes(bytesToBase64(new Uint8Array([1])))).toEqual(new Uint8Array([1]));
    expect(base64ToBytes(bytesToBase64(new Uint8Array([1, 2])))).toEqual(new Uint8Array([1, 2]));
    expect(() => base64ToBytes('abc')).toThrow(RangeError);
    expect(() => base64ToBytes('ab$d')).toThrow(RangeError);
    expect(() => base64ToBytes('AB==')).toThrow(RangeError); // non-canonical padding bits
  });
});

describe('Chat Adapters: compressedHistory, compressedLocalStorageHistory, ColdTurnArchive & ToolPayloads', () => {
  it('compressedLocalStorageHistory reads legacy JSON, achieves >=3x compression, never expands, and rejects tampering', () => {
    const storage = createFakeStorage();
    const key = 'agul:test:chat';
    const legacy = localStorageHistory(key, storage);
    const msgs = makeAdeConversation(30);

    // 1. Legacy raw JSON written by standard localStorageHistory is read transparently
    void legacy.save(msgs);
    const legacyRawSize = storage.getItem(key)!.length;
    const compressed = compressedLocalStorageHistory(key, { storage, profile: 'balanced' });
    expect(compressed.load()).toEqual(msgs);

    // 2. Saving through compressedLocalStorageHistory shrinks storage >= 3x
    compressed.save(msgs);
    const storedStr = storage.getItem(key)!;
    expect(storedStr.startsWith(ENVELOPE_TEXT_PREFIX)).toBe(true);
    expect(storedStr.length).toBeLessThan(legacyRawSize / 3);
    expect(compressed.load()).toEqual(msgs);
    expect(compressed.stats().lastCodec).toBe('lz4');

    // 3. Non-expansion on tiny 1-message chat -> writes raw JSON (never larger than legacy!)
    const tiny: ChatMessage[] = [{ id: 'm1', role: 'user', parts: [{ type: 'text', id: 't1', text: 'hi', done: true }] }];
    compressed.save(tiny);
    const tinyStored = storage.getItem(key)!;
    expect(tinyStored.startsWith('[')).toBe(true);
    expect(tinyStored.length).toBe(JSON.stringify(tiny).length);
    expect(compressed.load()).toEqual(tiny);

    // 4. Mode 'off' and scope exclusion write raw JSON
    const disabled = compressedLocalStorageHistory(key, { storage, mode: 'off' });
    disabled.save(msgs);
    expect(storage.getItem(key)!.startsWith('[')).toBe(true);
    const scopedOut = compressedLocalStorageHistory(key, { storage, scopes: ['cold-archive'] });
    scopedOut.save(msgs);
    expect(storage.getItem(key)!.startsWith('[')).toBe(true);

    // 5. Tampered frame rejected fail-closed (calls onError, never returns corrupted messages)
    compressed.save(msgs);
    const validFrame = storage.getItem(key)!;
    const tampered =
      validFrame.slice(0, 24) + (validFrame[24] === 'A' ? 'B' : 'A') + validFrame.slice(25);
    storage.setItem(key, tampered);
    let caughtError: unknown;
    const guarded = compressedLocalStorageHistory(key, {
      storage,
      onError: (err) => {
        caughtError = err;
      },
    });
    expect(guarded.load()).toEqual([]);
    expect(caughtError).toBeDefined();

    const strict = compressedLocalStorageHistory(key, { storage, strict: true });
    expect(() => strict.load()).toThrow();
  });

  it('compressedHistory wraps sync & async HistoryStore transparently and never expands', async () => {
    const rawStore = memoryHistory();
    const msgs = makeAdeConversation(20);
    const wrapped = compressedHistory(rawStore, { profile: 'fast' });

    // Transparent legacy read
    void rawStore.save(msgs);
    expect(wrapped.load()).toEqual(msgs);

    // Compressed save shrinks underlying stored JSON
    void wrapped.save(msgs);
    const storedUnderneath = rawStore.load() as ChatMessage[];
    expect(storedUnderneath.length).toBe(1);
    expect(JSON.stringify(storedUnderneath).length).toBeLessThan(JSON.stringify(msgs).length / 2);
    expect(wrapped.load()).toEqual(msgs);

    // Binary snapshot round-trip
    const snap = encodeHistorySnapshot(msgs, { profile: 'balanced' });
    expect(decodeHistorySnapshot(snap)).toEqual(msgs);

    // Async HistoryStore compatibility
    let asyncVal: ChatMessage[] = [];
    const asyncInner: HistoryStore = {
      load: async () => asyncVal,
      save: async (m) => {
        asyncVal = m;
      },
    };
    const asyncWrapped = compressedHistory(asyncInner);
    await asyncWrapped.save(msgs);
    expect(await asyncWrapped.load()).toEqual(msgs);
  });

  it('createColdTurnArchive compacts evicted turns into compressed pages and hydrates lazily', () => {
    const msgs = makeAdeConversation(60); // 120 messages
    const state: ChatState = { messages: msgs, status: 'ready' };
    const archive = createColdTurnArchive({ pageSize: 10, profile: 'balanced' });

    const { state: compacted, archivedCount } = archive.compactAndArchive(state, { maxMessages: 40 });
    expect(archivedCount).toBe(80);
    expect(compacted.messages.length).toBe(40);
    expect(archive.hasEarlier()).toBe(true);

    const stats = archive.stats();
    expect(stats.pages).toBe(8);
    expect(stats.archivedMessages).toBe(80);
    expect(stats.compressedBytes).toBeLessThan(stats.rawBytes / 3);

    // Non-destructive full hydration equals exact evicted prefix
    expect(archive.hydrateAll()).toEqual(msgs.slice(0, 80));
    expect(archive.hydratePage(0)).toEqual(msgs.slice(0, 10));

    // Lazy scroll-up hydration (newest cold pages first) reconstructs complete history
    let hydrated: ChatMessage[] = compacted.messages;
    while (archive.hasEarlier()) {
      hydrated = [...archive.hydrateLatestPage(), ...hydrated];
    }
    expect(hydrated).toEqual(msgs);
    expect(archive.stats().pages).toBe(0);

    // Bounded maxArchiveBytes FIFO eviction
    const bounded = createColdTurnArchive({ pageSize: 4, maxArchiveBytes: 4096 });
    bounded.archive(msgs);
    expect(bounded.stats().compressedBytes).toBeLessThanOrEqual(4096);
    expect(bounded.stats().evictedPages).toBeGreaterThan(0);
  });

  it('compressToolPayload / decompressToolPayload handles binary, base64, small bailout, and message helpers', () => {
    // Small payload stays untouched (reference-equal)
    const small = { ok: true, count: 3 };
    expect(compressToolPayload(small)).toBe(small);
    expect(decompressToolPayload(small)).toBe(small);

    // Large collapsed terminal diff compresses cleanly in binary and base64 modes
    const bigDiff = {
      exitCode: 0,
      stdout: Array.from({ length: 120 }, (_, i) => `diff --git a/src/f${i % 4}.ts b/src/f${i % 4}.ts\n+const line_${i} = computeDelta(prev, next);`).join('\n'),
    };
    const binCompressed = compressToolPayload(bigDiff, { encoding: 'binary' });
    expect(isCompressedToolPayload(binCompressed)).toBe(true);
    if (isCompressedToolPayload(binCompressed)) {
      expect(binCompressed.data).toBeInstanceOf(Uint8Array);
      expect(binCompressed.encodedBytes).toBeLessThan(binCompressed.rawBytes / 3);
    }
    expect(decompressToolPayload(binCompressed)).toEqual(bigDiff);

    const b64Compressed = compressToolPayload(bigDiff, { encoding: 'base64' });
    expect(isCompressedToolPayload(b64Compressed)).toBe(true);
    expect(decompressToolPayload(b64Compressed)).toEqual(bigDiff);

    // Mode 'off' and scope exclusion leave payload untouched
    expect(compressToolPayload(bigDiff, { mode: 'off' })).toBe(bigDiff);
    expect(compressToolPayload(bigDiff, { scopes: ['history'] })).toBe(bigDiff);

    // Message-level helper preserves structural sharing and round-trips cleanly
    const msg: ChatMessage = {
      id: 'asst-tool',
      role: 'assistant',
      parts: [
        {
          type: 'tool',
          toolCallId: 'tc-big',
          toolName: 'git_diff',
          state: 'output-available',
          inputText: '{}',
          output: bigDiff,
        },
      ],
    };
    const packedMsg = compressMessageToolPayloads(msg);
    expect(packedMsg).not.toBe(msg);
    expect(isCompressedToolPayload((packedMsg.parts[0] as { output: unknown }).output)).toBe(true);
    const unpackedMsg = decompressMessageToolPayloads(packedMsg);
    expect(unpackedMsg).toEqual(msg);
  });
});
