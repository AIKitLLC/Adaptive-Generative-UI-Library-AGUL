/**
 * 10-Competitor x 30-Axis Multi-Level Weighted Benchmark Rubric (7-AXIS + SKY/SSOT Aligned)
 *
 * Structure: 6 Levels x 5 Axes = 30 Axes, each scored 0..100 points (3,000 raw points max).
 * Level weights sum strictly to 10,000 bps (1.0000) -> 100.00 weighted composite score.
 * Every cell carries explicit measurementType + measuredValue + evidence provenance.
 */

export const LEVELS = [
  {
    id: 'L1',
    name: 'Architecture & Zero-Dep Composability',
    weightBps: 1800, // 18.0%
    sevenAxis: ['ARCH', 'RULES'],
    axes: [
      { id: 'A1.1', name: 'Direct Runtime Dependencies', weightBps: 360, sevenAxis: ['ARCH', 'RULES'] },
      { id: 'A1.2', name: 'Transitive Install Footprint (pkgs & MB)', weightBps: 360, sevenAxis: ['ARCH', 'RULES'] },
      { id: 'A1.3', name: 'Production Bundle Size (esbuild min+gz KB)', weightBps: 360, sevenAxis: ['PERF', 'ARCH'] },
      { id: 'A1.4', name: 'Headless & Non-React / Edge Portability', weightBps: 360, sevenAxis: ['ARCH', 'WHY'] },
      { id: 'A1.5', name: 'Modular Leaf Subpaths & sideEffects:false', weightBps: 360, sevenAxis: ['ARCH', 'RULES'] },
    ],
  },
  {
    id: 'L2',
    name: 'Streaming Core Speed & Complexity',
    weightBps: 2000, // 20.0%
    sevenAxis: ['PERF', 'GOALS'],
    axes: [
      { id: 'A2.1', name: '100k-Token Streaming Parse / State Throughput', weightBps: 400, sevenAxis: ['PERF', 'GOALS'] },
      { id: 'A2.2', name: '1M-Token O(delta) Complexity Scaling', weightBps: 400, sevenAxis: ['PERF', 'ARCH'] },
      { id: 'A2.3', name: 'Tail Latency p99 (us/tok & Reducer)', weightBps: 400, sevenAxis: ['PERF', 'GOALS'] },
      { id: 'A2.4', name: '10k-Tool / 20-Agent Concurrency Throughput', weightBps: 400, sevenAxis: ['PERF', 'GOALS'] },
      { id: 'A2.5', name: 'Cold-Start & WASM Initialization Latency', weightBps: 400, sevenAxis: ['PERF', 'WHY'] },
    ],
  },
  {
    id: 'L3',
    name: 'Memory Footprint, Compression & Flat Heap',
    weightBps: 1800, // 18.0%
    sevenAxis: ['PERF', 'ARCH'],
    axes: [
      { id: 'A3.1', name: 'Peak Memory & Bounded WASM Linear Cap', weightBps: 360, sevenAxis: ['PERF', 'ARCH'] },
      { id: 'A3.2', name: 'Post-Session Leak Delta & Bounded Caches', weightBps: 360, sevenAxis: ['PERF', 'SEC'] },
      { id: 'A3.3', name: 'Allocation Efficiency & Zero-Regex/Slab Hygiene', weightBps: 360, sevenAxis: ['PERF', 'ARCH'] },
      { id: 'A3.4', name: 'Built-in LZ4 / Zstd / F1 Columnar Compression', weightBps: 360, sevenAxis: ['PERF', 'ARCH'] },
      { id: 'A3.5', name: '5 MiB localStorage Amplification & Cold Archive', weightBps: 360, sevenAxis: ['PERF', 'GOALS'] },
    ],
  },
  {
    id: 'L4',
    name: 'Browser Frame Smoothness & UX',
    weightBps: 1600, // 16.0%
    sevenAxis: ['PERF', 'GOALS', 'WHY'],
    axes: [
      { id: 'A4.1', name: '60 Hz Frame p99 & rAF Coalescing Architecture', weightBps: 320, sevenAxis: ['PERF', 'GOALS'] },
      { id: 'A4.2', name: 'Zero Long Tasks (>50/100ms) & Virtualization', weightBps: 320, sevenAxis: ['PERF', 'GOALS'] },
      { id: 'A4.3', name: 'Streaming Input Latency (INP) & Keystroke Isolation', weightBps: 320, sevenAxis: ['PERF', 'WHY'] },
      { id: 'A4.4', name: 'TTFR & Final Render Latency', weightBps: 320, sevenAxis: ['PERF', 'WHY'] },
      { id: 'A4.5', name: 'Mobile 4x CPU Throttle Frame & INP Resilience', weightBps: 320, sevenAxis: ['PERF', 'GOALS'] },
    ],
  },
  {
    id: 'L5',
    name: 'Security, Hostile Resilience & Formal Assurance',
    weightBps: 1600, // 16.0%
    sevenAxis: ['SEC', 'RULES'],
    axes: [
      { id: 'A5.1', name: 'Zero Raw HTML / Unsafe DOM Sinks & XSS Immunity', weightBps: 320, sevenAxis: ['SEC', 'RULES'] },
      { id: 'A5.2', name: 'URL Scheme & Custom-Tag Attribute Sanitization', weightBps: 320, sevenAxis: ['SEC', 'RULES'] },
      { id: 'A5.3', name: 'Hostile Input Survival (10k Nesting + 5 MB Line)', weightBps: 320, sevenAxis: ['SEC', 'PERF'] },
      { id: 'A5.4', name: 'Wire Integrity (CRC32C), Zip-Bomb & Proto-Key Guards', weightBps: 320, sevenAxis: ['SEC', 'RULES'] },
      { id: 'A5.5', name: 'Formal Lean 4 Proof, Zero-Import WASM & Mutation Gate', weightBps: 320, sevenAxis: ['SEC', 'GATES'] },
    ],
  },
  {
    id: 'L6',
    name: 'Protocol Breadth, GenUI & Engineering Gates',
    weightBps: 1200, // 12.0%
    sevenAxis: ['WHY', 'GOALS', 'GATES'],
    axes: [
      { id: 'A6.1', name: 'Multi-Protocol Interop (AI SDK, AG-UI, MCP, SSE)', weightBps: 240, sevenAxis: ['WHY', 'ARCH'] },
      { id: 'A6.2', name: 'OpenAPI/Schema CRUD + Chat + Analytics Unification', weightBps: 240, sevenAxis: ['WHY', 'GOALS'] },
      { id: 'A6.3', name: 'HITL Tool Approvals & Interrupt/Resume State Machine', weightBps: 240, sevenAxis: ['GOALS', 'SEC'] },
      { id: 'A6.4', name: 'Automated Test / E2E / Rust-Interop / Mutation Depth', weightBps: 240, sevenAxis: ['GATES', 'RULES'] },
      { id: 'A6.5', name: 'Permissive License, .d.ts Packaging & Maintenance', weightBps: 240, sevenAxis: ['GATES', 'RULES'] },
    ],
  },
];

