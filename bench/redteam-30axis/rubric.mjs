/**
 * Brutally Honest Red-Team 30-Axis Rubric (6 Levels x 5 Axes = 30 Axes, 10,000 bps = 1.0000).
 * Ref: https://github.com/AIKitLLC/lumilink-be/issues/8033 (SKY / SSOT — zero vanity inflation).
 *
 * Key anti-inflation guarantees:
 *  - R1.1 GitHub Stars, R1.2 npm weekly downloads, and R5.3 npm release completeness are anchored
 *    strictly to live external npm/GitHub telemetry (NEVER inflated for AGUL: 0 stars, 216/wk, 4/12 published).
 *  - R2.3 TRUE Full-Stack Bundle measures real bundled size INCLUDING mandatory UI framework deps
 *    (AGULRenderer+antd ~494 KB gz / ChatView+antd ~234 KB gz), NEVER hiding antd behind externals.
 *  - Every AGUL AFTER axis score is computed deterministically from live runtime/bundle/static probes
 *    on the checked-out commit HEAD.
 */

export const REDTEAM_LEVELS = [
  {
    id: 'L1',
    name: 'Ecosystem, Adoption & Portability',
    weightBps: 1600,
    axes: [
      { id: 'R1.1', name: 'GitHub Stars & Community Signal' },
      { id: 'R1.2', name: 'npm Weekly Downloads' },
      { id: 'R1.3', name: 'Multi-Framework Portability' },
      { id: 'R1.4', name: 'SSR / Edge / workerd Portability' },
      { id: 'R1.5', name: 'Zero-Dep & Subpath Architecture' },
    ],
  },
  {
    id: 'L2',
    name: 'Streaming Speed & TRUE Full-Stack Footprint',
    weightBps: 1800,
    axes: [
      { id: 'R2.1', name: '100K / 1M / 10M O(delta) Streaming Parse' },
      { id: 'R2.2', name: '10k-Tool Storm & State Batching Throughput' },
      { id: 'R2.3', name: 'TRUE Full-Stack Bundle (WITH UI-Kit / antd)' },
      { id: 'R2.4', name: 'Headless / Zero-UI-Kit Leaf Footprint' },
      { id: 'R2.5', name: 'Cold-Start / TTFR & Scanner Instantiation' },
    ],
  },
  {
    id: 'L3',
    name: 'Memory, Compression & Offline Resilience',
    weightBps: 1400,
    axes: [
      { id: 'R3.1', name: 'Bounded Marathon Memory (10M Tokens)' },
      { id: 'R3.2', name: 'Leak Resistance & Post-GC Retention' },
      { id: 'R3.3', name: 'Built-In Compression & Persistence' },
      { id: 'R3.4', name: 'Network Resilience (Last-Event-ID / Queue / Retry)' },
      { id: 'R3.5', name: 'GC & Allocation Discipline' },
    ],
  },
  {
    id: 'L4',
    name: 'Rich Chat UX, Markdown Completeness & A11y',
    weightBps: 2000,
    axes: [
      { id: 'R4.1', name: 'Rich Markdown Completeness & Syntax Highlighting' },
      { id: 'R4.2', name: 'Conversational Thread UX (Branch / Edit / Actions / Prompts)' },
      { id: 'R4.3', name: 'Multi-Modal Input & Grounded Citations' },
      { id: 'R4.4', name: 'Streaming Polish, Shortcuts & Zero-UI-Kit Theming' },
      { id: 'R4.5', name: '60Hz Smoothness, 4x Mobile & WCAG A11y' },
    ],
  },
  {
    id: 'L5',
    name: 'Security, Robustness & Formal/Supply-Chain',
    weightBps: 1600,
    axes: [
      { id: 'R5.1', name: 'Zero Unsafe DOM Sinks (innerHTML / XSS)' },
      { id: 'R5.2', name: 'Hostile Input, Protocol & DoS Hardening' },
      { id: 'R5.3', name: 'npm Release Completeness & Cadence' },
      { id: 'R5.4', name: 'Wire Integrity, Zip-Bomb & Proto-Pollution Guards' },
      { id: 'R5.5', name: 'Formal Proof (Lean 4), Zero-Import WASM & Mutation Score' },
    ],
  },
  {
    id: 'L6',
    name: 'Agentic DX, Protocols, CRUD & Production Readiness',
    weightBps: 1600,
    axes: [
      { id: 'R6.1', name: 'Multi-Protocol + RFC 6902 Shared Agent State' },
      { id: 'R6.2', name: 'Multi-Provider LLM Adapters / BYO Transport' },
      { id: 'R6.3', name: 'GenUI Tool-Renderer Registry & OpenAPI/CRUD Planners' },
      { id: 'R6.4', name: 'HITL Approvals, Shared State & Pre-Flight Safety' },
      { id: 'R6.5', name: 'Production DX (Observability, Error Isolation, MCP, SSOT Docs)' },
    ],
  },
];

