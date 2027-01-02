# AGUL Benchmarks & Multi-Framework 10M-Token Stress Suite

- **Live Interactive Demo (Bouncing-Ball LAPS Race + 10M-Token Playground)**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/>
- **Landing Page**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/>
- **Machine-Readable Index**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/llms.txt>
- **Measured Reference Environment**: Node `v26.15.1`, Apple M5 Pro (18 cores, 48 GB RAM, `darwin arm64`), real Chrome CDP for browser 60 Hz / INP / XSS probes
- **Raw Evidence Policy**: Every number below maps directly to a reproducible script and committed JSON/Markdown run artifact in `bench/results/`. Work vs Physical metrics are strictly separated (Doctrine V1), zero-valued counters carry explicit provenance (Doctrine P11/V8), mutation suppression counts are disclosed honestly, and no LLM-judged scores or fabricated timings are used.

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

## 2. Neutral Brutal Red-Team 10-Competitor × 30-Axis Benchmark (`HEAD 6ab11fd`)

Source: [`bench/results/2027-01-02-6ab11fd-redteam-30axis.md`](../bench/results/2027-01-02-6ab11fd-redteam-30axis.md) ([JSON](../bench/results/2027-01-02-6ab11fd-redteam-30axis.json)) · Runner: [`bench/redteam-30axis/run-redteam-30axis.mjs`](../bench/redteam-30axis/run-redteam-30axis.mjs)

- **Strictly Neutral Industry-Standard Rubric (30 Axes across 6 Levels = 3,000 raw pts → 100.00 weighted)**: Zero home-field axis names and zero vanity inflation. Incumbents receive full credit for ecosystem adoption, stars, downloads, framework integrations, and shipped features; AGUL keeps `0` GitHub stars, `216/wk` npm downloads, `4/12` packages currently published on npm, and full-stack `AGULRenderer + antd` (`521.33 KB gz`) completely uninflated.
- **Competitor Best-Strengths Extraction**: `24 / 30` competitor strengths shipped (`+12.54` pts from `#3 67.39` BEFORE → **`#1 79.93 / 100 B+`** AFTER).

| Rank | Library | Weighted / 100 | Grade | L1 Adoption & Maturity | L2 Perf & Bundle | L3 Security & Assurance | L4 Chat & Markdown UX | L5 State & Protocols | L6 Ecosystem & DX |
| ---: | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **1** | **AGUL (`main@6ab11fd`)** | **79.93** | **B+** | 51.6 | 85.2 | 92.8 | 82.8 | 87.0 | 80.4 |
| 2 | `@ai-sdk/react` | `71.66` | `B` | 90.6 | 59.4 | 59.0 | 66.6 | 68.2 | 87.4 |
| 3 | `@assistant-ui/react` | `71.04` | `B` | 73.4 | 55.4 | 61.0 | 87.6 | 58.2 | 87.2 |
| 4 | `@copilotkit/react-ui` | `60.48` | `C` | 66.0 | 24.4 | 50.0 | 76.0 | 56.4 | 89.4 |
| 5 | `@refinedev/core` | `58.78` | `D` | 76.6 | 54.0 | 65.0 | 41.4 | 64.0 | 57.4 |
| 6 | `@ag-ui/client` | `57.24` | `D` | 81.8 | 51.8 | 46.0 | 28.0 | 67.0 | 75.4 |
| 7 | `@nlux/react` | `54.28` | `D` | 55.0 | 57.2 | 45.0 | 69.2 | 37.0 | 57.0 |
| 8 | `@ant-design/x` | `53.70` | `D` | 56.2 | 35.0 | 42.0 | 85.2 | 34.4 | 62.4 |
| 9 | `@crayonai/react-ui` | `53.70` | `D` | 57.0 | 33.2 | 41.0 | 74.4 | 48.4 | 64.0 |
| 10 | `streamdown` | `44.96` | `F` | 67.4 | 35.8 | 31.0 | 56.0 | 45.8 | 30.4 |
| 11 | `deltadown` | `42.98` | `F` | 57.6 | 56.6 | 33.0 | 38.0 | 53.0 | 18.0 |

