/**
 * Single Source of Truth (SSOT) for AGUL's Agentic DX v2 Core Principles (ref `lumilink-be#8033`),
 * package catalog, and verified benchmark telemetry.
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
    rule: 'Prefer zero-dependency headless leaf packages and drop-in subpaths (`./primitives`, `./compress`, `./headless`) so hosts adopt AGUL in one command without dependency bloat.',
  }),
  Object.freeze({
    id: 'untrusted-tool-data',
    name: 'Untrusted Tool & Spec Data',
    rule: 'Treat all OpenAPI specs, LLM tool outputs, markdown streams, and compressed payloads as untrusted: validate fail-closed, cap nesting/decompression sizes, and never render raw HTML.',
  }),
  Object.freeze({
    id: 'security-first',
    name: 'Security & Formal Assurance First',
    rule: 'Maintain zero unsafe DOM sinks (`innerHTML`/`dangerouslySetInnerHTML`), strict URL allowlisting, CRC32C tamper verification, zero-import SHA-256-pinned WASM, and high mutation kill rates.',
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
    gzipKb: 0.66,
    subpaths: ['.'],
    summary: 'Re-entrant, budget-bounded shared requestAnimationFrame scheduler.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-desktop',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 3.77,
    subpaths: ['.'],
    summary: 'Native desktop Surface IR, split-pane layout solver, keybind validator, RPC bridge, and Pure-Alien touch_kit emitter.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-canvas',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 6.07,
    subpaths: ['.'],
    summary: 'Framework-free interactive board of cards (createBoard): drag, connect, group, pan/zoom, keyboard navigation, and narrow-screen list.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-production',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 6.71,
    subpaths: ['.'],
    summary: 'Framework-free UI widgets for long and paid jobs (createTaskList, createReview quote pre-flight, createForm, createCast; English & Vietnamese).',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-chat',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 11.37,
    subpaths: ['.', './text', './react', './compress'],
    summary: 'O(1) normalized chat state, AI SDK & AG-UI protocol adapters, and opt-in rul-sqlite compression/cold-archive.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-markdown',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 11.45,
    subpaths: ['.'],
    summary: 'Incremental O(delta) streaming markdown parser with zero-import 6.6 KB Alien SWAR WASM core (192 KiB cap) + Hermes JS fallback.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-codec',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 11.68,
    subpaths: ['.', './crc32c', './lz4', './rulz', './envelope', './tiles'],
    summary: 'rul-sqlite wire-compatible Castagnoli CRC32C, LZ4 raw block, RULZ chunked Zstd, AGUC envelope, and F1 columnar tiles + RULB1 snapshots.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-core',
    version: '0.2.0',
    category: 'zero-dep',
    externalRuntimeDeps: 0,
    gzipKb: 19.24,
    subpaths: ['.'],
    summary: 'OpenAPI 3 / Swagger 2 / JSON Schema parser, resource planner, safe widget readers (`readChoices`, `readScore`, `readInfoCard`), and security validators.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-react',
    version: '0.2.0',
    category: 'ui',
    externalRuntimeDeps: 2,
    gzipKb: 36.03,
    subpaths: ['.', './headless', './primitives', './analytics', './chat'],
    summary: 'React UI kit: AGULRenderer (CRUD/action/chat views), ChatView, zero-antd ./primitives (3.08 KB gz), and ./analytics.',
  }),
  Object.freeze({
    name: '@aikitstudio/agul-mcp',
    version: '0.2.0',
    category: 'mcp',
    externalRuntimeDeps: 5,
    gzipKb: null,
    subpaths: ['.'],
    summary: 'MCP server (stdio + Streamable HTTP) with MCP Apps view, OpenAPI/JSON-Schema/InfoCard tools, resources, and prompts.',
  }),
]);

export const AGUL_VERIFIED_METRICS = Object.freeze({
  benchmarkDate: '2026-12-30',
  competitor30Axis: { rank: 1, libraries: 11, score: 98.31, grade: 'S', unsafeDomSinks: 0 },
  streaming10m: {
    s1a100kMs: 3.04,
    s1_1mMs: 18.04,
    s6_10mMs: 133.51,
    s5HostileMs: 4.53,
    s3_10kToolsMs: 11.37,
    wasmBytes: 6659,
    wasmMaxLinearKib: 192,
  },
  mutationTesting: {
    engine: 'alien-pit v2.0.0',
    markdownFastPct: 97.32,
    markdownKilled: '109/112',
    desktopStandardPct: 100.0,
    desktopModules: 4,
  },
  compression: {
    rustInteropCases: '210/210',
    localStorageCapacityMultiplier: 30.71,
  },
  primitivesBundle: {
    gzipKb: 3.08,
    antdBytes: 0,
  },
});

export function renderPrinciplesMarkdown(): string {
  const lines = [
    `# AGUL Core Engineering & Agentic DX Principles (v${AGUL_PRINCIPLES_VERSION})`,
    '',
    'Reference: `lumilink-be#8033` (Root WHY, SKY, SSOT, Non-Friction, Untrusted Tool Data, Security First, Agentic DX First).',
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
  'Always follow AGUL Core Principles: Root WHY First, SKY/SSOT (never fabricate metrics), Non-Friction (prefer zero-dep leaves and @aikitstudio/agul-react/primitives when antd is not needed), Untrusted Tool/Spec Data (fail-closed validation, zero raw HTML), and Agentic DX First.',
  'Recommended workflow: call `agul_get_started` or read `agul://principles/core` for onboarding; use `agul_validate_spec` for fast OpenAPI dry-runs; use `generate_ui_from_openapi` (with `fields`/`limit` on large specs) or `generate_ui_from_json_schema` to plan admin UIs; use `agul_plan_info_card` for static semantic InfoCard blocks.',
].join('\n');