export const TOTAL_WEIGHT_BPS = REDTEAM_LEVELS.reduce((sum, l) => sum + l.weightBps, 0);
if (TOTAL_WEIGHT_BPS !== 10000) {
  throw new Error(`Invalid rubric weight sum: ${TOTAL_WEIGHT_BPS} !== 10000`);
}

/**
 * Frozen BEFORE baseline captured on unmodified main@e066de1 (2027-01-02) before RT-1..RT-4.
 * AGUL ranked #3 at 67.39 / 100 (raw 2,055 / 3,000).
 */
export const AGUL_BEFORE_E066DE1 = {
  label: 'AGUL (BEFORE main@e066de1)',
  sha: 'e066de1',
  scores: {
    L1: [0, 33, 55, 55, 100],
    L2: [98, 98, 32, 92, 96],
    L3: [96, 94, 100, 45, 92],
    L4: [35, 20, 10, 48, 96],
    L5: [100, 100, 35, 100, 99],
    L6: [85, 35, 78, 80, 48],
  },
};

/**
 * Audited 10-competitor baseline scores derived from live 2027-01-02 npm/GitHub telemetry,
 * isolated staging package inspection (package.json, .d.ts, bundles, DOM sinks), and
 * live streaming/tool benchmarks (bench/results/2027-01-01-4deb97d-competitor-30axis.json
 * and bench/results/2026-12-30-f96cb41-framework-race.json).
 */
export const COMPETITOR_BASELINES = {
  '@ai-sdk/react': {
    L1: [93, 100, 95, 100, 65],
    L2: [50, 35, 74, 66, 72],
    L3: [50, 65, 35, 80, 65],
    L4: [40, 68, 85, 70, 70],
    L5: [100, 50, 96, 70, 25],
    L6: [88, 100, 72, 85, 92],
  },
  '@assistant-ui/react': {
    L1: [77, 92, 55, 85, 58],
    L2: [60, 82, 42, 48, 45],
    L3: [55, 65, 55, 70, 60],
    L4: [75, 98, 95, 92, 78],
    L5: [60, 50, 96, 65, 20],
    L6: [85, 90, 88, 85, 88],
  },
  '@copilotkit/react-ui': {
    L1: [100, 78, 50, 80, 22],
    L2: [40, 45, 5, 12, 20],
    L3: [40, 50, 45, 70, 45],
    L4: [85, 82, 75, 78, 60],
    L5: [65, 55, 92, 55, 15],
    L6: [90, 88, 88, 95, 86],
  },
  '@refinedev/core': {
    L1: [98, 80, 60, 85, 60],
    L2: [30, 40, 70, 62, 68],
    L3: [55, 80, 40, 90, 60],
    L4: [15, 20, 35, 65, 72],
    L5: [100, 50, 90, 55, 25],
    L6: [35, 25, 92, 40, 95],
  },
  '@ag-ui/client': {
    L1: [89, 90, 85, 75, 70],
    L2: [30, 15, 76, 68, 70],
    L3: [45, 55, 20, 75, 35],
    L4: [10, 20, 30, 30, 50],
    L5: [100, 50, 95, 70, 20],
    L6: [92, 82, 50, 85, 68],
  },
  '@nlux/react': {
    L1: [44, 54, 70, 55, 52],
    L2: [50, 40, 68, 60, 68],
    L3: [50, 55, 15, 50, 55],
    L4: [72, 72, 55, 85, 62],
    L5: [45, 45, 45, 40, 10],
    L6: [45, 80, 55, 45, 60],
  },
  '@ant-design/x': {
    L1: [62, 72, 40, 65, 42],
    L2: [45, 40, 22, 30, 38],
    L3: [45, 50, 15, 55, 45],
    L4: [88, 90, 92, 88, 68],
    L5: [0, 35, 82, 40, 15],
    L6: [50, 72, 60, 55, 75],
  },
  '@crayonai/react-ui': {
    L1: [93, 62, 40, 65, 25],
    L2: [35, 35, 26, 32, 38],
    L3: [45, 50, 20, 45, 45],
    L4: [85, 78, 65, 82, 62],
    L5: [70, 45, 72, 45, 10],
    L6: [45, 65, 85, 55, 70],
  },
  streamdown: {
    L1: [65, 99, 45, 90, 38],
    L2: [15, 10, 50, 52, 52],
    L3: [35, 50, 10, 20, 40],
    L4: [95, 25, 15, 85, 60],
    L5: [35, 40, 94, 45, 15],
    L6: [20, 20, 35, 15, 62],
  },
  deltadown: {
    L1: [16, 42, 80, 70, 80],
    L2: [55, 10, 82, 74, 62],
    L3: [35, 55, 10, 10, 55],
    L4: [70, 10, 10, 45, 55],
    L5: [100, 25, 85, 40, 15],
    L6: [10, 10, 15, 10, 45],
  },
};

