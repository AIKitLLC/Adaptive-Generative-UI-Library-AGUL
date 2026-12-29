#!/usr/bin/env node
/**
 * 3-way Incremental Markdown Parser Comparison Benchmark:
 *   (a) streamdown (parseMarkdownIntoBlocks / Remend / Streamdown pipeline)
 *   (b) deltadown (DeltaDown append-only GFM lexer)
 *   (c) @aikitstudio/agul-markdown (Alien zero-import WASM, frame-batched + JS Hermes fallback)
 *
 * Installs streamdown and deltadown into an isolated temp folder so zero dependencies are added to AGUL.
 * Runs the exact same Scenario 1 (mixed markdown) and Scenario 5 (hostile input) fixtures on all parsers
 * and writes JSON + Markdown reports to bench/results/.
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

const { IncrementalMarkdownParser, parseInline } = await import(
  resolve(repoRoot, 'packages/markdown/dist/index.js')
);

const tempDir = mkdtempSync(resolve(tmpdir(), 'agul-parser-cmp-'));
console.error(`[compare] installing streamdown & deltadown into isolated ${tempDir}...`);
writeFileSync(resolve(tempDir, 'package.json'), JSON.stringify({ name: 'cmp', private: true, type: 'module' }));
execSync('npm install --no-audit --no-fund streamdown deltadown marked@18.4.4', { cwd: tempDir, stdio: 'inherit' });

// Inspect actual exports of streamdown & deltadown
const streamdownMod = await import(resolve(tempDir, 'node_modules/streamdown/dist/index.js')).catch(() => null);
const deltadownPkg = JSON.parse(
  execSync(`cat "${resolve(tempDir, 'node_modules/deltadown/package.json')}"`, { encoding: 'utf8' }),
);
const streamdownPkg = JSON.parse(
  execSync(`cat "${resolve(tempDir, 'node_modules/streamdown/package.json')}"`, { encoding: 'utf8' }),
);
const deltadownEntry = deltadownPkg.exports?.['.']?.import ?? deltadownPkg.module ?? deltadownPkg.main ?? 'dist/index.js';
const deltadownMod = await import(resolve(tempDir, 'node_modules/deltadown', typeof deltadownEntry === 'string' ? deltadownEntry : deltadownEntry.default ?? 'dist/index.js')).catch(() => null);

console.error('[compare] streamdown exports:', streamdownMod ? Object.keys(streamdownMod) : 'unavailable');
console.error('[compare] deltadown exports:', deltadownMod ? Object.keys(deltadownMod) : 'unavailable');

// Measure standalone min+gzip bundle size for each parser (React external)
async function measureSize(name, code, resolveDir) {
  try {
    const res = await build({
      stdin: { contents: code, resolveDir, loader: 'js' },
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      target: 'es2020',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'shiki', 'mermaid', 'katex'],
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });
    const raw = res.outputFiles[0].contents;
    return { name, minKb: +(raw.length / 1024).toFixed(2), gzipKb: +(gzipSync(raw).length / 1024).toFixed(2) };
  } catch (err) {
    return { name, minKb: -1, gzipKb: -1, error: String(err.message ?? err) };
  }
}

const sizes = [
  await measureSize(`streamdown@${streamdownPkg.version}`, "export * from 'streamdown';", tempDir),
  await measureSize(`deltadown@${deltadownPkg.version}`, "export * from 'deltadown';", tempDir),
  await measureSize('@aikitstudio/agul-markdown (Alien WASM + JS fallback)', "export * from '@aikitstudio/agul-markdown';", repoRoot),
];

// Deterministic seeded Scenario 1 fixture (frame-batched chunks simulating 60Hz streaming of mixed markdown)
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
    if (sec % 4 === 0) {
      push('```typescript\nexport const x = ' + sec + ';\n```\n\n', 8);
    }
    if (sec % 12 === 1) {
      push('| K | V |\n|---|---|\n| a | 1 |\n| b | 2 |\n\n', 16);
    }
  }
  if (buf.length > 0) chunks.push({ text: buf, tokens: bufToks });
  return chunks;
}

const chunks100k = generateChunks(100_000, 64);
const chunks1M = generateChunks(1_000_000, 64);

// Scenario 5 hostile fixture chunks
const hostileChunks = [
  '<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n[x](javascript:alert(1))\n',
  '<thinking>internal reasoning</thinking>\n<evil-tag onclick="alert(1)">no</evil-tag>\n',
  '> '.repeat(10_000) + 'deep quote\n\n',
  '- '.repeat(10_000) + 'deep list\n\n',
  ...Array.from({ length: 1280 }, () => 'a'.repeat(4096)), // 5 MB single line
  '\n\n```ts\nconst unclosed = true;\n',
];

function percentile(sorted, q) {
  if (sorted.length === 0) return 0;
  return +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(3);
}

function benchParser(label, runner, chunks, timeoutMs = 15_000) {
  const startWall = performance.now();
  const perTokenUs = [];
  let tokensProcessed = 0;
  let timedOut = false;
  let earlySum = 0;
  let earlyCount = 0;
  let lateSum = 0;
  let lateCount = 0;
  const n = chunks.length;
  const earlyStart = Math.floor(n * 0.05);
  const earlyEnd = Math.floor(n * 0.15);
  const lateStart = Math.floor(n * 0.85);

  const inst = runner.init();
  for (let i = 0; i < n; i += 1) {
    if ((i & 63) === 0 && performance.now() - startWall > timeoutMs) {
      timedOut = true;
      break;
    }
    const ch = chunks[i];
    const t0 = performance.now();
    runner.push(inst, ch.text);
    const us = (performance.now() - t0) * 1000;
    const usPerTok = us / ch.tokens;
    perTokenUs.push(usPerTok);
    tokensProcessed += ch.tokens;
    if (i >= earlyStart && i < earlyEnd) { earlySum += usPerTok; earlyCount += 1; }
    if (i >= lateStart) { lateSum += usPerTok; lateCount += 1; }
  }
  runner.end(inst);
  const wallMs = +(performance.now() - startWall).toFixed(2);
  perTokenUs.sort((a, b) => a - b);
  const earlyMean = earlyCount > 0 ? earlySum / earlyCount : 0;
  const lateMean = lateCount > 0 ? lateSum / lateCount : earlyMean;
  const ratio = +(lateMean / Math.max(earlyMean, 0.01)).toFixed(2);
  return {
    parser: label,
    tokensProcessed,
    timedOut,
    wallMs,
    p50UsPerTok: percentile(perTokenUs, 0.5),
    p95UsPerTok: percentile(perTokenUs, 0.95),
    p99UsPerTok: percentile(perTokenUs, 0.99),
    maxUsPerTok: percentile(perTokenUs, 1),
    lateToEarlyRatio: ratio,
    isODelta: !timedOut && ratio <= 2.0,
  };
}

function benchHostile(label, runner, timeoutMs = 10_000) {
  const t0 = performance.now();
  let timedOut = false;
  let crashed = false;
  let errMsg = '';
  try {
    const inst = runner.init();
    for (let i = 0; i < hostileChunks.length; i += 1) {
      if ((i & 15) === 0 && performance.now() - t0 > timeoutMs) {
        timedOut = true;
        break;
      }
      runner.push(inst, hostileChunks[i]);
    }
    if (!timedOut) runner.end(inst);
  } catch (e) {
    crashed = true;
    errMsg = String(e.message ?? e);
  }
  return { parser: label, wallMs: +(performance.now() - t0).toFixed(2), timedOut, crashed, errMsg };
}

const parsers = [];

// (a) Streamdown's block splitter (`parseMarkdownIntoBlocks` operates on accumulated string!)
if (streamdownMod && typeof streamdownMod.parseMarkdownIntoBlocks === 'function') {
  parsers.push({
    name: `streamdown@${streamdownPkg.version} (parseMarkdownIntoBlocks)`,
    init: () => ({ acc: '' }),
    push: (st, delta) => {
      st.acc += delta;
      streamdownMod.parseMarkdownIntoBlocks(st.acc);
    },
    end: () => {},
  });
}

// (b) deltadown (`createIncrementalLexer` with pinned marked@18.4.4 -> true incremental write(delta))
if (deltadownMod && typeof deltadownMod.createIncrementalLexer === 'function') {
  const sampleLexer = deltadownMod.createIncrementalLexer();
  console.error('[compare] deltadown incremental enabled:', sampleLexer?.incremental, 'methods:', Object.keys(sampleLexer ?? {}));
  parsers.push({
    name: `deltadown@${deltadownPkg.version} (marked@18.4.4, incremental=${sampleLexer?.incremental})`,
    init: () => ({ lexer: deltadownMod.createIncrementalLexer() }),
    push: (st, delta) => {
      st.lexer.write(delta);
    },
    end: (st) => {
      st.lexer.end();
    },
  });
}

// (c1) agul-markdown Alien zero-import WASM (frame-batched)
parsers.push({
  name: '@aikitstudio/agul-markdown (Alien WASM, frame-batched)',
  init: () => new IncrementalMarkdownParser({ backend: 'wasm' }),
  push: (p, delta) => {
    const ops = p.push(delta);
    for (const op of ops) {
      if (op.type === 'append' && op.block.kind === 'paragraph') parseInline(op.block.text);
    }
  },
  end: (p) => p.end(),
});

// (c2) agul-markdown JS fallback (Hermes-compat)
parsers.push({
  name: '@aikitstudio/agul-markdown (JS Hermes fallback, frame-batched)',
  init: () => new IncrementalMarkdownParser({ backend: 'js' }),
  push: (p, delta) => {
    const ops = p.push(delta);
    for (const op of ops) {
      if (op.type === 'append' && op.block.kind === 'paragraph') parseInline(op.block.text);
    }
  },
  end: (p) => p.end(),
});

console.error('[compare] running 100k-token comparison...');
const res100k = parsers.map((p) => benchParser(p.name, p, chunks100k, 15_000));
console.error('[compare] running 1M-token comparison...');
const res1M = parsers.map((p) => benchParser(p.name, p, chunks1M, 15_000));
console.error('[compare] running Scenario 5 hostile input comparison...');
const resHostile = parsers.map((p) => benchHostile(p.name, p, 10_000));

const sha = execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const date = new Date().toISOString().slice(0, 10);
const payload = {
  metadata: {
    date,
    isoTimestamp: new Date().toISOString(),
    commitSha: sha,
    nodeVersion: process.version,
    machine: {
      cpuModel: cpus()[0]?.model ?? 'unknown',
      cpuCores: cpus().length,
      totalMemGb: +(totalmem() / (1024 ** 3)).toFixed(1),
      platform: `${platform()} ${release()} ${process.arch}`,
    },
  },
  sizes,
  res100k,
  res1M,
  resHostile,
};

const md = [
  '# Incremental Markdown Parser 3-Way Benchmark',
  '',
  `- **Date**: ${payload.metadata.isoTimestamp}`,
  `- **Commit**: \`${sha}\``,
  `- **Machine**: ${payload.metadata.machine.cpuModel} (${payload.metadata.machine.cpuCores} cores, ${payload.metadata.machine.totalMemGb} GB, ${payload.metadata.machine.platform})`,
  `- **Node**: ${process.version}`,
  '',
  '## Bundle Size (min + gzip, React/Shiki/Mermaid/KaTeX external)',
  '',
  '| Parser | Minified (KB) | Gzip (KB) |',
  '| --- | ---: | ---: |',
  ...sizes.map((s) => `| ${s.name} | ${s.minKb} | ${s.gzipKb} |`),
  '',
  '## Scenario 1a: 100,000 Tokens (64-token frame batches)',
  '',
  '| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |',
  ...res100k.map((r) => `| ${r.parser} | ${r.tokensProcessed.toLocaleString()} | ${r.wallMs} | ${r.p50UsPerTok} | ${r.p95UsPerTok} | ${r.p99UsPerTok} | ${r.maxUsPerTok} | ${r.lateToEarlyRatio}x | ${r.isODelta ? 'O(delta)' : 'O(total)/O(n^2)'} | ${r.timedOut ? 'TIMEOUT' : 'OK'} |`),
  '',
  '## Scenario 1b: 1,000,000 Tokens (64-token frame batches)',
  '',
  '| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |',
  ...res1M.map((r) => `| ${r.parser} | ${r.tokensProcessed.toLocaleString()} | ${r.wallMs} | ${r.p50UsPerTok} | ${r.p95UsPerTok} | ${r.p99UsPerTok} | ${r.maxUsPerTok} | ${r.lateToEarlyRatio}x | ${r.isODelta ? 'O(delta)' : 'O(total)/O(n^2)'} | ${r.timedOut ? 'TIMEOUT' : 'OK'} |`),
  '',
  '## Scenario 5: Hostile Input (10k nesting + 5 MB single line + unclosed fences + XSS)',
  '',
  '| Parser | Wall (ms) | Status | Notes |',
  '| --- | ---: | --- | --- |',
  ...resHostile.map((r) => `| ${r.parser} | ${r.wallMs} | ${r.timedOut ? 'TIMEOUT' : r.crashed ? 'CRASH' : 'OK'} | ${r.errMsg || 'completed'} |`),
  '',
].join('\n');

const outDir = resolve(repoRoot, 'bench/results');
mkdirSync(outDir, { recursive: true });
const jsonPath = resolve(outDir, `${date}-${sha}-parser-compare.json`);
const mdPath = resolve(outDir, `${date}-${sha}-parser-compare.md`);
writeFileSync(jsonPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
writeFileSync(mdPath, md, 'utf8');
console.log(md);
console.error(`Wrote ${jsonPath} and ${mdPath}`);
rmSync(tempDir, { recursive: true, force: true });
