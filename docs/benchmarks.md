# AGUL Benchmarks & Multi-Framework 10M-Token Stress Suite

- **Live Interactive Demo (Bouncing-Ball LAPS Race + 10M-Token Playground)**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/>
- **Landing Page**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/>
- **Machine-Readable Index**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/llms.txt>
- **Measured Reference Environment**: Node `v26.15.1`, Apple M5 Pro (18 cores, 48 GB RAM, `darwin arm64`), real Chrome CDP for browser 60 Hz / INP / XSS probes
- **Raw Evidence Policy**: Every number below maps directly to a reproducible script and committed JSON/Markdown run artifact in `bench/results/`. Work vs Physical metrics are strictly separated (Doctrine V1), zero-valued counters carry explicit provenance (Doctrine P11/V8), mutation suppression counts are disclosed honestly, competitor non-local metrics are tagged `[inferred]`, and Home-Field Bias Deltas are published side-by-side.

---

## 1. Multi-Framework 10M-Token Stress Race (`HEAD f96cb41`)

Source: [`bench/results/2026-12-30-f96cb41-framework-race.md`](../bench/results/2026-12-30-f96cb41-framework-race.md) ([JSON](../bench/results/2026-12-30-f96cb41-framework-race.json)) · Runner: [`bench/stress-race/run-framework-race.mjs`](../bench/stress-race/run-framework-race.mjs)

All parsers execute live on identical deterministic synthetic fixtures (multi-sample after warmup, `--expose-gc`, `$0` LLM cost). Crashes and wall-clock timeouts are recorded verbatim.

### Streaming Markdown & Hostile Input

| Framework | Version | S1a (100K tok, 64-tok frames) | S1 (1M tok) | S6 (10M Marathon, 40 MB) | S5 (Hostile: 10k nesting + 5 MB line + XSS) |
| --- | --- | ---: | ---: | ---: | --- |
| **AGUL Alien SWAR WASM** | `0.2.0 (@f96cb41)` | **3.04 ms** (`32.9M tok/s`) | **18.04 ms** (`83.95 MB` peak) | **133.51 ms** (`363.89 MB` peak, `192 KiB` WASM cap) | **4.53 ms · OK** |
| **AGUL Hermes JS Fallback** | `0.2.0 (@f96cb41)` | **3.11 ms** (`32.2M tok/s`) | **20.12 ms** (`83.91 MB` peak) | **136.73 ms** (`364.06 MB` peak) | **12.70 ms · OK** |
| `deltadown` | `1.1.0` | `38.33 ms` (**12.61× slower**) | `255.87 ms` (**14.18× slower**, `162.97 MB`) | `2,423.75 ms` (**18.15× slower**, **`1,408.23 MB`** = 3.9× RAM) | **CRASH** (`Maximum call stack size exceeded`) |
| `markdown-it` (re-parse) | `15.3.0` | `9,780.44 ms` (**3,217× slower**) | **TIMEOUT > 15s** (`447k / 1M`) | **TIMEOUT > 18s** (`1.55M / 10M`) | `12.68 ms · OK` (`2.8× slower`) |
| `marked` (re-parse) | `18.4.4` | `10,825.50 ms` (**3,561× slower**) | **TIMEOUT > 15s** (`442k / 1M`) | **TIMEOUT > 18s** (`1.53M / 10M`) | **CRASH** (`Maximum call stack size exceeded`) |
| `react-markdown` (unified) | `10.1.0` | **TIMEOUT > 12s** (`29k / 100k`) | **TIMEOUT > 15s** (`102k / 1M`) | — | **CRASH** (`Maximum call stack size exceeded`) |
| `streamdown` (Vercel) | `2.8.4` | **TIMEOUT > 12s** (`93k / 100k`) | **TIMEOUT > 15s** (`405k / 1M`) | **TIMEOUT > 18s** (`1.41M / 10M`) | **CRASH** (`Maximum call stack size exceeded`) |

### S3: 10,000-Tool Storm State & Protocol Engine

| Framework | Version | Status | Median (ms) | vs AGUL Best | Peak Heap |
| --- | --- | :---: | ---: | ---: | ---: |
| **AGUL Chat (AI SDK O(1) Batch)** | `0.2.0 (@f96cb41)` | `OK` | **11.37** | baseline | `69.08 MB` |
| **AGUL Chat (AG-UI O(1) Batch)** | `0.2.0 (@f96cb41)` | `OK` | **15.07** | `1.33×` | `74.62 MB` |
| `@assistant-ui/react` (`assistant-stream`) | `0.16.1 (0.3.66)` | `OK` | `59.96` | `5.27× slower` | `71.99 MB` |
| `@ag-ui/client` (`defaultApplyEvents`) | `1.0.9` | `OK` | `40,596.36` | **`3,570× slower`** | `96.53 MB` |
| `@ai-sdk/react` (`ai readUIMessageStream`) | `4.0.219 (7.1.23)` | `TIMEOUT` | — | `> 12s` (`3,221 / 10,000` tools) | `77.81 MB` |