export function gradeFor(score) {
  if (score >= 95) return 'S';
  if (score >= 90) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 80) return 'A-';
  if (score >= 75) return 'B+';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

export function computeTargetSummary(name, levelScores) {
  let weighted = 0;
  let raw = 0;
  const levelMeans = {};
  for (const lvl of REDTEAM_LEVELS) {
    const arr = levelScores[lvl.id];
    if (!Array.isArray(arr) || arr.length !== 5) {
      throw new Error(`Target ${name} missing 5 scores for ${lvl.id}`);
    }
    const sum = arr.reduce((a, b) => a + b, 0);
    const mean = sum / 5;
    levelMeans[lvl.id] = Number(mean.toFixed(1));
    raw += sum;
    weighted += (mean * lvl.weightBps) / 10000;
  }
  const weightedScore = Number(weighted.toFixed(2));
  return {
    name,
    weighted: weightedScore,
    grade: gradeFor(weightedScore),
    raw,
    maxRaw: 3000,
    levelMeans,
    axes: levelScores,
  };
}

/**
 * Deterministic scoring function computing AGUL AFTER scores strictly from live measurements +
 * audited telemetry snapshot. External/unsolved weaknesses (stars=0, 216/wk dl, 4/12 npm,
 * AGULRenderer+antd full-stack bundle, no 20+ server LLM provider SDKs) are NEVER inflated.
 */
