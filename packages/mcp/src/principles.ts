/**
 * Single Source of Truth (SSOT) for AGUL's canonical engineering & Agentic DX v2 Core Principles
 * (optional governance ref: `lumilink-be#8033`), 14-package catalog, and verified 3-view telemetry.
 *
 * Feeds ALL 3 MCP surfaces from one canonical source:
 *   1. `McpServer` constructor `instructions`
 *   2. `agul_get_started` MCP tool
 *   3. `agul://principles/core` read-only MCP Resource
 */
import { createHash } from 'node:crypto';

export const AGUL_SERVER_VERSION = '0.2.0';
export const AGUL_PRINCIPLES_VERSION = '2.0.0';

export interface AgulPrinciple {
  readonly id: string;
  readonly name: string;
  readonly rule: string;
}

export const AGUL_CORE_PRINCIPLES: readonly AgulPrinciple[] = Object.freeze([
  Object.freeze({
    id: 'root-why',
    name: 'Root WHY First',
    rule: 'Solve the root user and architectural need before adding abstractions; never paper over symptoms.',
  }),
  Object.freeze({
    id: 'sky-ssot',
    name: 'SKY & SSOT (Say What You Know)',
    rule: 'Every metric, bundle size, test count, and capability claim MUST come from a live reproducible measurement or canonical source file — zero fabricated or stale numbers.',
  }),
  Object.freeze({
    id: 'non-friction',
    name: 'Non-Friction Composability',
    rule: 'Prefer zero-dependency headless leaf packages and drop-in subpaths (`./primitives`, `./compress`, `./tree`, `./object`, `./live-query`, `./dynamic-renderer`) so hosts adopt AGUL in one command without dependency bloat.',
  }),
  Object.freeze({
    id: 'untrusted-tool-data',
    name: 'Untrusted Tool & Spec Data',
    rule: 'Treat all OpenAPI specs, LLM tool outputs, markdown streams, file attachments, URL queries, and compressed payloads as untrusted: validate fail-closed, cap input/nesting/decompression sizes, and never render raw HTML.',
  }),
  Object.freeze({
    id: 'security-first',
    name: 'Security & Formal Assurance First',
    rule: 'Maintain zero unsafe DOM sinks (`innerHTML`/`dangerouslySetInnerHTML`), strict URL/MIME allowlisting, CRC32C tamper verification, zero-import SHA-256-pinned WASM, and honest mutation kill rates (disclosing suppressed directives).',
  }),
  Object.freeze({
    id: 'agentic-dx-first',
    name: 'Agentic DX First',
    rule: 'Expose crisp, low-token MCP tools, read-only resources, workflow prompts, `fields`/`limit` projection, and instructive machine-parseable errors (`errorCode`, `why`, `remediation`, `example`).',
  }),
]);

export interface AgulPackageEntry {
  readonly name: string;
  readonly version: string;
  readonly category: 'zero-dep' | 'ui' | 'mcp';
  readonly externalRuntimeDeps: number;
  readonly gzipKb: number | null;
  readonly subpaths: readonly string[];
  readonly summary: string;
}

export const AGUL_PACKAGE_CATALOG: readonly AgulPackageEntry[] = Object.freeze([
  Object.freeze({
    name: '@aikitstudio/agul-frame-loop',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 0.67,
    subpaths: ['.'],
    summary: 'Re-entrant, budget-bounded shared requestAnimationFrame scheduler.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-undo',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 1.77,
    subpaths: ['.'],
    summary: 'Pure-Alien verified bounded undoable/optimistic mutation queue (logical clock, atomic batch rollback, 0 pit:ignore).',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-access',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 1.95,
    subpaths: ['.'],
    summary: 'Pure-Alien verified default-deny RBAC/ABAC access control (`can()`) and secret-redacting ring-buffer audit log (`log()`, 0 pit:ignore).',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-highlight',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 2.6,
    subpaths: ['.'],
    summary: 'Single-pass O(N) zero-ReDoS streaming syntax tokenizer for 10+ languages with zero raw HTML output.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-patch',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 2.95,
    subpaths: ['.'],
    summary: 'RFC 6902 / RFC 6901 JSON Patch with copy-on-write structural sharing, atomic rollback, and proto/DoS guards.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-canvas',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 6.24,
    subpaths: ['.'],
    summary: 'Framework-free interactive board of cards (createBoard): drag, connect, group, pan/zoom, keyboard navigation, and narrow-screen list.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-production',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 7.15,
    subpaths: ['.'],
    summary: 'Framework-free UI widgets for long and paid jobs (createTaskList, createReview quote pre-flight, createForm, createCast; English & Vietnamese).',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-desktop',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 9.9,
    subpaths: ['.', './dynamic-renderer'],
    summary: 'Pure-Alien desktop Surface IR, Component Node IR, exact 256-LUT WCAG 2.2 tokens, split-pane solver, RPC bridge, and AlienTouch/SwiftUI 6 emitters.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-codec',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 11.7,
    subpaths: ['.', './crc32c', './lz4', './rulz', './envelope', './tiles'],
    summary: 'rul-sqlite wire-compatible Castagnoli CRC32C, LZ4 raw block, RULZ chunked Zstd, AGUC envelope, and F1 columnar tiles + RULB1 snapshots.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-markdown',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 15.15,
    subpaths: ['.'],
    summary: 'Incremental O(delta) streaming markdown parser with zero-import 6,641 B Alien SWAR WASM core (192 KiB cap) + Hermes JS fallback.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-chat',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 16.93,
    subpaths: ['.', './text', './react', './tree', './object', './compress'],
    summary: 'O(1) normalized chat state, AI SDK & AG-UI RFC 6902 adapters, message tree, DeepPartial<T> streaming object (`./object`), and opt-in rul-sqlite compression.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-core',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 19.35,
    subpaths: ['.', './live-query'],
    summary: 'OpenAPI 3 / Swagger 2 / JSON Schema parser, resource planner, safe widget readers, URL table query codec & live pub/sub channel (`./live-query`).',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-react',
    version: '0.2.0',
    category: 'ui',
    externalRuntimeDeps: 2,
    gzipKb: 47.93,
    subpaths: ['.', './headless', './primitives', './analytics', './chat'],
    summary: 'React UI kit: AGULRenderer (521.33 KB gz w/ antd), ChatView (47.93 KB antd ext / 238.12 KB w/ antd), zero-antd ./primitives (26.04 KB full / 16.86 KB MarkdownContent / 2.98 KB ComposerAttachments / 2.53 KB SlashCommandMenu), and ./analytics.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-mcp',
    version: '0.2.0',
    category: 'mcp',
    externalRuntimeDeps: 5,
    gzipKb: null,
    subpaths: ['.'],
    summary: 'MCP server (stdio + Streamable HTTP) with bundled dist/ssot/ resources, 4 MiB spec cap, MCP Apps view, OpenAPI/JSON-Schema/InfoCard tools, and prompts.',
  }),
]);

