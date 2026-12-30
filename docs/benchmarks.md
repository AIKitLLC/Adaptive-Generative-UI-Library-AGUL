# AGUL Benchmarks & Multi-Framework 10M-Token Stress Suite

- **Live Interactive Demo (Bouncing-Ball LAPS Race + 10M-Token Playground)**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/>
- **Landing Page**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/>
- **Machine-Readable Index**: <https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/llms.txt>
- **Measured Reference Environment**: Node `v26.15.1`, Apple M5 Pro (18 cores, 48 GB RAM, `darwin 27.3.0 arm64`), real Chrome CDP for browser 60 Hz / INP / XSS probes
- **Raw Evidence Policy**: Every number below maps directly to a reproducible script and committed JSON/Markdown run artifact in `bench/results/`. No LLM-judged scores and no fabricated timings.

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

## 2. 10-Competitor × 30-Axis Multi-Level Weighted Benchmark (`HEAD 65d979f`)

Source: [`bench/results/2026-12-30-65d979f-competitor-30axis.md`](../bench/results/2026-12-30-65d979f-competitor-30axis.md) ([JSON](../bench/results/2026-12-30-65d979f-competitor-30axis.json)) · Runner: [`bench/competitor-30axis/run-competitor-30axis.mjs`](../bench/competitor-30axis/run-competitor-30axis.mjs) · Rubric: [`bench/competitor-30axis/rubric.mjs`](../bench/competitor-30axis/rubric.mjs)

- **30 Axes (6 Levels × 5 Axes × 100 pts = 3,000 raw pts → 100.00 weighted)**, weights strictly summing to `10,000 bps = 1.0000`, aligned with **7-AXIS** (`WHY`, `GOALS`, `RULES`, `GATES`, `ARCH`, `SEC`, `PERF`).
- **330 / 330 cells audited** with explicit `measurementType` (`measured-live`, `measured-static`, `verified-capability`, `not-provided`). Single-domain libraries also display their **In-Scope Mean** across the axes they ship.

| Rank | Library | Version | Weighted / 100 | Grade | In-Scope Mean (Axes) | Direct Deps | Transitive Pkgs (MB) | Bundle (esbuild gz) | Unsafe Sinks (`danger`/`inner`/`eval`/`rehypeRaw`) |
| ---: | --- | --- | ---: | :---: | ---: | ---: | ---: | ---: | --- |
| **1** | **`@aikitstudio/agul-*`** | `0.2.0 (@65d979f)` | **98.31** | **S** | **98.4 (30/30)** | **0** *(5 leaves)* | **0** *(~0.2 MB)* | **36.03 KB** *(ChatView)* | **0 / 0 / 0 / false** |
| 2 | `@ai-sdk/react` | `4.0.219` | `24.55` | F | `71.0 (11/30)` | `6` | `52 (21.32 MB)` | `63.94 KB` | `0 / 0 / 0 / false` |
| 3 | `deltadown` | `1.1.0` | `24.03` | F | `53.7 (13/30)` | `2` | `5 (1.01 MB)` | `48.13 KB` *(w/ marked)* | `0 / 0 / 0 / false` |
| 4 | `@ag-ui/client` | `1.0.9` | `21.76` | F | `68.0 (10/30)` | `9` | `21 (10.28 MB)` | `59.60 KB` | `0 / 0 / 0 / false` |
| 5 | `@nlux/react` | `2.17.1` | `19.52` | F | `52.8 (11/30)` | `1` | `2 (0.83 MB)` | `80.38 KB` | `3 / 18 / 0 / false` |
| 6 | `@refinedev/core` | `5.0.12` | `19.16` | F | `64.4 (9/30)` | `9` | `36 (12.89 MB)` | `73.15 KB` | `0 / 0 / 0 / false` |
| 7 | `@assistant-ui/react` | `0.16.1` | `18.74` | F | `51.1 (12/30)` | `10` | `112 (32.11 MB)` | `311.91 KB` | `0 / 35 / 0 / false` |
| 8 | `streamdown` | `2.8.4` | `14.97` | F | `32.8 (14/30)` | `16` | `119 (6.68 MB)` | `198.09 KB` | `1 / 0 / 0 / true` |
| 9 | `@copilotkit/react-ui` | `1.93.2` | `14.38` | F | `41.9 (12/30)` | `10` | `965 (366.95 MB)` | `1,603.20 KB` | `0 / 0 / 0 / true` |
| 10 | `@ant-design/x` | `2.10.0` | `10.73` | F | `32.1 (11/30)` | `13` | `161 (166.40 MB)` | `617.13 KB` | `24 / 53 / 6 / false` |
| 11 | `@crayonai/react-ui` | `0.9.16` | `9.53` | F | `35.5 (9/30)` | `28` | `327 (89.27 MB)` | `529.58 KB` | `1 / 0 / 0 / false` |

