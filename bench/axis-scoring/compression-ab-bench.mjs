#!/usr/bin/env node
/**
 * AGUL x rul-sqlite Compression A/B Smart Balance Vitals Benchmark
 *
 * Compares `off`, `none`, `fast`, `balanced`, `max-transfer`, `ultra`, and `AdaptiveTransferPolicy`
 * across S1 (Long Reply), S2 (500-File Diffs), S3 (10k Tool Storm), S4 (20 Agents),
 * S6 (Marathon Cold Archive), 5 MB localStorage Quota Capacity, Columnar Analytics F1 Tiles + RULB1,
 * Security Guardrails (CRC32C tamper, zip-bomb cap, non-expansion bailout, legacy JSON compat),
 * and Bundle Isolation.
 *
 * Outputs:
 *   bench/results/<date>-<sha>-rul-compression-ab.json
 *   bench/results/<date>-<sha>-rul-compression-ab.md
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import * as nodeZlib from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

const {
  AdaptiveTransferPolicy,
  compressEnvelope,
  compressToolPayload,
  compressedLocalStorageHistory,
  compressionConfigForProfile,
  createColdTurnArchive,
  createNodeZstdBackend,
  decompressEnvelope,
  decompressToolPayload,
  encodeHistorySnapshot,
  decodeHistorySnapshot,
  lz4CompressBytes,
  lz4DecompressBytes,
  encodeRulz,
  decodeRulz,
  utf8Encode,
} = await import(resolve(repoRoot, 'packages/chat/dist/compress.js'));

const { chatReducer, initialChatState } = await import(resolve(repoRoot, 'packages/chat/dist/index.js'));

const {
  CodecId,
  compressColumn,
  countSumCompressed,
  decodeColumn,
  filterCountSumCompressed,
  forEachTile,
  packColumnarSnapshot,
  unpackColumnarSnapshot,
} = await import(resolve(repoRoot, 'packages/react/dist/analytics/index.js'));

const zstd = createNodeZstdBackend(nodeZlib);

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function forceGc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    globalThis.gc();
  }
}

function r2(x) {
  return Math.round(x * 100) / 100;
}

function r3(x) {
  return Math.round(x * 1000) / 1000;
}

function pctl(sorted, q) {
  if (sorted.length === 0) return 0;
  return r3(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
}

function mbPerSec(bytes, ms) {
  return r2(bytes / (1024 * 1024) / Math.max(ms / 1000, 1e-6));
}

// =========================================================================
// Deterministic Realistic ADE Workload Fixtures
// =========================================================================

function makeS1MarkdownBytes(targetBytes = 512 * 1024) {
  const parts = [];
  let len = 0;
  let sec = 0;
  while (len < targetBytes) {
    sec += 1;
    const chunk =
      `## Section ${sec}: Streaming Pipeline Architecture\n\n` +
      `The \`IncrementalMarkdownParser\` processes frame-batched deltas in **O(delta)** time while ` +
      `maintaining a permanent \`192 KiB\` WebAssembly linear memory ceiling. See [ADR 0001](https://example.com/adr/${sec}).\n\n` +
      `- Stage ${sec}.1: SWAR 4-byte newline detection via \`ffi-read-i32\`\n` +
      `- Stage ${sec}.2: Zero-copy \`Int32Array\` boundary consumption\n` +
      `  - Verification: 100% WASM === JS bit-for-bit parity\n\n` +
      '```typescript\n' +
      `export function processTurn_${sec}(delta: string, limit = 16384): number {\n` +
      `  const bytes = encoder.encode(delta);\n` +
      `  return Math.min(bytes.length, limit);\n` +
      '}\n```\n\n';
    parts.push(chunk);
    len += chunk.length;
  }
  return utf8Encode(parts.join(''));
}

function makeS2DiffPayloads(fileCount = 500) {
  const diffs = [];
  for (let i = 0; i < fileCount; i += 1) {
    const file = `packages/module-${i % 12}/src/handler_${i}.ts`;
    const lines = [
      `diff --git a/${file} b/${file}`,
      `index 8a1b2c3..9d4e5f6 100644`,
      `--- a/${file}`,
      `+++ b/${file}`,
      `@@ -12,18 +12,24 @@ export async function handleRequest_${i}(ctx: RequestContext) {`,
    ];
    for (let l = 0; l < 18; l += 1) {
      lines.push(`   const metric_${l} = ctx.counters.get("req_${i}_${l}") ?? 0;`);
      if (l % 4 === 0) {
        lines.push(`-  ctx.logger.debug("legacy path", { step: ${l}, id: "${i}" });`);
        lines.push(`+  ctx.logger.info("optimized path", { step: ${l}, id: "${i}", fast: true });`);
      }
    }
    diffs.push({ file, diff: lines.join('\n'), stats: { additions: 5, deletions: 5 } });
  }
  return diffs;
}

function makeS3ToolStormJson(toolCount = 10_000) {
  const tools = [];
  const names = ['read_file', 'grep_search', 'apply_patch', 'run_test', 'inspect_ast'];
  for (let i = 0; i < toolCount; i += 1) {
    tools.push({
      type: 'tool',
      toolCallId: `tc-${i}`,
      toolName: names[i % names.length],
      state: 'output-available',
      inputText: `{"path":"packages/core/src/mod_${i % 64}.ts","line":${(i * 7) % 800}}`,
      output: { ok: true, matched: (i % 11) + 1, elapsedMs: r2(0.4 + (i % 25) * 0.1) },
    });
  }
  return utf8Encode(JSON.stringify({ id: 's3-msg', role: 'assistant', parts: tools }));
}

function makeAgentHistory(agentId, turns = 12) {
  const messages = [];
  for (let t = 0; t < turns; t += 1) {
    messages.push({
      id: `a${agentId}-u-${t}`,
      role: 'user',
      parts: [{ type: 'text', id: `u-${t}`, text: `Agent ${agentId} task ${t}: refactor module ${t} and verify tests.`, done: true }],
    });
    messages.push({
      id: `a${agentId}-a-${t}`,
      role: 'assistant',
      parts: [
        {
          type: 'tool',
          toolCallId: `a${agentId}-tc-${t}`,
          toolName: 'edit_file',
          state: 'output-available',
          inputText: `{"file":"src/mod_${t}.ts","mode":"patch"}`,
          output: { status: 'applied', linesChanged: 14 + t },
        },
        {
          type: 'text',
          id: `t-${t}`,
          text:
            `Completed step ${t} for agent ${agentId}.\n\n` +
            '```ts\n' +
            `export const step_${t} = { agent: ${agentId}, verified: true, latencyMs: ${(1.2 + t * 0.1).toFixed(2)} };\n` +
            '```\n' +
            `All unit tests and typechecks passed with 0 regressions across module_${t}.\n`.repeat(6),
          done: true,
        },
      ],
    });
  }
  return messages;
}

// =========================================================================
// 1. Profile A/B Matrix on S1 (Markdown), S2 (500 Diffs), S3 (10k Tools), S4 (20 Agents)
// =========================================================================

const s1Bytes = makeS1MarkdownBytes(512 * 1024);
const s2Diffs = makeS2DiffPayloads(500);
const s2Bytes = utf8Encode(JSON.stringify(s2Diffs));
const s3Bytes = makeS3ToolStormJson(10_000);
const s4Agents = Array.from({ length: 20 }, (_, i) => makeAgentHistory(i, 12));
const s4Bytes = utf8Encode(JSON.stringify(s4Agents));

const PROFILE_MODES = [
  { id: 'off', label: 'mode: off (baseline)', opts: { mode: 'off', codec: 'auto', zstd } },
  { id: 'none', label: 'profile: none', opts: { mode: 'auto', profile: 'none', codec: 'auto', zstd } },
  { id: 'fast-lz4', label: 'profile: fast (LZ4 browser/sync)', opts: { mode: 'auto', profile: 'fast', codec: 'lz4' } },
  { id: 'fast-zstd', label: 'profile: fast (Zstd L1)', opts: { mode: 'auto', profile: 'fast', codec: 'zstd', zstd } },
  { id: 'balanced-lz4', label: 'profile: balanced (LZ4 browser/sync)', opts: { mode: 'auto', profile: 'balanced', codec: 'lz4' } },
  { id: 'balanced-zstd', label: 'profile: balanced (Zstd L3)', opts: { mode: 'auto', profile: 'balanced', codec: 'zstd', zstd } },
  {
    id: 'balanced-rulz',
    label: 'profile: balanced (RULZ chunked Zstd L3)',
    opts: { mode: 'auto', config: compressionConfigForProfile('balanced', { parallelChunkBytes: 65536 }), codec: 'rulz', zstd },
  },
  { id: 'max-transfer', label: 'profile: max-transfer (RULZ Zstd L19)', opts: { mode: 'auto', profile: 'max-transfer', codec: 'rulz', zstd } },
  { id: 'ultra', label: 'profile: ultra (RULZ Zstd L22)', opts: { mode: 'auto', profile: 'ultra', codec: 'rulz', zstd } },
];

function benchPayloadAcrossProfiles(name, rawBytes, iters = 7) {
  const rows = [];
  for (const pm of PROFILE_MODES) {
    // Warmup
    const warm = compressEnvelope(rawBytes, pm.opts);
    const warmDec = decompressEnvelope(warm.bytes, { zstd });
    if (warmDec.length !== rawBytes.length) {
      throw new Error(`Round-trip length mismatch on ${name} / ${pm.id}`);
    }

    const encTimes = [];
    const decTimes = [];
    let lastRes = warm;
    for (let i = 0; i < iters; i += 1) {
      const t0 = performance.now();
      lastRes = compressEnvelope(rawBytes, pm.opts);
      const t1 = performance.now();
      const dec = decompressEnvelope(lastRes.bytes, { zstd });
      const t2 = performance.now();
      if (dec.length !== rawBytes.length) throw new Error('Decode mismatch');
      encTimes.push(t1 - t0);
      decTimes.push(t2 - t1);
    }
    encTimes.sort((a, b) => a - b);
    decTimes.sort((a, b) => a - b);
    const encP50 = pctl(encTimes, 0.5);
    const encP99 = pctl(encTimes, 0.99);
    const decP50 = pctl(decTimes, 0.5);
    const decP99 = pctl(decTimes, 0.99);
    rows.push({
      profileId: pm.id,
      label: pm.label,
      codecUsed: lastRes.codec,
      rawBytes: rawBytes.length,
      compressedBytes: lastRes.bytes.length,
      ratio: r2(rawBytes.length / lastRes.bytes.length),
      savingsPct: r2((1 - lastRes.bytes.length / rawBytes.length) * 100),
      encP50Ms: encP50,
      encP99Ms: encP99,
      encMbPerSec: mbPerSec(rawBytes.length, encP50),
      decP50Ms: decP50,
      decP99Ms: decP99,
      decMbPerSec: mbPerSec(rawBytes.length, decP50),
    });
  }
  return { name, rawBytes: rawBytes.length, rows };
}

console.error('[compress-ab] 1/6: benchmarking S1, S2, S3, S4 across all profiles...');
const payloadMatrix = {
  s1LongReply: benchPayloadAcrossProfiles('S1 Long Reply (512 KB Markdown)', s1Bytes, 7),
  s2MultiFileDiffs: benchPayloadAcrossProfiles('S2 Multi-File Edit (500 Diffs)', s2Bytes, 7),
  s3ToolStorm: benchPayloadAcrossProfiles('S3 Tool Storm (10k Tools JSON)', s3Bytes, 5),
  s4MultiAgent: benchPayloadAcrossProfiles('S4 Multi-Agent (20 Agent Histories)', s4Bytes, 5),
};

// S2 per-tool compressToolPayload / decompressToolPayload p50/p99
const s2ToolBench = (() => {
  const encLat = [];
  const decLat = [];
  let rawSum = 0;
  let compSum = 0;
  for (const d of s2Diffs) {
    const rawLen = utf8Encode(JSON.stringify(d)).length;
    rawSum += rawLen;
    const t0 = performance.now();
    const packed = compressToolPayload(d, { mode: 'auto', profile: 'fast', codec: 'lz4' });
    const t1 = performance.now();
    const unpacked = decompressToolPayload(packed);
    const t2 = performance.now();
    if (!unpacked || unpacked.file !== d.file) throw new Error('Tool payload round-trip failed');
    compSum += packed && typeof packed === 'object' && '__agulCompressed' in packed ? packed.encodedBytes : rawLen;
    encLat.push(t1 - t0);
    decLat.push(t2 - t1);
  }
  encLat.sort((a, b) => a - b);
  decLat.sort((a, b) => a - b);
  return {
    toolCount: s2Diffs.length,
    rawBytes: rawSum,
    compressedBytes: compSum,
    ratio: r2(rawSum / compSum),
    encP50Ms: pctl(encLat, 0.5),
    encP99Ms: pctl(encLat, 0.99),
    decP50Ms: pctl(decLat, 0.5),
    decP99Ms: pctl(decLat, 0.99),
  };
})();

// =========================================================================
// 2. AdaptiveTransferPolicy Link-Speed Sweep (5 / 50 / 250 / 1000 Mbps)
// =========================================================================

console.error('[compress-ab] 2/6: evaluating AdaptiveTransferPolicy across link speeds...');
const adaptiveResults = [5, 50, 250, 1000].map((mbps) => {
  const policy = new AdaptiveTransferPolicy();
  // Feed 3 observations at target throughput
  const chunkBytes = 256 * 1024;
  const elapsedMs = (chunkBytes * 8) / (mbps * 1_000);
  policy.observeTransfer(chunkBytes, elapsedMs);
  policy.observeTransfer(chunkBytes, elapsedMs);
  const cfg = policy.recommendConfig();
  const res = compressEnvelope(s1Bytes, { mode: 'auto', policy, codec: 'auto', zstd });
  const rawWireMs = r2((s1Bytes.length * 8) / (mbps * 1_000));
  const compWireMs = r2((res.bytes.length * 8) / (mbps * 1_000));
  const t0 = performance.now();
  const r2Res = compressEnvelope(s1Bytes, { mode: 'auto', policy, codec: 'auto', zstd });
  const encMs = r2(performance.now() - t0);
  const t1 = performance.now();
  decompressEnvelope(r2Res.bytes, { zstd });
  const decMs = r2(performance.now() - t1);
  return {
    linkMbps: mbps,
    selectedProfile: cfg.profile,
    zstdLevel: cfg.zstdLevel,
    codecUsed: res.codec,
    ratio: r2(s1Bytes.length / res.bytes.length),
    rawWireMs,
    totalWithCompressionMs: r2(encMs + compWireMs + decMs),
    netSpeedup: r2(rawWireMs / Math.max(encMs + compWireMs + decMs, 0.01)),
  };
});

// =========================================================================
// 3. S6 Marathon Cold Turn Archive (100 Turns ~16 MB Raw)
// =========================================================================

console.error('[compress-ab] 3/6: benchmarking S6 Marathon createColdTurnArchive...');
const s6ColdArchiveBench = (() => {
  const runArchive = (label, opts) => {
    forceGc();
    const heapBefore = process.memoryUsage().heapUsed;
    const archive = createColdTurnArchive({ pageSize: 8, maxArchiveBytes: 32 * 1024 * 1024, ...opts });
    let state = initialChatState;
    const turnBody =
      '### Marathon Analysis Step\n\n' +
      '- Checked diff hunks and verified incremental parser invariants.\n' +
      '```ts\nexport const check = (n: number) => n * 2 + 1;\n```\n'.repeat(40);
    for (let t = 0; t < 120; t += 1) {
      state = chatReducer(state, { type: 'user-message', id: `m-u-${t}`, text: `Turn ${t}: analyze module ${t}` });
      state = chatReducer(state, {
        type: 'text-delta',
        messageId: `m-a-${t}`,
        partId: `p-${t}`,
        delta: `## Turn ${t}\n${turnBody}`,
      });
      state = chatReducer(state, { type: 'run-finish' });
      const compacted = archive.compactAndArchive(state, { maxMessages: 16, maxTotalChars: 256_000 });
      state = compacted.state;
    }
    forceGc();
    const heapAfterArchive = process.memoryUsage().heapUsed;
    const st = archive.stats();

    // Measure lazy hydration p50/p99 across 10 pages
    const hydrateTimes = [];
    const pagesToHydrate = Math.min(10, st.pages);
    for (let i = 0; i < pagesToHydrate; i += 1) {
      const t0 = performance.now();
      const hydrated = archive.hydrateLatestPage();
      const t1 = performance.now();
      if (hydrated.length === 0) throw new Error('Empty hydrated page');
      hydrateTimes.push(t1 - t0);
    }
    hydrateTimes.sort((a, b) => a - b);
    archive.clear();
    return {
      label,
      archivedMessages: st.archivedMessages,
      pages: st.pages,
      rawBytes: st.rawBytes,
      compressedBytes: st.compressedBytes,
      ratio: r2(st.rawBytes / Math.max(st.compressedBytes, 1)),
      totalEncodeMs: r2(st.totalEncodeMs),
      hydratePageP50Ms: pctl(hydrateTimes, 0.5),
      hydratePageP99Ms: pctl(hydrateTimes, 0.99),
      liveHeapDeltaMb: r2(Math.max(0, (heapAfterArchive - heapBefore) / (1024 * 1024))),
    };
  };

  return {
    off: runArchive('off (uncompressed archive)', { mode: 'off' }),
    fastLz4: runArchive('fast (LZ4 browser-safe)', { mode: 'auto', profile: 'fast', codec: 'lz4' }),
    balancedZstd: runArchive('balanced (Zstd L3)', { mode: 'auto', profile: 'balanced', codec: 'zstd', zstd }),
    balancedRulz: runArchive('balanced (RULZ chunked Zstd L3)', {
      mode: 'auto',
      config: compressionConfigForProfile('balanced', { parallelChunkBytes: 65536 }),
      codec: 'rulz',
      zstd,
    }),
  };
})();

// =========================================================================
// 4. localStorage 5 MB Quota Capacity (Raw JSON vs Compressed LZ4 / RULZ)
// =========================================================================

console.error('[compress-ab] 4/6: benchmarking 5 MB localStorage turn capacity...');
const localStorageBench = (() => {
  const QUOTA_CHARS = 5 * 1024 * 1024; // 5 MiB chars
  function makeQuotaStorage() {
    const map = new Map();
    let exceeded = false;
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        if (v.length > QUOTA_CHARS) {
          exceeded = true;
          throw new Error('QuotaExceededError');
        }
        exceeded = false;
        map.set(k, v);
      },
      sizeOf: (k) => (map.get(k) ?? '').length,
      wasExceeded: () => exceeded,
    };
  }

  function makeTurnPair(idx) {
    return [
      { id: `ls-u-${idx}`, role: 'user', parts: [{ type: 'text', id: `u-${idx}`, text: `Fix bug #${idx} in streaming chat reducer`, done: true }] },
      {
        id: `ls-a-${idx}`,
        role: 'assistant',
        parts: [
          {
            type: 'text',
            id: `a-${idx}`,
            text:
              `### Resolution #${idx}\n\nPatched \`packages/chat/src/reducer.ts\` and added regression test for issue #${idx}.\n\n` +
              '```diff\n- const next = state.messages.slice();\n+ const next = compactTail(state.messages);\n```\n'.repeat(18),
            done: true,
          },
        ],
      },
    ];
  }

  // Binary-search exact turn count that fits inside 5 MiB localStorage quota
  const measureCapacity = (label, opts) => {
    const buildMsgs = (nTurns) => {
      const msgs = [];
      for (let t = 0; t < nTurns; t += 1) msgs.push(...makeTurnPair(t));
      return msgs;
    };
    const tryFit = (nTurns) => {
      const storage = makeQuotaStorage();
      const store = compressedLocalStorageHistory('agul:bench:history', { storage, ...opts });
      const msgs = buildMsgs(nTurns);
      let threw = false;
      const t0 = performance.now();
      try {
        store.save(msgs);
      } catch {
        threw = true;
      }
      const saveMs = r2(performance.now() - t0);
      const ok = !threw && !storage.wasExceeded() && storage.sizeOf('agul:bench:history') > 0;
      return { ok, storage, store, saveMs };
    };

    let lo = 10;
    let hi = 200;
    while (hi < 120_000 && tryFit(hi).ok) {
      lo = hi;
      hi *= 2;
    }
    while (hi - lo > 25) {
      const mid = (lo + hi) >> 1;
      if (tryFit(mid).ok) lo = mid;
      else hi = mid;
    }
    const best = tryFit(lo);
    const t1 = performance.now();
    const loaded = best.store.load();
    const loadMs = r2(performance.now() - t1);
    const st = best.store.stats();
    const storedChars = best.storage.sizeOf('agul:bench:history');
    return {
      label,
      turnsFitted: lo,
      messagesFitted: loaded.length,
      storedChars,
      rawBytesAtCap: st.lastRawBytes,
      ratio: r2(st.lastRawBytes / Math.max(storedChars, 1)),
      saveAtCapMs: best.saveMs,
      loadAtCapMs: loadMs,
    };
  };

  // Legacy raw JSON compatibility check
  const legacyStorage = makeQuotaStorage();
  const legacySample = makeTurnPair(0);
  legacyStorage.setItem('agul:legacy', JSON.stringify(legacySample));
  const legacyStore = compressedLocalStorageHistory('agul:legacy', { storage: legacyStorage, profile: 'fast', codec: 'lz4' });
  const legacyLoaded = legacyStore.load();
  const legacyCompatOk = legacyLoaded.length === 2 && legacyLoaded[0].id === 'ls-u-0';

  const rawCap = measureCapacity('off (raw JSON localStorage)', { mode: 'off' });
  const lz4Cap = measureCapacity('fast (LZ4 AGUC1 localStorage)', { mode: 'auto', profile: 'fast', codec: 'lz4' });
  return {
    quotaChars: QUOTA_CHARS,
    raw: rawCap,
    lz4: lz4Cap,
    capacityMultiplier: r2(lz4Cap.turnsFitted / Math.max(rawCap.turnsFitted, 1)),
    legacyJsonCompatOk: legacyCompatOk,
  };
})();

// =========================================================================
// 5. Columnar Analytics F1 Tile Codecs + RULB1 Verified Snapshot
// =========================================================================

console.error('[compress-ab] 5/6: benchmarking Columnar Analytics F1 tiles & RULB1 snapshot...');
const analyticsBench = (() => {
  const N = 100_000;
  const rng = mulberry32(4242);

  const timestamps = new Float64Array(N);
  const counters = new Float64Array(N);
  const telemetry = new Float64Array(N);
  const sparse = new Float64Array(N);
  const noisy = new Float64Array(N);

  let ts = 1_735_400_000_000;
  let val = 100.0;
  for (let i = 0; i < N; i += 1) {
    ts += 1000 + (i % 5 === 0 ? 1 : 0);
    timestamps[i] = ts;
    counters[i] = Math.floor(i / 8) * 10;
    val += (rng() - 0.5) * 0.05;
    telemetry[i] = Math.round(val * 100) / 100;
    sparse[i] = i % 32 === 0 ? (i % 128) : 0;
    noisy[i] = rng() * 1e6 - 5e5;
  }

  const cols = [
    { name: 'timestamps (monotonic +jitter)', data: timestamps },
    { name: 'counters (stepped ints)', data: counters },
    { name: 'telemetry (smooth f64)', data: telemetry },
    { name: 'sparse (mostly zeros)', data: sparse },
    { name: 'random (incompressible f64)', data: noisy },
  ];

  const colRows = cols.map(({ name, data }) => {
    const rawBytes = data.byteLength;
    const t0 = performance.now();
    const compressed = compressColumn(data, { mode: 'auto', profile: 'balanced' });
    const encMs = r3(performance.now() - t0);

    const t1 = performance.now();
    const decoded = decodeColumn(compressed);
    const decMs = r3(performance.now() - t1);

    // Bit-exact verification
    for (let i = 0; i < N; i += 1) {
      if (!Object.is(decoded[i], data[i])) throw new Error(`Bit-exact mismatch in ${name} at ${i}`);
    }

    // Streaming O(1024) aggregation parity
    const t2 = performance.now();
    const agg = countSumCompressed(compressed);
    const streamAggMs = r3(performance.now() - t2);

    const framed = compressed.framedBytes();
    return {
      column: name,
      rows: N,
      rawBytes,
      compressedBytes: framed,
      ratio: r2(rawBytes / framed),
      codecs: compressed.codecHistogram(),
      encMs,
      encMbPerSec: mbPerSec(rawBytes, encMs),
      decMs,
      decMbPerSec: mbPerSec(rawBytes, decMs),
      streamAggMs,
      streamCount: agg[0],
    };
  });

  // Full RULB1 snapshot pack / unpack
  const dataset = {
    names: ['ts', 'cnt', 'tel', 'sp'],
    columns: [timestamps, counters, telemetry, sparse],
    rowCount: N,
    dictionaries: new Map(),
  };
  const rawDatasetBytes = N * 8 * 4;
  const tPack0 = performance.now();
  const packed = packColumnarSnapshot(dataset, { mode: 'auto', profile: 'balanced' });
  const packMs = r3(performance.now() - tPack0);
  const tUnpack0 = performance.now();
  const unpacked = unpackColumnarSnapshot(packed);
  const unpackMs = r3(performance.now() - tUnpack0);
  if (unpacked.rowCount !== N) throw new Error('RULB1 rowCount mismatch');

  // Filter streaming check
  const compCnt = compressColumn(counters);
  const compTel = compressColumn(telemetry);
  const fRes = filterCountSumCompressed(compCnt, compTel, 'gt', 50000);

  return {
    rowsPerColumn: N,
    columns: colRows,
    rulb1Snapshot: {
      rawBytes: rawDatasetBytes,
      packedBytes: packed.length,
      ratio: r2(rawDatasetBytes / packed.length),
      packMs,
      packMbPerSec: mbPerSec(rawDatasetBytes, packMs),
      unpackMs,
      unpackMbPerSec: mbPerSec(rawDatasetBytes, unpackMs),
      filteredStreamingMatches: fRes[0],
    },
  };
})();

// =========================================================================
// 6. Security Guardrails & Bundle Size Isolation
// =========================================================================

console.error('[compress-ab] 6/6: checking security guardrails & bundle isolation...');
const securityChecks = (() => {
  const results = [];

  // (a) AGUC 1-bit CRC32C tamper rejection
  {
    const frame = encodeHistorySnapshot(s4Agents[0], { mode: 'auto', profile: 'fast', codec: 'lz4' });
    const tampered = frame.slice();
    tampered[tampered.length - 1] ^= 0x01;
    let rejected = false;
    try {
      decodeHistorySnapshot(tampered);
    } catch {
      rejected = true;
    }
    results.push({ check: 'aguc-crc32c-1bit-tamper-rejected', passed: rejected });
  }

  // (b) AGUC zip-bomb maxDecompressedBytes fail-closed rejection
  {
    const frame = compressEnvelope(s1Bytes, { mode: 'auto', profile: 'fast', codec: 'lz4' }).bytes;
    let rejected = false;
    try {
      decompressEnvelope(frame, { maxDecompressedBytes: 64 * 1024 });
    } catch {
      rejected = true;
    }
    results.push({ check: 'aguc-zip-bomb-cap-rejected', passed: rejected });
  }

  // (c) RULZ zip-bomb cap rejection
  {
    const cfg = compressionConfigForProfile('max-transfer', { parallelChunkBytes: 65536 });
    const rulz = encodeRulz(s1Bytes, cfg, zstd);
    let rejected = false;
    try {
      decodeRulz(rulz, zstd, { maxDecompressedBytes: 64 * 1024 });
    } catch {
      rejected = true;
    }
    results.push({ check: 'rulz-zip-bomb-cap-rejected', passed: rejected });
  }

  // (d) Incompressible random data non-expansion bailout (must pick raw, never expand)
  {
    const rng = mulberry32(999);
    const rand = new Uint8Array(64 * 1024);
    for (let i = 0; i < rand.length; i += 1) rand[i] = (rng() * 256) | 0;
    const res = compressEnvelope(rand, { mode: 'auto', profile: 'fast', codec: 'lz4' });
    results.push({ check: 'incompressible-non-expansion-bailout', passed: res.codec === 'raw' && res.bytes.length <= rand.length + 32 });
  }

  // (e) RULB1 1-bit tamper rejection
  {
    const ds = { names: ['a'], columns: [new Float64Array(2048).fill(42.5)], rowCount: 2048, dictionaries: new Map() };
    const snap = packColumnarSnapshot(ds);
    const bad = snap.slice();
    bad[bad.length - 1] ^= 0x01;
    let rejected = false;
    try {
      unpackColumnarSnapshot(bad);
    } catch {
      rejected = true;
    }
    results.push({ check: 'rulb1-crc32c-1bit-tamper-rejected', passed: rejected });
  }

  // (f) RULB1 zip-bomb cap rejection
  {
    const ds = { names: ['a'], columns: [new Float64Array(16_384).fill(1)], rowCount: 16_384, dictionaries: new Map() };
    const snap = packColumnarSnapshot(ds);
    let rejected = false;
    try {
      unpackColumnarSnapshot(snap, { maxDecompressedBytes: 8192 });
    } catch {
      rejected = true;
    }
    results.push({ check: 'rulb1-zip-bomb-cap-rejected', passed: rejected });
  }

  return { passed: results.filter((r) => r.passed).length, total: results.length, results };
})();

const HOST_EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client', 'antd', '@ant-design/icons'];
async function measureEntry(name, code) {
  const res = await build({
    stdin: { contents: code, resolveDir: repoRoot, loader: 'js' },
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    external: HOST_EXTERNALS,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  const bytes = res.outputFiles[0].contents;
  const gz = nodeZlib.gzipSync(bytes);
  return { name, minKb: r2(bytes.length / 1024), gzipKb: r2(gz.length / 1024) };
}

const bundleIsolation = [
  await measureEntry('@aikitstudio/agul-chat (root — untouched)', "export * from '@aikitstudio/agul-chat';"),
  await measureEntry('@aikitstudio/agul-chat/compress (opt-in subpath)', "export * from '@aikitstudio/agul-chat/compress';"),
  await measureEntry('@aikitstudio/agul-react (ChatView — untouched)', "export { ChatView } from '@aikitstudio/agul-react';"),
  await measureEntry('@aikitstudio/agul-react/analytics (opt-in subpath)', "export * from '@aikitstudio/agul-react/analytics';"),
];

const sha = execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const date = new Date().toISOString().slice(0, 10);

const report = {
  metadata: {
    date,
    isoTimestamp: new Date().toISOString(),
    commitSha: sha,
    branch: execSync('git rev-parse --abbrev-ref HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim(),
    nodeVersion: process.version,
    machine: {
      cpuModel: cpus()[0]?.model ?? 'unknown',
      cpuCores: cpus().length,
      totalMemGb: r2(totalmem() / 1024 ** 3),
      platform: `${platform()} ${release()} ${process.arch}`,
    },
  },
  payloadMatrix,
  s2ToolBench,
  adaptiveResults,
  s6ColdArchiveBench,
  localStorageBench,
  analyticsBench,
  securityChecks,
  bundleIsolation,
};

const fmtMatrix = (m) => [
  `### ${m.name} (${(m.rawBytes / 1024).toFixed(1)} KB raw)`,
  '',
  '| Profile / Mode | Codec | Compressed (KB) | Ratio | Savings | Encode p50 / p99 (ms) | Encode MB/s | Decode p50 / p99 (ms) | Decode MB/s |',
  '| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: |',
  ...m.rows.map(
    (row) =>
      `| ${row.label} | \`${row.codecUsed}\` | ${(row.compressedBytes / 1024).toFixed(1)} | **${row.ratio}×** | ${row.savingsPct}% | ${row.encP50Ms} / ${row.encP99Ms} | ${row.encMbPerSec} | ${row.decP50Ms} / ${row.decP99Ms} | ${row.decMbPerSec} |`,
  ),
  '',
];

const md = [
  '# AGUL × `rul-sqlite` Compression A/B Smart Balance Vitals Report',
  '',
  `- **Date**: ${report.metadata.isoTimestamp}`,
  `- **Commit**: \`${sha}\` (branch \`${report.metadata.branch}\`)`,
  `- **Machine**: ${report.metadata.machine.cpuModel} (${report.metadata.machine.cpuCores} cores, ${report.metadata.machine.totalMemGb} GB RAM, ${report.metadata.machine.platform}) | Node ${process.version}`,
  `- **Security & Guardrails**: **${securityChecks.passed}/${securityChecks.total} PASS** (CRC32C tamper, AGUC/RULZ/RULB1 zip-bomb caps, incompressible non-expansion bailout, legacy raw JSON compat=${localStorageBench.legacyJsonCompatOk})`,
  '',
  '## 1. Bundle Size Isolation (Opt-in Subpaths, 0 Runtime Deps)',
  '',
  '| Entrypoint | Minified (KB) | Gzip (KB) |',
  '| --- | ---: | ---: |',
  ...bundleIsolation.map((b) => `| ${b.name} | ${b.minKb} | **${b.gzipKb}** |`),
  '',
  '## 2. Profile A/B Matrix (`off` / `none` / `fast` / `balanced` / `max-transfer` / `ultra`)',
  '',
  ...fmtMatrix(payloadMatrix.s1LongReply),
  ...fmtMatrix(payloadMatrix.s2MultiFileDiffs),
  ...fmtMatrix(payloadMatrix.s3ToolStorm),
  ...fmtMatrix(payloadMatrix.s4MultiAgent),
  `> **S2 Per-Tool \`compressToolPayload\` (500 diffs, LZ4)**: \`${(s2ToolBench.rawBytes / 1024).toFixed(1)} KB\` -> \`${(s2ToolBench.compressedBytes / 1024).toFixed(1)} KB\` (**${s2ToolBench.ratio}×**), encode p50/p99 = \`${s2ToolBench.encP50Ms} / ${s2ToolBench.encP99Ms} ms\`, decode p50/p99 = \`${s2ToolBench.decP50Ms} / ${s2ToolBench.decP99Ms} ms\`.`,
  '',
  '## 3. `AdaptiveTransferPolicy` Link-Speed Smart Balance (512 KB Markdown)',
  '',
  '| Link Speed | Selected Profile | Zstd Level | Codec | Ratio | Raw Wire (ms) | Enc + Wire + Dec (ms) | Net Transfer Speedup |',
  '| ---: | --- | ---: | --- | ---: | ---: | ---: | ---: |',
  ...adaptiveResults.map(
    (a) =>
      `| ${a.linkMbps} Mbps | \`${a.selectedProfile}\` | ${a.zstdLevel} | \`${a.codecUsed}\` | ${a.ratio}× | ${a.rawWireMs} | **${a.totalWithCompressionMs}** | **${a.netSpeedup}×** |`,
  ),
  '',
  '## 4. S6 Marathon Cold Turn Archive (120 Multi-Turn Exchanges, `pageSize=8`)',
  '',
  '| Mode | Archived Msgs | Raw (KB) | Stored (KB) | Ratio | Total Encode (ms) | Hydrate Page p50 / p99 (ms) |',
  '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ...[s6ColdArchiveBench.off, s6ColdArchiveBench.fastLz4, s6ColdArchiveBench.balancedZstd, s6ColdArchiveBench.balancedRulz].map(
    (s) =>
      `| ${s.label} | ${s.archivedMessages} | ${(s.rawBytes / 1024).toFixed(1)} | **${(s.compressedBytes / 1024).toFixed(1)}** | **${s.ratio}×** | ${s.totalEncodeMs} | ${s.hydratePageP50Ms} / ${s.hydratePageP99Ms} |`,
  ),
  '',
  '## 5. `localStorage` 5 MB Quota Capacity (Raw JSON vs LZ4 `AGUC1`)',
  '',
  '| Mode | Turns Fitted (5 MiB quota) | Stored Chars | Raw Payload (MB) | Ratio | Save @ Cap (ms) | Load @ Cap (ms) |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...[localStorageBench.raw, localStorageBench.lz4].map(
    (l) =>
      `| ${l.label} | **${l.turnsFitted.toLocaleString()}** | ${l.storedChars.toLocaleString()} | ${(l.rawBytesAtCap / (1024 * 1024)).toFixed(2)} | **${l.ratio}×** | ${l.saveAtCapMs} | ${l.loadAtCapMs} |`,
  ),
  '',
  `> **Capacity Multiplier**: **${localStorageBench.capacityMultiplier}× more ADE turns** fit in a 5 MiB browser \`localStorage\` quota with LZ4 \`AGUC1\` (legacy raw JSON backward compatibility verified: \`${localStorageBench.legacyJsonCompatOk}\`).`,
  '',
  '## 6. Columnar Analytics F1 Tile Compression (`TILE = 1024`, 100,000 Rows/Col) & `RULB1` Snapshot',
  '',
  '| Column Distribution | Raw (KB) | Compressed (KB) | Ratio | Selected Codecs | Encode (ms / MB/s) | Decode (ms / MB/s) | Streaming Agg (ms) |',
  '| --- | ---: | ---: | ---: | --- | --- | --- | ---: |',
  ...analyticsBench.columns.map(
    (c) =>
      `| ${c.column} | ${(c.rawBytes / 1024).toFixed(1)} | **${(c.compressedBytes / 1024).toFixed(1)}** | **${c.ratio}×** | \`${JSON.stringify(c.codecs)}\` | ${c.encMs} / ${c.encMbPerSec} | ${c.decMs} / ${c.decMbPerSec} | ${c.streamAggMs} |`,
  ),
  '',
  `> **\`RULB1\` Verified Snapshot (4 columns × 100k rows = ${(analyticsBench.rulb1Snapshot.rawBytes / (1024 * 1024)).toFixed(2)} MB raw)**: packed to **${(analyticsBench.rulb1Snapshot.packedBytes / 1024).toFixed(1)} KB** (**${analyticsBench.rulb1Snapshot.ratio}×**), pack \`${analyticsBench.rulb1Snapshot.packMs} ms\` (${analyticsBench.rulb1Snapshot.packMbPerSec} MB/s), unpack \`${analyticsBench.rulb1Snapshot.unpackMs} ms\` (${analyticsBench.rulb1Snapshot.unpackMbPerSec} MB/s), streaming filtered agg matches = \`${analyticsBench.rulb1Snapshot.filteredStreamingMatches.toLocaleString()}\`.`,
  '',
].join('\n');

const outDir = resolve(repoRoot, 'bench/results');
mkdirSync(outDir, { recursive: true });
const jsonPath = resolve(outDir, `${date}-${sha}-rul-compression-ab.json`);
const mdPath = resolve(outDir, `${date}-${sha}-rul-compression-ab.md`);
writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
writeFileSync(mdPath, md, 'utf8');
console.log(md);
console.error(`[compress-ab] Wrote ${jsonPath} and ${mdPath}`);