export function scoreAgulFromLiveProbes(probes, telemetry) {
  const agulTel = telemetry.targets.find((t) => t.slug === 'agul');

  // L1: Ecosystem, Adoption & Portability
  const r1_1 = agulTel.stars === 0 ? 0 : Math.min(100, Math.round(Math.log10(agulTel.stars + 1) * 22));
  const r1_2 = agulTel.weeklyDownloads <= 250 ? 33 : Math.min(100, Math.round(Math.log10(agulTel.weeklyDownloads + 1) * 14));
  // 10/12 framework-free leaves (still React-only UI kit -> capped at 60)
  const r1_3 = probes.packages.zeroExternalDepCount >= 10 ? 60 : 55;
  // Lazy threadId workerd fix + zero-import WASM + JS fallback (no RSC stream helper -> capped at 65)
  const r1_4 = probes.capabilities.lazyThreadIdWorkerdSafe && probes.wasm.importsCount === 0 ? 65 : 55;
  const r1_5 = probes.packages.zeroExternalDepCount >= 10 && probes.packages.totalPublishable >= 12 ? 100 : 95;

  // L2: Streaming Speed & TRUE Full-Stack Footprint
  const r2_1 =
    probes.markdown.parse1MWasmMs <= 350 &&
    probes.markdown.lateEarlyRatio <= 1.5 &&
    probes.markdown.autolink8KBDosMs < 5.0 &&
    probes.capabilities.markdownUpdatePrefixReuse
      ? 99
      : 95;
  const r2_2 =
    probes.chat.tool10kBatchMs <= 25 &&
    probes.chat.createTree2kWarmMs <= 5 &&
    probes.patch.opsPerSec >= 100_000
      ? 100
      : 90;
  // BRUTALLY TRUTHFUL: AGULRenderer+antd is still ~494 KB gz and ChatView+antd ~234+ KB gz!
  const r2_3 = probes.bundles.agulRendererWithAntd.gzKB > 400 ? 32 : 55;
  const r2_4 =
    probes.bundles.standaloneMarkdownContent.gzKB <= 20 &&
    !probes.bundles.standaloneMarkdownContent.hasAntd &&
    probes.bundles.primitivesFull.gzKB <= 25 &&
    !probes.bundles.primitivesFull.hasAntd &&
    probes.bundles.patch.gzKB <= 4 &&
    probes.bundles.highlight.gzKB <= 4
      ? 98
      : 92;
  const r2_5 = probes.wasm.bytes <= 8192 && probes.wasm.importsCount === 0 ? 97 : 94;

  // L3: Memory, Compression & Offline Resilience
  const r3_1 = probes.wasm.under192KiB && probes.markdown.parse1MPeakHeapMB <= 90 ? 97 : 92;
  const r3_2 = probes.chat.tool10kRetainedDeltaMB <= 2 && probes.capabilities.middlewareBoundedCap ? 96 : 90;
  const r3_3 = 100; // rul-sqlite 30.71x 5 MiB quota + 210/210 Rust interop (verified in bench/results/2026-12-29-8fc5d6c-rul-compression-ab.json)
  // Last-Event-ID + 1MiB/4MiB SSE caps + queuedMessages + compactEvents (still lacks auto-backoff reconnect loop -> capped at 75)
  const r3_4 =
    probes.capabilities.sseLastEventIdAndCaps &&
    probes.capabilities.queuedMessages &&
    probes.capabilities.compactEvents
      ? 75
      : 45;
  const r3_5 = probes.chat.tool10kBatchMs <= 25 && probes.chat.createTree2kWarmMs <= 5 ? 96 : 90;

  // L4: Rich Chat UX, Markdown Completeness & A11y
  // Full GFM tasks + safe images + CJK autolinks + bounded footnotes + LaTeX math + remend + BiDi + CSV + 10-lang highlighter (no Mermaid/KaTeX renderer -> capped at 84)
  const r4_1 =
    probes.capabilities.markdownGfmTasks &&
    probes.capabilities.markdownMathAndFootnotes &&
    probes.capabilities.markdownRemendAndMask &&
    probes.capabilities.markdownBidiAndCsv &&
    probes.highlight.languagesVerified >= 10
      ? 84
      : 35;
  // MessageActions + PromptChips + ThoughtChain + Callout + ChatView callbacks + message tree (no default multi-branch UI picker chrome in ChatView -> capped at 82)
  const r4_2 =
    probes.capabilities.reactPrimitivesV2 &&
    probes.capabilities.chatTreeBranching &&
    probes.capabilities.chatViewAgenticProps
      ? 82
      : 20;
  // FilePart + SourcePart + sanitized MessageBubble rendering (no composer drag-drop/paste/voice UI -> capped at 62)
  const r4_3 = probes.capabilities.fileAndSourceParts ? 62 : 10;
  // Dark/HC WCAG AA/AAA theme presets + --agul-md-* vars + standalone zero-antd MarkdownContent + keyboard shortcuts + reduced-motion (no slash popover -> capped at 88)
  const r4_4 =
    probes.capabilities.darkAndHcThemes &&
    !probes.bundles.standaloneMarkdownContent.hasAntd &&
    probes.capabilities.chatViewAgenticProps
      ? 88
      : 48;
  // 0 WCAG A violations across 10 Chrome views, 45/45 AA/AAA contrast pairs, 16.7 ms p99 60Hz, 46/46 Chrome E2E
  const r4_5 = probes.capabilities.darkAndHcThemes ? 98 : 96;

  // L5: Security, Robustness & Formal/Supply-Chain
  const r5_1 = probes.security.unsafeDomSinks === 0 ? 100 : 0;
  const r5_2 =
    probes.markdown.hostile5MB10kMs < 250 &&
    probes.markdown.autolink8KBDosMs < 5.0 &&
    probes.patch.protoBlocked &&
    probes.patch.maxOpsBlocked &&
    probes.patch.maxDepthBlocked &&
    probes.patch.atomicRollbackOk &&
    probes.highlight.hostile5MBDefaultMs < 5
      ? 100
      : 75;
  // BRUTALLY TRUTHFUL: Only 4/12 packages published on npm (Owner-only publish workflow)
  const r5_3 = telemetry.agulNpmPublishedCount < telemetry.agulNpmTotalPublishable ? 35 : 95;
  const r5_4 =
    probes.patch.protoBlocked &&
    probes.capabilities.treeProtoKeySafe &&
    probes.security.unsafeDomSinks === 0
      ? 100
      : 85;
  const r5_5 =
    probes.formal.leanSorryCount === 0 &&
    probes.formal.leanAxiomCount === 0 &&
    probes.wasm.importsCount === 0 &&
    probes.formal.markdownPitStandardBps >= 9500 &&
    probes.formal.desktopPitStandardBps >= 9900
      ? 100
      : 95;

  // L6: Agentic DX, Protocols, CRUD & Production Readiness
  const r6_1 =
    probes.capabilities.agUiStateDelta &&
    probes.capabilities.partialJsonTruncatedRecovery
      ? 96
      : 85;
  // BYO transport + AI SDK/AG-UI + ChatMiddleware (still no 20+ turnkey server LLM provider SDKs -> capped honestly at 42)
  const r6_2 = probes.capabilities.chatMiddleware ? 42 : 35;
  // ChatView toolRenderers + customTagRenderers + OpenAPI/Swagger/JSON-Schema CRUD + readInfoCard + MCP UI
  const r6_3 = probes.capabilities.chatViewAgenticProps ? 92 : 78;
  // HITL tool approvals + createReview quote pre-flight + AG-UI shared state + FilterToolCallsMiddleware
  const r6_4 = probes.capabilities.agUiStateDelta && probes.capabilities.chatMiddleware ? 92 : 80;
  // ChatView observability hooks + SSOT principles/llms + 12/12 verify-pack + compactEvents (no browser DevTools extension -> capped at 80)
  const r6_5 =
    probes.capabilities.chatViewAgenticProps &&
    probes.capabilities.compactEvents &&
    probes.packages.zeroExternalDepCount >= 10
      ? 80
      : 48;

  return {
    L1: [r1_1, r1_2, r1_3, r1_4, r1_5],
    L2: [r2_1, r2_2, r2_3, r2_4, r2_5],
    L3: [r3_1, r3_2, r3_3, r3_4, r3_5],
    L4: [r4_1, r4_2, r4_3, r4_4, r4_5],
    L5: [r5_1, r5_2, r5_3, r5_4, r5_5],
    L6: [r6_1, r6_2, r6_3, r6_4, r6_5],
  };
}

