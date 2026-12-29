import type { FullBenchReport } from '../../ade-stress/src/report.js';
import type { BrowserScenarioResult } from '../../ade-stress/src/browser-runner.js';
import type { NodeScenarioResult } from '../../ade-stress/src/node-runner.js';
import type { PackageBundleSize } from '../../ade-stress/src/bundle-size.js';
import type { AllProbesResult } from './probes.js';
import {
  formatAnchors,
  higherIsBetterPiecewise,
  lowerIsBetterPiecewise,
  ratioScore,
  round2,
  round3,
  weightedScore,
  type Anchor,
  type AxisResult,
  type LevelResult,
  type SubScore,
} from './scoring-math.js';

function nodePair(report: FullBenchReport, scenario: string): NodeScenarioResult[] {
  return report.nodeResults.filter((r) => r.scenario === scenario);
}

function browserPair(report: FullBenchReport, scenario: string): BrowserScenarioResult[] {
  return report.browserResults.filter((r) => r.scenario === scenario);
}

function worstOf(values: number[], fallback = Infinity): number {
  return values.length === 0 ? fallback : Math.max(...values);
}

function meanOf(values: number[], fallback = 0): number {
  return values.length === 0 ? fallback : values.reduce((a, b) => a + b, 0) / values.length;
}

function buildAxis(
  id: string,
  level: number,
  name: string,
  summaryMetric: string,
  formula: string,
  source: string,
  components: SubScore[],
): AxisResult {
  return {
    id,
    level,
    name,
    score: weightedScore(components),
    maxScore: 100,
    summaryMetric,
    formula,
    source,
    components,
  };
}

function scoreFrameScenario(
  id: string,
  name: string,
  runs: BrowserScenarioResult[],
  source: string,
  frameAnchors: readonly Anchor[],
  dropAnchors: readonly Anchor[],
): AxisResult {
  const worstP99 = worstOf(runs.map((r) => r.frameTimeMs.p99));
  const worstDrop60 = worstOf(runs.map((r) => r.droppedFrames60Hz));
  const worstLtPenalty = worstOf(runs.map((r) => r.longTasksOver50ms + 3 * r.longTasksOver100ms));
  const worstLt50 = worstOf(runs.map((r) => r.longTasksOver50ms), 0);
  const worstLt100 = worstOf(runs.map((r) => r.longTasksOver100ms), 0);
  const ltAnchors: Anchor[] = [
    [0, 100],
    [1, 70],
    [3, 40],
    [10, 0],
  ];
  const anyTimeout = runs.some((r) => r.timedOut) || runs.length === 0;
  const p99Score = anyTimeout ? 0 : lowerIsBetterPiecewise(worstP99, frameAnchors);
  const dropScore = anyTimeout ? 0 : lowerIsBetterPiecewise(worstDrop60, dropAnchors);
  const ltScore = anyTimeout ? 0 : lowerIsBetterPiecewise(worstLtPenalty, ltAnchors);

  return buildAxis(
    id,
    3,
    name,
    `p99=${worstP99}ms, drop60=${worstDrop60}, LT>50=${worstLt50}, LT>100=${worstLt100}`,
    '45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100)',
    source,
    [
      {
        label: 'Worst frame p99',
        weight: 0.45,
        raw: worstP99,
        unit: 'ms',
        score: p99Score,
        formula: formatAnchors(frameAnchors, 'ms'),
      },
      {
        label: 'Worst dropped 60Hz frames',
        weight: 0.35,
        raw: worstDrop60,
        unit: 'frames',
        score: dropScore,
        formula: formatAnchors(dropAnchors),
      },
      {
        label: 'Worst long-task penalty',
        weight: 0.2,
        raw: worstLtPenalty,
        unit: 'pts',
        score: ltScore,
        formula: formatAnchors(ltAnchors),
      },
    ],
  );
}

function findBundle(bundles: PackageBundleSize[], prefix: string): PackageBundleSize | undefined {
  return bundles.find((b) => b.packageName === prefix || b.packageName.startsWith(prefix));
}