---

## 2. 3-View Brutal Red-Team 10-Competitor × 30-Axis Benchmark (`HEAD 1ac42bd`)

Source: [`bench/results/2027-01-02-1ac42bd-redteam-30axis.md`](../bench/results/2027-01-02-1ac42bd-redteam-30axis.md) ([JSON](../bench/results/2027-01-02-1ac42bd-redteam-30axis.json)) · Runner: [`bench/redteam-30axis/run-redteam-30axis.mjs`](../bench/redteam-30axis/run-redteam-30axis.mjs)

- **Anti-Home-Field Bias Side-by-Side (`990` audited cells across 3 views; `10,000 bps = 1.0000` each)**:
  - **View 1 — Existing 30-Axis Red-Team (`R1.1..R6.5`)**: **#1 / 11 AGUL `81.70 / 100` (`A-`)** (`+14.31` vs `e066de1` `67.39`, `+1.77` vs `6ab11fd` `79.93`; **`30/30` competitor best strengths SHIPPED**).
  - **View 2 — Strictly Neutral Industry-Standard (`N1.1..N6.5`)**: **#2 / 11 AGUL `76.91 / 100` (`B+`)** behind `@ai-sdk/react` (`79.47 B+`) — **Home-Field Bias Delta (`View 1 − View 2`) = `+4.79 pts`**.
  - **View 3 — Hostile Production-Buyer Stress Profile**: **#4 / 11 AGUL `70.48 / 100` (`B`)** behind `@ai-sdk/react` (`83.34 A-`), `@assistant-ui/react` (`79.14 B+`), and `@copilotkit/react-ui` (`75.20 B+`) — **Production-Buyer Stress Gap (`View 1 − View 3`) = `+11.22 pts`**.
- **Uninflated Brutal Realities**: `0` GitHub stars (`0/100`), `216/wk` npm downloads (`33/100`), `4/14` packages published on npm (`29/100`, Owner-only publish workflow), `AGULRenderer+antd` (`521.33 KB gz`) & `ChatView+antd` (`238.12 KB gz`, `32/100`), BYO server LLM transport (`42/100`).

| Library | View 1: Red-Team 30 (Rank / Score / Grade) | View 2: Strictly Neutral 30 (Rank / Score / Grade) | View 3: Buyer Stress (Rank / Score / Grade) |
| --- | :---: | :---: | :---: |
| `@ai-sdk/react` | #2 · `71.66` (B) | **#1 · `79.47` (B+)** | **#1 · `83.34` (A-)** |
| **AGUL (`main@1ac42bd`)** | **#1 · `81.70` (A-)** | **#2 · `76.91` (B+)** | **#4 · `70.48` (B)** |
| `@assistant-ui/react` | #3 · `71.04` (B) | #3 · `76.90` (B+) | #2 · `79.14` (B+) |
| `@copilotkit/react-ui` | #4 · `60.48` (C) | #4 · `69.98` (C) | #3 · `75.20` (B+) |
| `@refinedev/core` | #5 · `58.78` (D) | #5 · `68.25` (C) | #5 · `70.35` (B) |
| `@ag-ui/client` | #6 · `57.24` (D) | #6 · `64.85` (C) | #6 · `69.42` (C) |
| `@crayonai/react-ui` | #9 · `53.70` (D) | #7 · `59.89` (D) | #7 · `61.99` (C) |
| `@ant-design/x` | #8 · `53.70` (D) | #8 · `59.23` (D) | #8 · `61.24` (C) |
| `@nlux/react` | #7 · `54.28` (D) | #9 · `57.70` (D) | #9 · `56.88` (D) |
| `streamdown` | #10 · `44.96` (F) | #10 · `50.64` (D) | #10 · `52.78` (D) |
| `deltadown` | #11 · `42.98` (F) | #11 · `44.54` (F) | #11 · `41.92` (F) |

---

## 3. Core Engineering Vitals & Multi-Sample Limit-Push (`HEAD 565d7db` / `1ac42bd`)

