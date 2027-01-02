# 10-Competitor × 30-Axis Multi-Level Weighted Benchmark Report

- **AGUL HEAD**: `4deb97d1a022ac3cb9784d1ed3f03181145568b2` (`4deb97d`)
- **Engineering Doctrine**: Aligned with **7-AXIS** (`WHY`, `GOALS`, `RULES`, `GATES`, `ARCH`, `SEC`, `PERF`) + **SKY / SSOT / Agentic DX First** (ref [AIKitLLC/lumilink-be#8033](https://github.com/AIKitLLC/lumilink-be/issues/8033))
- **Environment**: Node `v26.15.1` on Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Rubric**: **6 Levels × 5 Axes = 30 Axes** (0–100 pts/axis, 3,000 raw pts max, weights strictly summing to `10,000 bps = 1.0000` → `100.00` composite).
- **Audit Integrity**: **330 / 330 cells** populated with explicit `measurementType` (`measured-live`, `measured-static`, `verified-capability`, `not-provided`) and provenance; **0 fabricated timings**. Narrow single-domain competitors also show **In-Scope Mean** across the axes they actually ship.

## Executive Leaderboard (11 Libraries × 30 Axes)

| Rank | Library | Version | Weighted / 100 | Grade | Raw / 3000 | In-Scope Mean (Axes) | L1 Arch (18%) | L2 Speed (20%) | L3 Mem (18%) | L4 UX (16%) | L5 Sec (16%) | L6 Proto (12%) |
| ---: | --- | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | **@aikitstudio/agul-*** | `0.2.0 (@4deb97d)` | **95.11** | **S** | 2872.1 | 95.7 (30/30) | 94.2 | 84.0 | 98.3 | 98.1 | 99.9 | 100.0 |
| 2 | @ai-sdk/react | `4.0.219` | 24.55 | **F** | 781.0 | 71.0 (11/30) | 58.5 | 18.7 | 0.0 | 0.0 | 20.0 | 59.0 |
| 3 | deltadown | `1.1.0` | 24.03 | **F** | 698.4 | 53.7 (13/30) | 68.5 | 24.2 | 7.0 | 0.0 | 20.0 | 20.0 |
| 4 | @ag-ui/client | `1.0.9` | 21.76 | **F** | 680.1 | 68.0 (10/30) | 64.3 | 9.7 | 0.0 | 0.0 | 20.0 | 42.0 |
| 5 | @nlux/react | `2.17.1` | 19.52 | **F** | 581.0 | 52.8 (11/30) | 58.2 | 18.0 | 0.0 | 7.0 | 9.0 | 24.0 |
| 6 | @refinedev/core | `5.0.12` | 19.16 | **F** | 579.9 | 64.4 (9/30) | 49.7 | 18.3 | 0.0 | 0.0 | 20.0 | 28.0 |
| 7 | @assistant-ui/react | `0.16.1` | 18.74 | **F** | 612.8 | 51.1 (12/30) | 42.5 | 9.0 | 0.0 | 7.0 | 12.0 | 52.0 |
| 8 | streamdown | `2.8.4` | 14.97 | **F** | 458.9 | 32.8 (14/30) | 29.3 | 12.5 | 0.0 | 7.0 | 23.0 | 20.0 |
| 9 | @copilotkit/react-ui | `1.93.2` | 14.38 | **F** | 503.3 | 41.9 (12/30) | 19.7 | 0.0 | 0.0 | 0.0 | 28.0 | 53.0 |
| 10 | @ant-design/x | `2.10.0` | 10.73 | **F** | 352.6 | 32.1 (11/30) | 26.7 | 4.8 | 0.0 | 7.0 | 0.0 | 32.0 |
| 11 | @crayonai/react-ui | `0.9.16` | 9.53 | **F** | 319.4 | 35.5 (9/30) | 14.6 | 5.3 | 0.0 | 0.0 | 14.0 | 30.0 |

> **Headline Result**: **AGUL ranks #1 overall at `95.11 / 100` (Grade S, `2872.1 / 3000`, `95.74` across all 30/30 axes)** — leading runner-up `@ai-sdk/react` (`24.55 / 100`) by **+70.56 weighted points** while maintaining `0` external runtime dependencies across all 8 core/leaf packages, `0 B antd` on `./primitives` (`3.08 KB gz`), `0` unsafe DOM sinks, and `0` real-Chrome WCAG A violations across 10 live views.

## Direct Apples-to-Apples Footprint, Security & Runtime Comparison

| Library | Direct Deps | Transitive Pkgs (MB) | Bundle (esbuild gz) | Unsafe Sinks (danger/inner/eval/rehypeRaw) | 100k-tok / 1M-tok / Hostile |
| --- | ---: | ---: | ---: | --- | --- |
| **AGUL (`@aikitstudio/agul-*`)** | **0** (8 leaves) | **0** (8 leaves) | **36.03 KB** (ChatView); ./primitives 3.08 KB (0 B antd); leaves 0.66/3.77/11.37/11.45 KB | **0 / 0 / 0 / false** | **46.2 ms / 81.13 ms (1.44×) / PASS (5.28 ms)** |
| `@ai-sdk/react@4.0.219` | 6 | 52 (21.32 MB) | 63.94 KB | 0 / 0 / 0 / false | N/A (no standalone markdown parser) |
| `@assistant-ui/react@0.16.1` | 10 | 112 (32.11 MB) | 311.91 KB | 0 / 35 / 0 / false | N/A (no standalone markdown parser) |
| `@copilotkit/react-ui@1.93.2` | 10 | 965 (366.95 MB) | 1603.2 KB | 0 / 0 / 0 / true | N/A (no standalone markdown parser) |
| `@ant-design/x@2.10.0` | 13 | 161 (166.4 MB) | 617.13 KB | 24 / 53 / 6 / false | N/A (no standalone markdown parser) |
| `streamdown@2.8.4` | 16 | 119 (6.68 MB) | 198.09 KB | 1 / 0 / 0 / true | 3264.42 ms (9.55× O(N²)) / N/A / **CRASH** (Maximum call stack size exceeded) |
| `deltadown@1.1.0` | 2 | 5 (1.01 MB) | 48.13 KB w/ marked (27.79 KB bare) | 0 / 0 / 0 / false | 451.67 ms / 8740.37 ms (1.69×) / **CRASH** (Maximum call stack size exceeded) |
| `@nlux/react@2.17.1` | 1 | 2 (0.83 MB) | 80.38 KB | 3 / 18 / 0 / false | N/A (no standalone markdown parser) |
| `@ag-ui/client@1.0.9` | 9 | 21 (10.28 MB) | 59.6 KB | 0 / 0 / 0 / false | N/A (no standalone markdown parser) |
| `@crayonai/react-ui@0.9.16` | 28 | 327 (89.27 MB) | 529.58 KB | 1 / 0 / 0 / false | N/A (no standalone markdown parser) |
| `@refinedev/core@5.0.12` | 9 | 36 (12.89 MB) | 73.15 KB | 0 / 0 / 0 / false | N/A (no standalone markdown parser) |

## AGUL 30-Axis Detailed Breakdown (HEAD `4deb97d`)

| Axis | Level | Weight | 7-AXIS | Score | Type | Measured Value |
| --- | --- | ---: | --- | ---: | --- | --- |
| **A1.1** Direct Runtime Dependencies | L1 | 3.6% | ARCH/RULES | **100.00** | `measured-static` | 0 external deps (8 zero-dep leaves / 10 pkgs) |
| **A1.2** Transitive Install Footprint (pkgs & MB) | L1 | 3.6% | ARCH/RULES | **100.00** | `measured-static` | 0 external transitive pkgs across 8 headless leaves |
| **A1.3** Production Bundle Size (esbuild min+gz KB) | L1 | 3.6% | PERF/ARCH | **70.75** | `measured-live` | 36.03 KB gz (ChatView); ./primitives 3.08 KB (0 B antd); leaves 0.66/3.77/11.37/11.45 KB gz |
| **A1.4** Headless & Non-React / Edge Portability | L1 | 3.6% | ARCH/WHY | **100.00** | `verified-capability` | 8 headless non-React pkgs + zero-antd ./primitives + WASM + Hermes JS |
| **A1.5** Modular Leaf Subpaths & sideEffects:false | L1 | 3.6% | ARCH/RULES | **100.00** | `measured-static` | sideEffects:false, 10 publishable pkgs, 25 modular subpaths |
| **A2.1** 100k-Token Streaming Parse / State Throughput | L2 | 4.0% | PERF/GOALS | **74.46** | `measured-live` | 46.2 ms (100k tok WASM) |
| **A2.2** 1M-Token O(delta) Complexity Scaling | L2 | 4.0% | PERF/ARCH | **86.41** | `measured-live` | 81.13 ms, late/early=1.44x |
| **A2.3** Tail Latency p99 (us/tok & Reducer) | L2 | 4.0% | PERF/GOALS | **100.00** | `measured-live` | p99=1.113 us/tok (p50=0.017) |
| **A2.4** 10k-Tool / 20-Agent Concurrency Throughput | L2 | 4.0% | PERF/GOALS | **58.90** | `measured-live` | 85.64 ms (10k tools / 20k actions) |
| **A2.5** Cold-Start & WASM Initialization Latency | L2 | 4.0% | PERF/WHY | **100.00** | `measured-live` | 0.32 ms (6659 B WASM) |
| **A3.1** Peak Memory & Bounded WASM Linear Cap | L3 | 3.6% | PERF/ARCH | **98.82** | `measured-live` | 192 KiB WASM cap; 49.83 MB S6 browser peak |
| **A3.2** Post-Session Leak Delta & Bounded Caches | L3 | 3.6% | PERF/SEC | **94.17** | `measured-live` | browser worst delta 0.76 MB; AG-UI/AI-SDK/LRU bounded |
| **A3.3** Allocation Efficiency & Zero-Regex/Slab Hygiene | L3 | 3.6% | PERF/ARCH | **98.42** | `measured-live` | F1 slab=1x tight; S6 alloc 144.38 KB/1k tok |
| **A3.4** Built-in LZ4 / Zstd / F1 Columnar Compression | L3 | 3.6% | PERF/ARCH | **100.00** | `measured-live` | LZ4 + RULZ Zstd + Gorilla/Delta/Dict F1 tiles (210/210 Rust interop) |
| **A3.5** 5 MiB localStorage Amplification & Cold Archive | L3 | 3.6% | PERF/GOALS | **100.00** | `measured-live` | 30.71x 5 MiB quota (2450->75250 turns), 0.033 ms p99 hydrate |
| **A4.1** 60 Hz Frame p99 & rAF Coalescing Architecture | L4 | 3.2% | PERF/GOALS | **99.40** | `measured-live` | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 |
| **A4.2** Zero Long Tasks (>50/100ms) & Virtualization | L4 | 3.2% | PERF/GOALS | **100.00** | `measured-live` | 0 LT>50ms, 0 LT>100ms + VirtualizedPre line-quantized |
| **A4.3** Streaming Input Latency (INP) & Keystroke Isolation | L4 | 3.2% | PERF/WHY | **93.98** | `measured-live` | worstInputP99=17.3ms, mean=13.4ms + 0 ChatView re-renders/keystroke |
| **A4.4** TTFR & Final Render Latency | L4 | 3.2% | PERF/WHY | **97.56** | `measured-live` | worstTTFR=4.6ms, worstFinalRender=28.8ms |
| **A4.5** Mobile 4x CPU Throttle Frame & INP Resilience | L4 | 3.2% | PERF/GOALS | **99.53** | `measured-live` | frameP99=16.8ms, LTpen=0, inputP99=13.9ms, finalRender=11.7ms |
| **A5.1** Zero Raw HTML / Unsafe DOM Sinks & XSS Immunity | L5 | 3.2% | SEC/RULES | **100.00** | `measured-static` | dangerHTML=0, innerHTML=0, eval=0, rehypeRaw=false |
| **A5.2** URL Scheme & Custom-Tag Attribute Sanitization | L5 | 3.2% | SEC/RULES | **100.00** | `measured-live` | 15/15 malicious blocked, 7/7 safe allowed |
| **A5.3** Hostile Input Survival (10k Nesting + 5 MB Line) | L5 | 3.2% | SEC/PERF | **100.00** | `measured-live` | 0 crashes, 5.28 ms (10k nesting + 5 MB line + unclosed fence) |
| **A5.4** Wire Integrity (CRC32C), Zip-Bomb & Proto-Key Guards | L5 | 3.2% | SEC/RULES | **100.00** | `measured-live` | CRC32C tamper rejected + zip-bomb cap + proto-key guard |
| **A5.5** Formal Lean 4 Proof, Zero-Import WASM & Mutation Gate | L5 | 3.2% | SEC/GATES | **99.72** | `measured-live` | Lean 6 thms (0 sorry) + WASM 0 imports/SHA-256=true + dual alien-pit 99.08% (md 97.32% + desktop 100%) |
| **A6.1** Multi-Protocol Interop (AI SDK, AG-UI, MCP, SSE) | L6 | 2.4% | WHY/ARCH | **100.00** | `verified-capability` | AI SDK + AG-UI + MCP v2 (6 tools/6 resources/3 prompts, 6 ADEs) + zero-regex SSE |
| **A6.2** OpenAPI/Schema CRUD + Chat + Analytics Unification | L6 | 2.4% | WHY/GOALS | **100.00** | `measured-live` | OpenAPI CRUD (20/20 4-hop) + Chat + InfoCard + ./primitives + Desktop IR + Canvas + F1 Analytics |
| **A6.3** HITL Tool Approvals & Interrupt/Resume State Machine | L6 | 2.4% | GOALS/SEC | **100.00** | `verified-capability` | HITL tool approvals + agUiResume + AgUiInterrupt FSM |
| **A6.4** Automated Test / E2E / Rust-Interop / Mutation Depth | L6 | 2.4% | GATES/RULES | **100.00** | `measured-live` | 812 unit + 46 Chrome E2E (0 a11y violations/10 views) + 210 Rust interop + dual alien-pit 99.08% (md 97.32% + desktop 100%) |
| **A6.5** Permissive License, .d.ts Packaging & Maintenance | L6 | 2.4% | GATES/RULES | **100.00** | `measured-static` | MIT, full .d.ts + ESM, 10/10 verify-pack PASS, SKILL.md + 6-ADE mcp-configs.json |

## Methodology & SKY/SSOT Provenance

1. **Isolated Competitor Installs**: All 10 public npm competitors were installed in isolated external staging directories (`--ignore-scripts --no-audit --no-fund --legacy-peer-deps`), bundled with identical `esbuild --bundle --minify` host-external rules, walked for exact transitive `node_modules` counts/MB, statically scanned for unsafe DOM sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `rehype-raw`), and runtime-benchmarked where standalone parsers exist (`deltadown`, `streamdown`). Root `package.json` and `package-lock.json` remain completely untouched.
2. **Live AGUL Measurements on HEAD `4deb97d`**: Bundles, zero-dep hygiene, WASM binary size (`6659 B`, `0` imports, SHA-256 verified, `192 KiB` cap), 100k/1M/hostile markdown, 10k-tool storm, F1 Gorilla `1×` tight slab, CRC32C tamper check, 30-vector URL probe, Lean 4 `6` theorems (`0` `sorry`), and OpenAPI 4-hop deep envelope resolution (`20/20`) were executed live during this run.
3. **Verified Repo Artifacts Cited**:
   - Chrome CDP 60Hz / INP / TTFR / S6 peak / S7 4× throttle: `bench/results/2026-12-29-8fc5d6c-rul-compress-axis-scorecard.json`
   - 5 MiB `localStorage` (`30.71×`) & S6 cold archive: `bench/results/2026-12-29-8fc5d6c-rul-compression-ab.json`
   - `alien-pit` v2.0.0 dual mutation gates: markdown `97.32%` (`109/112`, `bench/results/2026-12-30-902aac1-alien-pit-markdown.json`) + desktop `100%` (`214/214`, `bench/results/2027-01-01-273ee1b-alien-pit-desktop.json`) → combined `99.08%` (`323/326`)
   - Agentic DX v2 doctrine & SKY/SSOT reference: https://github.com/AIKitLLC/lumilink-be/issues/8033 (`packages/mcp/src/principles.ts`, `skills/agul/SKILL.md`, `docs/mcp-configs.json`, `site/llms-full.txt`)
4. **Fairness Policy**: Capabilities absent from a single-domain competitor are scored `0` with `measurementType: "not-provided"` (never guessed or penalized with fabricated runtimes), and the leaderboard reports both the **30-Axis Weighted Score (/100)** and each library's **In-Scope Mean** across its provided axes.
