# Developer Press Kit — AGUL 10M-Token Stress Benchmarks

Ready-to-publish, strictly evidence-backed drafts for external developer channels. Every number links back to the SSOT artifacts in [`docs/benchmarks.md`](./benchmarks.md) and [`bench/results/`](../bench/results/) (`HEAD f96cb41` / `65d979f`, Node `v26.15.1`, Apple M5 Pro).

- **Live Bouncing-Ball LAPS Demo**: `https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/`
- **GitHub Repo**: `https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL`
- **Benchmark Hub**: `https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/benchmarks.md`
- **ADR 0001 (Parser Decision)**: `https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/adr/0001-incremental-markdown-parser.md`

---

## 1. Hacker News (`Show HN`)

**Title**: `Show HN: AGUL – Streaming 10M tokens at 60 FPS with a 6.6 KB zero-import WASM scanner`

**Body**:

> We built an open-source stress benchmark and interactive browser demo (`$0` cost, seeded synthetic streams) to test how AI chat / Generative UI libraries hold up when an agent streams 100K → 10M tokens, 10,000 tool calls, and hostile markdown (10,000-deep nesting + 5 MB single lines + XSS canaries).
>
> Live bouncing-ball LAPS race & 10M-token playground:
> https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/
>
> Repo & raw JSON benchmarks:
> https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/benchmarks.md
>
> What we measured on Node v26.15.1 (Apple M5 Pro, identical fixtures, multi-sample after warmup):
> - **100K tokens (64-tok frames)**: AGUL WASM 3.04 ms · AGUL JS fallback 3.11 ms · deltadown 38.33 ms (12.6×) · markdown-it 9,780 ms · marked 10,825 ms · streamdown & react-markdown timed out >12s
> - **1M tokens**: AGUL WASM 18.04 ms (84 MB heap) · deltadown 255.87 ms (14.2×, 163 MB) · full re-parsers timed out >15s
> - **10M tokens (40 MB marathon)**: AGUL WASM 133.51 ms (364 MB heap, 192 KiB bounded WASM linear memory) · deltadown 2,423.75 ms (18.2×, 1,408 MB heap)
> - **Hostile input (10k nesting + 5 MB single line)**: AGUL WASM 4.53 ms (OK) · markdown-it 12.68 ms (OK) · deltadown, marked, streamdown, react-markdown all crashed with `RangeError: Maximum call stack size exceeded`
> - **10,000 tool calls**: AGUL AI SDK batch 11.37 ms · AGUL AG-UI batch 15.07 ms · assistant-stream 59.96 ms (5.3×) · @ag-ui/client 40,596 ms (3,570×) · ai `readUIMessageStream` timed out >12s (3,221/10,000)
> - **Bundle (esbuild min+gzip)**: AGUL core chat 11.37 KB, markdown+WASM 11.45 KB, full ChatView 36.03 KB (0 external runtime deps on all 5 core/leaf packages)
>
> Engineering details that mattered most:
> 1. **Bounded 192 KiB WASM memory cap**: `WebAssembly.Memory.grow()` never shrinks, so a 5 MB single-line input permanently bloated our first scanner to 15.56 MiB. Switching to a fixed 64 KiB sliding window + 4-byte fixnum SWAR EOL scan dropped WASM to 6,659 B raw / 2,967 B gz (0 imports, SHA-256 pinned) with a permanent 3-page (192 KiB) cap.
> 2. **Hermes / non-WASM parity**: bit-for-bit identical JS fallback sharing a single 128 KiB scratch buffer across concurrent parsers.
> 3. **Security & correctness**: 0 `dangerouslySetInnerHTML`/`innerHTML`/`eval`, strict URL scheme & custom-tag allowlist, Lean 4 equivalence proof (`0 sorry`), and `alien-pit` mutation testing (`109/112 = 97.32%`).
> 4. **Optional `rul-sqlite`-compatible compression**: LZ4/RULZ Zstd + F1 columnar tiles (`210/210` Rust cross-interop), boosting a 5 MiB `localStorage` quota from 2,450 → 75,250 turns (`30.71×`).
>
> Caveats: single-domain libraries (like pure markdown parsers) are compared fairly with their In-Scope Mean in the 30-axis suite. Every raw sample, timeout, and crash is committed as JSON. Happy to answer questions on SWAR in WASM, bounded-window streaming, or the Chrome 60 Hz frame scheduler!

---

## 2. Reddit (`r/reactjs`, `r/webdev`, `r/typescript`, `r/LocalLLaMA`)

**Title**: `We benchmarked streaming AI chat & markdown libraries up to 10M tokens (plus hostile 10k-deep nesting) — live bouncing-ball LAPS race + raw JSON`

**Body**:

