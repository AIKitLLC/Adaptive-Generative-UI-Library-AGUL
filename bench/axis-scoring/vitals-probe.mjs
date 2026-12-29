#!/usr/bin/env node
/**
 * Measures detailed WASM + Parser Speed & Memory Footprint Vitals for a built AGUL repo directory:
 *  - Cold-start WebAssembly compile + instantiate latency (ms)
 *  - Raw & gzip WASM bytes, zero-import verification
 *  - Initial WASM linear memory vs PEAK linear memory after S5 5MB single-line + 65k blank lines + 20 concurrent parsers
 *  - 100k-tok, 1M-tok, and 5MB hostile parse wall ms & p50/p95/p99/max (µs/tok) for Alien WASM vs Hermes JS fallback
 *  - JS heap peak & post-GC retained delta during 1M-tok streaming
 *
 * Usage:
 *   node --expose-gc bench/axis-scoring/vitals-probe.mjs [repoDir] [--label main]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const labelIdx = args.indexOf('--label');
const label = labelIdx !== -1 && args[labelIdx + 1] ? args[labelIdx + 1] : 'current';
const positional = args.filter((a, i) => a !== '--label' && (labelIdx === -1 || i !== labelIdx + 1));
const repoDir = resolve(positional[0] ?? process.cwd());

const mdEntry = pathToFileURL(resolve(repoDir, 'packages/markdown/dist/index.js')).href;
const { IncrementalMarkdownParser, parseInline, WasmByteScanner } = await import(mdEntry);

const wasmPath = resolve(repoDir, 'packages/markdown/wasm/agul_markdown.wasm');
const wasmBuf = readFileSync(wasmPath);
const wasmGzipBytes = gzipSync(wasmBuf).length;

function forceGc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    globalThis.gc();
  }
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function percentile(sorted, q) {
  if (sorted.length === 0) return 0;
  return round3(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
}

// 1. Cold-start compile + instantiate timing (5 fresh compilations)
let compileSum = 0;
let instSum = 0;
let importsCount = -1;
let initialMemoryBytes = 0;
const COLD_RUNS = 5;
for (let i = 0; i < COLD_RUNS; i += 1) {
  const t0 = performance.now();
  const mod = new WebAssembly.Module(wasmBuf);
  const t1 = performance.now();
  const inst = new WebAssembly.Instance(mod, {});
  const t2 = performance.now();
  compileSum += t1 - t0;
  instSum += t2 - t1;
  if (i === 0) {
    importsCount = WebAssembly.Module.imports(mod).length;
    initialMemoryBytes = inst.exports.memory.buffer.byteLength;
  }
}

// 2. Deterministic Scenario 1 chunk generator (64-token frame batches)
function generateChunks(totalTokens, tokensPerFrame = 64) {
  const words = ['streaming', 'incremental', 'parser', 'block', 'token', 'buffer', 'latency', 'frame', 'commit', 'wasm', 'memory', 'diff'];
  const chunks = [];
  let emitted = 0;
  let sec = 0;
  let buf = '';
  let bufToks = 0;
  const push = (str, toks) => {
    buf += str;
    bufToks += toks;
    emitted += toks;
    if (bufToks >= tokensPerFrame) {
      chunks.push({ text: buf, tokens: bufToks });
      buf = '';
      bufToks = 0;
    }
  };
  while (emitted < totalTokens) {
    sec += 1;
    push(`## Section ${sec}: ${words[sec % words.length]} benchmark\n\n`, 6);
    push(`The \`parser_${sec}\` keeps [AGUL](https://example.com/${sec}) **fast** and _safe_.\n\n`, 12);
    push(`- item ${sec}.1\n  - nested ${sec}.2\n\n`, 8);
    if (sec % 4 === 0) push('```typescript\nexport const x = ' + sec + ';\n```\n\n', 8);
    if (sec % 12 === 1) push('| K | V |\n|---|---|\n| a | 1 |\n| b | 2 |\n\n', 16);
  }
  if (buf.length > 0) chunks.push({ text: buf, tokens: bufToks });
  return chunks;
}

const chunks100k = generateChunks(100_000, 64);
const chunks1M = generateChunks(1_000_000, 64);
const hostile5MbChunks = [
  '<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n[x](javascript:alert(1))\n',
  '> '.repeat(10_000) + 'deep quote\n\n',
  '- '.repeat(10_000) + 'deep list\n\n',
  ...Array.from({ length: 1280 }, () => 'a'.repeat(4096)), // 5 MB single line
  '\n'.repeat(65_536), // 65k blank lines
  '\n\n```ts\nconst unclosed = true;\n',
];

function benchStream(backend, chunks, withInline) {
  // Warmup once
  {
    const w = new IncrementalMarkdownParser({ backend });
    for (let i = 0; i < Math.min(20, chunks.length); i += 1) w.push(chunks[i].text);
    w.end();
    w.reset();
  }
  forceGc();
  const heapBase = process.memoryUsage().heapUsed;
  let heapPeak = heapBase;
  const perTokUs = [];
  const p = new IncrementalMarkdownParser({ backend });
  const tStart = performance.now();
  for (let i = 0; i < chunks.length; i += 1) {
    const ch = chunks[i];
    const t0 = performance.now();
    const ops = p.push(ch.text);
    if (withInline) {
      for (let j = 0; j < ops.length; j += 1) {
        const op = ops[j];
        if (op.type === 'append' && op.block.kind === 'paragraph') parseInline(op.block.text);
      }
    }
    perTokUs.push(((performance.now() - t0) * 1000) / ch.tokens);
    if ((i & 255) === 0) {
      const cur = process.memoryUsage().heapUsed;
      if (cur > heapPeak) heapPeak = cur;
    }
  }
  p.end();
  const wallMs = round3(performance.now() - tStart);
  const blockCount = p.getBlocks().length;
  p.reset();
  forceGc();
  const heapRetained = process.memoryUsage().heapUsed;
  perTokUs.sort((a, b) => a - b);
  return {
    backend,
    withInline,
    wallMs,
    blockCount,
    p50UsPerTok: percentile(perTokUs, 0.5),
    p95UsPerTok: percentile(perTokUs, 0.95),
    p99UsPerTok: percentile(perTokUs, 0.99),
    maxUsPerTok: percentile(perTokUs, 1),
    heapPeakMb: round3(heapPeak / (1024 * 1024)),
    heapRetainedDeltaMb: round3(Math.max(0, (heapRetained - heapBase) / (1024 * 1024))),
  };
}

function benchHostile(backend) {
  const p = new IncrementalMarkdownParser({ backend });
  const t0 = performance.now();
  for (const ch of hostile5MbChunks) p.push(ch);
  p.end();
  const chunkedWallMs = round3(performance.now() - t0);
  p.reset();

  const single5Mb = 'a'.repeat(5 * 1024 * 1024);
  const t1 = performance.now();
  p.push(single5Mb);
  p.end();
  const singlePushWallMs = round3(performance.now() - t1);
  p.reset();
  return { backend, chunkedWallMs, singlePushWallMs };
}

const s100kWasm = benchStream('wasm', chunks100k, true);
const s100kJs = benchStream('js', chunks100k, true);
const s1MWasmNoInline = benchStream('wasm', chunks1M, false);
const s1MJsNoInline = benchStream('js', chunks1M, false);
const s1MWasmInline = benchStream('wasm', chunks1M, true);
const s1MJsInline = benchStream('js', chunks1M, true);
const hostileWasm = benchHostile('wasm');
const hostileJs = benchHostile('js');

// 3. Measure PEAK WASM linear memory AFTER S5 5MB single-push + 65k blank lines + 20 concurrent parsers!
const concurrent20 = Array.from({ length: 20 }, () => new IncrementalMarkdownParser({ backend: 'wasm' }));
for (let i = 0; i < concurrent20.length; i += 1) {
  concurrent20[i].push(`# Agent ${i}\n\n${'x'.repeat(32_768)}\n`);
  concurrent20[i].end();
}
const probeScanner = new WasmByteScanner();
const peakLinearMemoryBytes = probeScanner.rt?.exports?.memory?.buffer?.byteLength ?? 0;

const result = {
  label,
  repoDir,
  wasm: {
    rawBytes: wasmBuf.length,
    gzipBytes: wasmGzipBytes,
    importsCount,
    coldCompileMs: round3(compileSum / COLD_RUNS),
    coldInstantiateMs: round3(instSum / COLD_RUNS),
    coldTotalMs: round3((compileSum + instSum) / COLD_RUNS),
    initialMemoryBytes,
    initialMemoryPages: initialMemoryBytes / 65536,
    peakLinearMemoryBytes,
    peakLinearMemoryPages: peakLinearMemoryBytes / 65536,
    peakLinearMemoryKiB: round3(peakLinearMemoryBytes / 1024),
  },
  speed: {
    s100kWithInline: { wasm: s100kWasm, js: s100kJs, wasmSpeedupVsJs: round3(s100kJs.wallMs / Math.max(0.01, s100kWasm.wallMs)) },
    s1MNoInline: { wasm: s1MWasmNoInline, js: s1MJsNoInline, wasmSpeedupVsJs: round3(s1MJsNoInline.wallMs / Math.max(0.01, s1MWasmNoInline.wallMs)) },
    s1MWithInline: { wasm: s1MWasmInline, js: s1MJsInline, wasmSpeedupVsJs: round3(s1MJsInline.wallMs / Math.max(0.01, s1MWasmInline.wallMs)) },
    hostile5Mb: {
      wasm: hostileWasm,
      js: hostileJs,
      chunkedSpeedupVsJs: round3(hostileJs.chunkedWallMs / Math.max(0.01, hostileWasm.chunkedWallMs)),
      singlePushSpeedupVsJs: round3(hostileJs.singlePushWallMs / Math.max(0.01, hostileWasm.singlePushWallMs)),
    },
  },
};

console.log(JSON.stringify(result, null, 2));
