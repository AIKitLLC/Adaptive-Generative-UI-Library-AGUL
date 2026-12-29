# AGUL 36-Axis Multi-Level Scorecard (after-limit-opt)

## Overall Summary

- **Total Score**: **3417.01 / 3600** (**94.92%**, Grade **S**)
- **Delta vs `before-limit-opt`**: **+557.96 pts** (+15.50%)
- **Date**: 2026-12-29T14:04:03.788Z
- **Commit**: `70790ed` (branch `feat/agul-react-chatview-perf`)
- **Stress Input**: `bench/results/2026-12-29-70790ed-after-stress.json` (commit `70790ed`, date 2026-12-29)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Level Subtotals

| Level | Category | Before | After | Δ | % |
| ---: | --- | ---: | ---: | ---: | ---: |
| L1 | Parser & Streaming Throughput | 528.86 | **567.81** / 600 | +38.95 | 94.64% |
| L2 | Chat State & Transport Engine | 507.50 | **578.38** / 600 | +70.88 | 96.40% |
| L3 | Browser Frame Smoothness & Responsiveness | 443.36 | **588.12** / 600 | +144.76 | 98.02% |
| L4 | Memory, Flat Heap & Leak Resistance | 356.73 | **522.77** / 600 | +166.04 | 87.13% |
| L5 | Hostile Security, Safety & Resilience | 503.83 | **599.65** / 600 | +95.82 | 99.94% |
| L6 | Mobile/Edge, Bundle & Engineering Quality | 518.77 | **560.28** / 600 | +41.51 | 93.38% |

## Priority Optimization Targets (Lowest-Scoring Axes)

| Rank | Axis | Name | Score / 100 | Measured Summary |
| ---: | --- | --- | ---: | --- |
| 1 | **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | **54.10** | S6 peak=274.49MB, S1 peak=127.09MB |
| 2 | **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | **80.16** | 10.55 KB gz (32.28 KB min) |
| 3 | **L4.5** | Allocation Rate (KB / 1k Tokens) | **80.30** | S6=142.34, S1=1213.46, S3=981.46 KB/1k tok |
| 4 | **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | **81.53** | wall=29.21ms, reducer p99=5.875µs |
| 5 | **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | **85.82** | wall=503.2ms, totalParse=90.03ms |
| 6 | **L3.6** | Streaming Input Latency p99, TTFR & Final Render | **91.12** | worstInputP99=18.8ms, meanInputP99=13.33ms, worstTTFR=4.3ms, worstFinal=29.3ms |
| 7 | **L1.2** | 1M-tok Parse p99 (µs/tok) | **91.17** | worst p99=1.625 µs/tok (ai-sdk:1.625, ag-ui:1.625) |
| 8 | **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | **92.20** | 10.34 KB gz (26.45 KB min) |
| 9 | **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | **92.77** | worst=0.79MB (s1-long-reply:ai-sdk), mean=0.17MB |
| 10 | **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | **93.26** | 33.43 KB gz (94.28 KB min, antd external) |
| 11 | **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | **95.00** | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A |
| 12 | **L1.5** | Hermes JS Fallback Parity & 200k-tok Wall | **95.82** | parity=60/60, S7 JS-only=59.05ms, standalone JS=6.39ms (0.86x WASM) |

## Level 1: Parser & Streaming Throughput (567.81 / 600 — 94.64%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L1.1** | 1M-tok Parse p50 (µs/tok) | 100.00 | **100.00** | 0.00 | worst p50=0.125 µs/tok (ai-sdk:0.125, ag-ui:0.125) | piecewise(0.15µs->100, 0.5µs->90, 2µs->70, 10µs->30, 50µs->0) |
| **L1.2** | 1M-tok Parse p99 (µs/tok) | 84.50 | **91.17** | +6.67 | worst p99=1.625 µs/tok (ai-sdk:1.625, ag-ui:1.625) | piecewise(0.5µs->100, 1.5µs->92, 3µs->82, 10µs->50, 50µs->0) |
| **L1.3** | O(delta) Late/Early Scaling Ratio | 77.91 | **100.00** | +22.09 | S1/S6 worst=0.849x, all=14/14 O(delta), max=1.42x | 50% S1/S6 worst ratio + 30% all-scenario O(delta) pass rate + 20% global worst ratio |
| **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | 76.74 | **85.82** | +9.08 | wall=503.2ms, totalParse=90.03ms | 60% worst s1 wallMs + 40% worst s1 totalParseMs |
| **L1.5** | Hermes JS Fallback Parity & 200k-tok Wall | 94.71 | **95.82** | +1.11 | parity=60/60, S7 JS-only=59.05ms, standalone JS=6.39ms (0.86x WASM) | 40% WASM==JS parity + 35% S7 JS-only 200k wallMs + 25% standalone JS 200k wallMs |
| **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | 95.00 | **95.00** | 0.00 | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A | 50% 60-seed WASM+JS fuzz equivalence + 50% Lean 4 proof (theorems, 0-sorry/0-axiom, CLI verify) |