> In an Agent Development Environment (ADE), a single reply can stream hundreds of thousands of tokens of code, diffs, tables, and thousands of tool calls. If your chat UI is `O(n²)` per token or retains unbounded memory, the UI stalls even when the model is fast.
>
> We built an interactive browser stress lab (runs completely client-side, `$0`, seeded synthetic stream) with a bouncing-ball **LAPS** race visualizer modeled after `rul-sqlite`:
>
> **Try it live**: https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/
>
> ### Headline Results (Node v26.15.1, Apple M5 Pro, identical fixtures)
>
> | Scenario | AGUL Alien WASM | deltadown 1.1.0 | markdown-it 15.3 | marked 18.4 | streamdown 2.8 / react-markdown 10.1 |
> | --- | ---: | ---: | ---: | ---: | --- |
> | **100K tokens** | **3.04 ms** | 38.33 ms (12.6×) | 9,780 ms | 10,825 ms | TIMEOUT >12s |
> | **1M tokens** | **18.04 ms** | 255.87 ms (14.2×) | TIMEOUT >15s | TIMEOUT >15s | TIMEOUT >15s |
> | **10M tokens (40 MB)** | **133.51 ms** (364 MB) | 2,423.75 ms (18.2×, 1,408 MB) | TIMEOUT >18s | TIMEOUT >18s | TIMEOUT >18s |
> | **Hostile (10k nesting + 5 MB line)** | **4.53 ms (OK)** | **CRASH** (stack) | 12.68 ms (OK) | **CRASH** (stack) | **CRASH** (stack) |
>
> **10,000-Tool Storm**: AGUL AI SDK batch **11.37 ms** · AGUL AG-UI batch **15.07 ms** · `assistant-stream` 59.96 ms (5.3×) · `@ag-ui/client` 40,596 ms (3,570×) · `ai` `readUIMessageStream` TIMEOUT >12s.
>
> **Key takeaways we learned optimizing React + WASM**:
> - Keep `WebAssembly.Memory` **bounded** (`192 KiB` fixed sliding window), because `memory.grow()` never shrinks.
> - Split zero-dependency leaf libraries (`@aikitstudio/agul-frame-loop` `0.66 KB gz`, `@aikitstudio/agul-codec` `1.56–11.68 KB gz`, `@aikitstudio/agul-markdown` `11.45 KB gz`).
> - Coalesce updates into one shared re-entrant `requestAnimationFrame` loop (20 concurrent chats = 1 rAF callback).
> - Isolate composer keystroke state from `ChatView` (0 `ChatView` re-renders per keystroke) and quantize diff virtualizer scroll state to line indices (18× fewer re-renders).
> - All raw JSON reports, ADR, and reproducibility scripts: https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/benchmarks.md
>
> Note: We also included a fair **In-Scope Mean** column in our 10-competitor × 30-axis benchmark so narrow single-domain packages aren't unfairly penalized for features outside their scope. Feedback and PRs welcome!

---

## 3. Dev.to / Hashnode / Medium (Technical Deep-Dive Outline + Lead)

**Title**: `How We Streamed 10,000,000 Tokens at 60 FPS with a 6.6 KB Zero-Import WASM Scanner (and Fixed a 15.56 MiB Memory Trap)`

**Tags**: `#webdev`, `#react`, `#webassembly`, `#performance`, `#ai`

**Article Body**:

> Agents in modern dev environments stream huge replies full of code fences, unified diffs, tables, and thousands of parallel tool calls. When we stress-tested popular React AI/markdown stacks against deterministic 100K → 10M-token streams and hostile inputs (10,000-deep nesting + 5 MB unbroken single lines), most libraries either hit `O(n²)` timeouts or crashed with `RangeError: Maximum call stack size exceeded`.
>
> We published an interactive **Bouncing-Ball LAPS Race** and 10M-token playground you can run directly in your browser (including a "Race LIVE in this browser" mode on your own CPU):
> https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/
>
> ### 1. Why `WebAssembly.Memory.grow()` Is a Hidden Trap
> In WebAssembly, linear memory can grow—it can never shrink. On our first scanner, a single 5 MB hostile line forced `memory.grow()` up to **15.56 MiB**, held permanently for the tab's lifetime. Switching to a fixed **64 KiB sliding window** + **4-byte pure-fixnum SWAR** newline scanner (written in Alien, compiled to **6,659 B raw / 2,967 B gz**, `imports: []`, SHA-256 pinned) capped total linear memory at **3 pages (`192 KiB`) forever** — an **83× reduction** — while outperforming the pure-JS fallback.
>
> ### 2. Real Multi-Framework Stress Numbers
> *(Insert Markdown tables from [`docs/benchmarks.md`](./benchmarks.md) §1 and §2.)*
>
> ### 3. Mutation Testing Our WASM Scanner with `alien-pit`
> Unit tests aren't enough for a byte scanner handling untrusted LLM output. We wired [`alien-pit`](https://github.com/AIKitLLC/alien-pit) v2.0.0 into `npm run test:mutation`, lifting mutation kill rate from **58.10% (86/148)** to **97.32% (109/112)**, with `0` timeouts and `0` unviable mutants.
>
> ### 4. Cutting Real Memory Leaks in Long Agent Sessions
> - Plugged unbounded `textHost` Map retention in AG-UI (`-98.5%` heap over 50k runs) and `tools` Set retention in AI SDK (`-99.3%` over 50k turns).
> - Shared one 128 KiB scratch buffer across JS/Hermes parsers (`-95.0%` ArrayBuffer RAM for 20 concurrent chats).
> - Fixed `33.28×` backing `ArrayBuffer` slab retention in Gorilla/LZ4 F1 columnar tiles (`1.00×` tight slices, `-97.0%` RAM).
> - Added opt-in `rul-sqlite`-compatible LZ4 / RULZ Zstd compression (`210/210` Rust cross-interop), turning a 5 MiB `localStorage` quota from **2,450 → 75,250 turns (`30.71×`)**.
>
> ### 5. Reproduce Everything Yourself
> Clone https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL, run `bench/stress-race/run-framework-race.mjs` and `bench/competitor-30axis/run-competitor-30axis.mjs`, and inspect every raw JSON sample in `bench/results/`.

