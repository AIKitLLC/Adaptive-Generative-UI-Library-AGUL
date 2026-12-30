# Multi-Framework 10M-Token Stress Race Benchmark Report

- **AGUL HEAD**: `f96cb412913c967f019d5488ec343503ed2e2652` (`f96cb41`)
- **Environment**: Node `v26.15.1` on Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Methodology**: Every runtime entry executes live on identical deterministic fixtures (multi-sample after warmup, `--expose-gc`). Real crashes and real wall-clock timeout caps are recorded verbatim (`0` fabricated numbers).

## S1a: 100K Tokens — 100,000-Token Markdown Stream (64-tok Batches)

Deterministic 400 KB Markdown corpus streamed in 64-token (256 B) frames — compares O(delta) incremental parsers vs full re-parse engines.

| Framework | Version | Status | Median (ms) | P95 (ms) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL (Alien SWAR WASM)** | `0.2.0 (@f96cb41)` | `OK` | **3.04** | 3.29 | 2.9–3.29 | baseline | 42.52 MB | 32,894,737 tok/s |
| **AGUL (Hermes JS Fallback)** | `0.2.0 (@f96cb41)` | `OK` | **3.11** | 4.35 | 1.67–4.35 | baseline | 44.82 MB | 32,154,341 tok/s |
| deltadown | `1.1.0` | `OK` | 38.33 | 41.06 | 29.46–41.06 | 12.61× slower | 29.92 MB | 2,608,923 tok/s |
| markdown-it (re-parse) | `15.3.0` | `OK` | 9780.44 | 9780.44 | 9780.44–9780.44 | 3217.25× slower | 144.89 MB | 10,224 tok/s |
| marked (re-parse) | `18.4.4` | `OK` | 10825.5 | 10825.5 | 10825.5–10825.5 | 3561.02× slower | 96.68 MB | 9,237 tok/s |
| react-markdown (unified) | `10.1.0` | `TIMEOUT` | — | — | — | TIMEOUT | 135.27 MB | Timed out > 12,000 ms — O(N^2) re-parse completed only 29,056 / 100,000 tokens |
| streamdown (Vercel) | `2.8.4` | `TIMEOUT` | — | — | — | TIMEOUT | 178.4 MB | Timed out > 12,000 ms — O(N^2) re-parse completed only 93,120 / 100,000 tokens |

## S1: 1M Tokens — 1,000,000-Token Long Reply Stream

4 MB Markdown stream in 1,000-token (4 KB) batches — exposes O(N^2) blowups in full re-parse frameworks vs O(delta) Alien SWAR WASM.

| Framework | Version | Status | Median (ms) | P95 (ms) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL (Alien SWAR WASM)** | `0.2.0 (@f96cb41)` | `OK` | **18.04** | 18.93 | 13.32–18.93 | baseline | 83.95 MB | 55,432,373 tok/s |
| **AGUL (Hermes JS Fallback)** | `0.2.0 (@f96cb41)` | `OK` | **20.12** | 20.55 | 19.73–20.55 | baseline | 83.91 MB | 49,701,789 tok/s |
| deltadown | `1.1.0` | `OK` | 255.87 | 258.34 | 251.34–258.34 | 14.18× slower | 162.97 MB | 3,908,235 tok/s |
| markdown-it (re-parse) | `15.3.0` | `TIMEOUT` | — | — | — | TIMEOUT | 178.08 MB | Timed out > 15,000 ms — O(N^2) re-parse completed only 447,000 / 1,000,000 tokens |
| marked (re-parse) | `18.4.4` | `TIMEOUT` | — | — | — | TIMEOUT | 141.6 MB | Timed out > 15,000 ms — O(N^2) re-parse completed only 442,000 / 1,000,000 tokens |
| react-markdown (unified) | `10.1.0` | `TIMEOUT` | — | — | — | TIMEOUT | 323.24 MB | Timed out > 15,000 ms — O(N^2) re-parse completed only 102,000 / 1,000,000 tokens |
| streamdown (Vercel) | `2.8.4` | `TIMEOUT` | — | — | — | TIMEOUT | 235.3 MB | Timed out > 15,000 ms — O(N^2) re-parse completed only 405,000 / 1,000,000 tokens |