---

## 3. Core Engineering Vitals & Multi-Sample Limit-Push (`HEAD 565d7db` / `ab8d6d5`)

Source: [`bench/results/2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) ([JSON](../bench/results/2027-01-02-565d7db-limit-push.json)) · Runner: [`bench/limit-push/run-all-cases.mjs`](../bench/limit-push/run-all-cases.mjs) (all Node benchmarks `samples >= 3`, Work vs Physical separated, `123/123` zero-counter provenance `measured`)

| Pillar | Verified Metric | Report / Evidence |
| --- | --- | --- |
| **Alien SWAR Zero-Import WASM** | **`6,641 B` raw / `2,952 B` gz**, `0` host imports (`measured`), SHA-256 pinned, initial `1` page (`64 KiB`), permanent **`192 KiB` (`3`-page) cap** (`64 KiB` actual peak after 50M-token marathon) | [ADR 0001](./adr/0001-incremental-markdown-parser.md) · [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) · [`wasm-bytes.ts`](../packages/markdown/src/wasm-bytes.ts) |
| **Mutation Hardening (`alien-pit` v2.0.0 `--kinds standard`)** | **Markdown**: **`277 / 278` (`99.64%`, `0` unviable; `56` suppressed via `22` `pit:ignore` lines → `82.93%` effective incl. suppressed)** · **Desktop (7 modules on `ab8d6d5`)**: **`476 / 476` (`100.00%`, `0` unviable; `17` suppressed → `96.55%` effective incl. suppressed)** | [`2027-01-02-rt2-alien-pit-markdown-standard.json`](../bench/results/2027-01-02-rt2-alien-pit-markdown-standard.json) · [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
| **`rul-sqlite` Wire-Compatible Compression** | **`210 / 210` Rust `rulite-columns 0.6.0` bidirectional interop**, **`94.63×`** 5 MiB `localStorage` turn capacity (`2,700 → 255,500` turns on `565d7db`), `1.00×` tight F1 Gorilla/LZ4 backing slabs | [`2026-12-29-8fc5d6c-rul-compression-ab.md`](../bench/results/2026-12-29-8fc5d6c-rul-compression-ab.md) · [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
| **Zero-`antd` Primitives & Bundle Footprint (gzip-9)** | **12 publishable packages (10 zero-dep leaves)**: `@aikitstudio/agul-react/primitives/MarkdownContent` **`16.86 KB gz`** (`0 B antd`), full `@aikitstudio/agul-react/primitives` **`23.02 KB gz`** (`0 B antd`), `ChatView` (`47.93 KB` antd ext / `238.12 KB` `+antd`), `AGULRenderer+antd` (`521.33 KB`), `@aikitstudio/agul-desktop` (`9.79 KB` root / `10.17 KB` `./dynamic-renderer`) | [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
| **Real Chrome 60 Hz / Mobile 4× / Security** | `14/14` live `chromium-159.0.8154.113` CDP runs on `565d7db` locked **`16.7–16.8 ms` p99**, **`0`** dropped 60 Hz frames (down from `53`), **`0`** Long Tasks >50/100 ms, **`0`** XSS triggers (`0` `innerHTML`/`dangerouslySetInnerHTML` across all 12 packages) | [`2027-01-02-565d7db-limit-push.md`](../bench/results/2027-01-02-565d7db-limit-push.md) |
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
npm --workspace=@aikitstudio/agul-markdown run test:mutation   # requires alien-pit binary
npm --workspace=@aikitstudio/agul-desktop run test:mutation    # requires alien-pit binary
node --expose-gc --max-old-space-size=8192 bench/limit-push/run-all-cases.mjs
```

Press & community distribution kit (Hacker News, Reddit, Dev.to/Hashnode, X/Bluesky, LinkedIn, Discord): [`docs/press-kit-10m-benchmarks.md`](./press-kit-10m-benchmarks.md).