---

## 4. X / Twitter Thread & Bluesky / Mastodon

**Post 1/6**:
> How fast does your AI chat UI hold up at **10,000,000 tokens**, **10,000 tool calls**, and **10,000-deep hostile nesting**?
>
> We benchmarked 11 real frameworks & built a live bouncing-ball **LAPS** race you can run in your browser ($0, zero API calls):
> https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/

**Post 2/6**:
> Streaming Markdown (Node v26, Apple M5 Pro, identical fixtures):
> • 100K tok: AGUL WASM **3.04 ms** vs deltadown 38.3 ms (12.6×) · markdown-it 9.8s · marked 10.8s · streamdown & react-markdown TIMEOUT >12s
> • 10M tok (40 MB): AGUL **133.5 ms** (364 MB) vs deltadown 2.42s (1.4 GB!)

**Post 3/6**:
> Hostile input (10k-deep nesting + 5 MB single line + XSS canaries):
> • AGUL Alien SWAR WASM: **4.53 ms · OK** (0 XSS)
> • markdown-it: 12.68 ms · OK
> • deltadown, marked, streamdown, react-markdown: **CRASH** (`Maximum call stack size exceeded`)

**Post 4/6**:
> 10,000-Tool Storm state engine:
> • AGUL AI SDK O(1) batch: **11.37 ms**
> • AGUL AG-UI O(1) batch: **15.07 ms**
> • assistant-stream: 59.96 ms (5.3×)
> • @ag-ui/client: 40,596 ms (3,570×)
> • ai readUIMessageStream: TIMEOUT >12s

**Post 5/6**:
> How we got there with **0 runtime deps** on 5 core/leaf packages:
> • 6,659 B zero-import Alien SWAR WASM scanner (SHA-256 pinned, **192 KiB** permanent linear memory cap)
> • `alien-pit` mutation score: **97.32%** (109/112)
> • Lean 4 equivalence proof (`0 sorry`)
> • Optional `rul-sqlite` LZ4/Zstd (`30.71×` localStorage turns)

**Post 6/6**:
> Every raw sample, crash, timeout, and the 10-competitor × 30-axis rubric (`98.31/100 Grade S`) is open source and reproducible:
> https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/benchmarks.md
>
> Try "Race LIVE in this browser" on your own CPU!

---

## 5. LinkedIn / Discord / Engineering Slack Blurb

> We just published AGUL's reproducible **10M-Token Stress Race & 30-Axis Multi-Framework Benchmark** — complete with an interactive bouncing-ball **LAPS** visualization inspired by `rul-sqlite`:
> https://aikitllc.github.io/Adaptive-Generative-UI-Library-AGUL/stress-10m/
>
> Highlights on identical deterministic fixtures (Apple M5 Pro, Node v26.15.1, real Chrome CDP):
> - **10M tokens (40 MB)**: **133.5 ms** (`192 KiB` fixed WASM memory cap, **18.2× faster** & **3.9× less RAM** than `deltadown`)
> - **10,000 tool calls**: **11.37 ms** (`3,570× faster` than `@ag-ui/client`, `5.27× faster` than `assistant-stream`)
> - **Hostile input**: **4.53 ms OK** while 4 major recursive parsers crash with stack overflow
> - **Footprint & Security**: **0 runtime deps** on all 5 core/leaf packages, `36.03 KB gz` full `ChatView`, `0` unsafe DOM sinks, `97.32%` `alien-pit` mutation score, `41/41` Chrome E2E, `741/741` unit tests
> - **30-Axis Benchmark**: **#1 at 98.31/100 (Grade S)** across 11 libraries (with fair In-Scope Means)
>
> Full methodology & raw JSON: https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL/blob/main/docs/benchmarks.md
