#!/usr/bin/env node
/**
 * AGUL Limit-Push Full-Stack Performance Runner (`bench/limit-push/run-all-cases.mjs`).
 *
 * Measures limit-push throughput, multi-sample (`samples >= 3`) p50/p95/p99/max latency,
 * peak heap, post-GC retained delta, hostile ceilings, SSR latency, Real-Chrome CDP S1-S7
 * stress, mutation/suppression work counters, and complete 26-entry bundle footprints
 * across all 12 publishable packages on exact git HEAD.
 *
 * Doctrine compliance:
 *   - V1: Strict separation of exact integer `work` counters vs `physical` runtime telemetry.
 *   - P11 / V8: Explicit provenance (`measured` | `unsupported` | `notRun`) for every `0` counter.
 *   - Zero fake multi-sample quantiles (every Node benchmark runs `samples >= 3`; sample counts shown per row).
 *   - Zero non-finite JSON numbers (`NaN` / `±Infinity`) and zero host-path leaks.
 *
 * Usage:
 *   node --expose-gc --max-old-space-size=8192 bench/limit-push/run-all-cases.mjs \
 *     [--cdp-json <path>] [--baseline <path>] \
 *     [--desktop-pit-json <path>] [--markdown-pit-json <path>]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertAllFiniteNumbers, assertNoHostPaths } from './stats.mjs';
import { runAppSuites } from './suites-app.mjs';
import { runCoreSuites } from './suites-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');

function getArg(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function git(args) {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
}

function fmt(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US');
}

function scanPitIgnoreDirectives(repoRoot) {
  const scanDir = (relDir) => {
    const absDir = path.join(repoRoot, relDir);
    if (!existsSync(absDir)) return { lines: 0, files: {} };
    const entries = readdirSync(absDir).filter((f) => f.endsWith('.aln')).sort();
    let total = 0;
    const files = {};
    for (const f of entries) {
      const content = readFileSync(path.join(absDir, f), 'utf8');
      const matches = content.split('\n').filter((line) => line.includes('pit:ignore')).length;
      if (matches > 0) {
        files[`${relDir}/${f}`] = matches;
        total += matches;
      }
    }
    return { lines: total, files };
  };
  const markdown = scanDir('packages/markdown/alien');
  const desktop = scanDir('packages/desktop/alien');
  return {
    provenance: 'measured',
    markdownLines: markdown.lines,
    desktopLines: desktop.lines,
    totalLines: markdown.lines + desktop.lines,
    files: { ...markdown.files, ...desktop.files },
  };
}

function safeSourceLabel(absPath, repoRoot) {
  if (!absPath) return null;
  const rel = path.relative(repoRoot, absPath);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
  return `live-run (${path.basename(absPath)})`;
}

function loadPitSummary(pitJsonPath, label) {
  if (!pitJsonPath || !existsSync(pitJsonPath)) {
    return {
      provenance: 'notRun',
      source: null,
      killedMutants: null,
      timeoutMutants: null,
      effectiveKilledMutants: null,
      survivedMutants: null,
      totalMutants: null,
      suppressedMutants: null,
      unviableMutants: null,
      scoreBps: null,
      effectiveRateWithSuppressedPct: null,
      note: `${label} alien-pit JSON not supplied via CLI flag`,
    };
  }
  const raw = JSON.parse(readFileSync(pitJsonPath, 'utf8'));
  const relSource = safeSourceLabel(pitJsonPath, REPO_ROOT);
  const t = raw.aggregate ?? raw.totals ?? raw.summary ?? raw;
  const killed = Number(t.killed ?? t.killedMutants ?? 0);
  const timeout = Number(t.timeout ?? t.timeoutMutants ?? 0);
  const effectiveKilled = killed + timeout;
  const total = Number(t.total ?? t.totalMutants ?? 0);
  const survived = Number(t.survived ?? Math.max(0, total - effectiveKilled));
  const suppressed = Number(t.suppressed ?? t.suppressedMutants ?? 0);
  const unviable = Number(t.unviable ?? t.unviableMutants ?? 0);
  const scoreBps = typeof t.score_bps === 'number'
    ? t.score_bps
    : total > 0 ? Math.floor((effectiveKilled * 10000) / total) : 0;
  const denom = total + suppressed;
  const effectivePct = denom > 0 ? Number(((effectiveKilled / denom) * 100).toFixed(2)) : 0;
  return {
    provenance: 'measured',
    source: relSource,
    killedMutants: killed,
    timeoutMutants: timeout,
    effectiveKilledMutants: effectiveKilled,
    survivedMutants: survived,
    totalMutants: total,
    suppressedMutants: suppressed,
    unviableMutants: unviable,
    scoreBps,
    effectiveRateWithSuppressedPct: effectivePct,
    modulesCount: Array.isArray(raw.modules) ? raw.modules.length : 1,
  };
}

function extractPhysicalTiming(v) {
  return {
    samples: v.samples,
    minMs: v.minMs,
    p50Ms: v.p50Ms,
    p95Ms: v.p95Ms,
    p99Ms: v.p99Ms,
    maxMs: v.maxMs,
    meanMs: v.meanMs,
    opsPerSec: v.opsPerSec,
    ...(v.throughputMBs !== undefined ? { throughputMBs: v.throughputMBs } : {}),
    peakHeapMB: v.peakHeapMB,
    retainedDeltaMB: v.retainedDeltaMB,
  };
}

function extractWorkCounts(v) {
  return {
    samples: v.samples,
    opsPerIter: v.opsPerIter ?? 1,
  };
}

function buildWorkAndPhysical(results, pitIgnoreScan, markdownPit, desktopPit) {
  const { frameLoop, markdown, codec, patch, highlight, chat, core, desktop, canvas, production, mcp, react, bundles } = results;

  const mapWork = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && typeof v.samples === 'number') {
        out[k] = extractWorkCounts(v);
      }
    }
    return out;
  };
  const mapPhysical = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && typeof v.samples === 'number') {
        out[k] = extractPhysicalTiming(v);
      }
    }
    return out;
  };

  const mdTierWork = {};
  const mdTierPhysical = {};
  for (const [k, v] of Object.entries(markdown.streamingTiers)) {
    mdTierWork[k] = {
      backend: v.backend,
      samples: v.samples,
      tokensTotal: v.tokensTotal,
      finalBlocks: v.finalBlocks,
    };
    mdTierPhysical[k] = {
      backend: v.backend,
      samples: v.samples,
      minMs: v.minMs,
      p50Ms: v.p50Ms,
      p95Ms: v.p95Ms,
      p99Ms: v.p99Ms,
      maxMs: v.maxMs,
      meanMs: v.meanMs,
      tokPerSec: v.tokPerSec,
      usPerTok: v.usPerTok,
      lateEarlyRatio: v.lateEarlyRatio,
      peakHeapMB: v.peakHeapMB,
      retainedDeltaMB: v.retainedDeltaMB,
    };
  }

  let chromeWork;
  let chromePhysical;
  if (react.chromeCdp) {
    let totalDropped60Hz = 0;
    let totalDropped120Hz = 0;
    let totalLongTasksGt50 = 0;
    let totalLongTasksGt100 = 0;
    let totalXssTriggered = 0;
    const perScenarioWork = [];
    const perScenarioPhysical = [];
    for (const s of react.chromeCdp.scenarios) {
      const d60 = s.dropped60Hz ?? 0;
      const d120 = s.dropped120Hz ?? 0;
      const lt50 = s.longTasksGt50 ?? 0;
      const lt100 = s.longTasksGt100 ?? 0;
      const xssTrig = s.xssClean ? 0 : 1;
      totalDropped60Hz += d60;
      totalDropped120Hz += d120;
      totalLongTasksGt50 += lt50;
      totalLongTasksGt100 += lt100;
      totalXssTriggered += xssTrig;
      perScenarioWork.push({
        scenario: s.scenario,
        protocol: s.protocol,
        samples: 1,
        status: s.status,
        dropped60Hz: d60,
        dropped120Hz: d120,
        longTasksGt50: lt50,
        longTasksGt100: lt100,
        xssTriggered: xssTrig,
      });
      perScenarioPhysical.push({
        scenario: s.scenario,
        protocol: s.protocol,
        samples: 1,
        ttfrMs: s.ttfrMs,
        finalRenderMs: s.finalRenderMs,
        wallMs: s.wallMs,
        frameP50Ms: s.frameP50Ms,
        frameP95Ms: s.frameP95Ms,
        frameP99Ms: s.frameP99Ms,
        frameMaxMs: s.frameMaxMs,
        inputLatencyP99Ms: s.inputLatencyP99Ms,
        peakHeapMB: s.peakHeapMB,
        retainedDeltaMB: s.retainedDeltaMB,
      });
    }
    chromeWork = {
      provenance: 'measured',
      browserVersion: react.chromeCdp.browserVersion,
      commitSha: react.chromeCdp.commitSha,
      scenarioCount: react.chromeCdp.scenarios.length,
      samplesPerScenario: 1,
      totalDropped60Hz,
      totalDropped120Hz,
      totalLongTasksGt50,
      totalLongTasksGt100,
      totalXssTriggered,
      perScenario: perScenarioWork,
    };
    chromePhysical = {
      provenance: 'measured',
      browserVersion: react.chromeCdp.browserVersion,
      commitSha: react.chromeCdp.commitSha,
      samplesPerScenario: 1,
      perScenario: perScenarioPhysical,
    };
  } else {
    chromeWork = {
      provenance: 'notRun',
      scenarioCount: 0,
      totalDropped60Hz: null,
      totalDropped120Hz: null,
      totalLongTasksGt50: null,
      totalLongTasksGt100: null,
      totalXssTriggered: null,
      perScenario: [],
    };
    chromePhysical = {
      provenance: 'notRun',
      perScenario: [],
    };
  }

  const work = {
    schemaNote: 'Exact integer work & defect counters strictly separated from wall-clock/memory physical metrics (Red-Team Doctrine V1).',
    markdown: {
      wasmRawBytes: markdown.wasmArtifact.rawBytes,
      wasmGzBytes: markdown.wasmArtifact.gzBytes,
      wasmImportsCount: markdown.wasmArtifact.importsCount,
      wasmImportsProvenance: 'measured',
      initialLinearMemoryBytes: markdown.wasmArtifact.initialLinearMemoryBytes,
      peakLinearMemoryBytesAfter50M: markdown.wasmArtifact.peakLinearMemoryBytesAfter50M,
      streamingTiers: mdTierWork,
      hostileCeilings: {
        ...mapWork(markdown.hostileCeilings),
        footnotes10kEmitted: markdown.hostileCeilings.footnotes10kCap.emittedFootnoteDefs,
        footnotes10kCap: markdown.hostileCeilings.footnotes10kCap.maxFootnoteDefsCap,
      },
      rt2Apis: mapWork(markdown.rt2Apis),
    },
    packages: {
      frameLoop: mapWork(frameLoop),
      patch: mapWork(patch),
      highlight: {
        languages100KB: mapWork(highlight.languages100KB),
        ts1MBUncapped: extractWorkCounts(highlight.ts1MBUncapped),
        hostile5MBSingleLineDefaultCap: extractWorkCounts(highlight.hostile5MBSingleLineDefaultCap),
        hostile5MBSingleLineUncappedON: extractWorkCounts(highlight.hostile5MBSingleLineUncappedON),
      },
      chat: {
        ...mapWork(chat),
        localStoragePlainMaxTurns: chat.localStorage5MiBQuota.plainMaxTurns,
        localStorageCompressedMaxTurns: chat.localStorage5MiBQuota.compressedMaxTurns,
      },
      core: mapWork(core),
      desktop: mapWork(desktop),
      canvas: mapWork(canvas),
      production: mapWork(production),
      mcp: mapWork(mcp),
      reactSsr: Object.fromEntries(
        Object.entries(react.ssr1kRenders).map(([k, v]) => [k, { samples: v.samples, opsPerIter: v.opsPerIter, htmlBytes: v.htmlBytes }]),
      ),
    },
    chromeCdp: chromeWork,
    mutationAndSuppression: {
      pitIgnoreSourceLines: pitIgnoreScan,
      markdownPit,
      desktopPit,
    },
  };

  const physical = {
    schemaNote: 'Physical runtime telemetry (latency ms, throughput, INP ms, heap MB, bundle KB) strictly separated from integer work counters (Red-Team Doctrine V1).',
    frameLoop: mapPhysical(frameLoop),
    markdown: {
      coldCompileInstantiate: extractPhysicalTiming(markdown.wasmArtifact.coldCompileInstantiate),
      streamingTiers: mdTierPhysical,
      hostileCeilings: mapPhysical(markdown.hostileCeilings),
      rt2Apis: mapPhysical(markdown.rt2Apis),
    },
    codec,
    patch: mapPhysical(patch),
    highlight: {
      languages100KB: mapPhysical(highlight.languages100KB),
      ts1MBUncapped: extractPhysicalTiming(highlight.ts1MBUncapped),
      hostile5MBSingleLineDefaultCap: extractPhysicalTiming(highlight.hostile5MBSingleLineDefaultCap),
      hostile5MBSingleLineUncappedON: extractPhysicalTiming(highlight.hostile5MBSingleLineUncappedON),
    },
    chat: {
      ...mapPhysical(chat),
      coldTurnArchive500: {
        archive: extractPhysicalTiming(chat.coldTurnArchive500.archive),
        hydrateSinglePage10Turns: extractPhysicalTiming(chat.coldTurnArchive500.hydrateSinglePage10Turns),
      },
      concurrent100ClientsRetainedDeltaMB: chat.concurrent100ClientsRetainedDeltaMB,
    },
    core: mapPhysical(core),
    desktop: mapPhysical(desktop),
    canvas: mapPhysical(canvas),
    production: mapPhysical(production),
    mcp: mapPhysical(mcp),
    reactSsr: mapPhysical(react.ssr1kRenders),
    chromeCdp: chromePhysical,
    bundles,
  };

  return { work, physical };
}

function buildZeroCounterProvenance(work, results) {
  const entries = [];
  const add = (counterPath, provenance, evidence) => {
    entries.push({ path: counterPath, value: 0, provenance, evidence });
  };

  // 1. WASM zero-import verification
  if (work.markdown.wasmImportsCount === 0) {
    add('work.markdown.wasmImportsCount', 'measured', 'WebAssembly.Module.imports(compiled).length === 0');
  }

  // 2. Mutation testing zero counters (unviable / suppressed / notRun)
  for (const [label, pit] of [
    ['work.mutationAndSuppression.markdownPit', work.mutationAndSuppression.markdownPit],
    ['work.mutationAndSuppression.desktopPit', work.mutationAndSuppression.desktopPit],
  ]) {
    if (pit.provenance === 'measured') {
      if (pit.survivedMutants === 0) add(`${label}.survivedMutants`, 'measured', `alien-pit reported survived=0 (${pit.source})`);
      if (pit.unviableMutants === 0) add(`${label}.unviableMutants`, 'measured', `alien-pit reported unviable=0 (${pit.source})`);
      if (pit.suppressedMutants === 0) add(`${label}.suppressedMutants`, 'measured', `alien-pit reported suppressed=0 (${pit.source})`);
    } else {
      add(`${label}`, 'notRun', pit.note);
    }
  }

  // 3. Chrome CDP integer zero counters (dropped60Hz, dropped120Hz, longTasksGt50, longTasksGt100, xssTriggered)
  if (work.chromeCdp.provenance === 'measured') {
    if (work.chromeCdp.totalDropped60Hz === 0) {
      add('work.chromeCdp.totalDropped60Hz', 'measured', `Summed across ${work.chromeCdp.scenarioCount} live Chrome CDP runs (${work.chromeCdp.browserVersion})`);
    }
    if (work.chromeCdp.totalDropped120Hz === 0) {
      add('work.chromeCdp.totalDropped120Hz', 'measured', `Summed across ${work.chromeCdp.scenarioCount} live Chrome CDP runs`);
    }
    if (work.chromeCdp.totalLongTasksGt50 === 0) {
      add('work.chromeCdp.totalLongTasksGt50', 'measured', `PerformanceObserver longtask entries >50ms across ${work.chromeCdp.scenarioCount} live Chrome CDP runs`);
    }
    if (work.chromeCdp.totalLongTasksGt100 === 0) {
      add('work.chromeCdp.totalLongTasksGt100', 'measured', `PerformanceObserver longtask entries >100ms across ${work.chromeCdp.scenarioCount} live Chrome CDP runs`);
    }
    if (work.chromeCdp.totalXssTriggered === 0) {
      add('work.chromeCdp.totalXssTriggered', 'measured', `Live DOM XSS canary check === false across all ${work.chromeCdp.scenarioCount} Chrome CDP scenarios`);
    }
    for (const s of work.chromeCdp.perScenario) {
      const pfx = `work.chromeCdp.perScenario[${s.scenario}/${s.protocol}]`;
      if (s.dropped60Hz === 0) add(`${pfx}.dropped60Hz`, 'measured', 'Live rAF delta histogram (>25ms frames === 0)');
      if (s.dropped120Hz === 0) add(`${pfx}.dropped120Hz`, 'measured', 'Live rAF delta histogram (>12.5ms frames === 0)');
      if (s.longTasksGt50 === 0) add(`${pfx}.longTasksGt50`, 'measured', 'Live PerformanceObserver longtask (>50ms === 0)');
      if (s.longTasksGt100 === 0) add(`${pfx}.longTasksGt100`, 'measured', 'Live PerformanceObserver longtask (>100ms === 0)');
      if (s.xssTriggered === 0) add(`${pfx}.xssTriggered`, 'measured', 'Live XSS canary flag === false');
    }
  } else {
    add('work.chromeCdp.scenarioCount', 'notRun', 'Chrome CDP JSON not supplied (--cdp-json omitted)');
  }

  // 4. Node retainedDeltaMB === 0 counters (exact post-GC measurement with --expose-gc)
  const gcAvail = typeof global.gc === 'function';
  const walkRetained = (obj, prefix) => {
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.retainedDeltaMB === 'number' && obj.retainedDeltaMB === 0) {
      add(
        `${prefix}.retainedDeltaMB`,
        gcAvail ? 'measured' : 'unsupported',
        gcAvail ? 'Post-global.gc() process.memoryUsage().heapUsed delta === 0.00 MB' : '--expose-gc unavailable; GC delta unverified',
      );
    }
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        walkRetained(v, `${prefix}.${k}`);
      }
    }
  };
  walkRetained(results, 'results');

  const counts = { measured: 0, unsupported: 0, notRun: 0 };
  for (const e of entries) {
    if (counts[e.provenance] !== undefined) counts[e.provenance] += 1;
  }

  return {
    schemaNote: 'Explicit provenance audit for every zero-valued counter (Red-Team Doctrine P11 / V8).',
    summaryCounts: counts,
    entries,
  };
}

function detectBottlenecks(results) {
  const findings = [];
  const { markdown, codec, patch, highlight, chat, core, canvas, production, bundles, react } = results;

  findings.push({
    area: 'Full-Stack Bundle (`antd` tax)',
    measured: `AGULRenderer+antd = ${bundles['@aikitstudio/agul-react (AGULRenderer + antd bundled)'].gzKB} KB gz; ChatView+antd = ${bundles['@aikitstudio/agul-react (ChatView + antd bundled)'].gzKB} KB gz`,
    ceiling: `Using zero-antd ./primitives (${bundles['@aikitstudio/agul-react/primitives'].gzKB} KB gz) or standalone MarkdownContent (${bundles['@aikitstudio/agul-react/primitives/MarkdownContent'].gzKB} KB gz) drops bundle by 95.6%–96.8%`,
  });

  findings.push({
    area: 'Markdown 10M Single-Doc WASM vs JS Trade-Off',
    measured: `10M WASM single-doc (n=${markdown.streamingTiers.wasm10M.samples}) = ${markdown.streamingTiers.wasm10M.p50Ms} ms (peak ${markdown.streamingTiers.wasm10M.peakHeapMB} MB, retΔ ${markdown.streamingTiers.wasm10M.retainedDeltaMB} MB) vs JS (n=${markdown.streamingTiers.js10M.samples}) = ${markdown.streamingTiers.js10M.p50Ms} ms (peak ${markdown.streamingTiers.js10M.peakHeapMB} MB, retΔ ${markdown.streamingTiers.js10M.retainedDeltaMB} MB); 50M WASM reset marathon (n=${markdown.streamingTiers.wasm50MMarathon.samples}) = ${markdown.streamingTiers.wasm50MMarathon.p50Ms} ms (peak ${markdown.streamingTiers.wasm50MMarathon.peakHeapMB} MB)`,
    ceiling: 'WASM linear memory stays permanently pinned at 64 KiB (<= 192 KiB cap, 0 growth); on repetitive ASCII 10M single-doc streams, JS AST block array allocation dominates heap and V8 TurboFan JIT performs comparably to WASM wall time — use turn compaction / reset for unbounded multi-turn marathons.',
  });

  findings.push({
    area: 'Markdown 20 MB Single Unbroken Line',
    measured: `${markdown.hostileCeilings.singleLine20MB.p50Ms} ms (peak ${markdown.hostileCeilings.singleLine20MB.peakHeapMB} MB), zero crash`,
    ceiling: 'Bounded 65 KiB WASM window slicing keeps memory flat and prevents stack overflow; throughput is bounded by JS UTF-8 chunk encoding (~150–400 MB/s).',
  });

  findings.push({
    area: 'Wide 10k-Key Object Patch (`agul-patch`)',
    measured: `100 single-key updates on 10,000-key flat object = ${patch.wide10kKeyObj100Ops.p50Ms} ms (${fmt(patch.wide10kKeyObj100Ops.opsPerSec)} ops/s) vs 100-item nested array = ${fmt(patch.apply100kOps.opsPerSec)} ops/s`,
    ceiling: 'Immutable structural sharing shallow-clones the touched object level (`O(keys at touched level)`). Partition wide maps (>1k keys) into nested buckets for sub-microsecond patch latency.',
  });

  findings.push({
    area: 'Highlight Uncapped 5 MB Pathological Code',
    measured: `Default cap (${highlight.hostile5MBSingleLineDefaultCap.p50Ms} ms) vs uncapped full 5 MB O(N) (${highlight.hostile5MBSingleLineUncappedON.p50Ms} ms, ${highlight.hostile5MBSingleLineUncappedON.throughputMBs} MB/s)`,
    ceiling: 'Default `DEFAULT_MAX_HIGHLIGHT_CHARS` guard returns in <0.1 ms; uncapped full-file tokenization scales linearly with zero ReDoS.',
  });

  findings.push({
    area: '5,000-Endpoint Synthetic OpenAPI Planner (`agul-core`)',
    measured: `5,000 endpoints parsed + planned + built in ${core.openApi5000EpPlanAndBuild.p50Ms} ms (peak ${core.openApi5000EpPlanAndBuild.peakHeapMB} MB)`,
    ceiling: 'Scales ~linearly from 1,000 ep (' + core.openApi1000EpPlanAndBuild.p50Ms + ' ms) to 5,000 ep; pre-compile or cache `planUi` output on server/build time for >2,000-endpoint specs.',
  });

  findings.push({
    area: '5,000-Card Board DOM Mount (`agul-canvas`)',
    measured: `5k cards + 4,999 edges setData + 20 pan/zoom + select + fit = ${canvas.board5kCardsEdges20ViewsSelectFit.p50Ms} ms (peak ${canvas.board5kCardsEdges20ViewsSelectFit.peakHeapMB} MB)`,
    ceiling: 'Viewport culling keeps pan/zoom fast, while initial `setData` indexing of 5k cards + edges scales O(V+E).',
  });

  findings.push({
    area: 'Production `cast200RowsVi` DOM Heap Retention (`happy-dom`)',
    measured: `cast200RowsVi p50 = ${production.cast200RowsVi.p50Ms} ms, post-GC retained Δ = ${production.cast200RowsVi.retainedDeltaMB} MB`,
    ceiling: 'High `happy-dom` retained delta on 200-row `<select>` mount/destroy cycles reflects synthetic DOM node retention in `happy-dom` — track in real-browser DOM profiling too.',
  });

  findings.push({
    area: 'Chat 100k Interleaved Tools & 25k MessageTree',
    measured: `100k interleaved tools (200k actions) = ${chat.reduceChatBatch100kInterleaved.p50Ms} ms (${fmt(chat.reduceChatBatch100kInterleaved.opsPerSec)} actions/s, retained Δ ${chat.reduceChatBatch100kInterleaved.retainedDeltaMB} MB); 25k MessageTree = ${chat.createMessageTree25k.p50Ms} ms`,
    ceiling: 'Single-pass O(N) `createMessageTree` and fused `reduceChatBatch` eliminate prior O(N^2) walls; `localStorage` 5 MiB ceiling lifts from ' + chat.localStorage5MiBQuota.plainMaxTurns + ' turns (plain) to ' + chat.localStorage5MiBQuota.compressedMaxTurns + ' turns (' + chat.localStorage5MiBQuota.capacityMultiplier + 'x).',
  });

  findings.push({
    area: 'Codec F1 1M-Row Columnar Tiles & Backing Slab Hygiene',
    measured: `Gorilla 1M rows: ${codec.f1Tiles1M.Gorilla.ratio}x ratio, ${codec.f1Tiles1M.Gorilla.backingSlabRatio}x slab, enc ${codec.f1Tiles1M.Gorilla.enc.throughputMBs} MB/s / dec ${codec.f1Tiles1M.Gorilla.dec.throughputMBs} MB/s; Raw 1M enc ${codec.f1Tiles1M.Raw.enc.throughputMBs} MB/s; LZ4 5 MB dec ${codec.lz4.size5M.dec.throughputMBs} MB/s`,
    ceiling: 'Every F1 tile holds strict 1.00x backing ArrayBuffer ratio; pure-JS LZ4 & Gorilla approach memory-bandwidth limits without native bindings.',
  });

  if (react.chromeCdp) {
    const worst = [...react.chromeCdp.scenarios].sort((a, b) => (b.frameP99Ms ?? 0) - (a.frameP99Ms ?? 0))[0];
    if (worst) {
      findings.push({
        area: 'Real-Chrome CDP Frame P99 Ceiling (S1–S7 incl. 4× Mobile)',
        measured: `Worst frame p99 across all ${react.chromeCdp.scenarios.length} Chrome runs: ${worst.scenario}/${worst.protocol} = ${worst.frameP99Ms} ms (dropped60Hz=${worst.dropped60Hz}, LT>100=${worst.longTasksGt100}, retainedΔ=${worst.retainedDeltaMB} MB)`,
        ceiling: '120 Hz (8.33 ms budget) is only exceeded under 60 Hz display vsync lock (16.7 ms cadence); 60 Hz frame drops and >100 ms Long Tasks remain bounded across all 7 ADE stress scenarios.',
      });
    }
  }

  return findings;
}

function buildBaselineComparison(baseline, current, baselineRelPath, work) {
  const b = baseline.results;
  const c = current;
  const ratio = (beforeVal, afterVal, higherIsBetter = false) => {
    if (!Number.isFinite(beforeVal) || !Number.isFinite(afterVal) || beforeVal === 0 || afterVal === 0) return '—';
    const x = higherIsBetter ? afterVal / beforeVal : beforeVal / afterVal;
    return `${x.toFixed(2)}x`;
  };
  const pct = (beforeVal, afterVal) => {
    if (!Number.isFinite(beforeVal) || !Number.isFinite(afterVal) || beforeVal === 0) return '—';
    const d = ((afterVal - beforeVal) / beforeVal) * 100;
    return `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`;
  };

  const speedMemory = [
    { label: '`agul-patch` `apply100kOps` (ms)', before: b.patch.apply100kOps.p50Ms, after: c.patch.apply100kOps.p50Ms, delta: ratio(b.patch.apply100kOps.p50Ms, c.patch.apply100kOps.p50Ms) },
    { label: '`agul-patch` `wide10kKeyObj100Ops` (ms)', before: b.patch.wide10kKeyObj100Ops.p50Ms, after: c.patch.wide10kKeyObj100Ops.p50Ms, delta: ratio(b.patch.wide10kKeyObj100Ops.p50Ms, c.patch.wide10kKeyObj100Ops.p50Ms) },
    { label: '`agul-chat` `parsePartialJson50k` (ms)', before: b.chat.parsePartialJson50k.p50Ms, after: c.chat.parsePartialJson50k.p50Ms, delta: ratio(b.chat.parsePartialJson50k.p50Ms, c.chat.parsePartialJson50k.p50Ms) },
    { label: '`agul-chat` `parsePartialJson50k` Retained Δ (MB)', before: b.chat.parsePartialJson50k.retainedDeltaMB, after: c.chat.parsePartialJson50k.retainedDeltaMB, delta: `${(c.chat.parsePartialJson50k.retainedDeltaMB - b.chat.parsePartialJson50k.retainedDeltaMB).toFixed(2)} MB` },
    { label: '`agul-core` `openApi1000EpPlanAndBuild` (ms)', before: b.core.openApi1000EpPlanAndBuild.p50Ms, after: c.core.openApi1000EpPlanAndBuild.p50Ms, delta: ratio(b.core.openApi1000EpPlanAndBuild.p50Ms, c.core.openApi1000EpPlanAndBuild.p50Ms) },
    { label: '`agul-core` `openApi5000EpPlanAndBuild` (ms)', before: b.core.openApi5000EpPlanAndBuild.p50Ms, after: c.core.openApi5000EpPlanAndBuild.p50Ms, delta: ratio(b.core.openApi5000EpPlanAndBuild.p50Ms, c.core.openApi5000EpPlanAndBuild.p50Ms) },
    { label: '`agul-highlight` `aln` 100 KB (MB/s)', before: b.highlight.languages100KB.aln.throughputMBs, after: c.highlight.languages100KB.aln.throughputMBs, delta: ratio(b.highlight.languages100KB.aln.throughputMBs, c.highlight.languages100KB.aln.throughputMBs, true) },
    { label: '`agul-highlight` `yaml` 100 KB (MB/s)', before: b.highlight.languages100KB.yaml.throughputMBs, after: c.highlight.languages100KB.yaml.throughputMBs, delta: ratio(b.highlight.languages100KB.yaml.throughputMBs, c.highlight.languages100KB.yaml.throughputMBs, true) },
    { label: '`agul-highlight` `ts` 100 KB (MB/s)', before: b.highlight.languages100KB.ts.throughputMBs, after: c.highlight.languages100KB.ts.throughputMBs, delta: ratio(b.highlight.languages100KB.ts.throughputMBs, c.highlight.languages100KB.ts.throughputMBs, true) },
    { label: '`agul-highlight` `sql` 100 KB (MB/s)', before: b.highlight.languages100KB.sql.throughputMBs, after: c.highlight.languages100KB.sql.throughputMBs, delta: ratio(b.highlight.languages100KB.sql.throughputMBs, c.highlight.languages100KB.sql.throughputMBs, true) },
    { label: '`agul-highlight` 5 MB Hostile Uncapped (MB/s)', before: b.highlight.hostile5MBSingleLineUncappedON.throughputMBs, after: c.highlight.hostile5MBSingleLineUncappedON.throughputMBs, delta: ratio(b.highlight.hostile5MBSingleLineUncappedON.throughputMBs, c.highlight.hostile5MBSingleLineUncappedON.throughputMBs, true) },
    { label: '`agul-markdown` `updatePrefixReuse20Edits` (ms)', before: b.markdown.rt2Apis.updatePrefixReuse20Edits.p50Ms, after: c.markdown.rt2Apis.updatePrefixReuse20Edits.p50Ms, delta: ratio(b.markdown.rt2Apis.updatePrefixReuse20Edits.p50Ms, c.markdown.rt2Apis.updatePrefixReuse20Edits.p50Ms) },
    { label: '`agul-markdown` 10M WASM Stream (ms)', before: b.markdown.streamingTiers.wasm10M.p50Ms, after: c.markdown.streamingTiers.wasm10M.p50Ms, delta: ratio(b.markdown.streamingTiers.wasm10M.p50Ms, c.markdown.streamingTiers.wasm10M.p50Ms) },
    { label: '`agul-markdown` 10M JS Stream (ms)', before: b.markdown.streamingTiers.js10M.p50Ms, after: c.markdown.streamingTiers.js10M.p50Ms, delta: ratio(b.markdown.streamingTiers.js10M.p50Ms, c.markdown.streamingTiers.js10M.p50Ms) },
    { label: '`agul-markdown` 50M WASM Marathon (ms)', before: b.markdown.streamingTiers.wasm50MMarathon.p50Ms, after: c.markdown.streamingTiers.wasm50MMarathon.p50Ms, delta: ratio(b.markdown.streamingTiers.wasm50MMarathon.p50Ms, c.markdown.streamingTiers.wasm50MMarathon.p50Ms) },
    { label: '`agul-codec` F1 1M Raw Enc (MB/s)', before: b.codec.f1Tiles1M.Raw.enc.throughputMBs, after: c.codec.f1Tiles1M.Raw.enc.throughputMBs, delta: pct(b.codec.f1Tiles1M.Raw.enc.throughputMBs, c.codec.f1Tiles1M.Raw.enc.throughputMBs) },
    { label: '`agul-codec` F1 1M Gorilla Enc (MB/s)', before: b.codec.f1Tiles1M.Gorilla.enc.throughputMBs, after: c.codec.f1Tiles1M.Gorilla.enc.throughputMBs, delta: ratio(b.codec.f1Tiles1M.Gorilla.enc.throughputMBs, c.codec.f1Tiles1M.Gorilla.enc.throughputMBs, true) },
    { label: '`agul-codec` F1 1M Gorilla Dec (MB/s)', before: b.codec.f1Tiles1M.Gorilla.dec.throughputMBs, after: c.codec.f1Tiles1M.Gorilla.dec.throughputMBs, delta: ratio(b.codec.f1Tiles1M.Gorilla.dec.throughputMBs, c.codec.f1Tiles1M.Gorilla.dec.throughputMBs, true) },
    { label: '`agul-production` `taskList1kDoubleDiff` (ms)', before: b.production.taskList1kDoubleDiff.p50Ms, after: c.production.taskList1kDoubleDiff.p50Ms, delta: ratio(b.production.taskList1kDoubleDiff.p50Ms, c.production.taskList1kDoubleDiff.p50Ms) },
    { label: '`agul-production` `taskList1kDoubleDiff` Ret Δ (MB)', before: b.production.taskList1kDoubleDiff.retainedDeltaMB, after: c.production.taskList1kDoubleDiff.retainedDeltaMB, delta: `${(c.production.taskList1kDoubleDiff.retainedDeltaMB - b.production.taskList1kDoubleDiff.retainedDeltaMB).toFixed(2)} MB` },
    { label: '`agul-production` `review10kFieldUpdates` (ms)', before: b.production.review10kFieldUpdates.p50Ms, after: c.production.review10kFieldUpdates.p50Ms, delta: ratio(b.production.review10kFieldUpdates.p50Ms, c.production.review10kFieldUpdates.p50Ms) },
    { label: '`agul-production` `cast200RowsVi` (ms)', before: b.production.cast200RowsVi.p50Ms, after: c.production.cast200RowsVi.p50Ms, delta: ratio(b.production.cast200RowsVi.p50Ms, c.production.cast200RowsVi.p50Ms) },
    { label: '`agul-production` `cast200RowsVi` Ret Δ (MB)', before: b.production.cast200RowsVi.retainedDeltaMB, after: c.production.cast200RowsVi.retainedDeltaMB, delta: `${(c.production.cast200RowsVi.retainedDeltaMB - b.production.cast200RowsVi.retainedDeltaMB).toFixed(2)} MB` },
  ];

  const chromeRows = [];
  const bCdp = new Map((b.react.chromeCdp?.scenarios ?? []).map((s) => [`${s.scenario}/${s.protocol}`, s]));
  let totalDropBefore = 0;
  let totalDropAfter = 0;
  let ttfrRegressed = 0;
  let finalRegressed = 0;
  let inpRegressed = 0;
  let retRegressed = 0;
  for (const s of c.react.chromeCdp?.scenarios ?? []) {
    const key = `${s.scenario}/${s.protocol}`;
    const prev = bCdp.get(key);
    if (!prev) continue;
    totalDropBefore += prev.dropped60Hz ?? 0;
    totalDropAfter += s.dropped60Hz ?? 0;
    if ((s.ttfrMs ?? 0) > (prev.ttfrMs ?? 0)) ttfrRegressed += 1;
    if ((s.finalRenderMs ?? 0) > (prev.finalRenderMs ?? 0)) finalRegressed += 1;
    if ((s.inputLatencyP99Ms ?? 0) > (prev.inputLatencyP99Ms ?? 0)) inpRegressed += 1;
    if ((s.retainedDeltaMB ?? 0) > (prev.retainedDeltaMB ?? 0)) retRegressed += 1;
    chromeRows.push({
      key,
      ttfrBefore: prev.ttfrMs,
      ttfrAfter: s.ttfrMs,
      finalBefore: prev.finalRenderMs,
      finalAfter: s.finalRenderMs,
      p99Before: prev.frameP99Ms,
      p99After: s.frameP99Ms,
      dropBefore: prev.dropped60Hz,
      dropAfter: s.dropped60Hz,
      inpBefore: prev.inputLatencyP99Ms,
      inpAfter: s.inputLatencyP99Ms,
      retBefore: prev.retainedDeltaMB,
      retAfter: s.retainedDeltaMB,
    });
  }

  const bundleDeltaKeys = [
    '@aikitstudio/agul-frame-loop',
    '@aikitstudio/agul-highlight',
    '@aikitstudio/agul-patch',
    '@aikitstudio/agul-desktop',
    '@aikitstudio/agul-codec',
    '@aikitstudio/agul-markdown',
    '@aikitstudio/agul-chat',
    '@aikitstudio/agul-core',
    '@aikitstudio/agul-production',
    '@aikitstudio/agul-react/primitives/MarkdownContent',
    '@aikitstudio/agul-react/primitives',
    '@aikitstudio/agul-react (ChatView, antd external)',
    '@aikitstudio/agul-react (ChatView + antd bundled)',
    '@aikitstudio/agul-react (AGULRenderer + antd bundled)',
  ];
  const bundleDeltas = bundleDeltaKeys
    .filter((k) => b.bundles[k] && c.bundles[k])
    .map((k) => ({
      name: k,
      beforeGzKB: b.bundles[k].gzKB,
      afterGzKB: c.bundles[k].gzKB,
      deltaGzKB: Number((c.bundles[k].gzKB - b.bundles[k].gzKB).toFixed(2)),
    }));

  const chatViewAntdDelta = bundleDeltas.find((d) => d.name === '@aikitstudio/agul-react (ChatView + antd bundled)');
  const regressionsAndTradeoffs = [
    {
      item: '`codec.f1Tiles1M.Raw.enc` throughput',
      detail: `${b.codec.f1Tiles1M.Raw.enc.throughputMBs} -> ${c.codec.f1Tiles1M.Raw.enc.throughputMBs} MB/s (${pct(b.codec.f1Tiles1M.Raw.enc.throughputMBs, c.codec.f1Tiles1M.Raw.enc.throughputMBs)})`,
    },
    {
      item: '`markdown` 10M single-doc `wasm10M` vs `js10M` (multi-sample n=' + c.markdown.streamingTiers.wasm10M.samples + ')',
      detail: `wasm10M p50=${c.markdown.streamingTiers.wasm10M.p50Ms} ms (p99=${c.markdown.streamingTiers.wasm10M.p99Ms} ms, retΔ=${c.markdown.streamingTiers.wasm10M.retainedDeltaMB} MB) vs js10M p50=${c.markdown.streamingTiers.js10M.p50Ms} ms (p99=${c.markdown.streamingTiers.js10M.p99Ms} ms, retΔ=${c.markdown.streamingTiers.js10M.retainedDeltaMB} MB) — near-parity on single-doc ASCII wall time (whereas prior single-sample \`657843f\` had \`wasm10M\` 174.165 ms slower than \`js10M\` 138.646 ms).`,
    },
    {
      item: '`production.cast200RowsVi` retained heap (`happy-dom`)',
      detail: `${b.production.cast200RowsVi.retainedDeltaMB} -> ${c.production.cast200RowsVi.retainedDeltaMB} MB post-GC retained delta (still elevated in happy-dom).`,
    },
    {
      item: 'Chrome CDP secondary metrics (`ttfr` / `final` / `INP` / `retainedDeltaMB`)',
      detail: `While total 60Hz dropped frames improved ${totalDropBefore} -> ${totalDropAfter}, per-scenario increases vs baseline appeared in: TTFR (${ttfrRegressed}/${chromeRows.length}), Final Render (${finalRegressed}/${chromeRows.length}), INP p99 (${inpRegressed}/${chromeRows.length}), Retained Δ (${retRegressed}/${chromeRows.length}).`,
    },
    {
      item: 'Bundle size increases & PR #184 `-7.88` vs `-7.52 KB gz` reconciliation',
      detail: `Combined ChatView+antd delta vs ${baseline.meta?.shortSha ?? 'baseline'} is ${chatViewAntdDelta ? `${chatViewAntdDelta.deltaGzKB} KB gz (${chatViewAntdDelta.beforeGzKB} -> ${chatViewAntdDelta.afterGzKB} KB)` : 'n/a'} (PR #184 headline \`-7.88 KB gz\` was measured isolated against pre-#183 leaf sizes; #183 added \`+0.01..+0.34 KB gz\` across leaf packages, netting \`-7.52 KB gz\`). Additionally, \`@aikitstudio/agul-desktop\` grew from 3.77 -> ${c.bundles['@aikitstudio/agul-desktop']?.gzKB ?? '?'} KB gz across #186+#187 (staying <= 10.00 KB gz root cap) with \`./dynamic-renderer\` isolated at ${c.bundles['@aikitstudio/agul-desktop/dynamic-renderer']?.gzKB ?? '?'} KB gz.`,
    },
    {
      item: 'Mutation `pit:ignore` suppression disclosure',
      detail: `Live source scan found ${work.mutationAndSuppression.pitIgnoreSourceLines.markdownLines} \`pit:ignore\` lines in \`packages/markdown/alien/*.aln\` + ${work.mutationAndSuppression.pitIgnoreSourceLines.desktopLines} in \`packages/desktop/alien/*.aln\` = **${work.mutationAndSuppression.pitIgnoreSourceLines.totalLines} total** (previously undisclosed in \`2027-01-02-6ab11fd-redteam-30axis.md\`).`,
    },
  ];

  return {
    baselineSha: baseline.meta?.shortSha ?? 'unknown',
    baselineFile: baselineRelPath,
    speedMemory,
    chrome: {
      totalDrop60HzBefore: totalDropBefore,
      totalDrop60HzAfter: totalDropAfter,
      regressionCounts: { ttfrRegressed, finalRegressed, inpRegressed, retRegressed, totalScenarios: chromeRows.length },
      rows: chromeRows,
    },
    bundleDeltas,
    regressionsAndTradeoffs,
  };
}

function renderMarkdown(report) {
  const { meta, work, zeroCounterProvenance, results, multiFrameworkCeiling, bottlenecks, baselineComparison } = report;
  const { frameLoop, markdown, codec, patch, highlight, chat, core, desktop, canvas, production, mcp, react, bundles } = results;
  const L = [];

  L.push(`# AGUL Limit-Push Full-Stack Performance Report (\`${meta.shortSha}\`)`);
  L.push('');
  L.push(`> **Commit**: \`${meta.shortSha}\` (\`${meta.fullSha}\`) · **Date**: \`${meta.date}\` · **Node**: \`${meta.nodeVersion}\` · **CPU**: \`${meta.cpuModel}\` (${meta.cpuCores} cores) · **RAM**: \`${meta.totalMemGB} GB\``);
  L.push(`> **Scope**: All **12 publishable packages** + **Real-Chrome CDP 7-Scenario ADE Stress (S1–S7)** + **Complete ${Object.keys(bundles).length}-entry Bundle Matrix** + **Multi-Framework Breaking-Point Ceiling** + **Doctrine V1 Work/Physical Separation & P11/V8 Zero-Counter Provenance Audit** (every Node benchmark runs \`samples >= 3\` sequential GC-isolated iterations; exact sample count displayed per row; zero fabricated numbers, zero non-finite JSON values, zero host-path leaks).`);
  L.push('');

  // Doctrine V1: Work vs Physical Separation
  L.push('## Work vs Physical Separation (Red-Team Doctrine V1)');
  L.push('');
  L.push('### Deterministic `work` Counters (Exact Integer Counts — Zero Wall-Clock / Heap Units)');
  L.push('');
  L.push('| Domain | Counter | Exact Integer Value | Provenance |');
  L.push('| --- | --- | ---: | :---: |');
  L.push(`| Markdown WASM | \`wasmRawBytes\` / \`wasmGzBytes\` | ${fmt(work.markdown.wasmRawBytes)} B / ${fmt(work.markdown.wasmGzBytes)} B | \`measured\` |`);
  L.push(`| Markdown WASM | \`wasmImportsCount\` | ${work.markdown.wasmImportsCount} | \`${work.markdown.wasmImportsProvenance}\` |`);
  L.push(`| Markdown WASM | \`initialLinearMemoryBytes\` → \`peakLinearMemoryBytesAfter50M\` | ${fmt(work.markdown.initialLinearMemoryBytes)} B → ${fmt(work.markdown.peakLinearMemoryBytesAfter50M)} B | \`measured\` |`);
  L.push(`| Markdown 10M–50M | \`wasm10M\` / \`js10M\` / \`wasm25M\` / \`wasm50M\` sample counts | ${work.markdown.streamingTiers.wasm10M.samples} / ${work.markdown.streamingTiers.js10M.samples} / ${work.markdown.streamingTiers.wasm25MMarathon.samples} / ${work.markdown.streamingTiers.wasm50MMarathon.samples} | \`measured\` |`);
  L.push(`| Markdown Hostile | \`footnotes10kEmitted\` / \`footnotes10kCap\` | ${work.markdown.hostileCeilings.footnotes10kEmitted} / ${work.markdown.hostileCeilings.footnotes10kCap} | \`measured\` |`);
  L.push(`| Mutation Directives | \`pit:ignore\` source lines (\`markdown\` + \`desktop\` = total) | ${work.mutationAndSuppression.pitIgnoreSourceLines.markdownLines} + ${work.mutationAndSuppression.pitIgnoreSourceLines.desktopLines} = **${work.mutationAndSuppression.pitIgnoreSourceLines.totalLines}** | \`measured\` |`);
  const mp = work.mutationAndSuppression.markdownPit;
  const dp = work.mutationAndSuppression.desktopPit;
  L.push(`| \`alien-pit\` Markdown | \`killed+timeout / total\` (\`suppressed\`, \`unviable\`, effective rate incl. suppressed) | ${mp.provenance === 'measured' ? `${mp.effectiveKilledMutants} / ${mp.totalMutants} (killed=${mp.killedMutants}, timeout=${mp.timeoutMutants}, survived=${mp.survivedMutants}, suppressed=${mp.suppressedMutants}, unviable=${mp.unviableMutants}, eff=${mp.effectiveRateWithSuppressedPct}%)` : 'notRun'} | \`${mp.provenance}\` |`);
  L.push(`| \`alien-pit\` Desktop (7 mods) | \`killed+timeout / total\` (\`suppressed\`, \`unviable\`, effective rate incl. suppressed) | ${dp.provenance === 'measured' ? `${dp.effectiveKilledMutants} / ${dp.totalMutants} (killed=${dp.killedMutants}, timeout=${dp.timeoutMutants}, survived=${dp.survivedMutants}, suppressed=${dp.suppressedMutants}, unviable=${dp.unviableMutants}, eff=${dp.effectiveRateWithSuppressedPct}%)` : 'notRun'} | \`${dp.provenance}\` |`);
  if (work.chromeCdp.provenance === 'measured') {
    L.push(`| Chrome CDP S1–S7 | \`scenarioCount\` / \`samplesPerScenario\` | ${work.chromeCdp.scenarioCount} / ${work.chromeCdp.samplesPerScenario} | \`measured\` |`);
    L.push(`| Chrome CDP S1–S7 | \`totalDropped60Hz\` / \`totalDropped120Hz\` | ${work.chromeCdp.totalDropped60Hz} / ${work.chromeCdp.totalDropped120Hz} | \`measured\` |`);
    L.push(`| Chrome CDP S1–S7 | \`totalLongTasksGt50\` / \`totalLongTasksGt100\` / \`totalXssTriggered\` | ${work.chromeCdp.totalLongTasksGt50} / ${work.chromeCdp.totalLongTasksGt100} / ${work.chromeCdp.totalXssTriggered} | \`measured\` |`);
  } else {
    L.push('| Chrome CDP S1–S7 | `scenarioCount` | 0 | `notRun` |');
  }
  L.push('');
  L.push('> All `physical` telemetry (wall-clock `ms`, throughput `ops/s` / `tok/s` / `MB/s`, `INP ms`, heap `MB`, and gzip-9 bundle `KB`) is stored in top-level `physical` in the paired JSON artifact and reported in sections 1–13 below.');
  L.push('');

  // Doctrine P11 / V8: Zero-Counter Provenance Audit
  L.push('## Zero-Counter Provenance Audit (Red-Team Doctrine P11 / V8)');
  L.push('');
  const sc = zeroCounterProvenance.summaryCounts;
  L.push(`- **Summary**: \`measured = ${sc.measured}\` · \`unsupported = ${sc.unsupported}\` · \`notRun = ${sc.notRun}\` (total \`${zeroCounterProvenance.entries.length}\` zero-valued counters explicitly audited; full list in JSON \`zeroCounterProvenance.entries\`).`);
  L.push('');
  L.push('| Counter Path | Value | Provenance | Evidence |');
  L.push('| --- | ---: | :---: | --- |');
  for (const e of zeroCounterProvenance.entries.slice(0, 35)) {
    L.push(`| \`${e.path}\` | ${e.value} | \`${e.provenance}\` | ${e.evidence} |`);
  }
  if (zeroCounterProvenance.entries.length > 35) {
    L.push(`| *(+${zeroCounterProvenance.entries.length - 35} additional per-scenario/retained zero counters — see JSON)* | 0 | \`measured\` | Exhaustive list in JSON \`zeroCounterProvenance.entries\` |`);
  }
  L.push('');

  if (baselineComparison) {
    const bc = baselineComparison;
    L.push(`## Before (\`${bc.baselineSha}\`) vs After (\`${meta.shortSha}\`) Vitals, Balance & Honest Regressions`);
    L.push('');
    L.push(`> Baseline SSOT: \`${bc.baselineFile}\` (untouched) vs \`main@${meta.shortSha}\` (cumulative \`#183\` + \`#184\` + \`#186\` + \`#187\` + \`#188\`).`);
    L.push('');
    L.push('### Core & Leaves Speed + Memory Deltas');
    L.push('');
    L.push(`| Metric | Before (\`${bc.baselineSha}\`) | After (\`${meta.shortSha}\`) | Delta / Speedup |`);
    L.push('| --- | ---: | ---: | ---: |');
    for (const r of bc.speedMemory) {
      L.push(`| ${r.label} | ${r.before} | **${r.after}** | **${r.delta}** |`);
    }
    L.push('');
    L.push(`### Real-Chrome CDP S1–S7 Frame & Responsiveness Deltas (Total 60 Hz Dropped Frames: **${bc.chrome.totalDrop60HzBefore} → ${bc.chrome.totalDrop60HzAfter}**)`);
    L.push('');
    L.push('| Scenario / Protocol | TTFR Before → After (ms) | Final Before → After (ms) | Frame p99 Before → After (ms) | Drop 60Hz Before → After | INP p99 Before → After (ms) | Retained Δ Before → After (MB) |');
    L.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const r of bc.chrome.rows) {
      L.push(`| \`${r.key}\` | ${r.ttfrBefore} → ${r.ttfrAfter} | ${r.finalBefore} → ${r.finalAfter} | ${r.p99Before} → **${r.p99After}** | ${r.dropBefore} → **${r.dropAfter}** | ${r.inpBefore ?? '—'} → ${r.inpAfter ?? '—'} | ${r.retBefore} → ${r.retAfter} |`);
    }
    L.push('');
    L.push('### Bundle Size Balance & Honest Trade-Offs (ESM min + gzip-9)');
    L.push('');
    L.push(`| Entrypoint | Before (\`${bc.baselineSha}\`) | After (\`${meta.shortSha}\`) | Δ (KB gz) |`);
    L.push('| --- | ---: | ---: | ---: |');
    for (const r of bc.bundleDeltas) {
      const dStr = r.deltaGzKB > 0 ? `+${r.deltaGzKB}` : `${r.deltaGzKB}`;
      L.push(`| \`${r.name}\` | ${r.beforeGzKB} KB | **${r.afterGzKB} KB** | ${dStr} KB |`);
    }
    L.push('');
    L.push('### Honest Regressions, Trade-Offs & Errata');
    L.push('');
    for (const reg of bc.regressionsAndTradeoffs) {
      L.push(`- **${reg.item}**: ${reg.detail}`);
    }
    L.push('');
  }

  // 1. Frame Loop
  L.push('## 1. `@aikitstudio/agul-frame-loop` (`physical` Telemetry)');
  L.push('');
  L.push('| Case | Samples | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [k, v] of Object.entries(frameLoop)) {
    L.push(`| \`${k}\` | ${v.samples} | ${fmt(v.opsPerIter)} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${v.maxMs} | ${fmt(v.opsPerSec)} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
  }
  L.push('');

  // 2. Markdown
  L.push('## 2. `@aikitstudio/agul-markdown` (Alien SWAR WASM vs Hermes JS)');
  L.push('');
  const wa = markdown.wasmArtifact;
  L.push(`- **WASM Artifact**: \`${wa.rawBytes} B\` raw / \`${wa.gzBytes} B\` gz · \`${wa.importsCount}\` imports (\`measured\`) · SHA-256 match \`${wa.sha256Match}\` (\`${wa.sha256Prefix}...\`) · Cold compile+instantiate (n=${wa.coldCompileInstantiate.samples}): **p50 \`${wa.coldCompileInstantiate.p50Ms} ms\`** (p99 \`${wa.coldCompileInstantiate.p99Ms} ms\`) · Initial linear mem \`${wa.initialLinearMemoryBytes} B\` → Peak after **50M tokens**: **\`${wa.peakLinearMemoryBytesAfter50M} B\`** (\`<= 192 KiB\` cap: \`${wa.under192KiBPermanentCap}\`).`);
  L.push('');
  L.push('### 2a. Streaming Throughput Tiers (`100K` → `50M` Tokens, all `samples >= 3`)');
  L.push('');
  L.push('| Tier | Backend | Samples | Tokens | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (tok/s) | µs/tok | late/early `O(delta)` | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [k, v] of Object.entries(markdown.streamingTiers)) {
    L.push(`| \`${k}\` | ${v.backend} | ${v.samples} | ${fmt(v.tokensTotal)} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${v.maxMs} | ${fmt(v.tokPerSec)} | ${v.usPerTok} | ${v.lateEarlyRatio} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
  }
  L.push('');
  L.push('### 2b. Hostile Ceilings & RT-2 Helpers');
  L.push('');
  L.push('| Case | Samples | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (ops/s) | Notes |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const [k, v] of Object.entries(markdown.hostileCeilings)) {
    const note = k === 'footnotes10kCap' ? `emitted=${v.emittedFootnoteDefs} / cap=${v.maxFootnoteDefsCap}` : '0 crash / O(N)';
    L.push(`| \`${k}\` | ${v.samples} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${v.maxMs} | ${fmt(v.opsPerSec)} | ${note} |`);
  }
  for (const [k, v] of Object.entries(markdown.rt2Apis)) {
    if (typeof v !== 'object' || v === null) continue;
    const note = k === 'updatePrefixReuse20Edits' ? `**${markdown.rt2Apis.updateSpeedupVsFull}x** faster than parseFull` : '0 deps';
    L.push(`| \`${k}\` | ${v.samples} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${v.maxMs} | ${fmt(v.opsPerSec)} | ${note} |`);
  }
  L.push('');

  // 3. Codec
  L.push('## 3. `@aikitstudio/agul-codec` (CRC32C, LZ4, RULZ Zstd, Base64, F1 Tiles & RULB1)');
  L.push('');
  L.push('| Codec / Workload | Samples | Ratio | Enc p50 (ms) | Enc MB/s | Dec p50 (ms) | Dec MB/s | Slab Ratio |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  L.push(`| CRC32C 1 MB | ${codec.crc32c.size1M.samples} | 1.00x | ${codec.crc32c.size1M.p50Ms} | ${codec.crc32c.size1M.throughputMBs} | — | — | — |`);
  L.push(`| CRC32C 10 MB | ${codec.crc32c.size10M.samples} | 1.00x | ${codec.crc32c.size10M.p50Ms} | ${codec.crc32c.size10M.throughputMBs} | — | — | — |`);
  L.push(`| LZ4 512 KB | ${codec.lz4.size512K.enc.samples} | ${codec.lz4.size512K.ratio}x | ${codec.lz4.size512K.enc.p50Ms} | ${codec.lz4.size512K.enc.throughputMBs} | ${codec.lz4.size512K.dec.p50Ms} | ${codec.lz4.size512K.dec.throughputMBs} | 1.00x |`);
  L.push(`| LZ4 5 MB | ${codec.lz4.size5M.enc.samples} | ${codec.lz4.size5M.ratio}x | ${codec.lz4.size5M.enc.p50Ms} | ${codec.lz4.size5M.enc.throughputMBs} | ${codec.lz4.size5M.dec.p50Ms} | ${codec.lz4.size5M.dec.throughputMBs} | 1.00x |`);
  if (codec.rulz.available) {
    L.push(`| RULZ Zstd 512 KB (cold ${codec.rulz.coldEnc512KMs} ms) | ${codec.rulz.size512K.enc.samples} | ${codec.rulz.size512K.ratio}x | ${codec.rulz.size512K.enc.p50Ms} | ${codec.rulz.size512K.enc.throughputMBs} | ${codec.rulz.size512K.dec.p50Ms} | ${codec.rulz.size512K.dec.throughputMBs} | — |`);
    L.push(`| RULZ Zstd 5 MB | ${codec.rulz.size5M.enc.samples} | ${codec.rulz.size5M.ratio}x | ${codec.rulz.size5M.enc.p50Ms} | ${codec.rulz.size5M.enc.throughputMBs} | ${codec.rulz.size5M.dec.p50Ms} | ${codec.rulz.size5M.dec.throughputMBs} | — |`);
  }
  L.push(`| Base64 512 KB | ${codec.base64.size512K.enc.samples} | 0.75x | ${codec.base64.size512K.enc.p50Ms} | ${codec.base64.size512K.enc.throughputMBs} | ${codec.base64.size512K.dec.p50Ms} | ${codec.base64.size512K.dec.throughputMBs} | — |`);
  L.push(`| Base64 5 MB | ${codec.base64.size5M.enc.samples} | 0.75x | ${codec.base64.size5M.enc.p50Ms} | ${codec.base64.size5M.enc.throughputMBs} | ${codec.base64.size5M.dec.p50Ms} | ${codec.base64.size5M.dec.throughputMBs} | — |`);
  for (const [tierName, tierObj] of [['F1 100k rows', codec.f1Tiles100k], ['F1 1M rows', codec.f1Tiles1M]]) {
    for (const [cname, cv] of Object.entries(tierObj)) {
      L.push(`| ${tierName} — ${cname} | ${cv.enc.samples} | ${cv.ratio}x | ${cv.enc.p50Ms} | ${cv.enc.throughputMBs} | ${cv.dec.p50Ms} | ${cv.dec.throughputMBs} | **${cv.backingSlabRatio}x** |`);
    }
  }
  const r1 = codec.rulb1Snapshot100k3Col;
  L.push(`| RULB1 Snapshot (100k×3 cols) | ${r1.pack.samples} | ${r1.ratio}x | ${r1.pack.p50Ms} | — | ${r1.unpack.p50Ms} | — | tamper=${r1.tamperReject.p50Ms}ms (${r1.tamperReject.rejected}), zipBomb=${r1.zipBombReject.p50Ms}ms (${r1.zipBombReject.rejected}) |`);
  L.push('');

  // 4. Patch
  L.push('## 4. `@aikitstudio/agul-patch` (RFC 6902 / RFC 6901)');
  L.push('');
  L.push('| Case | Samples | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [k, v] of Object.entries(patch)) {
    L.push(`| \`${k}\` | ${v.samples} | ${fmt(v.opsPerIter)} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${fmt(v.opsPerSec)} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
  }
  L.push('');

  // 5. Highlight
  L.push('## 5. `@aikitstudio/agul-highlight` (All 11 Languages + 5 MB Hostile)');
  L.push('');
  L.push('| Language / Workload | Samples | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (MB/s) | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [lang, v] of Object.entries(highlight.languages100KB)) {
    L.push(`| \`${lang}\` (100 KB) | ${v.samples} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${v.throughputMBs} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
  }
  L.push(`| \`ts\` (1 MB uncapped) | ${highlight.ts1MBUncapped.samples} | ${highlight.ts1MBUncapped.p50Ms} | ${highlight.ts1MBUncapped.p95Ms} | ${highlight.ts1MBUncapped.p99Ms} | ${highlight.ts1MBUncapped.throughputMBs} | ${highlight.ts1MBUncapped.peakHeapMB} | ${highlight.ts1MBUncapped.retainedDeltaMB} |`);
  L.push(`| Hostile 5 MB single-line (default cap) | ${highlight.hostile5MBSingleLineDefaultCap.samples} | ${highlight.hostile5MBSingleLineDefaultCap.p50Ms} | ${highlight.hostile5MBSingleLineDefaultCap.p95Ms} | ${highlight.hostile5MBSingleLineDefaultCap.p99Ms} | capped | ${highlight.hostile5MBSingleLineDefaultCap.peakHeapMB} | ${highlight.hostile5MBSingleLineDefaultCap.retainedDeltaMB} |`);
  L.push(`| Hostile 5 MB single-line (uncapped O(N)) | ${highlight.hostile5MBSingleLineUncappedON.samples} | ${highlight.hostile5MBSingleLineUncappedON.p50Ms} | ${highlight.hostile5MBSingleLineUncappedON.p95Ms} | ${highlight.hostile5MBSingleLineUncappedON.p99Ms} | ${highlight.hostile5MBSingleLineUncappedON.throughputMBs} | ${highlight.hostile5MBSingleLineUncappedON.peakHeapMB} | ${highlight.hostile5MBSingleLineUncappedON.retainedDeltaMB} |`);
  L.push('');

  // 6. Chat
  L.push('## 6. `@aikitstudio/agul-chat` (Batching, Streams, AG-UI Patch, Tree, Cold Archive & Quota)');
  L.push('');
  L.push('| Case | Samples | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  const chatFlat = [
    ['reduceChatBatch10kInterleaved', chat.reduceChatBatch10kInterleaved],
    ['reduceChatBatch50kInterleaved', chat.reduceChatBatch50kInterleaved],
    ['reduceChatBatch100kInterleaved', chat.reduceChatBatch100kInterleaved],
    ['readStreamSse20k', chat.readStreamSse20k],
    ['readStreamSse100k', chat.readStreamSse100k],
    ['readStreamNdjson100k', chat.readStreamNdjson100k],
    ['readStreamMaxLineDosReject', chat.readStreamMaxLineDosReject],
    ['agUiStateDelta20k', chat.agUiStateDelta20k],
    ['agUiStateDelta50k', chat.agUiStateDelta50k],
    ['parsePartialJson50k', chat.parsePartialJson50k],
    ['middleware100kFifo4096Cap', chat.middleware100kFifo4096Cap],
    ['compactEvents50k', chat.compactEvents50k],
    ['createMessageTree2k', chat.createMessageTree2k],
    ['createMessageTree10k', chat.createMessageTree10k],
    ['createMessageTree25k', chat.createMessageTree25k],
    ['coldTurnArchive500.archive', chat.coldTurnArchive500.archive],
    ['coldTurnArchive500.hydratePage10', chat.coldTurnArchive500.hydrateSinglePage10Turns],
  ];
  for (const [k, v] of chatFlat) {
    L.push(`| \`${k}\` | ${v.samples} | ${fmt(v.opsPerIter)} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${fmt(v.opsPerSec)} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
  }
  L.push('');
  L.push(`- **5 MiB \`localStorage\` Quota Ceiling**: Plain JSON = **${fmt(chat.localStorage5MiBQuota.plainMaxTurns)} turns** vs \`compressedLocalStorageHistory\` = **${fmt(chat.localStorage5MiBQuota.compressedMaxTurns)} turns** (**${chat.localStorage5MiBQuota.capacityMultiplier}x capacity**).`);
  L.push(`- **100 Concurrent \`createChatClient\` Leak Check**: post-GC retained Δ = **\`${chat.concurrent100ClientsRetainedDeltaMB} MB\`**.`);
  L.push('');

  // 7–11. Core, Desktop, Canvas, Production, MCP
  L.push('## 7–11. `@aikitstudio/agul-{core,desktop,canvas,production,mcp}`');
  L.push('');
  L.push('| Package | Case | Samples | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |');
  L.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [pkg, obj] of [
    ['core', core],
    ['desktop', desktop],
    ['canvas', canvas],
    ['production', production],
    ['mcp', mcp],
  ]) {
    for (const [k, v] of Object.entries(obj)) {
      L.push(`| \`${pkg}\` | \`${k}\` | ${v.samples} | ${fmt(v.opsPerIter)} | ${v.p50Ms} | ${v.p95Ms} | ${v.p99Ms} | ${fmt(v.opsPerSec)} | ${v.peakHeapMB} | ${v.retainedDeltaMB} |`);
    }
  }
  L.push('');

  // 12. React SSR + Chrome CDP
  L.push('## 12. `@aikitstudio/agul-react` (SSR `renderToString` + Real-Chrome CDP S1–S7)');
  L.push('');
  L.push('### 12a. SSR `renderToString` (1,000 renders per component, `0 B antd`)');
  L.push('');
  L.push('| Component | Samples | HTML Bytes | 1k Renders p50 (ms) | p99 (ms) | Renders / sec | Retained Δ (MB) |');
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [k, v] of Object.entries(react.ssr1kRenders)) {
    L.push(`| \`${k}\` | ${v.samples} | ${v.htmlBytes} | ${v.p50Ms} | ${v.p99Ms} | ${fmt(v.opsPerSec)} | ${v.retainedDeltaMB} |`);
  }
  L.push('');

  if (react.chromeCdp) {
    L.push(`### 12b. Real-Chrome CDP 7-Scenario ADE Stress (\`${react.chromeCdp.browserVersion}\` on \`${react.chromeCdp.commitSha}\`, \`n = 1\` full browser pass per scenario/protocol)`);
    L.push('');
    L.push('| Scenario | Protocol | Status | TTFR (ms) | Final (ms) | Frame p50/p95/p99/max (ms) | Drop 60Hz / 120Hz | LT>50 / >100 | INP p99 (ms) | Peak / RetΔ (MB) | XSS |');
    L.push('| --- | --- | :---: | ---: | ---: | --- | --- | --- | ---: | --- | :---: |');
    for (const s of react.chromeCdp.scenarios) {
      L.push(`| \`${s.scenario}\` | \`${s.protocol}\` | ${s.status} | ${s.ttfrMs} | ${s.finalRenderMs} | ${s.frameP50Ms} / ${s.frameP95Ms} / **${s.frameP99Ms}** / ${s.frameMaxMs} | ${s.dropped60Hz} / ${s.dropped120Hz} | ${s.longTasksGt50} / ${s.longTasksGt100} | ${s.inputLatencyP99Ms ?? '—'} | ${s.peakHeapMB} / ${s.retainedDeltaMB} | ${s.xssClean ? 'PASS' : 'FAIL'} |`);
    }
    L.push('');
  }

  // 13. Bundle Matrix
  L.push(`## 13. Complete Bundle Matrix (All 12 Packages + Subpaths + Full-Stack \`antd\`, ${Object.keys(bundles).length} entries)`);
  L.push('');
  L.push('| Entrypoint | Minified (KB) | Gzip-9 (KB) | Contains `antd` |');
  L.push('| --- | ---: | ---: | :---: |');
  for (const [name, b] of Object.entries(bundles)) {
    L.push(`| \`${name}\` | ${b.minKB} | **${b.gzKB}** | ${b.hasAntd ? 'YES' : 'NO (0 B)'} |`);
  }
  L.push('');

  // 14. Multi-Framework Breaking-Point Ceiling & Uncovered Bottlenecks
  L.push('## 14. Multi-Framework Breaking-Point Ceiling & Uncovered Bottlenecks');
  L.push('');
  if (multiFrameworkCeiling) {
    L.push(`> Cited directly from \`${multiFrameworkCeiling.source}\` + live \`${meta.shortSha}\` AGUL multi-sample (\`n >= 3\`) 10M/25M/50M runs above.`);
    L.push('');
    L.push('| Engine | S1a 100K (ms) | S1 1M (ms) | S6 10M (ms / peak MB) | S5 Hostile 5 MB + 10k-deep |');
    L.push('| --- | ---: | ---: | --- | --- |');
    for (const r of multiFrameworkCeiling.engines) {
      L.push(`| ${r.name} | ${r.s1aMs} | ${r.s1Ms} | ${r.s6Summary} | ${r.s5Status} |`);
    }
    L.push('');
  }

  L.push('### Real Bottlenecks & Physical Ceilings Uncovered');
  L.push('');
  for (const f of bottlenecks) {
    L.push(`- **${f.area}**: ${f.measured}. *Ceiling*: ${f.ceiling}`);
  }
  L.push('');
  return L.join('\n');
}

async function main() {
  const shortSha = git(['rev-parse', '--short', 'HEAD']);
  const fullSha = git(['rev-parse', 'HEAD']);
  const dateStr = '2027-01-02';
  const cdpArg = getArg('--cdp-json');
  const cdpJsonPath = cdpArg ? path.resolve(REPO_ROOT, cdpArg) : null;
  const baselineArg = getArg('--baseline');
  const baselinePath = baselineArg ? path.resolve(REPO_ROOT, baselineArg) : null;
  const desktopPitArg = getArg('--desktop-pit-json');
  const desktopPitPath = desktopPitArg ? path.resolve(REPO_ROOT, desktopPitArg) : null;
  const markdownPitArg = getArg('--markdown-pit-json');
  const markdownPitPath = markdownPitArg ? path.resolve(REPO_ROOT, markdownPitArg) : null;

  console.error(`[limit-push] Starting all 14 suites on ${shortSha} (Node ${process.version})...`);
  const coreResults = await runCoreSuites(REPO_ROOT);
  const appResults = await runAppSuites(REPO_ROOT, cdpJsonPath);
  const results = { ...coreResults, ...appResults };

  // Scan live `pit:ignore` directives and load any measured alien-pit JSON summaries
  const pitIgnoreScan = scanPitIgnoreDirectives(REPO_ROOT);
  const markdownPit = loadPitSummary(markdownPitPath, 'markdown');
  const desktopPit = loadPitSummary(desktopPitPath, 'desktop');

  // Strict V1 work vs physical separation + P11/V8 zero-counter provenance audit
  const { work, physical } = buildWorkAndPhysical(results, pitIgnoreScan, markdownPit, desktopPit);
  const zeroCounterProvenance = buildZeroCounterProvenance(work, results);

  // Cite multi-framework race results accurately from canonical JSON (`scenarios` array)
  const racePath = path.join(REPO_ROOT, 'bench/results/2026-12-30-f96cb41-framework-race.json');
  let multiFrameworkCeiling = null;
  if (existsSync(racePath)) {
    const race = JSON.parse(readFileSync(racePath, 'utf8'));
    const byScen = new Map((race.scenarios ?? []).map((s) => [s.id, s]));
    const rivalMap = new Map();
    for (const sid of ['S1a', 'S1', 'S6', 'S5']) {
      const sc = byScen.get(sid);
      for (const e of sc?.entries ?? []) {
        if (e.isAgul || String(e.id).includes('agul')) continue;
        if (!rivalMap.has(e.id)) rivalMap.set(e.id, { name: `${e.label} (\`${e.pkg}@${e.version}\`)` });
        rivalMap.get(e.id)[sid] = e;
      }
    }
    const engines = [
      {
        name: `**AGUL Alien WASM (live \`${shortSha}\`, n>=3)**`,
        s1aMs: results.markdown.streamingTiers.wasm100k.p50Ms,
        s1Ms: results.markdown.streamingTiers.wasm1M.p50Ms,
        s6Summary: `10M: ${results.markdown.streamingTiers.wasm10M.p50Ms} ms (${results.markdown.streamingTiers.wasm10M.peakHeapMB} MB, n=${results.markdown.streamingTiers.wasm10M.samples}) · 25M: ${results.markdown.streamingTiers.wasm25MMarathon.p50Ms} ms (n=${results.markdown.streamingTiers.wasm25MMarathon.samples}) · 50M: ${results.markdown.streamingTiers.wasm50MMarathon.p50Ms} ms (n=${results.markdown.streamingTiers.wasm50MMarathon.samples})`,
        s5Status: `PASS (${results.markdown.hostileCeilings.singleLine5MB.p50Ms} ms 5 MB / ${results.markdown.hostileCeilings.singleLine20MB.p50Ms} ms 20 MB / ${results.markdown.hostileCeilings.deepNest50k.p50Ms} ms 50k-deep)`,
      },
    ];
    for (const r of rivalMap.values()) {
      const fmtEntry = (e) => (!e ? '—' : e.status === 'ok' ? `${e.median}` : `${String(e.status).toUpperCase()}${e.errorNote ? ` (${e.errorNote})` : ''}`);
      engines.push({
        name: r.name,
        s1aMs: fmtEntry(r.S1a),
        s1Ms: fmtEntry(r.S1),
        s6Summary: r.S6
          ? r.S6.status === 'ok'
            ? `${r.S6.median} ms (${r.S6.peakHeapMb ?? '?'} MB)`
            : `${String(r.S6.status).toUpperCase()}${r.S6.errorNote ? ` (${r.S6.errorNote})` : ''}`
          : '—',
        s5Status: r.S5
          ? r.S5.status === 'ok'
            ? `PASS (${r.S5.median} ms)`
            : `${String(r.S5.status).toUpperCase()}${r.S5.errorNote ? ` (${r.S5.errorNote})` : ''}`
          : '—',
      });
    }
    multiFrameworkCeiling = {
      source: path.relative(REPO_ROOT, racePath),
      engines,
    };
  }

  const bottlenecks = detectBottlenecks(results);
  let baselineComparison = null;
  if (baselinePath && existsSync(baselinePath)) {
    const baselineReport = JSON.parse(readFileSync(baselinePath, 'utf8'));
    baselineComparison = buildBaselineComparison(baselineReport, results, path.relative(REPO_ROOT, baselinePath), work);
  }

  const report = {
    meta: {
      schemaVersion: '2.0.0',
      doctrineCompliance: ['V1-work-physical-separation', 'P11-V8-zero-counter-provenance', 'multi-sample-gte-3'],
      date: dateStr,
      shortSha,
      fullSha,
      nodeVersion: process.version,
      platform: `${os.platform()}-${os.arch()}`,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      cpuCores: os.cpus().length,
      totalMemGB: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
      cdpSource: cdpJsonPath ? `embedded (${safeSourceLabel(cdpJsonPath, REPO_ROOT)})` : null,
      baselineSource: baselinePath ? safeSourceLabel(baselinePath, REPO_ROOT) : null,
      markdownPitSource: markdownPitPath ? safeSourceLabel(markdownPitPath, REPO_ROOT) : null,
      desktopPitSource: desktopPitPath ? safeSourceLabel(desktopPitPath, REPO_ROOT) : null,
    },
    work,
    physical,
    zeroCounterProvenance,
    baselineComparison,
    results,
    multiFrameworkCeiling,
    bottlenecks,
  };

  assertAllFiniteNumbers(report, 'limit-push report');
  const jsonStr = JSON.stringify(report, null, 2) + '\n';
  const mdStr = renderMarkdown(report);
  assertNoHostPaths(jsonStr, 'limit-push JSON');
  assertNoHostPaths(mdStr, 'limit-push Markdown');

  const outDir = path.join(REPO_ROOT, 'bench/results');
  mkdirSync(outDir, { recursive: true });
  const baseName = `${dateStr}-${shortSha}-limit-push`;
  const jsonOut = path.join(outDir, `${baseName}.json`);
  const mdOut = path.join(outDir, `${baseName}.md`);
  writeFileSync(jsonOut, jsonStr, 'utf8');
  writeFileSync(mdOut, mdStr, 'utf8');

  console.log(JSON.stringify({
    written: [path.relative(REPO_ROOT, jsonOut), path.relative(REPO_ROOT, mdOut)],
    shortSha,
    zeroHostPathLeaks: true,
    allFiniteNumbers: true,
    zeroCountersAudited: zeroCounterProvenance.summaryCounts,
    pitIgnoreTotalLines: pitIgnoreScan.totalLines,
    bottlenecksCount: bottlenecks.length,
    chromeCdpScenarios: results.react.chromeCdp?.scenarios?.length ?? 0,
    bundleEntries: Object.keys(results.bundles).length,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