## Level 2: Chat State & Transport Engine (578.38 / 600 — 96.40%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L2.1** | 10k-Tool Storm Wall Time (ms) | 72.65 | **98.89** | +26.24 | worst=42.79ms, mean=42.72ms (ai-sdk:42.8ms, ag-ui:42.7ms) | 70% worst wallMs + 30% mean wallMs |
| **L2.2** | 10k-Tool Storm Reducer p99 (µs/ev) | 71.93 | **99.04** | +27.11 | worst p99=1.125µs, p95=0.625µs | 70% worst reducer p99 + 30% worst reducer p95 |
| **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | 81.07 | **81.53** | +0.46 | wall=29.21ms, reducer p99=5.875µs | 50% worst wallMs + 50% worst reducer p99 |
| **L2.4** | AI SDK vs AG-UI Decode Parity & Overhead | 81.85 | **98.92** | +17.07 | semantic=6/6, meanRatio=1.047x, worstRatio=1.104x | 40% semantic decode parity + 30% mean protocol wall symmetry + 30% worst protocol wall symmetry |
| **L2.5** | SSE Zero-Regex Framing & Split UTF-8 Recovery | 100.00 | **100.00** | 0.00 | zeroRegex=true, checks=8/8, 5k-events=3.37ms | 20% zero-regex static check + 60% split/invalid UTF-8 & SSE recovery tests + 20% 5k-event SSE wallMs |
| **L2.6** | Structural Sharing Purity & reduceChatBatch Equiv | 100.00 | **100.00** | 0.00 | pure=true, sharing=true, batchEquiv=20/20, compact=true | 30% immutability + 30% reference sharing + 30% 20-seed reduceChatBatch equivalence + 10% compaction purity |

## Level 3: Browser Frame Smoothness & Responsiveness (588.12 / 600 — 98.02%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L3.1** | S1 (1M Reply) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.2** | S2 (500 Files) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.3** | S3 (10k Tools) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.4** | S4 (20 Concurrent ChatViews) Frame p99 & LT>100 | 41.15 | **99.40** | +58.25 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.5** | S6 (10M Marathon) Frame p99 & Dropped 60Hz | 52.92 | **99.40** | +46.48 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.6** | Streaming Input Latency p99, TTFR & Final Render | 51.09 | **91.12** | +40.03 | worstInputP99=18.8ms, meanInputP99=13.33ms, worstTTFR=4.3ms, worstFinal=29.3ms | 50% worst input p99 + 15% mean input p99 + 15% worst TTFR + 20% worst final render (S1..S6 1x CPU) |

## Level 4: Memory, Flat Heap & Leak Resistance (522.77 / 600 — 87.13%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L4.1** | S6 10M Marathon Browser Peak Heap & Flatness | 48.04 | **98.20** | +50.16 | peak=51.99MB, peak/base=5.2x | 70% S6 browser peak MB + 30% peak/baseline growth ratio |
| **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | 57.56 | **54.10** | -3.46 | S6 peak=274.49MB, S1 peak=127.09MB | 70% S6 Node peak MB + 30% S1 Node peak MB |
| **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | 48.68 | **92.77** | +44.09 | worst=0.79MB (s1-long-reply:ai-sdk), mean=0.17MB | 65% worst browser retained Δ MB + 35% mean browser retained Δ MB (all 14 runs) |
| **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | 38.34 | **97.40** | +59.06 | worst=0.45MB (s5-hostile-input:ai-sdk), mean=0.11MB | 65% worst Node retained Δ MB + 35% mean Node retained Δ MB (all 14 runs) |
| **L4.5** | Allocation Rate (KB / 1k Tokens) | 64.11 | **80.30** | +16.19 | S6=142.34, S1=1213.46, S3=981.46 KB/1k tok | 40% S6 alloc + 35% S1 alloc + 25% S3 alloc (KB/1k tokens) |
| **L4.6** | Shared Singleton WASM Linear Memory Footprint | 100.00 | **100.00** | 0.00 | linearMem=0.5MiB, 20-inst shared=true, 20-inst Δ=0MB | 50% linear memory MiB + 30% singleton 20-instance sharing + 20% 20-instance JS heap delta |