---

## 3. Core Engineering Vitals

| Pillar | Verified Metric | Report / Evidence |
| --- | --- | --- |
| **Alien SWAR Zero-Import WASM** | **`6,659 B` raw / `2,967 B` gz** (`@65d979f`, `-79 B` vs `6,738 B / 2,978 B` in `5c7e8ee`), `imports: []`, SHA-256 pinned, initial `1` page (`64 KiB`), permanent **`192 KiB` (`3`-page) cap** (83× reduction from `15.56 MiB` after 5 MB hostile spikes) | [ADR 0001](./adr/0001-incremental-markdown-parser.md) · [`2026-12-29-5c7e8ee-alien-wasm-vitals.md`](../bench/results/2026-12-29-5c7e8ee-alien-wasm-vitals.md) · [`wasm-bytes.ts`](../packages/markdown/src/wasm-bytes.ts) |
| **Mutation Hardening (`alien-pit` v2.0.0)** | **`109 / 112` killed = `97.32%`** (up from `58.10%` / `86 / 148`, `0` timeouts, `0` unviable) | [`2026-12-30-902aac1-alien-pit-markdown.md`](../bench/results/2026-12-30-902aac1-alien-pit-markdown.md) |
| **`rul-sqlite` Wire-Compatible Compression** | **`210 / 210` Rust `rulite-columns 0.6.0` bidirectional interop**, **`30.71×`** 5 MiB `localStorage` turn capacity (`2,450 → 75,250` turns), `8.14×–10.17×` S6 cold archive (`0.007–0.012 ms` p50 hydrate), `1.00×` tight F1 Gorilla/LZ4 backing slabs | [`2026-12-29-8fc5d6c-rul-compression-ab.md`](../bench/results/2026-12-29-8fc5d6c-rul-compression-ab.md) |
| **Long-Session Leak Plugs** | 20× JS parsers ArrayBuffer **`-95.0%`**, AG-UI 50k-run `textHost` **`-98.5%` (66×)**, AI SDK 50k-turn `tools` **`-99.3%` (145×)**, `ChatComposer` 0 re-renders/keystroke, `ToolCallCard` 18× fewer scroll re-renders | PRs [#148](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/pull/148), [#149](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/pull/149), [#150](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/pull/150) |
| **Real Chrome 60 Hz / Mobile 4× / Security** | `14/14` CDP scenarios locked **`16.7–16.8 ms` p99**, `0` dropped 60 Hz frames, `0` Long Tasks >50/100 ms, S7 4× mobile input p99 **`13.9 ms`**, `14/14` XSS SAFE (`@8fc5d6c`); **`41/41` Playwright Chrome E2E PASS** (`@1f324b2`), **`741/741` unit tests PASS** (`@65d979f`) | [`2026-12-29-8fc5d6c-rul-compress-axis-scorecard.md`](../bench/results/2026-12-29-8fc5d6c-rul-compress-axis-scorecard.md) · PR [#153](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/pull/153) |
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
node bench/competitor-30axis/run-competitor-30axis.mjs
```

Press & community distribution kit (Hacker News, Reddit, Dev.to/Hashnode, X/Bluesky, LinkedIn, Discord): [`docs/press-kit-10m-benchmarks.md`](./press-kit-10m-benchmarks.md).
