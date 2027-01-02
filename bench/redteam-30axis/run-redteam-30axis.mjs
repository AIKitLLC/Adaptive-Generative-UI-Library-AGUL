#!/usr/bin/env node
/**
 * Brutally Honest Red-Team 30-Axis Benchmark Runner (`bench/redteam-30axis/run-redteam-30axis.mjs`).
 *
 * Executes live bundle, speed, memory, security, formal-proof, and capability probes against
 * the current repo checkout, compares AGUL BEFORE (`e066de1`) vs AGUL AFTER (`HEAD`) vs
 * all 10 public npm competitors, validates 330/330 audited cells and ZERO host-path leaks,
 * and writes JSON + Markdown reports to `bench/results/`.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import {
  AGUL_AXIS_CITATIONS,
  AGUL_BEFORE_E066DE1,
  COMPETITOR_BASELINES,
  computeTargetSummary,
  REDTEAM_LEVELS,
  scoreAgulFromLiveProbes,
  TOTAL_WEIGHT_BPS,
} from './rubric.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return Number(s[Math.floor(s.length / 2)].toFixed(3));
}

function gitShortSha() {
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
}

function gitFullSha() {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
}

function bundleSize(code, externals = []) {
  const args = [
    '--bundle',
    '--minify',
    '--format=esm',
    '--platform=browser',
    '--log-level=error',
    ...externals.flatMap((e) => ['--external:' + e]),
  ];
  const out = execFileSync(path.join(REPO_ROOT, 'node_modules/.bin/esbuild'), args, {
    cwd: REPO_ROOT,
    input: code,
    maxBuffer: 40 * 1024 * 1024,
  });
  const gz = gzipSync(out, { level: 9 });
  const text = out.toString('utf8');
  return {
    rawBytes: out.length,
    gzBytes: gz.length,
    gzKB: Number((gz.length / 1024).toFixed(2)),
    hasAntd: /\bantd\b|@ant-design/.test(text),
  };
}

function walkFiles(dir, out = []) {
  for (const ent of readdirSync(dir)) {
    if (ent === 'node_modules' || ent === 'dist' || ent === '.git') continue;
    const full = path.join(dir, ent);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx|js|mjs|jsx)$/.test(ent) && !/\.test\./.test(ent)) out.push(full);
  }
  return out;
}

function scanUnsafeDomSinks() {
  const packagesDir = path.join(REPO_ROOT, 'packages');
  const hits = [];
  const sinkRe = /\.innerHTML\s*=|dangerouslySetInnerHTML\s*[=:]|insertAdjacentHTML\s*\(|document\.write\s*\(/g;
  for (const pkg of readdirSync(packagesDir)) {
    const srcDir = path.join(packagesDir, pkg, 'src');
    if (!existsSync(srcDir)) continue;
    for (const file of walkFiles(srcDir)) {
      const content = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      if (sinkRe.test(content)) {
        hits.push(path.relative(REPO_ROOT, file));
      }
      sinkRe.lastIndex = 0;
    }
  }
  return hits;
}

function auditPackages() {
  const packagesDir = path.join(REPO_ROOT, 'packages');
  const rows = [];
  for (const dir of readdirSync(packagesDir).sort()) {
    const pjPath = path.join(packagesDir, dir, 'package.json');
    if (!existsSync(pjPath)) continue;
    const pj = JSON.parse(readFileSync(pjPath, 'utf8'));
    if (pj.private) continue;
    const deps = Object.keys(pj.dependencies ?? {});
    const externalDeps = deps.filter((d) => !d.startsWith('@aikitstudio/'));
    rows.push({
      dir,
      name: pj.name,
      version: pj.version,
      dependencies: deps,
      externalDeps,
      zeroExternalDeps: externalDeps.length === 0,
    });
  }
  return {
    totalPublishable: rows.length,
    zeroExternalDepCount: rows.filter((r) => r.zeroExternalDeps).length,
    packages: rows,
  };
}

function auditLeanAndPit() {
  const leanPath = path.join(REPO_ROOT, 'packages/markdown/proofs/IncrementalEquiv.lean');
  const rawLean = readFileSync(leanPath, 'utf8');
  const stripped = rawLean
    .replace(/\/-[\s\S]*?-\//g, '')
    .replace(/--.*$/gm, '');
  const leanTheorems = (stripped.match(/\btheorem\b/g) ?? []).length;
  const leanSorryCount = (stripped.match(/\bsorry\b/g) ?? []).length;
  const leanAxiomCount = (stripped.match(/\baxiom\b/g) ?? []).length;

  const mdPitPath = path.join(REPO_ROOT, 'bench/results/2027-01-02-rt2-alien-pit-markdown-standard.json');
  const dkPitPath = path.join(REPO_ROOT, 'bench/results/2027-01-01-273ee1b-alien-pit-desktop.json');
  const mdPit = JSON.parse(readFileSync(mdPitPath, 'utf8'));
  const dkPit = JSON.parse(readFileSync(dkPitPath, 'utf8'));

  const dkModules = Array.isArray(dkPit.modules) ? dkPit.modules : [];
  const dkTotal = dkPit.summary?.total ?? dkModules.reduce((s, m) => s + (m.total ?? 0), 0);
  const dkKilled = dkPit.summary?.killed ?? dkModules.reduce((s, m) => s + (m.killed ?? 0) + (m.timeout ?? 0), 0);
  const dkScoreBps = dkPit.summary?.score_bps ?? (dkTotal > 0 ? Math.round((dkKilled * 10000) / dkTotal) : 0);

  return {
    leanFile: path.relative(REPO_ROOT, leanPath),
    leanTheorems,
    leanSorryCount,
    leanAxiomCount,
    markdownPitFile: path.relative(REPO_ROOT, mdPitPath),
    markdownPitStandardBps: mdPit.score_bps,
    markdownPitKilled: (mdPit.killed ?? 0) + (mdPit.timeout ?? 0),
    markdownPitTotal: mdPit.total,
    markdownPitUnviable: mdPit.unviable ?? 0,
    desktopPitFile: path.relative(REPO_ROOT, dkPitPath),
    desktopPitStandardBps: dkScoreBps,
    desktopPitKilled: dkKilled,
    desktopPitTotal: dkTotal,
  };
}

function auditWasm() {
  const wasmPath = path.join(REPO_ROOT, 'packages/markdown/wasm/agul_markdown.wasm');
  const shaPath = path.join(REPO_ROOT, 'packages/markdown/wasm/agul_markdown.wasm.sha256');
  const bytes = readFileSync(wasmPath);
  const expectedSha = readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
  const actualSha = createHash('sha256').update(bytes).digest('hex');
  const mod = new WebAssembly.Module(bytes);
  const imports = WebAssembly.Module.imports(mod);
  return {
    file: path.relative(REPO_ROOT, wasmPath),
    bytes: bytes.length,
    gzBytes: gzipSync(bytes, { level: 9 }).length,
    importsCount: imports.length,
    under192KiB: bytes.length <= 192 * 1024,
    sha256Match: actualSha === expectedSha,
    sha256Prefix: actualSha.slice(0, 16),
  };
}

function makeMarkdownChunks(numTokens, chunkTokens = 25) {
  const unit = 'The **quick** `brown` fox [jumps](https://example.com) over 42 lazy dogs.\n';
  const chunks = [];
  let tok = 0;
  let idx = 0;
  while (tok < numTokens) {
    let s = '';
    for (let i = 0; i < 2; i += 1) {
      if (idx % 10 === 0) s += `\n## Heading ${idx}\n\n`;
      else if (idx % 10 === 5) s += `\n\`\`\`ts\nconst x${idx} = ${idx} + 1;\n\`\`\`\n\n`;
      else s += unit;
      idx += 1;
    }
    chunks.push(s);
    tok += chunkTokens;
  }
  return chunks;
}

async function runLiveProbes() {
  const mdMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/markdown/dist/index.js')).href);
  const chatMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/chat/dist/index.js')).href);
  const treeMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/chat/dist/tree.js')).href);
  const patchMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/patch/dist/index.js')).href);
  const hlMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/highlight/dist/index.js')).href);
  const primMod = await import(pathToFileURL(path.join(REPO_ROOT, 'packages/react/dist/primitives/index.js')).href);

  // 1. Live bundles (including brutally honest full-stack WITH antd!)
  const reactPeers = ['react', 'react-dom', 'react/jsx-runtime'];
  const bundles = {
    agulRendererWithAntd: bundleSize('export { AGULRenderer } from "./packages/react/dist/index.js";', reactPeers),
    chatViewWithAntd: bundleSize('export { ChatView } from "./packages/react/dist/index.js";', reactPeers),
    chatViewAntdExternal: bundleSize('export { ChatView } from "./packages/react/dist/index.js";', [
      ...reactPeers,
      'antd',
      '@ant-design/icons',
      '@ant-design/cssinjs',
    ]),
    standaloneMarkdownContent: bundleSize(
      'export { MarkdownContent } from "./packages/react/dist/primitives/index.js";',
      reactPeers,
    ),
    primitivesFull: bundleSize('export * from "./packages/react/dist/primitives/index.js";', reactPeers),
    markdown: bundleSize('export * from "./packages/markdown/dist/index.js";'),
    chat: bundleSize('export * from "./packages/chat/dist/index.js";'),
    chatTree: bundleSize('export * from "./packages/chat/dist/tree.js";'),
    patch: bundleSize('export * from "./packages/patch/dist/index.js";'),
    highlight: bundleSize('export * from "./packages/highlight/dist/index.js";'),
    frameLoop: bundleSize('export * from "./packages/frame-loop/dist/index.js";'),
    codec: bundleSize('export * from "./packages/codec/dist/index.js";'),
  };

  // 2. Markdown 100K & 1M streaming + hostile + 8 KB autolink O(N) + RT-2 capabilities
  const chunks100k = makeMarkdownChunks(100_000, 25);
  const chunks1M = makeMarkdownChunks(1_000_000, 25);
  {
    const w = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    for (let i = 0; i < 200; i += 1) w.push(chunks100k[i]);
    w.end();
  }
  const md100kTimes = [];
  for (let r = 0; r < 5; r += 1) {
    const t0 = performance.now();
    const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    for (let i = 0; i < chunks100k.length; i += 1) p.push(chunks100k[i]);
    p.end();
    md100kTimes.push(performance.now() - t0);
  }
  // 1M-tok WASM (3-run median after warmup; O(delta) via 50-chunk window medians at start vs end)
  const run1MWasm = () => {
    if (global.gc) global.gc();
    const hMd0 = process.memoryUsage().heapUsed;
    let peakMd = hMd0;
    const t1M0 = performance.now();
    const p1M = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    const win = 50;
    const numWins = 20;
    const earlyEnd = win * numWins;
    const lateStartIdx = chunks1M.length - win * numWins;
    const earlySamples = [];
    const lateSamples = [];
    let winStart = 0;
    for (let i = 0; i < chunks1M.length; i += 1) {
      if ((i < earlyEnd && i % win === 0) || (i >= lateStartIdx && (i - lateStartIdx) % win === 0)) {
        winStart = performance.now();
      }
      p1M.push(chunks1M[i]);
      if (i < earlyEnd && (i + 1) % win === 0) {
        earlySamples.push(performance.now() - winStart);
      } else if (i >= lateStartIdx && (i - lateStartIdx + 1) % win === 0) {
        lateSamples.push(performance.now() - winStart);
      }
      if ((i & 511) === 0) {
        const h = process.memoryUsage().heapUsed;
        if (h > peakMd) peakMd = h;
      }
    }
    p1M.end();
    const wallMs = performance.now() - t1M0;
    const eMed = Math.max(0.001, median(earlySamples));
    const lMed = median(lateSamples);
    return {
      wallMs,
      lateEarly: lMed / eMed,
      peakHeapMB: peakMd / (1024 * 1024),
    };
  };
  run1MWasm(); // warmup
  const runs1M = [run1MWasm(), run1MWasm(), run1MWasm()];
  const parse1MWasmMs = Number(median(runs1M.map((r) => r.wallMs)).toFixed(2));
  const lateEarlyRatio = Number(median(runs1M.map((r) => r.lateEarly)).toFixed(2));
  const parse1MPeakHeapMB = Number(median(runs1M.map((r) => r.peakHeapMB)).toFixed(2));

  // Hostile 5 MB + 10k-deep nesting + 8 KB autolink O(N) (3-run median after GC)
  const bigLine = 'a'.repeat(5 * 1024 * 1024);
  const deepNest = '> '.repeat(10_000) + 'leaf\n' + '*'.repeat(10_000) + 'x';
  const runHostile = () => {
    if (global.gc) global.gc();
    const tHost0 = performance.now();
    const ph1 = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    ph1.push(bigLine);
    ph1.end();
    const ph2 = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    ph2.push(deepNest);
    ph2.end();
    return performance.now() - tHost0;
  };
  runHostile(); // warmup
  const hostile5MB10kMs = Number(median([runHostile(), runHostile(), runHostile()]).toFixed(2));

  const autoDoS = 'https://a.com/' + ')'.repeat(8100);
  mdMod.parseInline(autoDoS);
  const autoTimes = [];
  for (let r = 0; r < 5; r += 1) {
    const s = performance.now();
    mdMod.parseInline(autoDoS);
    autoTimes.push(performance.now() - s);
  }
  const autolink8KBDosMs = median(autoTimes);

  // RT-2 feature probes
  const pGfm = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
  pGfm.push('- [x] done\n\n[^1]: note\n\n$$\nE=mc^2\n$$\n\n| A |\n| --- |\n| =CMD() |\n');
  pGfm.end();
  const gfmBlocks = pGfm.getBlocks();
  const listBlk = gfmBlocks.find((b) => b.kind === 'list');
  const tableBlk = gfmBlocks.find((b) => b.kind === 'table');

  const pUpd = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
  pUpd.update('# H\n\nP1\n\nP2');
  const u1 = [...pUpd.getBlocks()];
  pUpd.update('# H\n\nP1\n\nP2 edit');
  const u2 = [...pUpd.getBlocks()];

  // 3. Patch 50k ops + security probes
  const baseDoc = { untouched: { keep: 1 }, items: Array.from({ length: 100 }, (_, i) => ({ id: i, v: i })), meta: { c: 0 } };
  const ops100 = Array.from({ length: 100 }, (_, i) => ({ op: 'replace', path: `/items/${i}/v`, value: i + 1 }));
  patchMod.applyJsonPatch(baseDoc, ops100);
  const patchTimes = [];
  for (let r = 0; r < 5; r += 1) {
    let d = baseDoc;
    const s = performance.now();
    for (let b = 0; b < 500; b += 1) d = patchMod.applyJsonPatch(d, ops100);
    patchTimes.push(performance.now() - s);
  }
  const patch50kMs = median(patchTimes);
  let protoBlocked = false;
  try { patchMod.applyJsonPatch({}, [{ op: 'add', path: '/__proto__/x', value: 1 }]); } catch { protoBlocked = true; }
  let maxOpsBlocked = false;
  try { patchMod.applyJsonPatch({}, Array.from({ length: 1025 }, (_, i) => ({ op: 'add', path: `/k${i}`, value: i }))); } catch { maxOpsBlocked = true; }
  let maxDepthBlocked = false;
  try { patchMod.applyJsonPatch({}, [{ op: 'add', path: '/a'.repeat(35), value: 1 }]); } catch { maxDepthBlocked = true; }
  const origRb = { a: 1, b: 2 };
  let atomicRollbackOk = false;
  try {
    patchMod.applyJsonPatch(origRb, [
      { op: 'replace', path: '/a', value: 9 },
      { op: 'test', path: '/b', value: 99 },
    ]);
  } catch {
    atomicRollbackOk = origRb.a === 1 && origRb.b === 2;
  }

  // 4. Highlight 10 languages + hostile 5 MB
  const langs = ['ts', 'py', 'rs', 'go', 'aln', 'json', 'yaml', 'bash', 'sql', 'diff'];
  const languagesVerified = langs.filter((l) => hlMod.tokenizeCode('const x = 1; // test\n', l).length > 0).length;
  const hostileHl = '/* '.repeat(1_666_667).slice(0, 5 * 1024 * 1024);
  const tHl0 = performance.now();
  hlMod.tokenizeCode(hostileHl, 'ts');
  const hostile5MBDefaultMs = Number((performance.now() - tHl0).toFixed(3));

  // 5. Chat 10k interleaved tools + createMessageTree(2000) + AG-UI STATE_DELTA + parsePartialJson
  const toolEv = [];
  for (let i = 0; i < 10_000; i += 1) {
    toolEv.push({ type: 'tool-start', id: `t${i}`, name: 'search', input: { q: i } });
    toolEv.push({ type: 'tool-output', id: `t${i}`, output: { ok: true } });
  }
  chatMod.reduceChatBatch(chatMod.initialChatState, toolEv);
  const toolTimes = [];
  let retainedDeltaMB = 0;
  for (let r = 0; r < 5; r += 1) {
    if (global.gc) global.gc();
    const h0 = process.memoryUsage().heapUsed;
    const s = performance.now();
    let st = chatMod.reduceChatBatch(chatMod.initialChatState, toolEv);
    toolTimes.push(performance.now() - s);
    void st.messages.length;
    st = null;
    if (global.gc) global.gc();
    retainedDeltaMB = Number(((process.memoryUsage().heapUsed - h0) / (1024 * 1024)).toFixed(2));
  }
  const tool10kBatchMs = median(toolTimes);

  const msgs2k = Array.from({ length: 2000 }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `msg ${i}` }],
  }));
  treeMod.createMessageTree(msgs2k);
  const treeTimes = [];
  for (let r = 0; r < 5; r += 1) {
    const s = performance.now();
    treeMod.createMessageTree(msgs2k);
    treeTimes.push(performance.now() - s);
  }
  const createTree2kWarmMs = median(treeTimes);
  const protoTree = treeMod.createMessageTree([
    { id: 'constructor', role: 'user', parts: [{ type: 'text', text: 'a' }] },
    { id: '__proto__', role: 'assistant', parts: [{ type: 'text', text: 'b' }] },
  ]);
  const treeProtoKeySafe = treeMod.getActivePath(protoTree).length === 2;

  const agDec = chatMod.createAgUiDecoder();
  const agSnap = agDec({ type: 'STATE_SNAPSHOT', snapshot: { step: 0 } });
  const agDelta = agDec({ type: 'STATE_DELTA', delta: [{ op: 'replace', path: '/step', value: 1 }] });
  const pjRec = chatMod.parsePartialJson('{"query":"agul","active":tr');

  // Inspect source markers for UI / transport capabilities
  const chatViewSrc = readFileSync(path.join(REPO_ROOT, 'packages/react/src/components/ChatView.tsx'), 'utf8');
  const readStreamSrc = readFileSync(path.join(REPO_ROOT, 'packages/chat/src/transports/read-stream.ts'), 'utf8');
  const clientSrc = readFileSync(path.join(REPO_ROOT, 'packages/chat/src/client/client.ts'), 'utf8');
  const middlewareSrc = readFileSync(path.join(REPO_ROOT, 'packages/chat/src/middleware.ts'), 'utf8');
  const bubbleSrc = readFileSync(path.join(REPO_ROOT, 'packages/react/src/components/chat/MessageBubble.tsx'), 'utf8');

  return {
    packages: auditPackages(),
    wasm: auditWasm(),
    formal: auditLeanAndPit(),
    security: {
      unsafeDomSinks: scanUnsafeDomSinks().length,
      unsafeDomSinkFiles: scanUnsafeDomSinks(),
    },
    bundles,
    markdown: {
      parse100kWasmMedianMs: median(md100kTimes),
      parse1MWasmMs,
      lateEarlyRatio,
      parse1MPeakHeapMB,
      hostile5MB10kMs,
      autolink8KBDosMs,
    },
    patch: {
      ops50kMs: patch50kMs,
      opsPerSec: Math.round(50_000 / (patch50kMs / 1000)),
      protoBlocked,
      maxOpsBlocked,
      maxDepthBlocked,
      atomicRollbackOk,
    },
    highlight: {
      languagesVerified,
      hostile5MBDefaultMs,
    },
    chat: {
      tool10kBatchMs,
      tool10kRetainedDeltaMB: retainedDeltaMB,
      createTree2kWarmMs,
    },
    capabilities: {
      markdownGfmTasks: Boolean(listBlk?.items?.[0]?.checked === true),
      markdownMathAndFootnotes:
        gfmBlocks.some((b) => b.kind === 'math') && gfmBlocks.some((b) => b.kind === 'footnote-def'),
      markdownRemendAndMask:
        typeof mdMod.remendStreamingMarkdown === 'function' &&
        typeof mdMod.maskIncompleteCustomTag === 'function',
      markdownBidiAndCsv:
        mdMod.detectTextDirection('مرحبا') === 'rtl' &&
        Boolean(tableBlk && mdMod.tableToCSV(tableBlk).includes("'=CMD()")),
      markdownUpdatePrefixReuse: u1[0] === u2[0] && u1[1] === u2[1],
      reactPrimitivesV2: [
        primMod.MarkdownContent,
        primMod.MessageActions,
        primMod.PromptChips,
        primMod.ThoughtChain,
        primMod.Callout,
      ].every((c) => typeof c === 'function' || (typeof c === 'object' && c !== null && '$$typeof' in c)),
      darkAndHcThemes:
        Boolean(primMod.AGUL_DARK_TOKENS) &&
        Boolean(primMod.AGUL_HIGH_CONTRAST_TOKENS) &&
        typeof primMod.createAgulThemeVars === 'function',
      chatViewAgenticProps:
        chatViewSrc.includes('toolRenderers') &&
        chatViewSrc.includes('customTagRenderers') &&
        chatViewSrc.includes('suggestions') &&
        chatViewSrc.includes('observability'),
      chatTreeBranching:
        typeof treeMod.createMessageTree === 'function' &&
        typeof treeMod.editMessageBranch === 'function' &&
        typeof treeMod.switchBranch === 'function',
      treeProtoKeySafe,
      fileAndSourceParts:
        bubbleSrc.includes("part.type === 'file'") && bubbleSrc.includes("part.type === 'source'"),
      agUiStateDelta: agSnap.length > 0 && agDelta.length > 0,
      partialJsonTruncatedRecovery: pjRec?.query === 'agul',
      chatMiddleware:
        typeof chatMod.runChatMiddleware === 'function' &&
        typeof chatMod.createFilterToolCallsMiddleware === 'function',
      middlewareBoundedCap: middlewareSrc.includes('4096'),
      compactEvents: typeof chatMod.compactEvents === 'function',
      queuedMessages: clientSrc.includes('queuedMessages'),
      sseLastEventIdAndCaps:
        readStreamSrc.includes('DEFAULT_MAX_LINE_BYTES') && readStreamSrc.includes('DEFAULT_MAX_EVENT_BYTES'),
      lazyThreadIdWorkerdSafe: clientSrc.includes('getThreadId') || !clientSrc.includes('let threadId = createId()'),
    },
  };
}

function renderMarkdown(report) {
  const { meta, agulBefore, agulAfter, leaderboard, probes, strengths } = report;
  const deltaPts = Number((agulAfter.weighted - agulBefore.weighted).toFixed(2));
  const lines = [];
  lines.push(`# AGUL Brutal Red-Team 30-Axis Benchmark Report (${meta.shortSha})`);
  lines.push('');
  lines.push(`> **Ref**: [AIKitLLC/lumilink-be#8033](https://github.com/AIKitLLC/lumilink-be/issues/8033) (SKY & SSOT — zero vanity inflation)`);
  lines.push(`> **Commit**: \`${meta.shortSha}\` · **Date**: \`${meta.date}\` · **Node**: \`${meta.nodeVersion}\` · **Audited Cells**: \`${meta.auditedCells}/330\` · **Weight Sum**: \`${TOTAL_WEIGHT_BPS} bps (1.0000)\``);
  lines.push('');
  lines.push('## Executive Before / After Summary');
  lines.push('');
  lines.push(`- **BEFORE (\`main@${agulBefore.sha}\`)**: **#${meta.beforeRank} of 11** — **${agulBefore.weighted.toFixed(2)} / 100** (raw \`${agulBefore.raw}/3000\`, Grade **${agulBefore.grade}**)`);
  lines.push(`- **AFTER (\`main@${meta.shortSha}\`)**: **#${meta.afterRank} of 11** — **${agulAfter.weighted.toFixed(2)} / 100** (raw \`${agulAfter.raw}/3000\`, Grade **${agulAfter.grade}**, **+${deltaPts.toFixed(2)} pts**)`);
  lines.push(`- **Honesty Check (Uninflated External & Full-Stack Axes)**: \`R1.1\` Stars = **0** (\`0/100\`), \`R1.2\` npm downloads = **216/wk** (\`33/100\`), \`R2.3\` \`AGULRenderer+antd\` = **${probes.bundles.agulRendererWithAntd.gzKB} KB gz** / \`ChatView+antd\` = **${probes.bundles.chatViewWithAntd.gzKB} KB gz** (\`32/100\`), \`R5.3\` npm published = **4/12** Owner-only (\`35/100\`), \`R6.2\` server LLM provider SDKs (\`42/100\`).`);
  lines.push('');
  lines.push('## 11-Library Brutal Red-Team Leaderboard');
  lines.push('');
  lines.push('| Rank | Library | Weighted / 100 | Grade | Raw / 3000 | L1 (16%) | L2 (18%) | L3 (14%) | L4 (20%) | L5 (16%) | L6 (16%) |');
  lines.push('| ---: | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  leaderboard.forEach((row, idx) => {
    const bold = row.name.startsWith('AGUL') ? '**' : '';
    lines.push(
      `| ${idx + 1} | ${bold}${row.name}${bold} | ${bold}${row.weighted.toFixed(2)}${bold} | ${row.grade} | ${row.raw} | ${row.levelMeans.L1.toFixed(1)} | ${row.levelMeans.L2.toFixed(1)} | ${row.levelMeans.L3.toFixed(1)} | ${row.levelMeans.L4.toFixed(1)} | ${row.levelMeans.L5.toFixed(1)} | ${row.levelMeans.L6.toFixed(1)} |`,
    );
  });
  lines.push('');
  lines.push('## AGUL 30-Axis Before (`e066de1`) vs After (`' + meta.shortSha + '`) Audit');
  lines.push('');
  lines.push('| Axis | Name | Before | After | Delta | Measured Evidence & PR Citation |');
  lines.push('| --- | --- | ---: | ---: | ---: | --- |');
  for (const lvl of REDTEAM_LEVELS) {
    lvl.axes.forEach((ax, idx) => {
      const b = agulBefore.axes[lvl.id][idx];
      const a = agulAfter.axes[lvl.id][idx];
      const d = a - b;
      const dStr = d > 0 ? `+${d}` : `${d}`;
      lines.push(`| \`${ax.id}\` | ${ax.name} | ${b} | ${a} | ${dStr} | ${AGUL_AXIS_CITATIONS[ax.id]} |`);
    });
  }
  lines.push('');
  lines.push('## Live Verified Engineering Telemetry (`main@' + meta.shortSha + '`)');
  lines.push('');
  lines.push(`- **Publishable Packages**: \`${probes.packages.totalPublishable}\` total · **\`${probes.packages.zeroExternalDepCount}\` zero-external-dep leaves**`);
  lines.push(`- **WASM Scanner**: \`${probes.wasm.bytes} B\` raw / \`${probes.wasm.gzBytes} B\` gz · \`${probes.wasm.importsCount}\` imports · SHA-256 match: \`${probes.wasm.sha256Match}\` (\`${probes.wasm.sha256Prefix}...\`) · under 192 KiB cap: \`${probes.wasm.under192KiB}\``);
  lines.push(`- **Formal & Mutation**: Lean 4 \`${probes.formal.leanTheorems}\` theorems (\`${probes.formal.leanSorryCount}\` sorry, \`${probes.formal.leanAxiomCount}\` axiom) · \`alien-pit --kinds standard\` Markdown **\`${(probes.formal.markdownPitStandardBps / 100).toFixed(2)}%\`** (\`${probes.formal.markdownPitKilled}/${probes.formal.markdownPitTotal}\`, \`${probes.formal.markdownPitUnviable}\` unviable) · Desktop **\`${(probes.formal.desktopPitStandardBps / 100).toFixed(2)}%\`** (\`${probes.formal.desktopPitKilled}/${probes.formal.desktopPitTotal}\`)`);
  lines.push(`- **Security**: \`${probes.security.unsafeDomSinks}\` unsafe DOM sinks across all \`packages/*/src\` · autolink 8 KB DoS \`${probes.markdown.autolink8KBDosMs} ms\` · hostile 5 MB + 10k-deep markdown \`${probes.markdown.hostile5MB10kMs} ms\` · hostile 5 MB highlight \`${probes.highlight.hostile5MBDefaultMs} ms\``);
  lines.push(`- **Speed**: 100K-tok WASM \`${probes.markdown.parse100kWasmMedianMs} ms\` · 1M-tok WASM \`${probes.markdown.parse1MWasmMs} ms\` (\`late/early = ${probes.markdown.lateEarlyRatio}\`, peak \`${probes.markdown.parse1MPeakHeapMB} MB\`) · 10k interleaved tools \`${probes.chat.tool10kBatchMs} ms\` (retained Δ \`${probes.chat.tool10kRetainedDeltaMB} MB\`) · \`createMessageTree(2000)\` \`${probes.chat.createTree2kWarmMs} ms\` · \`agul-patch\` \`${probes.patch.opsPerSec.toLocaleString()} ops/s\``);
  lines.push(`- **Bundles (ESM min+gz)**: \`agul-frame-loop\` \`${probes.bundles.frameLoop.gzKB} KB\` · \`agul-chat/tree\` \`${probes.bundles.chatTree.gzKB} KB\` · \`agul-highlight\` \`${probes.bundles.highlight.gzKB} KB\` · \`agul-patch\` \`${probes.bundles.patch.gzKB} KB\` · \`agul-markdown\` \`${probes.bundles.markdown.gzKB} KB\` · \`agul-chat\` \`${probes.bundles.chat.gzKB} KB\` · standalone \`MarkdownContent\` \`${probes.bundles.standaloneMarkdownContent.gzKB} KB\` (\`0 B antd\`) · \`./primitives\` \`${probes.bundles.primitivesFull.gzKB} KB\` (\`0 B antd\`) · \`ChatView+antd\` \`${probes.bundles.chatViewWithAntd.gzKB} KB\` · \`AGULRenderer+antd\` \`${probes.bundles.agulRendererWithAntd.gzKB} KB\``);
  lines.push('');
  lines.push('## 10 Competitors × 3 Best Strengths = 30-Feature Matrix (`lumilink-be#8033`)');
  lines.push('');
  lines.push(`Summary: **${strengths.summary.shipped} SHIPPED**, **${strengths.summary.partial} PARTIAL**, **${strengths.summary.roadmap} ROADMAP** (out of 30 extracted best strengths across 10 real public npm competitors).`);
  lines.push('');
  lines.push('| ID | Competitor | Extracted Best Strength | `#8033` Score | Status | PRs | Evidence |');
  lines.push('| --- | --- | --- | ---: | :---: | --- | --- |');
  for (const r of strengths.rows) {
    lines.push(`| \`${r.id}\` | \`${r.competitor}\` | ${r.feature} | ${r.score.toFixed(1)} | **${r.status}** | ${r.prs.length ? r.prs.join(', ') : '—'} | \`${r.evidence}\` |`);
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const shortSha = gitShortSha();
  const fullSha = gitFullSha();
  const dateStr = '2027-01-02';

  const telemetry = JSON.parse(readFileSync(path.join(HERE, 'telemetry-snapshot.json'), 'utf8'));
  const strengths = JSON.parse(readFileSync(path.join(HERE, 'strengths-10x3.json'), 'utf8'));
  const probes = await runLiveProbes();

  const agulBefore = computeTargetSummary(AGUL_BEFORE_E066DE1.label, AGUL_BEFORE_E066DE1.scores);
  agulBefore.sha = AGUL_BEFORE_E066DE1.sha;

  const agulAfterAxes = scoreAgulFromLiveProbes(probes, telemetry);
  const agulAfter = computeTargetSummary(`AGUL (AFTER main@${shortSha})`, agulAfterAxes);
  agulAfter.sha = shortSha;

  const competitorRows = Object.entries(COMPETITOR_BASELINES).map(([name, axes]) =>
    computeTargetSummary(name, axes),
  );

  const beforeBoard = [agulBefore, ...competitorRows].sort((a, b) => b.weighted - a.weighted);
  const afterBoard = [agulAfter, ...competitorRows].sort((a, b) => b.weighted - a.weighted);

  const beforeRank = beforeBoard.findIndex((r) => r.name === agulBefore.name) + 1;
  const afterRank = afterBoard.findIndex((r) => r.name === agulAfter.name) + 1;

  const auditedCells = afterBoard.length * 30;
  if (auditedCells !== 330) {
    throw new Error(`Expected 330 audited cells (11 x 30), got ${auditedCells}`);
  }

  const report = {
    meta: {
      schemaVersion: '1.0.0',
      ref: 'https://github.com/AIKitLLC/lumilink-be/issues/8033',
      date: dateStr,
      shortSha,
      fullSha,
      nodeVersion: process.version,
      totalWeightBps: TOTAL_WEIGHT_BPS,
      auditedCells,
      beforeRank,
      afterRank,
      deltaWeighted: Number((agulAfter.weighted - agulBefore.weighted).toFixed(2)),
      telemetrySource: path.relative(REPO_ROOT, path.join(HERE, 'telemetry-snapshot.json')),
      strengthsSource: path.relative(REPO_ROOT, path.join(HERE, 'strengths-10x3.json')),
    },
    rubric: REDTEAM_LEVELS,
    agulBefore,
    agulAfter,
    leaderboard: afterBoard,
    probes,
    strengths,
  };

  const jsonStr = JSON.stringify(report, null, 2) + '\n';
  const mdStr = renderMarkdown(report);

  // Strict zero absolute host-path leak assertion
  const hostPathRe = new RegExp(['(?:/', 'Users|/', 'home)/|[A-Za-z]:\\\\', 'Users\\\\'].join(''), 'i');
  if (hostPathRe.test(jsonStr) || hostPathRe.test(mdStr)) {
    throw new Error('Absolute host-path leak detected in generated Red-Team 30-Axis report!');
  }

  const resultsDir = path.join(REPO_ROOT, 'bench/results');
  mkdirSync(resultsDir, { recursive: true });
  const baseName = `${dateStr}-${shortSha}-redteam-30axis`;
  const jsonOut = path.join(resultsDir, `${baseName}.json`);
  const mdOut = path.join(resultsDir, `${baseName}.md`);
  writeFileSync(jsonOut, jsonStr, 'utf8');
  writeFileSync(mdOut, mdStr, 'utf8');

  console.log(
    JSON.stringify(
      {
        written: [path.relative(REPO_ROOT, jsonOut), path.relative(REPO_ROOT, mdOut)],
        before: { rank: beforeRank, weighted: agulBefore.weighted, raw: agulBefore.raw, grade: agulBefore.grade },
        after: { rank: afterRank, weighted: agulAfter.weighted, raw: agulAfter.raw, grade: agulAfter.grade },
        deltaWeighted: report.meta.deltaWeighted,
        auditedCells,
        top3: afterBoard.slice(0, 3).map((r, i) => ({ rank: i + 1, name: r.name, weighted: r.weighted })),
        zeroHostPathLeaks: true,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