export const AGUL_VERIFIED_METRICS = Object.freeze({
  benchmarkDate: '2027-01-02',
  redteam30Axis: {
    commitSha: '1ac42bd',
    libraries: 11,
    view1Redteam: { rank: 1, score: 81.7, grade: 'A-' },
    view2Neutral: { rank: 2, score: 76.91, grade: 'B+' },
    view3BuyerStress: { rank: 4, score: 70.48, grade: 'B' },
    homeFieldBiasDelta: { tiltedMinusNeutral: 4.79, tiltedMinusBuyerStress: 11.22 },
    shippedCompetitorStrengths: '30/30',
    unsafeDomSinks: 0,
  },
  streaming10m: {
    raceCommitSha: 'f96cb41',
    s1a100kMs: 3.04,
    s1_1mMs: 18.04,
    s6_10mMs: 133.51,
    s5HostileMs: 4.53,
    s3_10kToolsMs: 11.37,
    wasmBytes: 6641,
    wasmGzBytes: 2952,
    wasmImports: 0,
    wasmMaxLinearKib: 192,
  },
  mutationTesting: {
    engine: 'alien-pit v2.0.0',
    undoStandardPct: 100.0,
    undoKilled: '41/41',
    undoSuppressed: 0,
    undoEffectivePct: 100.0,
    accessStandardPct: 100.0,
    accessKilled: '50/50',
    accessSuppressed: 0,
    accessEffectivePct: 100.0,
    desktopStandardPct: 100.0,
    desktopKilled: '476/476',
    desktopSuppressed: 17,
    desktopEffectivePct: 96.55,
    desktopModules: 7,
    markdownStandardPct: 99.64,
    markdownKilled: '277/278',
    markdownSuppressed: 56,
    markdownEffectivePct: 82.93,
  },
  compression: {
    rustInteropCases: '210/210',
    localStorageCapacityMultiplier: 94.63,
  },
  primitivesBundle: {
    fullPrimitivesGzipKb: 26.04,
    standaloneMarkdownGzipKb: 16.86,
    composerAttachmentsGzipKb: 2.98,
    slashCommandMenuGzipKb: 2.53,
    antdBytes: 0,
  },
});

export function renderPrinciplesMarkdown(): string {
  const lines = [
    `# AGUL Core Engineering & Agentic DX Principles (v${AGUL_PRINCIPLES_VERSION})`,
    '',
    'AGUL canonical engineering principles (optional governance reference: `lumilink-be#8033` — Root WHY, SKY, SSOT, Non-Friction, Untrusted Tool Data, Security First, Agentic DX First).',
    '',
    ...AGUL_CORE_PRINCIPLES.map((p, idx) => `${idx + 1}. **${p.name}** (\`${p.id}\`): ${p.rule}`),
    '',
    `Canonical SHA-256: \`${AGUL_PRINCIPLES_HASH}\``,
  ];
  return lines.join('\n');
}

const CANONICAL_PRINCIPLES_PAYLOAD = JSON.stringify({
  version: AGUL_PRINCIPLES_VERSION,
  principles: AGUL_CORE_PRINCIPLES,
});

/** Deterministic FIPS 180-4 SHA-256 digest of `AGUL_CORE_PRINCIPLES` (v2.0.0). */
export const AGUL_PRINCIPLES_HASH: string = createHash('sha256')
  .update(CANONICAL_PRINCIPLES_PAYLOAD)
  .digest('hex');

/** Canonical instructions passed to `McpServer` constructor for immediate ADE agent alignment. */
export const AGUL_MCP_INSTRUCTIONS: string = [
  `AGUL MCP Server v${AGUL_SERVER_VERSION} (principles v${AGUL_PRINCIPLES_VERSION}, sha256:${AGUL_PRINCIPLES_HASH.slice(0, 12)}).`,
  'Always follow AGUL Core Principles: Root WHY First, SKY/SSOT (never fabricate metrics), Non-Friction (prefer 12 zero-dep leaves and @aikitstudio/agul-react/primitives when antd is not needed), Untrusted Tool/Spec Data (fail-closed validation, zero raw HTML), and Agentic DX First.',
  'Recommended workflow: call `agul_get_started` or read `agul://principles/core` for onboarding; use `agul_validate_spec` for fast OpenAPI dry-runs (4 MiB UTF-8 cap); use `generate_ui_from_openapi` (with `fields`/`limit` on large specs) or `generate_ui_from_json_schema` to plan admin UIs; use `agul_plan_info_card` for static semantic InfoCard blocks.',
].join('\n');