export const ALL_AXES = LEVELS.flatMap((l) => l.axes.map((a) => ({ ...a, levelId: l.id, levelName: l.name })));

export function assertRubricIntegrity() {
  if (LEVELS.length !== 6) throw new Error(`Expected 6 levels, got ${LEVELS.length}`);
  if (ALL_AXES.length !== 30) throw new Error(`Expected 30 axes, got ${ALL_AXES.length}`);
  const levelSum = LEVELS.reduce((s, l) => s + l.weightBps, 0);
  const axisSum = ALL_AXES.reduce((s, a) => s + a.weightBps, 0);
  if (levelSum !== 10000) throw new Error(`Level weight sum must be 10000 bps, got ${levelSum}`);
  if (axisSum !== 10000) throw new Error(`Axis weight sum must be 10000 bps, got ${axisSum}`);
  for (const l of LEVELS) {
    if (l.axes.length !== 5) throw new Error(`Level ${l.id} must have 5 axes`);
    const sub = l.axes.reduce((s, a) => s + a.weightBps, 0);
    if (sub !== l.weightBps) throw new Error(`Level ${l.id} axis sum ${sub} !== ${l.weightBps}`);
  }
}

export const r2 = (n) => Math.round(n * 100) / 100;
export const clamp100 = (n) => r2(Math.max(0, Math.min(100, n)));