Sources: [`bench/results/2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) & [`bench/results/2027-01-02-1ac42bd-redteam-30axis.md`](../bench/results/2027-01-02-1ac42bd-redteam-30axis.md) (all Node benchmarks `samples >= 3`, Work vs Physical separated, zero-counter provenance `100%` audited)

| Pillar | Verified Metric | Report / Evidence |
| --- | --- | --- |
| **Alien SWAR Zero-Import WASM** | **`6,641 B` raw / `2,952 B` gz**, `0` host imports (`measured`), SHA-256 pinned, initial `1` page (`64 KiB`), permanent **`192 KiB` (`3`-page) cap** (`64 KiB` actual peak after 50M-token marathon) | [ADR 0001](./adr/0001-incremental-markdown-parser.md) · [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) · [`wasm-bytes.ts`](../packages/markdown/src/wasm-bytes.ts) |
| **Mutation Hardening (4 Pure-Alien Suites, `alien-pit --kinds standard`)** | **`agul-undo`**: **`41/41` (`100.00%`, `0` sup, `100.00%` eff, `0` unviable)** · **`agul-access`**: **`50/50` (`100.00%`, `0` sup, `100.00%` eff, `0` unviable)** · **`agul-desktop` (7 mods)**: **`476/476` (`100.00%`, `17` sup, `96.55%` eff, `0` unviable)** · **`agul-markdown`**: **`277/278` (`99.64%`, `56` sup, `82.93%` eff, `0` unviable)** | [`2027-01-02-1ac42bd-redteam-30axis.md`](../bench/results/2027-01-02-1ac42bd-redteam-30axis.md) · [`2027-01-02-rt2-alien-pit-markdown-standard.json`](../bench/results/2027-01-02-rt2-alien-pit-markdown-standard.json) |
| **Wave 2 Leaf Stress (`n=3` `--expose-gc`, `1ac42bd`)** | `agul-undo` 100k ops **`108.7 ms`** (`+0.025 MB` retΔ, `1.77 KB gz`) · `agul-access` 500k `can()` **`184.6 ms`** (`+0.023 MB` retΔ) & 100k `log()` **`374.0 ms`** (`+0.018 MB` retΔ, `1.95 KB gz`) · `agul-chat/object` 50k chunks **`401.6 ms`** (`+0.008 MB` retΔ, `1.87 KB gz`) · `agul-core/live-query` 100k ops **`2.86 s`** (`+0.023 MB` retΔ, `2.16 KB gz`) | [`2027-01-02-1ac42bd-redteam-30axis.md`](../bench/results/2027-01-02-1ac42bd-redteam-30axis.md) |
| **`rul-sqlite` Wire-Compatible Compression** | **`210 / 210` Rust `rulite-columns 0.6.0` bidirectional interop**, **`94.63×`** 5 MiB `localStorage` turn capacity (`2,700 → 255,500` turns on `565d7db`), `1.00×` tight F1 Gorilla/LZ4 backing slabs | [`2026-12-29-8fc5d6c-rul-compression-ab.md`](../bench/results/2026-12-29-8fc5d6c-rul-compression-ab.md) · [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
| **Zero-`antd` Primitives & Bundle Footprint (gzip-9)** | **14 publishable packages (12 zero-dep leaves)**: `MarkdownContent` **`16.86 KB`**, `ComposerAttachments` **`2.98 KB`**, `SlashCommandMenu` **`2.53 KB`**, full `./primitives` **`26.04 KB`** (`0 B antd`); `ChatView` (`47.93 KB` antd ext / `238.12 KB` `+antd`), `AGULRenderer+antd` (`521.33 KB`), `agul-desktop` (`9.90 KB` root / `10.17 KB` `./dynamic-renderer`) | [`2027-01-02-1ac42bd-redteam-30axis.md`](../bench/results/2027-01-02-1ac42bd-redteam-30axis.md) |
| **Real Chrome 60 Hz / Mobile 4× / Security** | `14/14` live `chromium-159.0.8154.113` CDP runs on `565d7db` locked **`16.7–16.8 ms` p99**, **`0`** dropped 60 Hz frames (down from `53`), **`0`** Long Tasks >50/100 ms, **`0`** XSS triggers (`0` `innerHTML`/`dangerouslySetInnerHTML` across all 14 packages) | [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
| **Lean 4 Formal Proof** | `6` theorems, `0 sorry`, `0 axiom` (`parseIncremental chunks = parseFull chunks.flatten`, bounded nesting & line length) | [`packages/markdown/proofs/IncrementalEquiv.lean`](../packages/markdown/proofs/IncrementalEquiv.lean) |

---

## 4. Reproduce Locally

```bash
git clone https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL.git
cd Adaptive-Generative-UI-Library-AGUL
npm ci
npm run build
npm run test
npm --workspace=@aikitstudio/agul-markdown run verify:wasm
npm --workspace=@aikitstudio/agul-undo run test:mutation       # requires alien-pit binary
npm --workspace=@aikitstudio/agul-access run test:mutation     # requires alien-pit binary
npm --workspace=@aikitstudio/agul-desktop run test:mutation    # requires alien-pit binary
npm --workspace=@aikitstudio/agul-markdown run test:mutation   # requires alien-pit binary
node --expose-gc bench/redteam-30axis/run-redteam-30axis.mjs
```

Press & community distribution kit (Hacker News, Reddit, Dev.to/Hashnode, X/Bluesky, LinkedIn, Discord): [`docs/press-kit-10m-benchmarks.md`](./press-kit-10m-benchmarks.md).