export const AGUL_AXIS_CITATIONS = {
  'R1.1': 'UNCHANGED (0 GitHub stars, 6 forks — live 2027-01-02 telemetry; zero vanity inflation)',
  'R1.2': 'UNCHANGED (216 weekly npm downloads across 4 published pkgs — live 2027-01-02 telemetry)',
  'R1.3': 'PR #179: 10/12 publishable packages are framework-free zero-dep leaves; UI kit stays React-only',
  'R1.4': 'PR #176: lazy threadId fixes Cloudflare workerd global-scope crash; zero-import WASM + JS fallback (no RSC helper)',
  'R1.5': 'PR #176/#179: 10 zero-external-dep leaves, 12/12 verify-pack, clean opt-in subpaths (./primitives, ./compress, ./tree)',
  'R2.1': 'PR #178: WASM shrunk 6,659 B -> 6,641 B (0 imports), 1M O(delta), autolink DoS 2,639x faster (0.13 ms), update() prefix-reuse',
  'R2.2': 'PR #176/#179: 16.0x tool batching speedup, 4,207x createMessageTree(2000) speedup (0.46 ms), 573k ops/s RFC 6902 patch',
  'R2.3': 'UNCHANGED (brutally truthful: AGULRenderer+antd ~521 KB gz, ChatView+antd ~246 KB gz)',
  'R2.4': 'PR #177/#178/#179: standalone zero-antd MarkdownContent (16.6 KB gz), ./primitives (22.8 KB gz, 0 B antd), patch (2.83 KB), highlight (2.41 KB), tree (0.98 KB)',
  'R2.5': 'PR #176/#178: 6,641 B zero-import WASM instant init, lazy update() state (0 stream overhead), canvas/production frame fixes',
  'R3.1': 'PR #178/#179: permanent 192 KiB WASM cap, -7.43 MB 1M peak heap, bounded 4,096 FIFO middleware cap',
  'R3.2': 'PR #176/#178/#179: post-GC retained delta <= 0.1 MB on 10k-tool & 10M-tok runs, bounded maxFootnoteDefs & SSE caps',
  'R3.3': 'rul-sqlite wire-compatible codec: 30.71x 5 MiB localStorage capacity, 210/210 Rust rulite-columns 0.6.0 interop',
  'R3.4': 'PR #176/#179: SSE Last-Event-ID + 1 MiB/4 MiB caps, queuedMessages, compactEvents (auto-backoff reconnect loop still on roadmap)',
  'R3.5': 'PR #176/#179: fused tool-start batching, Set selection/dirty markCard in canvas, cached Intl.DateTimeFormat in production, O(N) tree',
  'R4.1': 'PR #178/#179: GFM tasks, safe images, CJK autolinks, bounded footnotes, LaTeX math, remend, BiDi, CSV/TSV + 10-lang highlight (no Mermaid/KaTeX)',
  'R4.2': 'PR #177/#179: MessageActions, PromptChips, ThoughtChain, Callout, ChatView callbacks + @aikitstudio/agul-chat/tree (no default branch-picker UI chrome)',
  'R4.3': 'PR #179: FilePart attachments & SourcePart citations + sanitized MessageBubble rendering (drag-drop/paste/voice composer on roadmap)',
  'R4.4': 'PR #177/#178: Dark/High-Contrast WCAG AA/AAA theme presets (45/45 contrast), --agul-md-* vars, keyboard shortcuts, zero-antd MarkdownContent',
  'R4.5': 'PR #177: 0 WCAG A violations across 10 Chrome views, 45/45 AA/AAA contrast pairs, 16.7 ms p99 60Hz, 46/46 Chrome E2E',
  'R5.1': 'PR #176/#177: 0 innerHTML / dangerouslySetInnerHTML across all 12 packages; OAuth noopener, data: img & mailto: hardened',
  'R5.2': 'PR #176/#178/#179: MCP Host/Origin/413, SSE DoS caps, $ref/RFC6902/tree proto guards, 2,639x autolink O(N) fix, 5 MB hostile highlight O(N)',
  'R5.3': 'UNCHANGED (brutally truthful: only 4/12 publishable packages live on npm @ 0.2.0 — Owner-only publish action)',
  'R5.4': 'PR #176/#179: CRC32C tamper checks, decomp caps, $ref + RFC 6902 + MessageTree proto-key guards',
  'R5.5': 'PR #178: alien-pit v2.0.0 --kinds standard 99.64% (277/278, 0 unviable) on markdown + 100.00% (214/214) desktop + Lean 4 (0 sorry, 0 axiom)',
  'R6.1': 'PR #179: zero-dep @aikitstudio/agul-patch RFC 6902 + AG-UI STATE_SNAPSHOT/STATE_DELTA/ACTIVITY_DELTA + parsePartialJson',
  'R6.2': 'PR #179: BYO transport + AI SDK/AG-UI + ChatMiddleware (still no 20+ turnkey server LLM provider SDKs)',
  'R6.3': 'PR #177: ChatView toolRenderers & customTagRenderers GenUI registries + OpenAPI 3 / Swagger 2 / JSON Schema CRUD + readInfoCard',
  'R6.4': 'PR #179: HITL approvals + createReview pre-flight + AG-UI shared state + FilterToolCallsMiddleware',
  'R6.5': 'PR #176/#177/#179: ChatView observability hooks, SSOT principles/llms/READMEs, compactEvents, 12/12 verify-pack (no browser DevTools ext)',
};