/**
 * Continuous monotonic lower-is-better scorer (0..100):
 * <= best -> 100, >= worst -> 0, linear (or log-linear when logScale=true) between.
 */
export function lowerBetter(value, best, worst, logScale = false) {
  if (!Number.isFinite(value)) return 0;
  if (value <= best) return 100;
  if (value >= worst) return 0;
  if (logScale && best > 0 && value > 0) {
    const t = (Math.log10(value) - Math.log10(best)) / (Math.log10(worst) - Math.log10(best));
    return clamp100(100 * (1 - t));
  }
  return clamp100(100 * (1 - (value - best) / (worst - best)));
}

/**
 * Continuous monotonic higher-is-better scorer (0..100):
 * >= best -> 100, <= worst -> 0, linear between.
 */
export function higherBetter(value, worst, best) {
  if (!Number.isFinite(value)) return 0;
  if (value >= best) return 100;
  if (value <= worst) return 0;
  return clamp100(100 * ((value - worst) / (best - worst)));
}

export function gradeFor(weightedScore) {
  if (weightedScore >= 90) return 'S';
  if (weightedScore >= 85) return 'A+';
  if (weightedScore >= 80) return 'A';
  if (weightedScore >= 70) return 'B+';
  if (weightedScore >= 60) return 'B';
  if (weightedScore >= 50) return 'C';
  if (weightedScore >= 35) return 'D';
  return 'F';
}

/**
 * Scores a single evaluated target record (producing 30 cells, 6 level summaries,
 * raw /3000 total, weighted /100.00 composite, and in-scope specialty mean).
 */
export function scoreTarget(target) {
  assertRubricIntegrity();
  const cells = {};

  for (const axis of ALL_AXES) {
    const cell = target.axisResults[axis.id];
    if (!cell) throw new Error(`Missing axis ${axis.id} for target ${target.slug}`);
    const score = clamp100(cell.score);
    const weightedPts = Number(((score * axis.weightBps) / 10000).toFixed(4));
    cells[axis.id] = {
      id: axis.id,
      levelId: axis.levelId,
      name: axis.name,
      weightBps: axis.weightBps,
      sevenAxis: axis.sevenAxis,
      score,
      weightedPts,
      measurementType: cell.measurementType,
      measuredValue: cell.measuredValue,
      evidence: cell.evidence,
    };
  }

  const levels = LEVELS.map((l) => {
    const axisList = l.axes.map((a) => cells[a.id]);
    const rawSum = r2(axisList.reduce((s, c) => s + c.score, 0));
    const levelMean = r2(rawSum / 5);
    const weightedContribution = Number(axisList.reduce((s, c) => s + c.weightedPts, 0).toFixed(4));
    return {
      id: l.id,
      name: l.name,
      weightBps: l.weightBps,
      sevenAxis: l.sevenAxis,
      rawSum,
      maxRaw: 500,
      levelMean,
      weightedContribution,
      axes: axisList,
    };
  });

  const rawTotal = r2(levels.reduce((s, l) => s + l.rawSum, 0));
  const weightedScore = r2(levels.reduce((s, l) => s + l.weightedContribution, 0));
  const inScopeCells = Object.values(cells).filter((c) => c.measurementType !== 'not-provided');
  const inScopeMean = inScopeCells.length > 0
    ? r2(inScopeCells.reduce((s, c) => s + c.score, 0) / inScopeCells.length)
    : 0;

  return {
    slug: target.slug,
    name: target.name,
    pkg: target.pkg,
    version: target.version,
    category: target.category,
    license: target.license,
    rawTotal,
    maxRaw: 3000,
    weightedScore,
    grade: gradeFor(weightedScore),
    inScopeAxisCount: inScopeCells.length,
    inScopeMean,
    levels,
    cells,
  };
}
