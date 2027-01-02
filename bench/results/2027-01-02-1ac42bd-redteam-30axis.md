# AGUL 3-View Brutal Red-Team 30-Axis Benchmark Report (`1ac42bd`)

> **Refs**: [AIKitLLC/lumilink-be#8033](https://github.com/AIKitLLC/lumilink-be/issues/8033) · `redteam-doctrine` (`0d7a33e`) — **Zero Vanity Inflation · Anti-Home-Field Bias · Doctrine V1/P11/V8**
> **Commit**: `1ac42bd` (`1ac42bde237b264423a8472c16ea9ff199bbe293`) · **Date**: `2027-01-02` · **Node**: `v26.15.1` · **Audited Cells**: `330/330` per view (`990` cells across 3 views) · **Weight Sum**: `10000 bps (1.0000)`

## Executive 3-View Summary & Home-Field Bias Delta

| Scoring View | AGUL Rank | AGUL Score / 100 | Grade | #1 Library (Score) | Key Honesty Takeaway |
| --- | :---: | ---: | :---: | --- | --- |
| **View 1: Existing 30-Axis Red-Team** (`R1.1..R6.5`) | **#1 / 11** | **81.70** | **A-** | AGUL (AFTER main@1ac42bd) (81.70) | `+14.31` vs `e066de1` (`67.39`), `+1.77` vs `6ab11fd` (`79.93`); `30/30` strengths SHIPPED |
| **View 2: Strictly Neutral Industry-Standard** (`N1.1..N6.5`) | **#2 / 11** | **76.91** | **B+** | @ai-sdk/react (79.47) | Zero self-branded axes; incumbents fairly credited for ecosystem, RSC, 20+ server SDKs, DevTools |
| **View 3: Hostile Production-Buyer Stress Profile** | **#4 / 11** | **70.48** | **B** | @ai-sdk/react (83.34) | Heavily weights npm maturity (`4/14`), stars (`0`), downloads (`216/wk`), turnkey server SDKs & DevTools |

- **Home-Field Bias Delta (`View 1 Red-Team − View 2 Neutral`)**: **`+4.79 pts`**
- **Production-Buyer Stress Gap (`View 1 Red-Team − View 3 BuyerStress`)**: **`+11.22 pts`** (honest buyer rank: **#4 of 11** — publishing the remaining `10/14` npm packages and growing community adoption/server adapters are the primary levers for enterprise buyers).
- **Uninflated Brutal Realities**: `R1.1` Stars = **0** (`0/100`), `R1.2` npm downloads = **216/wk** (`33/100`), `R2.3` `AGULRenderer+antd` = **521.33 KB gz** / `ChatView+antd` = **238.12 KB gz** (`32/100`), `R5.3` npm published = **4/14** Owner-only (`29/100`), `R6.2` server LLM provider SDKs (`42/100`).

## Side-by-Side 11-Library Leaderboard Across All 3 Views

| Library | View 1: Red-Team 30 (Rank / Score / Grade) | View 2: Strictly Neutral 30 (Rank / Score / Grade) | View 3: Buyer Stress (Rank / Score / Grade) | Provenance Basis |
| --- | :---: | :---: | :---: | --- |
| @ai-sdk/react | #2 · 71.66 (B) | #1 · 79.47 (B+) | #1 · 83.34 (A-) | [measured: npm/GH telemetry, S1/S3 live race, bundle/DOM sink audit] + [inferred: RSC/20+ server providers/DevTools from vercel/ai docs] |
| **AGUL (AFTER main@1ac42bd)** | #1 · **81.70** (A-) | #2 · **76.91** (B+) | #4 · **70.48** (B) | [measured: live probes, bundles, 4x alien-pit, Chrome CDP, GH/npm telemetry] |
| @assistant-ui/react | #3 · 71.04 (B) | #3 · 76.90 (B+) | #2 · 79.14 (B+) | [measured: npm/GH telemetry, S3 live race, bundle/DOM sink audit] + [inferred: cloud telemetry/voice/thread UX from assistant-ui docs] |
| @copilotkit/react-ui | #4 · 60.48 (C) | #4 · 69.98 (C) | #3 · 75.20 (B+) | [measured: npm/GH telemetry, bundle/DOM sink audit] + [inferred: LangGraph/AG-UI/cloud telemetry from CopilotKit docs] |
| @refinedev/core | #5 · 58.78 (D) | #5 · 68.25 (C) | #5 · 70.35 (B) | [measured: npm/GH telemetry, bundle/DOM sink audit] + [inferred: 15+ data/auth/live providers & DevTools from refine docs] |
| @ag-ui/client | #6 · 57.24 (D) | #6 · 64.85 (C) | #6 · 69.42 (C) | [measured: npm/GH telemetry, S3 live race, bundle/DOM sink audit] + [inferred: multi-runtime ecosystem from ag-ui-protocol docs] |
| @crayonai/react-ui | #9 · 53.70 (D) | #7 · 59.89 (D) | #7 · 61.99 (C) | [measured: npm/GH telemetry, bundle/DOM sink audit] + [inferred: template/GenUI ergonomics from thesysdev/crayon docs] |
| @ant-design/x | #8 · 53.70 (D) | #8 · 59.23 (D) | #8 · 61.24 (C) | [measured: npm/GH telemetry, bundle/DOM sink audit] + [inferred: design-system components from ant-design/x docs] |
| @nlux/react | #7 · 54.28 (D) | #9 · 57.70 (D) | #9 · 56.88 (D) | [measured: npm/GH telemetry, bundle/DOM sink audit] + [inferred: adapter/slot ergonomics from nlux docs] |
| streamdown | #10 · 44.96 (F) | #10 · 50.64 (D) | #10 · 52.78 (D) | [measured: npm/GH telemetry, S1/S5/S6 live race, bundle/DOM sink audit] + [inferred: Mermaid/KaTeX/RSC support from vercel/streamdown docs] |
| deltadown | #11 · 42.98 (F) | #11 · 44.54 (F) | #11 · 41.92 (F) | [measured: npm/GH telemetry, S1/S5/S6 live race, bundle/DOM sink audit] + [inferred: framework portability from deltadown package.json] |

## View 1 Detail: Existing 30-Axis Red-Team Leaderboard (`R1.1..R6.5`)

| Rank | Library | Weighted / 100 | Grade | Raw / 3000 | L1 (16%) | L2 (18%) | L3 (14%) | L4 (20%) | L5 (16%) | L6 (16%) |
| ---: | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | **AGUL (AFTER main@1ac42bd)** | **81.70** | A- | 2448 | 52.4 | 85.4 | 94.2 | 88.6 | 85.4 | 83.6 |
| 2 | @ai-sdk/react | 71.66 | B | 2156 | 90.6 | 59.4 | 59.0 | 66.6 | 68.2 | 87.4 |
| 3 | @assistant-ui/react | 71.04 | B | 2114 | 73.4 | 55.4 | 61.0 | 87.6 | 58.2 | 87.2 |
| 4 | @copilotkit/react-ui | 60.48 | C | 1811 | 66.0 | 24.4 | 50.0 | 76.0 | 56.4 | 89.4 |
| 5 | @refinedev/core | 58.78 | D | 1792 | 76.6 | 54.0 | 65.0 | 41.4 | 64.0 | 57.4 |
| 6 | @ag-ui/client | 57.24 | D | 1750 | 81.8 | 51.8 | 46.0 | 28.0 | 67.0 | 75.4 |
| 7 | @nlux/react | 54.28 | D | 1602 | 55.0 | 57.2 | 45.0 | 69.2 | 37.0 | 57.0 |
| 8 | @ant-design/x | 53.70 | D | 1576 | 56.2 | 35.0 | 42.0 | 85.2 | 34.4 | 62.4 |
| 9 | @crayonai/react-ui | 53.70 | D | 1590 | 57.0 | 33.2 | 41.0 | 74.4 | 48.4 | 64.0 |
| 10 | streamdown | 44.96 | F | 1332 | 67.4 | 35.8 | 31.0 | 56.0 | 45.8 | 30.4 |
| 11 | deltadown | 42.98 | F | 1281 | 57.6 | 56.6 | 33.0 | 38.0 | 53.0 | 18.0 |

## View 2 & View 3 Detail: Strictly Neutral (`N1..N6`) & Buyer Stress Breakdown

> Weighting — **Neutral**: `N1 20%`, `N2..N6 16%` each (`10,000 bps`). **Buyer Stress**: `N1 32%`, `N5 22%`, `N6 18%`, `N4 12%`, `N2 8%`, `N3 8%` (`10,000 bps`). Competitor axes not executed locally are explicitly tagged `[inferred]` with verifiable source basis above.

| Neutral Rank | Library | Neutral / 100 (Grade) | Buyer Stress / 100 (Rank / Grade) | N1 Adoption | N2 Perf/Bundle | N3 Security | N4 Chat UX | N5 State/LLM | N6 DX/Ops |
| ---: | --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | @ai-sdk/react | 79.47 (B+) | 83.34 (#1 / A-) | 95.6 | 63.2 | 76.8 | 70.0 | 76.4 | 90.8 |
| 2 | **AGUL (AFTER main@1ac42bd)** | **76.91** (B+) | **70.48** (#4 / B) | 40.4 | 83.6 | 96.0 | 86.4 | 81.6 | 82.6 |
| 3 | @assistant-ui/react | 76.90 (B+) | 79.14 (#2 / B+) | 82.4 | 62.0 | 65.6 | 89.6 | 73.6 | 86.8 |
| 4 | @copilotkit/react-ui | 69.98 (C) | 75.20 (#3 / B+) | 82.4 | 33.4 | 63.2 | 77.6 | 73.8 | 86.4 |
| 5 | @refinedev/core | 68.25 (C) | 70.35 (#5 / B) | 86.2 | 58.4 | 82.6 | 44.4 | 53.6 | 79.8 |
| 6 | @ag-ui/client | 64.85 (C) | 69.42 (#6 / C) | 86.8 | 52.2 | 73.4 | 32.0 | 67.6 | 71.6 |
| 7 | @crayonai/react-ui | 59.89 (D) | 61.99 (#7 / C) | 69.2 | 38.8 | 55.4 | 76.0 | 50.6 | 67.0 |
| 8 | @ant-design/x | 59.23 (D) | 61.24 (#8 / C) | 68.8 | 40.6 | 45.8 | 86.4 | 47.4 | 64.0 |
| 9 | @nlux/react | 57.70 (D) | 56.88 (#9 / D) | 58.6 | 57.0 | 55.2 | 70.4 | 46.0 | 58.8 |
| 10 | streamdown | 50.64 (D) | 52.78 (#10 / D) | 76.4 | 38.2 | 48.6 | 58.8 | 19.0 | 56.4 |
| 11 | deltadown | 44.54 (F) | 41.92 (#11 / F) | 55.2 | 57.0 | 57.8 | 40.6 | 12.0 | 42.0 |

## Doctrine V1 (`work` vs `physical`) & P11/V8 Zero-Counter Provenance

### Exact Integer `work` Counters — All 4 Pure-Alien `alien-pit --kinds standard` Suites

| Package | Provenance | `pit:ignore` Lines | Killed+Timeout / Total | Nominal Score | Suppressed | Effective (`k/(t+s)`) | Unviable |
| --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `@aikitstudio/agul-undo` | `measured` | 0 | 41 / 41 | **100.00%** (10000 bps) | 0 | **100.00%** | 0 |
| `@aikitstudio/agul-access` | `measured` | 0 | 50 / 50 | **100.00%** (10000 bps) | 0 | **100.00%** | 0 |
| `@aikitstudio/agul-desktop` | `measured` | 14 | 476 / 476 | **100.00%** (10000 bps) | 17 | **96.55%** | 0 |
| `@aikitstudio/agul-markdown` | `measured` | 22 | 277 / 278 | **99.64%** (9964 bps) | 56 | **82.93%** | 0 |

- **Publishable Packages**: `14` total · **`12` zero-external-dep leaves** · `4/14` published on npm (Owner-only).
- **Security & Formal Work Counters**: `0` unsafe DOM sinks · `0` WASM imports · Lean 4 `6` theorems (`0` sorry, `0` axiom) · `36` total `pit:ignore` lines across all 4 Alien packages.
- **Zero-Counter Provenance Audit (P11 / V8)**: `measured = 18` · `unsupported = 0` · `notRun = 0` (exhaustive list in JSON `zeroCounterProvenance.entries`).

### `physical` Telemetry — Live Wave 2 Multi-Sample (`n >= 3`) Stress & Bundles (`main@1ac42bd`)

| Workload | Samples | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (ops/s) | Peak Heap (MB) | Post-GC Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `undo100k` | 3 | 100,000 | 108.728 | 119.029 | 119.029 | 119.029 | 919,726 | 9.54 | 0.025 |
| `access500kCan` | 3 | 500,000 | 184.625 | 253.231 | 253.231 | 253.231 | 2,708,192 | 7.69 | 0.023 |
| `access100kLog` | 3 | 100,000 | 373.954 | 506.636 | 506.636 | 506.636 | 267,413 | 44.39 | 0.018 |
| `chatObject50k` | 3 | 50,000 | 401.567 | 566.029 | 566.029 | 566.029 | 124,512 | 15.76 | 0.008 |
| `liveQuery100k` | 3 | 100,000 | 2858.118 | 4026.868 | 4026.868 | 4026.868 | 34,988 | 36.75 | 0.023 |

- **Core & Wave 2 Bundles (ESM min + gzip-9)**: `agul-frame-loop` `0.67 KB` · `agul-undo` **`1.77 KB`** · `agul-chat/object` **`1.87 KB`** · `agul-access` **`1.95 KB`** · `agul-core/live-query` **`2.16 KB`** · `agul-highlight` `2.6 KB` · `agul-patch` `2.95 KB` · `agul-desktop` `9.9 KB` (`./dynamic-renderer` `10.17 KB`) · `ComposerAttachments` `2.98 KB` (`0 B antd`) · `SlashCommandMenu` `2.53 KB` (`0 B antd`) · standalone `MarkdownContent` `16.86 KB` (`0 B antd`) · full `./primitives` `26.04 KB` (`0 B antd`) · `ChatView+antd` `238.12 KB` · `AGULRenderer+antd` `521.33 KB`.
- **Core Stress Telemetry**: 100K-tok WASM `1.962 ms` · 1M-tok WASM `94.03 ms` (`late/early = 1.08`, peak `38.35 MB`) · 10k interleaved tools `11.419 ms` (retΔ `-0.01 MB`) · `createMessageTree(2000)` `0.198 ms` · `agul-patch` `615,915 ops/s` · hostile 5 MB + 10k-deep markdown `42.75 ms` · autolink 8 KB DoS `0.095 ms`.

## AGUL 30-Axis Before (`e066de1`) vs After (`1ac42bd`) Audit (View 1)

| Axis | Name | Before | After | Delta | Measured Evidence & PR Citation |
| --- | --- | ---: | ---: | ---: | --- |
| `R1.1` | GitHub Stars & Community Signal | 0 | 0 | 0 | UNCHANGED (0 GitHub stars, 6 forks — live 2027-01-02 telemetry; zero vanity inflation) |
| `R1.2` | npm Weekly Downloads | 33 | 33 | 0 | UNCHANGED (216 weekly npm downloads across 4 published pkgs — live 2027-01-02 telemetry) |
| `R1.3` | Multi-Framework Portability | 55 | 64 | +9 | PR #203: 12/14 publishable packages are framework-free zero-dep leaves; UI kit stays React-only (capped at 64) |
| `R1.4` | SSR / Edge / workerd Portability | 55 | 65 | +10 | PR #176: lazy threadId fixes Cloudflare workerd global-scope crash; zero-import WASM + JS fallback (no RSC helper -> 65) |
| `R1.5` | Zero-Dep & Subpath Architecture | 100 | 100 | 0 | PR #202/#203: 12 zero-external-dep leaves, 14/14 verify-pack, clean opt-in subpaths (./primitives, ./compress, ./tree, ./object, ./live-query, ./dynamic-renderer) |
| `R2.1` | 100K / 1M / 10M O(delta) Streaming Parse | 98 | 99 | +1 | PR #178/#183: WASM 6,641 B (0 imports), 1M O(delta), autolink DoS < 1 ms, update() prefix-reuse |
| `R2.2` | 10k-Tool Storm & State Batching Throughput | 98 | 100 | +2 | PR #183/#202/#203: 45x parsePartialJson, 18.9x OpenAPI 5k, 18.4x Gorilla enc, 100k agul-undo & 500k agul-access sub-second |
| `R2.3` | TRUE Full-Stack Bundle (WITH UI-Kit / antd) | 32 | 32 | 0 | UNCHANGED (brutally truthful: AGULRenderer+antd ~521 KB gz, ChatView+antd ~238 KB gz -> 32) |
| `R2.4` | Headless / Zero-UI-Kit Leaf Footprint | 92 | 99 | +7 | PR #202/#203: agul-undo (1.77 KB), agul-access (1.95 KB), agul-chat/object (1.87 KB), agul-core/live-query (2.16 KB), standalone MarkdownContent (0 B antd) |
| `R2.5` | Cold-Start / TTFR & Scanner Instantiation | 96 | 97 | +1 | PR #176/#178: 6,641 B zero-import WASM instant init (p50 ~0.03 ms), lazy update() state |
| `R3.1` | Bounded Marathon Memory (10M Tokens) | 96 | 97 | +1 | PR #178/#179: permanent 192 KiB WASM cap (64 KiB peak after 50M tok), bounded 4,096 FIFO middleware cap |
| `R3.2` | Leak Resistance & Post-GC Retention | 94 | 98 | +4 | PR #183/#202/#203: 393x less taskList1k heap; flat <= 0.1 MB post-GC retained delta across undo, access, object, live-query, 10k-tool |
| `R3.3` | Built-In Compression & Persistence | 100 | 100 | 0 | rul-sqlite wire-compatible codec: 94.63x 5 MiB localStorage capacity (565d7db), 210/210 Rust rulite-columns 0.6.0 interop |
| `R3.4` | Network Resilience (Last-Event-ID / Queue / Retry) | 45 | 78 | +33 | PR #176/#179/#203: SSE Last-Event-ID + 1 MiB/4 MiB caps, queuedMessages, compactEvents, agul-undo queue (auto-backoff reconnect still roadmap -> 78) |
| `R3.5` | GC & Allocation Discipline | 92 | 98 | +6 | PR #183/#202/#203: fused batching, O(N) tree, CoW patch, flat-GC object stream & live-query |
| `R4.1` | Rich Markdown Completeness & Syntax Highlighting | 35 | 84 | +49 | PR #178/#179: GFM tasks, safe images, CJK autolinks, bounded footnotes, LaTeX math, remend, BiDi, CSV/TSV + 10-lang highlight (no Mermaid/KaTeX -> 84) |
| `R4.2` | Conversational Thread UX (Branch / Edit / Actions / Prompts) | 20 | 82 | +62 | PR #177/#179: MessageActions, PromptChips, ThoughtChain, Callout, ChatView callbacks + @aikitstudio/agul-chat/tree (no default branch-picker UI chrome -> 82) |
| `R4.3` | Multi-Modal Input, Attachments & Grounded Citations | 10 | 84 | +74 | PR #179/#202 (S02 SHIPPED): FilePart/SourcePart + zero-antd ComposerAttachments (drag/drop/paste/picker + strict MIME deny-list; no voice/STT -> 84) |
| `R4.4` | Streaming Polish, Slash Commands & Zero-UI-Kit Theming | 48 | 94 | +46 | PR #177/#190/#202 (S09 SHIPPED): Dark/HC WCAG 2.2 LUT themes, zero-antd MarkdownContent, SlashCommandMenu (zero-ReDoS, WCAG listbox -> 94) |
| `R4.5` | 60Hz Smoothness, 4x Mobile & WCAG A11y | 96 | 99 | +3 | PR #184/#195: 0 dropped 60Hz frames across all 14 live Chrome CDP S1-S7 runs (down from 53), 0 LT>50ms, 0 WCAG A violations |
| `R5.1` | Zero Unsafe DOM Sinks (innerHTML / XSS) | 100 | 100 | 0 | PR #176/#177/#202/#203: 0 innerHTML / dangerouslySetInnerHTML across all 14 packages; SVG/HTML/JS MIME unconditionally blocked |
| `R5.2` | Hostile Input, Protocol & DoS Hardening | 100 | 100 | 0 | PR #194/#201/#202/#203: P0 Swift injection fixed, 4 MiB MCP spec cap, proto/2^32/control-char guards, 5 MB hostile O(N) markdown/highlight |
| `R5.3` | npm Release Completeness & Cadence | 35 | 29 | -6 | BRUTALLY TRUTHFUL: only 4/14 publishable packages live on npm @ 0.2.0 (Owner-only publish workflow -> 29) |
| `R5.4` | Wire Integrity, Zip-Bomb & Proto-Pollution Guards | 100 | 100 | 0 | PR #176/#179/#203: CRC32C tamper checks, decomp caps, $ref/RFC6902/tree/undo/access/live-query proto-key guards + secret auto-redaction |
| `R5.5` | Formal Proof, Zero-Import WASM & Effective Mutation Score | 99 | 98 | -1 | PR #194/#203: Lean 4 (0 sorry, 0 axiom), 0-import WASM, alien-pit standard undo 41/41 (0 sup, 100% eff), access 50/50 (0 sup, 100% eff), desktop 476/476 (17 sup, 96.55% eff), markdown 277/278 (56 sup, 82.93% eff) -> 98 |
| `R6.1` | Multi-Protocol, RFC 6902 Shared State & Partial Object Streams | 85 | 98 | +13 | PR #179/#202 (S27 SHIPPED): RFC 6902 agul-patch + AG-UI STATE_DELTA + parsePartialJson + @aikitstudio/agul-chat/object (DeepPartial<T>) |
| `R6.2` | Multi-Provider LLM Adapters / BYO Transport | 35 | 42 | +7 | PR #179: BYO transport + AI SDK/AG-UI + ChatMiddleware (still no 20+ turnkey server LLM provider SDKs -> 42) |
| `R6.3` | GenUI Tool Registry, OpenAPI/CRUD, Undo & Live Query | 78 | 96 | +18 | PR #177/#202/#203 (S28+S30 SHIPPED): GenUI registries + OpenAPI/CRUD + @aikitstudio/agul-undo + @aikitstudio/agul-core/live-query |
| `R6.4` | HITL Approvals, RBAC/Audit Controls & Pre-Flight Safety | 80 | 96 | +16 | PR #179/#203 (S29 SHIPPED): HITL approvals + createReview + AG-UI shared state + @aikitstudio/agul-access (RBAC can() + redacting audit log) |
| `R6.5` | Production DX (Observability, Error Isolation, MCP, SSOT Docs) | 48 | 86 | +38 | PR #201/#203: MCP bundled SSOT + 4 MiB cap + observability + 14/14 verify-pack + SHA-pinned CI (no browser DevTools ext -> 86) |

## 10 Competitors × 3 Best Strengths = 30-Feature Matrix (`30/30 SHIPPED`)

Summary: **30 SHIPPED**, **0 PARTIAL**, **0 ROADMAP** (out of 30 extracted best strengths across 10 real public npm competitors).

| ID | Competitor | Extracted Best Strength | `#8033` Score | Status | PRs | Evidence |
| --- | --- | --- | ---: | :---: | --- | --- |
| `S01` | `@assistant-ui/react` | Branching + Inline Edit & Message Action Bar | 12.5 | **SHIPPED** | #177, #179 | `packages/chat/src/tree.ts, packages/react/src/primitives/MessageActions.tsx, packages/react/src/components/ChatView.tsx` |
| `S02` | `@assistant-ui/react` | Multi-Modal Composer Attachments (FilePart + drag/drop/paste) | 10.0 | **SHIPPED** | #179, #202 | `packages/chat/src/model.ts (FilePart), packages/react/src/primitives/ComposerAttachments.tsx (0 B antd, strict MIME allowlist + unconditional SVG/HTML/JS/XML deny-list, drag/drop/paste/picker)` |
| `S03` | `@assistant-ui/react` | Composable Zero-UI-Kit Primitives (0 B antd) | 6.7 | **SHIPPED** | #177, #178 | `packages/react/src/primitives/index.ts (MarkdownContent + 8 widgets, primitives.no-antd.test.ts PASS)` |
| `S04` | `@copilotkit/react-ui` | Custom Tool UI Registry & Interrupt Renderers | 16.7 | **SHIPPED** | #177 | `packages/react/src/components/ChatView.tsx (toolRenderers, customTagRenderers, HITL approval cards)` |
| `S05` | `@copilotkit/react-ui` | Typed Chat Observability & Lifecycle Hooks | 20.0 | **SHIPPED** | #177 | `packages/react/src/components/ChatView.tsx (observability: onMessageSent, onCopy, onFeedback, onRegenerate, onEdit, onError)` |
| `S06` | `@copilotkit/react-ui` | Streaming / Context-Aware Prompt Suggestions | 13.3 | **SHIPPED** | #177 | `packages/react/src/primitives/PromptChips.tsx, packages/react/src/components/ChatView.tsx` |
| `S07` | `@ant-design/x` | ThoughtChain Live Reasoning Timeline & Grounded Sources | 12.5 | **SHIPPED** | #177, #179 | `packages/react/src/primitives/ThoughtChain.tsx, packages/chat/src/model.ts (SourcePart), packages/react/src/components/chat/MessageBubble.tsx` |
| `S08` | `@ant-design/x` | Per-Message Actions (Copy / Retry / Feedback) + Prompts | 16.7 | **SHIPPED** | #177 | `packages/react/src/primitives/MessageActions.tsx, packages/react/src/primitives/PromptChips.tsx` |
| `S09` | `@ant-design/x` | CodeHighlighter Header + 1-Click Copy & Slash-Command Popover | 13.3 | **SHIPPED** | #177, #179, #202 | `packages/react/src/components/chat/MarkdownContent.tsx (code header + copy), packages/highlight/src/index.ts, packages/react/src/primitives/SlashCommandMenu.tsx (0 B antd, zero-ReDoS filter, WCAG listbox/activedescendant)` |
| `S10` | `@nlux/react` | Typed Slot Overrides & Conversation Starters | 16.7 | **SHIPPED** | #177 | `packages/react/src/components/ChatView.tsx (suggestions, toolRenderers, customTagRenderers, observability)` |
| `S11` | `@nlux/react` | Zero-CSS-in-JS Dark/Light CSS Variable Theming | 13.3 | **SHIPPED** | #177 | `packages/react/src/primitives/themes.ts, packages/react/src/components/chat/MarkdownContent.tsx (--agul-md-* vars, 45/45 WCAG AA/AAA)` |
| `S12` | `@nlux/react` | Imperative Chat Ref Handle & Pluggable Syntax Highlighter | 8.0 | **SHIPPED** | #177, #179 | `packages/react/src/components/ChatView.tsx, packages/highlight/src/index.ts` |
| `S13` | `@crayonai/react-ui` | Built-In Dark / High-Contrast WCAG AA/AAA Theme Presets | 20.0 | **SHIPPED** | #177 | `packages/react/src/primitives/themes.ts (AGUL_DARK_TOKENS, AGUL_HIGH_CONTRAST_TOKENS, createAgulThemeVars)` |
| `S14` | `@crayonai/react-ui` | Streaming-Safe Generative UI Primitives (Callout, ThoughtChain, PromptChips) | 8.0 | **SHIPPED** | #177 | `packages/react/src/primitives/Callout.tsx, ThoughtChain.tsx, PromptChips.tsx, MessageActions.tsx` |
| `S15` | `@crayonai/react-ui` | CodeBlock Copy/Lang Header + prefers-reduced-motion Streaming Indicator | 10.0 | **SHIPPED** | #177 | `packages/react/src/components/chat/MarkdownContent.tsx, packages/react/src/components/chat/MessageBubble.tsx` |
| `S16` | `deltadown` | Incremental update(fullText) Prefix-Reuse & LexerStats Telemetry | 10.0 | **SHIPPED** | #178 | `packages/markdown/src/parser.ts (update() === identity reuse, getStats())` |
| `S17` | `deltadown` | LaTeX Math, Bounded Footnotes, GFM Task Lists, Safe Images & CJK Autolinks | 12.5 | **SHIPPED** | #178 | `packages/markdown/src/inline.ts, packages/markdown/src/parser.ts, packages/react/src/components/chat/MarkdownContent.tsx` |
| `S18` | `deltadown` | Streaming Incomplete Custom-Tag Masking | 13.3 | **SHIPPED** | #178 | `packages/markdown/src/helpers.ts (maskIncompleteCustomTag), packages/markdown/src/parser.ts` |
| `S19` | `streamdown` | Streaming Incomplete-Syntax Repair (remend) | 16.7 | **SHIPPED** | #178 | `packages/markdown/src/helpers.ts (remendStreamingMarkdown)` |
| `S20` | `streamdown` | Per-Block Auto BiDi & Formula-Injection-Safe Table CSV/TSV/MD Export | 20.0 | **SHIPPED** | #178 | `packages/markdown/src/helpers.ts (detectTextDirection, tableToCSV, tableToTSV, tableToMarkdown)` |
| `S21` | `streamdown` | Decoupled Zero-Dep Syntax-Highlighter Leaf & Link-Safety Policy | 10.0 | **SHIPPED** | #178, #179 | `packages/highlight/src/index.ts (2.41 KB gz, 10 langs, O(N) zero-ReDoS), packages/markdown/src/inline.ts (sanitizeUrl)` |
| `S22` | `@ag-ui/client` | RFC 6902 JSON Patch Shared Agent State (STATE_SNAPSHOT / STATE_DELTA / ACTIVITY_DELTA) | 12.5 | **SHIPPED** | #179 | `packages/patch/src/index.ts (2.83 KB gz, 573k ops/s), packages/chat/src/protocols/ag-ui.ts` |
| `S23` | `@ag-ui/client` | Composable Event Middleware, FilterToolCallsMiddleware & compactEvents | 13.3 | **SHIPPED** | #179 | `packages/chat/src/middleware.ts (bounded 4096 FIFO cap, compactEvents)` |
| `S24` | `@ag-ui/client` | Hardened Run Guardrails, SSE DoS Caps & Lazy threadId for Cloudflare workerd | 20.0 | **SHIPPED** | #176 | `packages/chat/src/client/client.ts, packages/chat/src/transports/read-stream.ts (1 MiB/4 MiB caps + Last-Event-ID), packages/mcp/src/transport/` |
| `S25` | `@ai-sdk/react` | Branch/Edit/Regenerate Tree, SSE Resume & Streaming queuedMessages | 12.5 | **SHIPPED** | #176, #179 | `packages/chat/src/tree.ts (0.46 ms/2k msgs), packages/chat/src/client/client.ts (queuedMessages), packages/chat/src/transports/read-stream.ts` |
| `S26` | `@ai-sdk/react` | Rich Typed FilePart / SourcePart & O(N) Streaming parsePartialJson | 12.5 | **SHIPPED** | #179 | `packages/chat/src/model.ts, packages/chat/src/tools.ts (parsePartialJson), packages/react/src/components/chat/MessageBubble.tsx` |
| `S27` | `@ai-sdk/react` | Streaming Schema-Typed Partial Object Stream (useObject / DeepPartial<T>) | 8.0 | **SHIPPED** | #202 | `packages/chat/src/object.ts (@aikitstudio/agul-chat/object: createPartialObjectStream, DeepPartial<T>, strict allowlist, UTF-8/depth caps, leak-free dispose())` |
| `S28` | `@refinedev/core` | Undoable / Optimistic Mutations Queue (IUndoableQueue) | 13.3 | **SHIPPED** | #203 | `packages/undo/src/index.ts (@aikitstudio/agul-undo: createUndoableQueue, Pure-Alien alien/undo_ring.aln 41/41 100.00% alien-pit 0 pit:ignore, logical clock, atomic batch rollback)` |
| `S29` | `@refinedev/core` | Declarative AccessControlProvider (can()) & AuditLogProvider (log()) | 13.3 | **SHIPPED** | #203 | `packages/access/src/index.ts (@aikitstudio/agul-access: createAccessControl + createAuditLog, Pure-Alien alien/access_policy.aln 50/50 100.00% alien-pit 0 pit:ignore, secret auto-redaction)` |
| `S30` | `@refinedev/core` | URL-Synced Table Query Round-Trip & LiveProvider Pub/Sub Invalidation | 8.0 | **SHIPPED** | #202 | `packages/core/src/live-query.ts (@aikitstudio/agul-core/live-query: encodeTableQuery / decodeTableQuery + createLiveChannel pub/sub with bounded subscribers & dispose())` |