## S6: 10M Marathon — 10,000,000-Token Marathon Stream (40 MB)

40 MB continuous token marathon streamed in 10,000-token (40 KB) bursts — tests sustained O(delta) throughput and bounded 192 KiB WASM memory.

| Framework | Version | Status | Median (ms) | P95 (ms) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL (Alien SWAR WASM)** | `0.2.0 (@f96cb41)` | `OK` | **133.51** | 134.32 | 131.94–134.32 | baseline | 363.89 MB | 74,900,756 tok/s |
| **AGUL (Hermes JS Fallback)** | `0.2.0 (@f96cb41)` | `OK` | **136.73** | 138.65 | 134.81–138.65 | baseline | 364.06 MB | 73,136,839 tok/s |
| deltadown | `1.1.0` | `OK` | 2423.75 | 2497.52 | 2390.65–2497.52 | 18.15× slower | 1408.23 MB | 4,125,838 tok/s |
| markdown-it (re-parse) | `15.3.0` | `TIMEOUT` | — | — | — | TIMEOUT | 489.54 MB | Timed out > 18,000 ms — O(N^2) re-parse completed only 1,550,000 / 10,000,000 tokens |
| marked (re-parse) | `18.4.4` | `TIMEOUT` | — | — | — | TIMEOUT | 365.47 MB | Timed out > 18,000 ms — O(N^2) re-parse completed only 1,530,000 / 10,000,000 tokens |
| streamdown (Vercel) | `2.8.4` | `TIMEOUT` | — | — | — | TIMEOUT | 1088.3 MB | Timed out > 18,000 ms — O(N^2) re-parse completed only 1,410,000 / 10,000,000 tokens |

## S5: Hostile (10k + 5MB) — Hostile Input (10,000-Deep Nesting + 5 MB Single Line + XSS)

Adversarial 10,000-deep blockquote nesting + 5 MB unbroken single line + unclosed fence + XSS canaries. Recursive parsers crash with stack overflow.

| Framework | Version | Status | Median (ms) | P95 (ms) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL (Alien SWAR WASM)** | `0.2.0 (@f96cb41)` | `OK` | **4.53** | 4.69 | 4.06–4.69 | baseline | 305.72 MB |  |
| markdown-it (re-parse) | `15.3.0` | `OK` | 12.68 | 15.2 | 7.32–15.2 | 2.8× slower | 164.94 MB |  |
| **AGUL (Hermes JS Fallback)** | `0.2.0 (@f96cb41)` | `OK` | **12.7** | 13.16 | 12.5–13.16 | baseline | 305.76 MB |  |
| deltadown | `1.1.0` | `CRASH` | — | — | — | CRASH | 1405.88 MB | RangeError: Maximum call stack size exceeded |
| marked (re-parse) | `18.4.4` | `CRASH` | — | — | — | CRASH | 306.89 MB | RangeError: Maximum call stack size exceeded |
| react-markdown (unified) | `10.1.0` | `CRASH` | — | — | — | CRASH | 354.4 MB | RangeError: Maximum call stack size exceeded |
| streamdown (Vercel) | `2.8.4` | `CRASH` | — | — | — | CRASH | 165.99 MB | RangeError: Maximum call stack size exceeded |

## S3: 10k Tools — 10,000-Tool Storm State & Protocol Engine

10,000 streaming tool-call lifecycles (start + args + output) decoded and reduced end-to-end across real chat state/protocol runtimes.