export function computeAll36Axes(
  stress: FullBenchReport,
  probes: AllProbesResult,
  stressSourceLabel: string,
): LevelResult[] {
  const s1Node = nodePair(stress, 's1-long-reply');
  const s2Node = nodePair(stress, 's2-multi-file-edit');
  const s3Node = nodePair(stress, 's3-tool-storm');
  const s5Node = nodePair(stress, 's5-hostile-input');
  const s6Node = nodePair(stress, 's6-marathon');
  const s7Node = nodePair(stress, 's7-mobile-profile');

  // ==================== LEVEL 1: Parser & Streaming Throughput ====================
  const l1_1Anchors: Anchor[] = [
    [0.15, 100],
    [0.5, 90],
    [2.0, 70],
    [10.0, 30],
    [50.0, 0],
  ];
  const s1ParseP50 = worstOf(s1Node.map((r) => r.parseUsPerToken.p50));
  const l1_1 = buildAxis(
    'L1.1',
    1,
    '1M-tok Parse p50 (µs/tok)',
    `worst p50=${s1ParseP50} µs/tok (${s1Node.map((r) => `${r.protocol}:${r.parseUsPerToken.p50}`).join(', ')})`,
    `piecewise(${formatAnchors(l1_1Anchors, 'µs')})`,
    `${stressSourceLabel} (node s1-long-reply)`,
    [
      {
        label: 'Worst s1 parse p50',
        weight: 1,
        raw: s1ParseP50,
        unit: 'µs/tok',
        score: lowerIsBetterPiecewise(s1ParseP50, l1_1Anchors),
        formula: formatAnchors(l1_1Anchors, 'µs'),
      },
    ],
  );

  const l1_2Anchors: Anchor[] = [
    [0.5, 100],
    [1.5, 92],
    [3.0, 82],
    [10.0, 50],
    [50.0, 0],
  ];
  const s1ParseP99 = worstOf(s1Node.map((r) => r.parseUsPerToken.p99));
  const l1_2 = buildAxis(
    'L1.2',
    1,
    '1M-tok Parse p99 (µs/tok)',
    `worst p99=${s1ParseP99} µs/tok (${s1Node.map((r) => `${r.protocol}:${r.parseUsPerToken.p99}`).join(', ')})`,
    `piecewise(${formatAnchors(l1_2Anchors, 'µs')})`,
    `${stressSourceLabel} (node s1-long-reply)`,
    [
      {
        label: 'Worst s1 parse p99',
        weight: 1,
        raw: s1ParseP99,
        unit: 'µs/tok',
        score: lowerIsBetterPiecewise(s1ParseP99, l1_2Anchors),
        formula: formatAnchors(l1_2Anchors, 'µs'),
      },
    ],
  );

  const coreRatioAnchors: Anchor[] = [
    [1.1, 100],
    [1.5, 90],
    [2.0, 75],
    [4.0, 35],
    [10.0, 0],
  ];
  const allRatioAnchors: Anchor[] = [
    [1.5, 100],
    [2.0, 88],
    [4.0, 55],
    [10.0, 20],
    [20.0, 0],
  ];
  const s1s6WorstRatio = worstOf([...s1Node, ...s6Node].map((r) => r.complexity.lateToEarlyRatio));
  const allNodeODeltaCount = stress.nodeResults.filter((r) => r.complexity.isODelta).length;
  const allNodeTotal = stress.nodeResults.length;
  const allNodeWorstRatio = worstOf(stress.nodeResults.map((r) => r.complexity.lateToEarlyRatio));
  const l1_3 = buildAxis(
    'L1.3',
    1,
    'O(delta) Late/Early Scaling Ratio',
    `S1/S6 worst=${s1s6WorstRatio}x, all=${allNodeODeltaCount}/${allNodeTotal} O(delta), max=${allNodeWorstRatio}x`,
    '50% S1/S6 worst ratio + 30% all-scenario O(delta) pass rate + 20% global worst ratio',
    `${stressSourceLabel} (node all 14 runs)`,
    [
      {
        label: 'S1/S6 worst late/early ratio',
        weight: 0.5,
        raw: s1s6WorstRatio,
        unit: 'x',
        score: lowerIsBetterPiecewise(s1s6WorstRatio, coreRatioAnchors),
        formula: formatAnchors(coreRatioAnchors, 'x'),
      },
      {
        label: 'All-scenario O(delta) pass fraction',
        weight: 0.3,
        raw: `${allNodeODeltaCount}/${allNodeTotal}`,
        score: ratioScore(allNodeODeltaCount, allNodeTotal),
        formula: '100 * passed / total',
      },
      {
        label: 'Global worst late/early ratio',
        weight: 0.2,
        raw: allNodeWorstRatio,
        unit: 'x',
        score: lowerIsBetterPiecewise(allNodeWorstRatio, allRatioAnchors),
        formula: formatAnchors(allRatioAnchors, 'x'),
      },
    ],
  );

  const s1WallAnchors: Anchor[] = [
    [250, 100],
    [400, 90],
    [600, 76],
    [1000, 50],
    [3000, 0],
  ];
  const s1ParseMsAnchors: Anchor[] = [
    [50, 100],
    [100, 88],
    [160, 74],
    [350, 40],
    [1000, 0],
  ];
  const s1WorstWall = round2(worstOf(s1Node.map((r) => r.wallMs)));
  const s1WorstParseMs = round2(worstOf(s1Node.map((r) => r.totalParseMs)));
  const l1_4 = buildAxis(
    'L1.4',
    1,
    '1M-tok Wall & Parse Time (Alien WASM)',
    `wall=${s1WorstWall}ms, totalParse=${s1WorstParseMs}ms`,
    '60% worst s1 wallMs + 40% worst s1 totalParseMs',
    `${stressSourceLabel} (node s1-long-reply)`,
    [
      {
        label: 'Worst s1 wall ms',
        weight: 0.6,
        raw: s1WorstWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s1WorstWall, s1WallAnchors),
        formula: formatAnchors(s1WallAnchors, 'ms'),
      },
      {
        label: 'Worst s1 totalParse ms',
        weight: 0.4,
        raw: s1WorstParseMs,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s1WorstParseMs, s1ParseMsAnchors),
        formula: formatAnchors(s1ParseMsAnchors, 'ms'),
      },
    ],
  );

  const p1 = probes.parserEquivAndLean;
  const s7WallAnchors: Anchor[] = [
    [35, 100],
    [55, 90],
    [80, 78],
    [150, 50],
    [500, 0],
  ];
  const jsStandaloneAnchors: Anchor[] = [
    [15, 100],
    [35, 90],
    [65, 78],
    [150, 45],
    [400, 0],
  ];
  const s7WorstWall = round2(worstOf(s7Node.map((r) => r.wallMs)));
  const l1_5 = buildAxis(
    'L1.5',
    1,
    'Hermes JS Fallback Parity & 200k-tok Wall',
    `parity=${p1.wasmJsParityPassed}/${p1.fuzzCasesTotal}, S7 JS-only=${s7WorstWall}ms, standalone JS=${p1.js200kWallMs}ms (${p1.jsToWasmRatio}x WASM)`,
    '40% WASM==JS parity + 35% S7 JS-only 200k wallMs + 25% standalone JS 200k wallMs',
    `${stressSourceLabel} (node s7) + live Hermes JS probe`,
    [
      {
        label: 'WASM vs JS bit-for-bit parity',
        weight: 0.4,
        raw: `${p1.wasmJsParityPassed}/${p1.fuzzCasesTotal}`,
        score: ratioScore(p1.wasmJsParityPassed, p1.fuzzCasesTotal),
        formula: '100 * matched / 60',
      },
      {
        label: 'S7 JS-only 200k wall ms',
        weight: 0.35,
        raw: s7WorstWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s7WorstWall, s7WallAnchors),
        formula: formatAnchors(s7WallAnchors, 'ms'),
      },
      {
        label: 'Standalone JS parser 200k wall ms',
        weight: 0.25,
        raw: p1.js200kWallMs,
        unit: 'ms',
        score: lowerIsBetterPiecewise(p1.js200kWallMs, jsStandaloneAnchors),
        formula: formatAnchors(jsStandaloneAnchors, 'ms'),
      },
    ],
  );

  const fuzzCombinedPassed = p1.fuzzWasmPassed + p1.fuzzJsPassed;
  const fuzzCombinedTotal = p1.fuzzCasesTotal * 2;
  const leanStaticScore =
    (p1.leanFileExists && p1.leanRequiredTheoremsPresent ? 40 : 0) +
    (p1.leanSorryCount === 0 && p1.leanAxiomCount === 0 ? 40 : 0) +
    (p1.leanCliAvailable ? (p1.leanCliPassed ? 20 : 0) : 10);
  const l1_6 = buildAxis(
    'L1.6',
    1,
    'Incremental==Full Fuzz Equiv & Lean 4 Proof',
    `fuzz=${fuzzCombinedPassed}/${fuzzCombinedTotal}, Lean theorems=${p1.leanTheoremsFound.length}, sorry=${p1.leanSorryCount}, leanCLI=${p1.leanCliAvailable ? (p1.leanCliPassed ? 'PASS' : 'FAIL') : 'N/A'}`,
    '50% 60-seed WASM+JS fuzz equivalence + 50% Lean 4 proof (theorems, 0-sorry/0-axiom, CLI verify)',
    'live fuzz probe + packages/markdown/proofs/IncrementalEquiv.lean',
    [
      {
        label: 'Incremental==Full fuzz (WASM+JS)',
        weight: 0.5,
        raw: `${fuzzCombinedPassed}/${fuzzCombinedTotal}`,
        score: ratioScore(fuzzCombinedPassed, fuzzCombinedTotal),
        formula: '100 * passed / 120',
      },
      {
        label: 'Lean 4 proof verification',
        weight: 0.5,
        raw: `theorems=${p1.leanTheoremsFound.length}, sorry=${p1.leanSorryCount}, cli=${p1.leanCliAvailable ? p1.leanCliPassed : 'unavailable'}`,
        score: leanStaticScore,
        formula: '40 required theorems + 40 zero sorry/axiom + 20 lean CLI (10 if CLI absent)',
      },
    ],
  );

  // ==================== LEVEL 2: Chat State & Transport Engine ====================
  const s3WallAnchors: Anchor[] = [
    [40, 100],
    [65, 90],
    [100, 76],
    [150, 58],
    [400, 0],
  ];
  const s3WorstWall = round2(worstOf(s3Node.map((r) => r.wallMs)));
  const s3MeanWall = round2(meanOf(s3Node.map((r) => r.wallMs), Infinity));
  const l2_1 = buildAxis(
    'L2.1',
    2,
    '10k-Tool Storm Wall Time (ms)',
    `worst=${s3WorstWall}ms, mean=${s3MeanWall}ms (${s3Node.map((r) => `${r.protocol}:${r.wallMs.toFixed(1)}ms`).join(', ')})`,
    '70% worst wallMs + 30% mean wallMs',
    `${stressSourceLabel} (node s3-tool-storm)`,
    [
      {
        label: 'Worst s3 wall ms',
        weight: 0.7,
        raw: s3WorstWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s3WorstWall, s3WallAnchors),
        formula: formatAnchors(s3WallAnchors, 'ms'),
      },
      {
        label: 'Mean s3 wall ms',
        weight: 0.3,
        raw: s3MeanWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s3MeanWall, s3WallAnchors),
        formula: formatAnchors(s3WallAnchors, 'ms'),
      },
    ],
  );

  const s3RedP99Anchors: Anchor[] = [
    [1.0, 100],
    [2.5, 90],
    [5.0, 74],
    [12.0, 40],
    [50.0, 0],
  ];
  const s3RedP95Anchors: Anchor[] = [
    [0.5, 100],
    [1.5, 90],
    [4.0, 72],
    [10.0, 40],
    [30.0, 0],
  ];
  const s3RedP99 = worstOf(s3Node.map((r) => r.reducerUsPerEvent.p99));
  const s3RedP95 = worstOf(s3Node.map((r) => r.reducerUsPerEvent.p95));
  const l2_2 = buildAxis(
    'L2.2',
    2,
    '10k-Tool Storm Reducer p99 (µs/ev)',
    `worst p99=${s3RedP99}µs, p95=${s3RedP95}µs`,
    '70% worst reducer p99 + 30% worst reducer p95',
    `${stressSourceLabel} (node s3-tool-storm)`,
    [
      {
        label: 'Worst s3 reducer p99',
        weight: 0.7,
        raw: s3RedP99,
        unit: 'µs/ev',
        score: lowerIsBetterPiecewise(s3RedP99, s3RedP99Anchors),
        formula: formatAnchors(s3RedP99Anchors, 'µs'),
      },
      {
        label: 'Worst s3 reducer p95',
        weight: 0.3,
        raw: s3RedP95,
        unit: 'µs/ev',
        score: lowerIsBetterPiecewise(s3RedP95, s3RedP95Anchors),
        formula: formatAnchors(s3RedP95Anchors, 'µs'),
      },
    ],
  );

  const s2WallAnchors: Anchor[] = [
    [20, 100],
    [35, 90],
    [60, 75],
    [150, 40],
    [500, 0],
  ];
  const s2RedP99Anchors: Anchor[] = [
    [1.0, 100],
    [2.0, 90],
    [5.0, 72],
    [15.0, 40],
    [50.0, 0],
  ];
  const s2WorstWall = round2(worstOf(s2Node.map((r) => r.wallMs)));
  const s2RedP99 = worstOf(s2Node.map((r) => r.reducerUsPerEvent.p99));
  const l2_3 = buildAxis(
    'L2.3',
    2,
    '500-File Multi-Edit Reducer Wall & p99',
    `wall=${s2WorstWall}ms, reducer p99=${s2RedP99}µs`,
    '50% worst wallMs + 50% worst reducer p99',
    `${stressSourceLabel} (node s2-multi-file-edit)`,
    [
      {
        label: 'Worst s2 wall ms',
        weight: 0.5,
        raw: s2WorstWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s2WorstWall, s2WallAnchors),
        formula: formatAnchors(s2WallAnchors, 'ms'),
      },
      {
        label: 'Worst s2 reducer p99',
        weight: 0.5,
        raw: s2RedP99,
        unit: 'µs/ev',
        score: lowerIsBetterPiecewise(s2RedP99, s2RedP99Anchors),
        formula: formatAnchors(s2RedP99Anchors, 'µs'),
      },
    ],
  );

  const p2 = probes.chatStateAndTransport;
  const scenarioIds = [...new Set(stress.nodeResults.map((r) => r.scenario))];
  const protoRatios: number[] = [];
  for (const sc of scenarioIds) {
    const ai = stress.nodeResults.find((r) => r.scenario === sc && r.protocol === 'ai-sdk');
    const ag = stress.nodeResults.find((r) => r.scenario === sc && r.protocol === 'ag-ui');
    if (ai && ag) {
      const hi = Math.max(ai.wallMs, ag.wallMs);
      const lo = Math.max(0.1, Math.min(ai.wallMs, ag.wallMs));
      protoRatios.push(hi / lo);
    }
  }
  const meanProtoRatio = round3(meanOf(protoRatios, 1));
  const worstProtoRatio = round3(worstOf(protoRatios, 1));
  const protoRatioAnchors: Anchor[] = [
    [1.05, 100],
    [1.2, 90],
    [1.5, 75],
    [2.0, 52],
    [3.5, 0],
  ];
  const l2_4 = buildAxis(
    'L2.4',
    2,
    'AI SDK vs AG-UI Decode Parity & Overhead',
    `semantic=${p2.protocolParityPassed}/${p2.protocolParityTotal}, meanRatio=${meanProtoRatio}x, worstRatio=${worstProtoRatio}x`,
    '40% semantic decode parity + 30% mean protocol wall symmetry + 30% worst protocol wall symmetry',
    `${stressSourceLabel} + live protocol parity probe`,
    [
      {
        label: 'Semantic decode parity',
        weight: 0.4,
        raw: `${p2.protocolParityPassed}/${p2.protocolParityTotal}`,
        score: ratioScore(p2.protocolParityPassed, p2.protocolParityTotal),
        formula: '100 * passed / total',
      },
      {
        label: 'Mean protocol wall ratio',
        weight: 0.3,
        raw: meanProtoRatio,
        unit: 'x',
        score: lowerIsBetterPiecewise(meanProtoRatio, protoRatioAnchors),
        formula: formatAnchors(protoRatioAnchors, 'x'),
      },
      {
        label: 'Worst protocol wall ratio',
        weight: 0.3,
        raw: worstProtoRatio,
        unit: 'x',
        score: lowerIsBetterPiecewise(worstProtoRatio, protoRatioAnchors),
        formula: formatAnchors(protoRatioAnchors, 'x'),
      },
    ],
  );

  const sseThroughputAnchors: Anchor[] = [
    [15, 100],
    [35, 90],
    [75, 75],
    [200, 40],
    [600, 0],
  ];
  const l2_5 = buildAxis(
    'L2.5',
    2,
    'SSE Zero-Regex Framing & Split UTF-8 Recovery',
    `zeroRegex=${p2.sseZeroRegexFraming}, checks=${p2.sseUtf8Passed}/${p2.sseUtf8Total}, 5k-events=${p2.sse5kEventsWallMs}ms`,
    '20% zero-regex static check + 60% split/invalid UTF-8 & SSE recovery tests + 20% 5k-event SSE wallMs',
    'packages/chat/src/transports/read-stream.ts + live SSE probe',
    [
      {
        label: 'Zero-regex SSE line scan',
        weight: 0.2,
        raw: p2.sseZeroRegexFraming,
        score: p2.sseZeroRegexFraming ? 100 : 0,
        formula: '100 if index-based scan without regex split',
      },
      {
        label: 'Split/invalid UTF-8 & framing tests',
        weight: 0.6,
        raw: `${p2.sseUtf8Passed}/${p2.sseUtf8Total}`,
        score: ratioScore(p2.sseUtf8Passed, p2.sseUtf8Total),
        formula: '100 * passed / total',
      },
      {
        label: '5,000-event SSE framing wall ms',
        weight: 0.2,
        raw: p2.sse5kEventsWallMs,
        unit: 'ms',
        score: lowerIsBetterPiecewise(p2.sse5kEventsWallMs, sseThroughputAnchors),
        formula: formatAnchors(sseThroughputAnchors, 'ms'),
      },
    ],
  );

  const l2_6 = buildAxis(
    'L2.6',
    2,
    'Structural Sharing Purity & reduceChatBatch Equiv',
    `pure=${p2.immutabilityPassed}, sharing=${p2.structuralSharingPassed}, batchEquiv=${p2.batchEquivPassed}/${p2.batchEquivTotal}, compact=${p2.compactionPassed}`,
    '30% immutability + 30% reference sharing + 30% 20-seed reduceChatBatch equivalence + 10% compaction purity',
    'live @aikitstudio/agul-chat reducer probe',
    [
      {
        label: 'Zero input state mutation',
        weight: 0.3,
        raw: p2.immutabilityPassed,
        score: p2.immutabilityPassed ? 100 : 0,
        formula: '100 if input snapshot untouched',
      },
      {
        label: 'Structural sharing reference identity',
        weight: 0.3,
        raw: p2.structuralSharingPassed,
        score: p2.structuralSharingPassed ? 100 : 0,
        formula: '100 if untouched messages & parts keep === ref',
      },
      {
        label: 'reduceChatBatch == sequential reduce',
        weight: 0.3,
        raw: `${p2.batchEquivPassed}/${p2.batchEquivTotal}`,
        score: ratioScore(p2.batchEquivPassed, p2.batchEquivTotal),
        formula: '100 * passed / 20',
      },
      {
        label: 'compactChatHistory purity & bounds',
        weight: 0.1,
        raw: p2.compactionPassed,
        score: p2.compactionPassed ? 100 : 0,
        formula: '100 if pure & respects maxMessages/latest turn',
      },
    ],
  );

  // ==================== LEVEL 3: Browser Frame Smoothness & Responsiveness ====================
  const stdFrameAnchors: Anchor[] = [
    [16.7, 100],
    [17.0, 96],
    [22.0, 75],
    [33.4, 48],
    [66.8, 12],
    [100.0, 0],
  ];
  const tightDropAnchors: Anchor[] = [
    [0, 100],
    [2, 85],
    [5, 70],
    [10, 45],
    [30, 0],
  ];
  const marathonDropAnchors: Anchor[] = [
    [0, 100],
    [5, 85],
    [15, 65],
    [45, 30],
    [120, 0],
  ];

  const l3_1 = scoreFrameScenario(
    'L3.1',
    'S1 (1M Reply) Frame p99 & Dropped 60Hz',
    browserPair(stress, 's1-long-reply'),
    `${stressSourceLabel} (browser s1-long-reply)`,
    stdFrameAnchors,
    tightDropAnchors,
  );
  const l3_2 = scoreFrameScenario(
    'L3.2',
    'S2 (500 Files) Frame p99 & Dropped 60Hz',
    browserPair(stress, 's2-multi-file-edit'),
    `${stressSourceLabel} (browser s2-multi-file-edit)`,
    stdFrameAnchors,
    tightDropAnchors,
  );
  const l3_3 = scoreFrameScenario(
    'L3.3',
    'S3 (10k Tools) Frame p99 & Dropped 60Hz',
    browserPair(stress, 's3-tool-storm'),
    `${stressSourceLabel} (browser s3-tool-storm)`,
    stdFrameAnchors,
    tightDropAnchors,
  );
  const l3_4 = scoreFrameScenario(
    'L3.4',
    'S4 (20 Concurrent ChatViews) Frame p99 & LT>100',
    browserPair(stress, 's4-multi-agent'),
    `${stressSourceLabel} (browser s4-multi-agent)`,
    stdFrameAnchors,
    tightDropAnchors,
  );
  const l3_5 = scoreFrameScenario(
    'L3.5',
    'S6 (10M Marathon) Frame p99 & Dropped 60Hz',
    browserPair(stress, 's6-marathon'),
    `${stressSourceLabel} (browser s6-marathon)`,
    stdFrameAnchors,
    marathonDropAnchors,
  );

  const b1x = stress.browserResults.filter((r) => r.cpuThrottle === 1);
  const worstInputP99 = round2(worstOf(b1x.map((r) => r.inputLatencyMs.p99)));
  const meanInputP99 = round2(meanOf(b1x.map((r) => r.inputLatencyMs.p99), Infinity));
  const worstTtfr = round2(worstOf(b1x.map((r) => r.timeToFirstRenderMs)));
  const worstFinal = round2(worstOf(b1x.map((r) => r.timeToFinalRenderMs)));
  const inputP99Anchors: Anchor[] = [
    [12, 100],
    [16, 92],
    [25, 72],
    [45, 40],
    [100, 0],
  ];
  const ttfrAnchors: Anchor[] = [
    [5, 100],
    [12, 90],
    [25, 75],
    [60, 40],
    [200, 0],
  ];
  const finalAnchors: Anchor[] = [
    [15, 100],
    [40, 88],
    [90, 68],
    [200, 30],
    [500, 0],
  ];
  const l3_6 = buildAxis(
    'L3.6',
    3,
    'Streaming Input Latency p99, TTFR & Final Render',
    `worstInputP99=${worstInputP99}ms, meanInputP99=${meanInputP99}ms, worstTTFR=${worstTtfr}ms, worstFinal=${worstFinal}ms`,
    '50% worst input p99 + 15% mean input p99 + 15% worst TTFR + 20% worst final render (S1..S6 1x CPU)',
    `${stressSourceLabel} (browser S1..S6 1x CPU)`,
    [
      {
        label: 'Worst streaming input latency p99',
        weight: 0.5,
        raw: worstInputP99,
        unit: 'ms',
        score: lowerIsBetterPiecewise(worstInputP99, inputP99Anchors),
        formula: formatAnchors(inputP99Anchors, 'ms'),
      },
      {
        label: 'Mean streaming input latency p99',
        weight: 0.15,
        raw: meanInputP99,
        unit: 'ms',
        score: lowerIsBetterPiecewise(meanInputP99, inputP99Anchors),
        formula: formatAnchors(inputP99Anchors, 'ms'),
      },
      {
        label: 'Worst TTFR',
        weight: 0.15,
        raw: worstTtfr,
        unit: 'ms',
        score: lowerIsBetterPiecewise(worstTtfr, ttfrAnchors),
        formula: formatAnchors(ttfrAnchors, 'ms'),
      },
      {
        label: 'Worst final render',
        weight: 0.2,
        raw: worstFinal,
        unit: 'ms',
        score: lowerIsBetterPiecewise(worstFinal, finalAnchors),
        formula: formatAnchors(finalAnchors, 'ms'),
      },
    ],
  );

  // ==================== LEVEL 4: Memory, Flat Heap & Leak Resistance ====================
  const s6Browser = browserPair(stress, 's6-marathon');
  const s6BrowserPeak = round2(worstOf(s6Browser.map((r) => r.heapPeakMb)));
  const s6BrowserGrowth = round2(
    worstOf(s6Browser.map((r) => r.heapPeakMb / Math.max(r.heapBaselineMb, 10))),
  );
  const s6BrowserPeakAnchors: Anchor[] = [
    [75, 100],
    [95, 90],
    [130, 72],
    [180, 48],
    [350, 0],
  ];
  const s6BrowserGrowthAnchors: Anchor[] = [
    [4, 100],
    [7, 85],
    [12, 60],
    [20, 25],
    [35, 0],
  ];
  const l4_1 = buildAxis(
    'L4.1',
    4,
    'S6 10M Marathon Browser Peak Heap & Flatness',
    `peak=${s6BrowserPeak}MB, peak/base=${s6BrowserGrowth}x`,
    '70% S6 browser peak MB + 30% peak/baseline growth ratio',
    `${stressSourceLabel} (browser s6-marathon)`,
    [
      {
        label: 'Worst S6 browser peak heap',
        weight: 0.7,
        raw: s6BrowserPeak,
        unit: 'MB',
        score: lowerIsBetterPiecewise(s6BrowserPeak, s6BrowserPeakAnchors),
        formula: formatAnchors(s6BrowserPeakAnchors, 'MB'),
      },
      {
        label: 'Worst S6 browser peak/baseline ratio',
        weight: 0.3,
        raw: s6BrowserGrowth,
        unit: 'x',
        score: lowerIsBetterPiecewise(s6BrowserGrowth, s6BrowserGrowthAnchors),
        formula: formatAnchors(s6BrowserGrowthAnchors, 'x'),
      },
    ],
  );

  const s6NodePeak = round2(worstOf(s6Node.map((r) => r.heapPeakMb)));
  const s1NodePeak = round2(worstOf(s1Node.map((r) => r.heapPeakMb)));
  const s6NodePeakAnchors: Anchor[] = [
    [90, 100],
    [140, 88],
    [200, 70],
    [280, 45],
    [500, 0],
  ];
  const s1NodePeakAnchors: Anchor[] = [
    [60, 100],
    [90, 88],
    [130, 70],
    [200, 40],
    [400, 0],
  ];
  const l4_2 = buildAxis(
    'L4.2',
    4,
    'S6 10M Marathon & S1 Node Peak Heap (MB)',
    `S6 peak=${s6NodePeak}MB, S1 peak=${s1NodePeak}MB`,
    '70% S6 Node peak MB + 30% S1 Node peak MB',
    `${stressSourceLabel} (node s6-marathon & s1-long-reply)`,
    [
      {
        label: 'Worst S6 Node peak heap',
        weight: 0.7,
        raw: s6NodePeak,
        unit: 'MB',
        score: lowerIsBetterPiecewise(s6NodePeak, s6NodePeakAnchors),
        formula: formatAnchors(s6NodePeakAnchors, 'MB'),
      },
      {
        label: 'Worst S1 Node peak heap',
        weight: 0.3,
        raw: s1NodePeak,
        unit: 'MB',
        score: lowerIsBetterPiecewise(s1NodePeak, s1NodePeakAnchors),
        formula: formatAnchors(s1NodePeakAnchors, 'MB'),
      },
    ],
  );

  const bRetDeltas = stress.browserResults.map((r) => Math.max(0, r.heapRetainedDeltaMb));
  const bWorstRet = round2(worstOf(bRetDeltas));
  const bMeanRet = round2(meanOf(bRetDeltas, Infinity));
  const bWorstRetAnchors: Anchor[] = [
    [0.25, 100],
    [0.75, 90],
    [1.5, 76],
    [3.0, 52],
    [5.0, 25],
    [12.0, 0],
  ];
  const retMeanAnchors: Anchor[] = [
    [0.15, 100],
    [0.5, 88],
    [1.0, 72],
    [2.5, 35],
    [6.0, 0],
  ];
  const bWorstRetRun = stress.browserResults.reduce(
    (best, r) => (!best || r.heapRetainedDeltaMb > best.heapRetainedDeltaMb ? r : best),
    stress.browserResults[0],
  );
  const l4_3 = buildAxis(
    'L4.3',
    4,
    'Browser Post-Unmount Retained Δ (All 7 Scenarios)',
    `worst=${bWorstRet}MB (${bWorstRetRun?.scenario ?? '?'}:${bWorstRetRun?.protocol ?? '?'}), mean=${bMeanRet}MB`,
    '65% worst browser retained Δ MB + 35% mean browser retained Δ MB (all 14 runs)',
    `${stressSourceLabel} (browser all 14 runs)`,
    [
      {
        label: 'Worst browser retained Δ',
        weight: 0.65,
        raw: bWorstRet,
        unit: 'MB',
        score: lowerIsBetterPiecewise(bWorstRet, bWorstRetAnchors),
        formula: formatAnchors(bWorstRetAnchors, 'MB'),
      },
      {
        label: 'Mean browser retained Δ',
        weight: 0.35,
        raw: bMeanRet,
        unit: 'MB',
        score: lowerIsBetterPiecewise(bMeanRet, retMeanAnchors),
        formula: formatAnchors(retMeanAnchors, 'MB'),
      },
    ],
  );

  const nRetDeltas = stress.nodeResults.map((r) => Math.max(0, r.heapRetainedDeltaMb));
  const nWorstRet = round2(worstOf(nRetDeltas));
  const nMeanRet = round2(meanOf(nRetDeltas, Infinity));
  const nWorstRetAnchors: Anchor[] = [
    [0.25, 100],
    [0.75, 90],
    [1.5, 76],
    [4.0, 45],
    [8.0, 15],
    [15.0, 0],
  ];
  const nWorstRetRun = stress.nodeResults.reduce(
    (best, r) => (!best || r.heapRetainedDeltaMb > best.heapRetainedDeltaMb ? r : best),
    stress.nodeResults[0],
  );
  const l4_4 = buildAxis(
    'L4.4',
    4,
    'Node Post-GC Retained Δ (All 7 Scenarios)',
    `worst=${nWorstRet}MB (${nWorstRetRun?.scenario ?? '?'}:${nWorstRetRun?.protocol ?? '?'}), mean=${nMeanRet}MB`,
    '65% worst Node retained Δ MB + 35% mean Node retained Δ MB (all 14 runs)',
    `${stressSourceLabel} (node all 14 runs)`,
    [
      {
        label: 'Worst Node retained Δ',
        weight: 0.65,
        raw: nWorstRet,
        unit: 'MB',
        score: lowerIsBetterPiecewise(nWorstRet, nWorstRetAnchors),
        formula: formatAnchors(nWorstRetAnchors, 'MB'),
      },
      {
        label: 'Mean Node retained Δ',
        weight: 0.35,
        raw: nMeanRet,
        unit: 'MB',
        score: lowerIsBetterPiecewise(nMeanRet, retMeanAnchors),
        formula: formatAnchors(retMeanAnchors, 'MB'),
      },
    ],
  );

  const s6Alloc = round2(worstOf(s6Node.map((r) => r.allocKbPer1kTokens)));
  const s1Alloc = round2(worstOf(s1Node.map((r) => r.allocKbPer1kTokens)));
  const s3Alloc = round2(worstOf(s3Node.map((r) => r.allocKbPer1kTokens)));
  const s6AllocAnchors: Anchor[] = [
    [100, 100],
    [200, 88],
    [400, 68],
    [800, 35],
    [2000, 0],
  ];
  const s1AllocAnchors: Anchor[] = [
    [300, 100],
    [600, 86],
    [1200, 65],
    [1800, 45],
    [3500, 0],
  ];
  const s3AllocAnchors: Anchor[] = [
    [400, 100],
    [800, 85],
    [1400, 65],
    [2000, 45],
    [4000, 0],
  ];
  const l4_5 = buildAxis(
    'L4.5',
    4,
    'Allocation Rate (KB / 1k Tokens)',
    `S6=${s6Alloc}, S1=${s1Alloc}, S3=${s3Alloc} KB/1k tok`,
    '40% S6 alloc + 35% S1 alloc + 25% S3 alloc (KB/1k tokens)',
    `${stressSourceLabel} (node S6, S1, S3)`,
    [
      {
        label: 'Worst S6 alloc KB/1k tok',
        weight: 0.4,
        raw: s6Alloc,
        unit: 'KB/1k',
        score: lowerIsBetterPiecewise(s6Alloc, s6AllocAnchors),
        formula: formatAnchors(s6AllocAnchors),
      },
      {
        label: 'Worst S1 alloc KB/1k tok',
        weight: 0.35,
        raw: s1Alloc,
        unit: 'KB/1k',
        score: lowerIsBetterPiecewise(s1Alloc, s1AllocAnchors),
        formula: formatAnchors(s1AllocAnchors),
      },
      {
        label: 'Worst S3 alloc KB/1k tok',
        weight: 0.25,
        raw: s3Alloc,
        unit: 'KB/1k',
        score: lowerIsBetterPiecewise(s3Alloc, s3AllocAnchors),
        formula: formatAnchors(s3AllocAnchors),
      },
    ],
  );

  const p3 = probes.wasmFootprintAndBoundary;
  const wasmMemAnchors: Anchor[] = [
    [1.05, 100],
    [2.0, 90],
    [4.0, 70],
    [16.0, 30],
    [64.0, 0],
  ];
  const wasmDeltaAnchors: Anchor[] = [
    [0.5, 100],
    [1.5, 85],
    [4.0, 60],
    [10.0, 20],
    [25.0, 0],
  ];
  const l4_6 = buildAxis(
    'L4.6',
    4,
    'Shared Singleton WASM Linear Memory Footprint',
    `linearMem=${p3.wasmLinearMemoryMb}MiB, 20-inst shared=${p3.singleton20InstancesShared}, 20-inst Δ=${p3.singleton20HeapDeltaMb}MB`,
    '50% linear memory MiB + 30% singleton 20-instance sharing + 20% 20-instance JS heap delta',
    'live WASM runtime probe (packages/markdown/wasm/agul_markdown.wasm)',
    [
      {
        label: 'WASM linear memory footprint',
        weight: 0.5,
        raw: p3.wasmLinearMemoryMb,
        unit: 'MiB',
        score: p3.wasmLinearMemoryBytes > 0 ? lowerIsBetterPiecewise(p3.wasmLinearMemoryMb, wasmMemAnchors) : 0,
        formula: formatAnchors(wasmMemAnchors, 'MiB'),
      },
      {
        label: 'Singleton shared runtime (20 parsers)',
        weight: 0.3,
        raw: p3.singleton20InstancesShared,
        score: p3.singleton20InstancesShared ? 100 : 0,
        formula: '100 if 1 shared WebAssembly.Instance across all parsers',
      },
      {
        label: '20-parser JS heap delta post-GC',
        weight: 0.2,
        raw: p3.singleton20HeapDeltaMb,
        unit: 'MB',
        score: lowerIsBetterPiecewise(p3.singleton20HeapDeltaMb, wasmDeltaAnchors),
        formula: formatAnchors(wasmDeltaAnchors, 'MB'),
      },
    ],
  );

  // ==================== LEVEL 5: Hostile Security, Safety & Resilience ====================
  const p4 = probes.securityAndHostile;
  const xssSafeCount = stress.browserResults.filter((r) => !r.xssTriggered).length;
  const xssTotal = stress.browserResults.length;
  const l5_1 = buildAxis(
    'L5.1',
    5,
    'Zero Raw HTML & XSS Canary Immunity',
    `browserXSS=${xssSafeCount}/${xssTotal} SAFE, dangerDOM=${p4.reactDangerPatternsFound.length}, rawHTML=${p4.rawHtmlVectorsPassed}/${p4.rawHtmlVectorsTotal}`,
    '40% Chrome XSS canary SAFE rate + 30% zero dangerous DOM APIs in React + 30% 16 raw HTML parser vectors',
    `${stressSourceLabel} + live security probe`,
    [
      {
        label: 'Chrome CDP XSS canary SAFE rate',
        weight: 0.4,
        raw: `${xssSafeCount}/${xssTotal}`,
        score: ratioScore(xssSafeCount, xssTotal),
        formula: '100 * safeRuns / totalRuns',
      },
      {
        label: 'Zero dangerouslySetInnerHTML/eval in React',
        weight: 0.3,
        raw: p4.reactDangerPatternsFound.length,
        score: p4.reactDangerPatternsFound.length === 0 ? 100 : 0,
        formula: '100 if 0 unsafe DOM injection patterns',
      },
      {
        label: 'Raw HTML / XSS parser neutralization',
        weight: 0.3,
        raw: `${p4.rawHtmlVectorsPassed}/${p4.rawHtmlVectorsTotal}`,
        score: ratioScore(p4.rawHtmlVectorsPassed, p4.rawHtmlVectorsTotal),
        formula: '100 * neutralized / 16',
      },
    ],
  );

  const l5_2 = buildAxis(
    'L5.2',
    5,
    'URL Scheme Sanitization (Hostile + Safe Corpus)',
    `${p4.urlVectorsPassed}/${p4.urlVectorsTotal} passed${p4.urlFailures.length > 0 ? ` (failed: ${p4.urlFailures.length})` : ''}`,
    '100 * passed / 30 adversarial + safe URL vectors (javascript/data/vbscript/control/entity/unicode/protocol-relative)',
    'live sanitizeUrl + parseInline probe',
    [
      {
        label: 'Adversarial + safe URL corpus',
        weight: 1,
        raw: `${p4.urlVectorsPassed}/${p4.urlVectorsTotal}`,
        score: ratioScore(p4.urlVectorsPassed, p4.urlVectorsTotal),
        formula: '100 * passed / 30',
      },
    ],
  );

  const l5_3 = buildAxis(
    'L5.3',
    5,
    'Custom Tag Allowlist & Attribute Hygiene',
    `${p4.customTagChecksPassed}/${p4.customTagChecksTotal} passed${p4.customTagFailures.length > 0 ? ` (failed: ${p4.customTagFailures.length})` : ''}`,
    '100 * passed / 20 allowlist, disallowed-tag, on*-handler & __proto__ attribute hygiene checks',
    'live custom-tag security probe',
    [
      {
        label: 'Custom tag allowlist & attr checks',
        weight: 1,
        raw: `${p4.customTagChecksPassed}/${p4.customTagChecksTotal}`,
        score: ratioScore(p4.customTagChecksPassed, p4.customTagChecksTotal),
        formula: '100 * passed / 20',
      },
    ],
  );

  const s5Browser = browserPair(stress, 's5-hostile-input');
  const s5Timeout = s5Browser.some((r) => r.timedOut) || s5Browser.length === 0;
  const s5WorstLt100 = worstOf(s5Browser.map((r) => r.longTasksOver100ms));
  const s5WorstMaxLt = worstOf(s5Browser.map((r) => r.maxLongTaskMs));
  const s5WorstFinal = round2(worstOf(s5Browser.map((r) => r.timeToFinalRenderMs)));
  const s5WorstP99 = worstOf(s5Browser.map((r) => r.frameTimeMs.p99));
  const s5Lt100Anchors: Anchor[] = [
    [0, 100],
    [1, 35],
    [2, 10],
    [5, 0],
  ];
  const s5MaxLtAnchors: Anchor[] = [
    [0, 100],
    [50, 85],
    [100, 50],
    [200, 15],
    [400, 0],
  ];
  const s5FinalAnchors: Anchor[] = [
    [15, 100],
    [40, 85],
    [100, 60],
    [220, 20],
    [500, 0],
  ];
  const s5FrameAnchors: Anchor[] = [
    [16.7, 100],
    [17.0, 96],
    [25.0, 70],
    [50.0, 30],
    [100.0, 0],
  ];
  const l5_4 = buildAxis(
    'L5.4',
    5,
    'S5 5MB Single-Line Browser LT>100ms & p99',
    `LT>100=${s5WorstLt100}, maxLT=${s5WorstMaxLt}ms, finalRender=${s5WorstFinal}ms, frameP99=${s5WorstP99}ms${s5Timeout ? ' (TIMEOUT)' : ''}`,
    '40% LT>100ms + 30% maxLT ms + 15% finalRender ms + 15% frame p99 ms',
    `${stressSourceLabel} (browser s5-hostile-input)`,
    [
      {
        label: 'Worst S5 LT>100ms count',
        weight: 0.4,
        raw: s5WorstLt100,
        unit: 'tasks',
        score: s5Timeout ? 0 : lowerIsBetterPiecewise(s5WorstLt100, s5Lt100Anchors),
        formula: formatAnchors(s5Lt100Anchors),
      },
      {
        label: 'Worst S5 max long task ms',
        weight: 0.3,
        raw: s5WorstMaxLt,
        unit: 'ms',
        score: s5Timeout ? 0 : lowerIsBetterPiecewise(s5WorstMaxLt, s5MaxLtAnchors),
        formula: formatAnchors(s5MaxLtAnchors, 'ms'),
      },
      {
        label: 'Worst S5 final render ms',
        weight: 0.15,
        raw: s5WorstFinal,
        unit: 'ms',
        score: s5Timeout ? 0 : lowerIsBetterPiecewise(s5WorstFinal, s5FinalAnchors),
        formula: formatAnchors(s5FinalAnchors, 'ms'),
      },
      {
        label: 'Worst S5 frame p99 ms',
        weight: 0.15,
        raw: s5WorstP99,
        unit: 'ms',
        score: s5Timeout ? 0 : lowerIsBetterPiecewise(s5WorstP99, s5FrameAnchors),
        formula: formatAnchors(s5FrameAnchors, 'ms'),
      },
    ],
  );

  const s5NodeWall = round2(worstOf(s5Node.map((r) => r.wallMs)));
  const s5NodeWallAnchors: Anchor[] = [
    [20, 100],
    [40, 90],
    [80, 75],
    [200, 40],
    [1000, 0],
  ];
  const l5_5 = buildAxis(
    'L5.5',
    5,
    'S5 10k-Deep Nesting, 5MB Soft-Wrap & Unclosed Fences',
    `nest10k=${p4.nesting10kWasmSafe && p4.nesting10kJsSafe} (maxD=${p4.maxObservedNestingDepth}), 5MBwrap=${p4.fiveMbLineWasmSafe && p4.fiveMbLineJsSafe} (maxB=${p4.maxObservedSoftWrapBytes}), fence=${p4.unclosedFenceSafe}, nodeS5=${s5NodeWall}ms`,
    '35% 10k nesting clamp + 30% 5MB soft-wrap bound + 15% unclosed fence close + 20% Node S5 wall ms',
    `${stressSourceLabel} (node s5) + live hostile parser probe`,
    [
      {
        label: '10k-deep nesting clamped <= 16 (WASM+JS)',
        weight: 0.35,
        raw: `wasm=${p4.nesting10kWasmSafe}, js=${p4.nesting10kJsSafe}, maxDepth=${p4.maxObservedNestingDepth}`,
        score: (p4.nesting10kWasmSafe ? 50 : 0) + (p4.nesting10kJsSafe ? 50 : 0),
        formula: '50 WASM + 50 JS',
      },
      {
        label: '5MB line soft-wrapped <= 16384B (WASM+JS)',
        weight: 0.3,
        raw: `wasm=${p4.fiveMbLineWasmSafe}, js=${p4.fiveMbLineJsSafe}, maxBytes=${p4.maxObservedSoftWrapBytes}`,
        score: (p4.fiveMbLineWasmSafe ? 50 : 0) + (p4.fiveMbLineJsSafe ? 50 : 0),
        formula: '50 WASM + 50 JS',
      },
      {
        label: 'Unclosed fences close cleanly',
        weight: 0.15,
        raw: p4.unclosedFenceSafe,
        score: p4.unclosedFenceSafe ? 100 : 0,
        formula: '100 if ``` and ~~~ close on end()',
      },
      {
        label: 'Node S5 hostile wall ms',
        weight: 0.2,
        raw: s5NodeWall,
        unit: 'ms',
        score: lowerIsBetterPiecewise(s5NodeWall, s5NodeWallAnchors),
        formula: formatAnchors(s5NodeWallAnchors, 'ms'),
      },
    ],
  );

  const wasmSizeAnchors: Anchor[] = [
    [16384, 100],
    [32768, 80],
    [65536, 50],
    [131072, 0],
  ];
  const zeroDepsPassed = p3.zeroRuntimeDepsChecks.filter((c) => c.passed).length;
  const boundaryPassed = (p3.chatBoundaryClean ? 1 : 0) + (p3.markdownBoundaryClean ? 1 : 0);
  const l5_6 = buildAxis(
    'L5.6',
    5,
    'Zero-Import WASM & Zero Runtime Deps Hygiene',
    `wasmImports=${p3.wasmImportsCount}, wasm=${(p3.wasmBytes / 1024).toFixed(2)}KB, zeroDeps=${zeroDepsPassed}/3, boundaries=${boundaryPassed}/2`,
    '25% WASM imports===[] + 15% WASM exports & compact size + 30% zero runtime deps (core/chat/markdown) + 30% import boundary hygiene',
    'live WASM + package.json + source import audit',
    [
      {
        label: 'WASM zero imports (imports: [])',
        weight: 0.25,
        raw: p3.wasmImportsCount,
        score: p3.wasmFileExists && p3.wasmImportsCount === 0 ? 100 : 0,
        formula: '100 if imports.length === 0',
      },
      {
        label: 'WASM required exports & binary size',
        weight: 0.15,
        raw: `${p3.wasmBytes}B`,
        score: p3.wasmRequiredExportsPresent ? lowerIsBetterPiecewise(p3.wasmBytes, wasmSizeAnchors) : 0,
        formula: formatAnchors(wasmSizeAnchors, 'B'),
      },
      {
        label: 'Zero runtime deps (markdown/chat/core)',
        weight: 0.3,
        raw: `${zeroDepsPassed}/${p3.zeroRuntimeDepsChecks.length}`,
        score: ratioScore(zeroDepsPassed, p3.zeroRuntimeDepsChecks.length),
        formula: '100 * cleanPackages / 3',
      },
      {
        label: 'Chat & Markdown source import boundary',
        weight: 0.3,
        raw: `chat=${p3.chatBoundaryClean}, md=${p3.markdownBoundaryClean}`,
        score: ratioScore(boundaryPassed, 2),
        formula: '50 chat boundary + 50 markdown boundary',
      },
    ],
  );

  // ==================== LEVEL 6: Mobile/Edge, Bundle & Engineering Quality ====================
  const s7Browser = browserPair(stress, 's7-mobile-profile');
  const s7Timeout = s7Browser.some((r) => r.timedOut) || s7Browser.length === 0;
  const s7P99 = worstOf(s7Browser.map((r) => r.frameTimeMs.p99));
  const s7LtPenalty = worstOf(s7Browser.map((r) => r.longTasksOver50ms + 3 * r.longTasksOver100ms));
  const s7InpP99 = round2(worstOf(s7Browser.map((r) => r.inputLatencyMs.p99)));
  const s7Final = round2(worstOf(s7Browser.map((r) => r.timeToFinalRenderMs)));
  const s7InpAnchors: Anchor[] = [
    [16, 100],
    [22, 88],
    [32, 72],
    [50, 45],
    [100, 0],
  ];
  const s7FinalAnchors: Anchor[] = [
    [20, 100],
    [50, 88],
    [130, 62],
    [250, 30],
    [500, 0],
  ];
  const s7LtAnchors: Anchor[] = [
    [0, 100],
    [1, 70],
    [3, 40],
    [10, 0],
  ];
  const l6_1 = buildAxis(
    'L6.1',
    6,
    'S7 Chrome 4x CPU Throttle Frame p99 & Responsiveness',
    `frameP99=${s7P99}ms, LTpen=${s7LtPenalty}, inputP99=${s7InpP99}ms, finalRender=${s7Final}ms${s7Timeout ? ' (TIMEOUT)' : ''}`,
    '35% frame p99 + 25% LT penalty + 25% input latency p99 + 15% final render',
    `${stressSourceLabel} (browser s7-mobile-profile 4x CPU)`,
    [
      {
        label: 'Worst S7 4x frame p99',
        weight: 0.35,
        raw: s7P99,
        unit: 'ms',
        score: s7Timeout ? 0 : lowerIsBetterPiecewise(s7P99, stdFrameAnchors),
        formula: formatAnchors(stdFrameAnchors, 'ms'),
      },
      {
        label: 'Worst S7 4x long-task penalty',
        weight: 0.25,
        raw: s7LtPenalty,
        score: s7Timeout ? 0 : lowerIsBetterPiecewise(s7LtPenalty, s7LtAnchors),
        formula: formatAnchors(s7LtAnchors),
      },
      {
        label: 'Worst S7 4x input latency p99',
        weight: 0.25,
        raw: s7InpP99,
        unit: 'ms',
        score: s7Timeout ? 0 : lowerIsBetterPiecewise(s7InpP99, s7InpAnchors),
        formula: formatAnchors(s7InpAnchors, 'ms'),
      },
      {
        label: 'Worst S7 4x final render',
        weight: 0.15,
        raw: s7Final,
        unit: 'ms',
        score: s7Timeout ? 0 : lowerIsBetterPiecewise(s7Final, s7FinalAnchors),
        formula: formatAnchors(s7FinalAnchors, 'ms'),
      },
    ],
  );

  // Use live measured bundle sizes (fallback to stress report bundleSizes)
  const bundles =
    probes.engineeringQuality.liveBundleSizes.length > 0
      ? probes.engineeringQuality.liveBundleSizes
      : stress.bundleSizes;

  const mdBundle = findBundle(bundles, '@aikitstudio/agul-markdown');
  const mdGz = round2(mdBundle?.gzipKb ?? Infinity);
  const mdGzAnchors: Anchor[] = [
    [8.0, 100],
    [11.0, 90],
    [14.0, 78],
    [20.0, 55],
    [40.0, 0],
  ];
  const l6_2 = buildAxis(
    'L6.2',
    6,
    '@aikitstudio/agul-markdown Bundle (min+gzip KB)',
    `${mdGz} KB gz (${mdBundle?.minKb.toFixed(2) ?? '?'} KB min)`,
    `piecewise(${formatAnchors(mdGzAnchors, 'KB')})`,
    'live esbuild production min+gzip measurement',
    [
      {
        label: 'agul-markdown gzip KB',
        weight: 1,
        raw: mdGz,
        unit: 'KB',
        score: lowerIsBetterPiecewise(mdGz, mdGzAnchors),
        formula: formatAnchors(mdGzAnchors, 'KB'),
      },
    ],
  );

  const chatBundle = findBundle(bundles, '@aikitstudio/agul-chat');
  const chatGz = round2(chatBundle?.gzipKb ?? Infinity);
  const chatGzAnchors: Anchor[] = [
    [6.0, 100],
    [8.5, 90],
    [11.0, 78],
    [16.0, 55],
    [30.0, 0],
  ];
  const l6_3 = buildAxis(
    'L6.3',
    6,
    '@aikitstudio/agul-chat Bundle (min+gzip KB)',
    `${chatGz} KB gz (${chatBundle?.minKb.toFixed(2) ?? '?'} KB min)`,
    `piecewise(${formatAnchors(chatGzAnchors, 'KB')})`,
    'live esbuild production min+gzip measurement',
    [
      {
        label: 'agul-chat gzip KB',
        weight: 1,
        raw: chatGz,
        unit: 'KB',
        score: lowerIsBetterPiecewise(chatGz, chatGzAnchors),
        formula: formatAnchors(chatGzAnchors, 'KB'),
      },
    ],
  );

  const reactBundle = findBundle(bundles, '@aikitstudio/agul-react');
  const reactGz = round2(reactBundle?.gzipKb ?? Infinity);
  const reactGzAnchors: Anchor[] = [
    [25.0, 100],
    [40.0, 88],
    [55.0, 72],
    [75.0, 50],
    [120.0, 0],
  ];
  const l6_4 = buildAxis(
    'L6.4',
    6,
    '@aikitstudio/agul-react (ChatView) Bundle (min+gzip KB)',
    `${reactGz} KB gz (${reactBundle?.minKb.toFixed(2) ?? '?'} KB min, antd external)`,
    `piecewise(${formatAnchors(reactGzAnchors, 'KB')})`,
    'live esbuild production min+gzip measurement',
    [
      {
        label: 'agul-react ChatView gzip KB',
        weight: 1,
        raw: reactGz,
        unit: 'KB',
        score: lowerIsBetterPiecewise(reactGz, reactGzAnchors),
        formula: formatAnchors(reactGzAnchors, 'KB'),
      },
    ],
  );

  const p5 = probes.engineeringQuality;
  const gatesPassed = p5.gates.filter((g) => g.passed).length;
  const l6_5 = buildAxis(
    'L6.5',
    6,
    'Monorepo Build, Typecheck, Lint & Verify-Pack Gate',
    `${gatesPassed}/${p5.gates.length} gates passing (${p5.gates.map((g) => `${g.name}:${g.passed ? 'OK' : 'FAIL'}`).join(', ')})`,
    '25 pts each for build, typecheck, lint, verify-pack',
    'live npm run build/typecheck/lint/verify-pack',
    p5.gates.map((g) => ({
      label: `Gate: ${g.name}`,
      weight: 0.25,
      raw: `${g.passed ? 'PASS' : 'FAIL'} (${g.durationMs}ms)`,
      score: g.passed ? 100 : 0,
      formula: '100 if exitCode === 0',
    })),
  );

  const testDepthAnchors: Anchor[] = [
    [0, 0],
    [100, 40],
    [300, 70],
    [600, 92],
    [800, 100],
  ];
  const testPassRate = p5.testCommandPassed ? ratioScore(p5.testsPassed, p5.testsTotal) : 0;
  const testDepthScore = p5.testCommandPassed ? higherIsBetterPiecewise(p5.testsPassed, testDepthAnchors) : 0;

  const reproChecks = [
    Boolean(stress.metadata.seed && stress.metadata.commitSha && stress.metadata.nodeVersion),
    stress.nodeResults.length >= 14 && stress.nodeResults.every((r) => !r.timedOut),
    stress.browserResults.length >= 14 && stress.browserResults.every((r) => !r.timedOut),
    p5.artifactsPresent.leanProof,
    p5.artifactsPresent.wasmBinary,
    p5.artifactsPresent.parserCompare,
  ];
  const reproPassed = reproChecks.filter(Boolean).length;
  const l6_6 = buildAxis(
    'L6.6',
    6,
    'Test Suite Depth & Artifact Reproducibility',
    `tests=${p5.testsPassed}/${p5.testsTotal} (${p5.testFilesPassed}/${p5.testFilesTotal} files), repro=${reproPassed}/${reproChecks.length}`,
    '40% test pass rate + 30% test suite depth curve + 30% reproducible artifact completeness',
    'live npm run test + repo artifact audit',
    [
      {
        label: 'Workspace test pass rate',
        weight: 0.4,
        raw: `${p5.testsPassed}/${p5.testsTotal}`,
        score: testPassRate,
        formula: '100 * passed / total (0 if npm run test failed)',
      },
      {
        label: 'Test suite depth',
        weight: 0.3,
        raw: p5.testsPassed,
        unit: 'tests',
        score: testDepthScore,
        formula: formatAnchors(testDepthAnchors),
      },
      {
        label: 'Reproducible artifacts & 14+14 coverage',
        weight: 0.3,
        raw: `${reproPassed}/${reproChecks.length}`,
        score: ratioScore(reproPassed, reproChecks.length),
        formula: '100 * checksPassed / 6',
      },
    ],
  );

  const makeLevel = (level: number, name: string, axes: AxisResult[]): LevelResult => {
    const score = round2(axes.reduce((a, b) => a + b.score, 0));
    return {
      level,
      name,
      score,
      maxScore: 600,
      percent: round2((score / 600) * 100),
      axes,
    };
  };

  return [
    makeLevel(1, 'Parser & Streaming Throughput', [l1_1, l1_2, l1_3, l1_4, l1_5, l1_6]),
    makeLevel(2, 'Chat State & Transport Engine', [l2_1, l2_2, l2_3, l2_4, l2_5, l2_6]),
    makeLevel(3, 'Browser Frame Smoothness & Responsiveness', [l3_1, l3_2, l3_3, l3_4, l3_5, l3_6]),
    makeLevel(4, 'Memory, Flat Heap & Leak Resistance', [l4_1, l4_2, l4_3, l4_4, l4_5, l4_6]),
    makeLevel(5, 'Hostile Security, Safety & Resilience', [l5_1, l5_2, l5_3, l5_4, l5_5, l5_6]),
    makeLevel(6, 'Mobile/Edge, Bundle & Engineering Quality', [l6_1, l6_2, l6_3, l6_4, l6_5, l6_6]),
  ];
}