## Level 5: Hostile Security, Safety & Resilience (599.65 / 600 — 99.94%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L5.1** | Zero Raw HTML & XSS Canary Immunity | 100.00 | **100.00** | 0.00 | browserXSS=14/14 SAFE, dangerDOM=0, rawHTML=16/16 | 40% Chrome XSS canary SAFE rate + 30% zero dangerous DOM APIs in React + 30% 16 raw HTML parser vectors |
| **L5.2** | URL Scheme Sanitization (Hostile + Safe Corpus) | 86.67 | **100.00** | +13.33 | 30/30 passed | 100 * passed / 30 adversarial + safe URL vectors (javascript/data/vbscript/control/entity/unicode/protocol-relative) |
| **L5.3** | Custom Tag Allowlist & Attribute Hygiene | 80.00 | **100.00** | +20.00 | 20/20 passed | 100 * passed / 20 allowlist, disallowed-tag, on*-handler & __proto__ attribute hygiene checks |
| **L5.4** | S5 5MB Single-Line Browser LT>100ms & p99 | 37.16 | **99.80** | +62.64 | LT>100=0, maxLT=0ms, finalRender=10.9ms, frameP99=16.8ms | 40% LT>100ms + 30% maxLT ms + 15% finalRender ms + 15% frame p99 ms |
| **L5.5** | S5 10k-Deep Nesting, 5MB Soft-Wrap & Unclosed Fences | 100.00 | **99.85** | -0.15 | nest10k=true (maxD=16), 5MBwrap=true (maxB=16384), fence=true, nodeS5=21.49ms | 35% 10k nesting clamp + 30% 5MB soft-wrap bound + 15% unclosed fence close + 20% Node S5 wall ms |
| **L5.6** | Zero-Import WASM & Zero Runtime Deps Hygiene | 100.00 | **100.00** | 0.00 | wasmImports=0, wasm=5.56KB, zeroDeps=3/3, boundaries=2/2 | 25% WASM imports===[] + 15% WASM exports & compact size + 30% zero runtime deps (core/chat/markdown) + 30% import boundary hygiene |

## Level 6: Mobile/Edge, Bundle & Engineering Quality (560.28 / 600 — 93.38%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L6.1** | S7 Chrome 4x CPU Throttle Frame p99 & Responsiveness | 86.90 | **96.09** | +9.19 | frameP99=16.8ms, LTpen=0, inputP99=23.1ms, finalRender=10.6ms | 35% frame p99 + 25% LT penalty + 25% input latency p99 + 15% final render |
| **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | 83.20 | **92.20** | +9.00 | 10.34 KB gz (26.45 KB min) | piecewise(8KB->100, 11KB->90, 14KB->78, 20KB->55, 40KB->0) |
| **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | 84.86 | **80.16** | -4.70 | 10.55 KB gz (32.28 KB min) | piecewise(6KB->100, 8.5KB->90, 11KB->78, 16KB->55, 30KB->0) |
| **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | 65.32 | **93.26** | +27.94 | 33.43 KB gz (94.28 KB min, antd external) | piecewise(25KB->100, 40KB->88, 55KB->72, 75KB->50, 120KB->0) |
| **L6.5** | Monorepo Build, Typecheck, Lint & Verify-Pack Gate | 100.00 | **100.00** | 0.00 | 4/4 gates passing (build:OK, typecheck:OK, lint:OK, verify-pack:OK) | 25 pts each for build, typecheck, lint, verify-pack |
| **L6.6** | Test Suite Depth & Artifact Reproducibility | 98.49 | **98.57** | +0.08 | tests=681/681 (89/89 files), repro=6/6 | 40% test pass rate + 30% test suite depth curve + 30% reproducible artifact completeness |

## Live Probe Diagnostics

- **Lean 4 Proof**: exists=true, theorems=[runFrameBytes_append, runFrameChunks_eq_flatten, parseIncremental_eq_parseFull, nesting_depth_bounded, stepFrameByte_carryLen_lt, runFrameBytes_carryLen_lt], sorry=0, axiom=0, leanCLI=not installed on host
- **URL Sanitization Failures (0)**: none
- **Custom Tag / Attr Hygiene Failures (0)**: none
- **Raw HTML / XSS Vector Failures (0)**: none
- **SSE / UTF-8 Failures (0)**: none