| Framework | Version | Status | Median (ms) | P95 (ms) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL Chat (AI SDK O(1) Batch)** | `0.2.0 (@f96cb41)` | `OK` | **11.37** | 15.98 | 10.84–15.98 | baseline | 69.08 MB | 879,507 tok/s |
| **AGUL Chat (AG-UI O(1) Batch)** | `0.2.0 (@f96cb41)` | `OK` | **15.07** | 17.39 | 11.38–17.39 | baseline | 74.62 MB | 663,570 tok/s |
| @assistant-ui/react (assistant-stream) | `0.16.1 (stream@0.3.66)` | `OK` | 59.96 | 62.38 | 56.16–62.38 | 5.27× slower | 71.99 MB | 166,778 tok/s |
| @ag-ui/client (defaultApplyEvents) | `1.0.9` | `OK` | 40596.36 | 40596.36 | 40596.36–40596.36 | 3570.48× slower | 96.53 MB | 246 tok/s |
| @ai-sdk/react (ai readUIMessageStream) | `4.0.219 (ai@7.1.23)` | `TIMEOUT` | — | — | — | TIMEOUT | 77.81 MB | Timed out > 12,000 ms (processed 3,221 / 10,000 tool calls — O(N^2) message cloning) |

## Bundle (KB gz) — Production Bundle Size (esbuild min + gzip-9)

Real esbuild minified + gzip-9 bundle size (host peer externals excluded). Smaller bundle = faster cold start = faster ball and more LAPS.

| Framework | Version | Status | Median (KB gz) | P95 (KB gz) | Min–Max | vs AGUL Best | Peak Heap | Notes |
| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |
| **AGUL Chat Engine (0 deps)** | `0.2.0 (@f96cb41)` | `OK` | **11.37** | 11.37 | 11.37–11.37 | baseline | — | 0 external runtime deps, live esbuild min+gzip-9 |
| **AGUL WASM Markdown (0 deps)** | `0.2.0 (@f96cb41)` | `OK` | **11.45** | 11.45 | 11.45–11.45 | baseline | — | Includes 6.6 KB zero-import Alien SWAR WASM + Hermes JS fallback |
| **AGUL ChatView (Full UI)** | `0.2.0 (@f96cb41)` | `OK` | **36.03** | 36.03 | 36.03–36.03 | baseline | — | Full ChatView + Markdown + ToolCallCard + HITL (0 B codec/analytics) |
| deltadown | `1.1.0` | `OK` | 48.13 | 48.13 | 48.13–48.13 | 4.23× slower | — | Includes required marked peer (27.79 KB gz bare); 5 transitive pkgs |
| @ag-ui/client | `1.0.9` | `OK` | 59.6 | 59.6 | 59.6–59.6 | 5.24× slower | — | 9 direct / 21 transitive pkgs (10.28 MB node_modules) |
| @ai-sdk/react | `4.0.219` | `OK` | 63.94 | 63.94 | 63.94–63.94 | 5.62× slower | — | 6 direct / 52 transitive pkgs (21.32 MB node_modules) |
| @refinedev/core | `5.0.12` | `OK` | 73.15 | 73.15 | 73.15–73.15 | 6.43× slower | — | 9 direct / 36 transitive pkgs (12.89 MB node_modules) |
| @nlux/react | `2.17.1` | `OK` | 80.38 | 80.38 | 80.38–80.38 | 7.07× slower | — | 1 direct / 2 transitive pkgs (0.83 MB node_modules) |
| streamdown | `2.8.4` | `OK` | 198.09 | 198.09 | 198.09–198.09 | 17.42× slower | — | 16 direct / 119 transitive pkgs (6.68 MB node_modules) |
| @assistant-ui/react | `0.16.1` | `OK` | 311.91 | 311.91 | 311.91–311.91 | 27.43× slower | — | 10 direct / 112 transitive pkgs (32.11 MB node_modules) |
| @crayonai/react-ui | `0.9.16` | `OK` | 529.58 | 529.58 | 529.58–529.58 | 46.58× slower | — | 28 direct / 327 transitive pkgs (89.27 MB node_modules) |
| @ant-design/x | `2.10.0` | `OK` | 617.13 | 617.13 | 617.13–617.13 | 54.28× slower | — | 13 direct / 161 transitive pkgs (166.4 MB node_modules) |
| @copilotkit/react-ui | `1.93.2` | `OK` | 1603.2 | 1603.2 | 1603.2–1603.2 | 141× slower | — | 10 direct / 965 transitive pkgs (366.95 MB node_modules) |
