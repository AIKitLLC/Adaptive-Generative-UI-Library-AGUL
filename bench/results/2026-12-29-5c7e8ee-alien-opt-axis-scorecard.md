# AGUL 36-Axis Multi-Level Scorecard (after-alien-wasm-opt)

## Overall Summary

- **Total Score**: **3414.57 / 3600** (**94.85%**, Grade **S**)
- **Delta vs `after-limit-opt`**: **-2.44 pts** (-0.07%)
- **Date**: 2026-12-29T15:10:09.855Z
- **Commit**: `5c7e8ee` (branch `perf/alien-wasm-opt`)
- **Stress Input**: `bench/results/2026-12-29-5c7e8ee-alien-opt-stress.json` (commit `5c7e8ee`, date 2026-12-29)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Level Subtotals

| Level | Category | Before | After | Δ | % |
| ---: | --- | ---: | ---: | ---: | ---: |
| L1 | Parser & Streaming Throughput | 567.81 | **571.13** / 600 | +3.32 | 95.19% |
| L2 | Chat State & Transport Engine | 578.38 | **573.84** / 600 | -4.54 | 95.64% |
| L3 | Browser Frame Smoothness & Responsiveness | 588.12 | **589.85** / 600 | +1.73 | 98.31% |
| L4 | Memory, Flat Heap & Leak Resistance | 522.77 | **522.83** / 600 | +0.06 | 87.14% |
| L5 | Hostile Security, Safety & Resilience | 599.65 | **600.00** / 600 | +0.35 | 100.00% |
| L6 | Mobile/Edge, Bundle & Engineering Quality | 560.28 | **556.92** / 600 | -3.36 | 92.82% |

## Priority Optimization Targets (Lowest-Scoring Axes)

| Rank | Axis | Name | Score / 100 | Measured Summary |
| ---: | --- | --- | ---: | --- |
| 1 | **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | **50.38** | S6 peak=294.2MB, S1 peak=130.68MB |
| 2 | **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | **77.40** | 11.13 KB gz (33.53 KB min) |
| 3 | **L4.5** | Allocation Rate (KB / 1k Tokens) | **80.41** | S6=144.48, S1=1203.13, S3=970.58 KB/1k tok |
| 4 | **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | **81.26** | wall=28.82ms, reducer p99=6.125µs |
| 5 | **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | **87.22** | wall=518.28ms, totalParse=68.87ms |
| 6 | **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | **89.56** | 11.11 KB gz (28.06 KB min) |
| 7 | **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | **91.83** | 35.21 KB gz (98.09 KB min, antd external) |
| 8 | **L3.6** | Streaming Input Latency p99, TTFR & Final Render | **92.85** | worstInputP99=17.5ms, meanInputP99=12.17ms, worstTTFR=3.9ms, worstFinal=29.9ms |
| 9 | **L1.2** | 1M-tok Parse p99 (µs/tok) | **93.00** | worst p99=1.375 µs/tok (ai-sdk:1.125, ag-ui:1.375) |
| 10 | **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | **94.04** | worst=0.69MB (s1-long-reply:ai-sdk), mean=0.17MB |
| 11 | **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | **95.00** | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A |
| 12 | **L2.4** | AI SDK vs AG-UI Decode Parity & Overhead | **95.69** | semantic=6/6, meanRatio=1.058x, worstRatio=1.277x |

## Level 1: Parser & Streaming Throughput (571.13 / 600 — 95.19%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L1.1** | 1M-tok Parse p50 (µs/tok) | 100.00 | **100.00** | 0.00 | worst p50=0.125 µs/tok (ai-sdk:0.125, ag-ui:0.125) | piecewise(0.15µs->100, 0.5µs->90, 2µs->70, 10µs->30, 50µs->0) |
| **L1.2** | 1M-tok Parse p99 (µs/tok) | 91.17 | **93.00** | +1.83 | worst p99=1.375 µs/tok (ai-sdk:1.125, ag-ui:1.375) | piecewise(0.5µs->100, 1.5µs->92, 3µs->82, 10µs->50, 50µs->0) |
| **L1.3** | O(delta) Late/Early Scaling Ratio | 100.00 | **100.00** | 0.00 | S1/S6 worst=0.904x, all=14/14 O(delta), max=1.041x | 50% S1/S6 worst ratio + 30% all-scenario O(delta) pass rate + 20% global worst ratio |
| **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | 85.82 | **87.22** | +1.40 | wall=518.28ms, totalParse=68.87ms | 60% worst s1 wallMs + 40% worst s1 totalParseMs |
| **L1.5** | Hermes JS Fallback Parity & 200k-tok Wall | 95.82 | **95.91** | +0.09 | parity=60/60, S7 JS-only=58.53ms, standalone JS=8.57ms (1.45x WASM) | 40% WASM==JS parity + 35% S7 JS-only 200k wallMs + 25% standalone JS 200k wallMs |
| **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | 95.00 | **95.00** | 0.00 | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A | 50% 60-seed WASM+JS fuzz equivalence + 50% Lean 4 proof (theorems, 0-sorry/0-axiom, CLI verify) |

## Level 2: Chat State & Transport Engine (573.84 / 600 — 95.64%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L2.1** | 10k-Tool Storm Wall Time (ms) | 98.89 | **97.85** | -1.04 | worst=45.97ms, mean=43.98ms (ai-sdk:46.0ms, ag-ui:42.0ms) | 70% worst wallMs + 30% mean wallMs |
| **L2.2** | 10k-Tool Storm Reducer p99 (µs/ev) | 99.04 | **99.04** | 0.00 | worst p99=1.125µs, p95=0.625µs | 70% worst reducer p99 + 30% worst reducer p95 |
| **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | 81.53 | **81.26** | -0.27 | wall=28.82ms, reducer p99=6.125µs | 50% worst wallMs + 50% worst reducer p99 |
| **L2.4** | AI SDK vs AG-UI Decode Parity & Overhead | 98.92 | **95.69** | -3.23 | semantic=6/6, meanRatio=1.058x, worstRatio=1.277x | 40% semantic decode parity + 30% mean protocol wall symmetry + 30% worst protocol wall symmetry |
| **L2.5** | SSE Zero-Regex Framing & Split UTF-8 Recovery | 100.00 | **100.00** | 0.00 | zeroRegex=true, checks=8/8, 5k-events=2.26ms | 20% zero-regex static check + 60% split/invalid UTF-8 & SSE recovery tests + 20% 5k-event SSE wallMs |
| **L2.6** | Structural Sharing Purity & reduceChatBatch Equiv | 100.00 | **100.00** | 0.00 | pure=true, sharing=true, batchEquiv=20/20, compact=true | 30% immutability + 30% reference sharing + 30% 20-seed reduceChatBatch equivalence + 10% compaction purity |

## Level 3: Browser Frame Smoothness & Responsiveness (589.85 / 600 — 98.31%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L3.1** | S1 (1M Reply) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.2** | S2 (500 Files) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.3** | S3 (10k Tools) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.4** | S4 (20 Concurrent ChatViews) Frame p99 & LT>100 | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.5** | S6 (10M Marathon) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.6** | Streaming Input Latency p99, TTFR & Final Render | 91.12 | **92.85** | +1.73 | worstInputP99=17.5ms, meanInputP99=12.17ms, worstTTFR=3.9ms, worstFinal=29.9ms | 50% worst input p99 + 15% mean input p99 + 15% worst TTFR + 20% worst final render (S1..S6 1x CPU) |

## Level 4: Memory, Flat Heap & Leak Resistance (522.83 / 600 — 87.14%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L4.1** | S6 10M Marathon Browser Peak Heap & Flatness | 98.20 | **98.13** | -0.07 | peak=52.49MB, peak/base=5.25x | 70% S6 browser peak MB + 30% peak/baseline growth ratio |
| **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | 54.10 | **50.38** | -3.72 | S6 peak=294.2MB, S1 peak=130.68MB | 70% S6 Node peak MB + 30% S1 Node peak MB |
| **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | 92.77 | **94.04** | +1.27 | worst=0.69MB (s1-long-reply:ai-sdk), mean=0.17MB | 65% worst browser retained Δ MB + 35% mean browser retained Δ MB (all 14 runs) |
| **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | 97.40 | **99.87** | +2.47 | worst=0.26MB (s1-long-reply:ai-sdk), mean=0.09MB | 65% worst Node retained Δ MB + 35% mean Node retained Δ MB (all 14 runs) |
| **L4.5** | Allocation Rate (KB / 1k Tokens) | 80.30 | **80.41** | +0.11 | S6=144.48, S1=1203.13, S3=970.58 KB/1k tok | 40% S6 alloc + 35% S1 alloc + 25% S3 alloc (KB/1k tokens) |
| **L4.6** | Shared Singleton WASM Linear Memory Footprint | 100.00 | **100.00** | 0.00 | linearMem=0.063MiB, 20-inst shared=true, 20-inst Δ=0MB | 50% linear memory MiB + 30% singleton 20-instance sharing + 20% 20-instance JS heap delta |

## Level 5: Hostile Security, Safety & Resilience (600.00 / 600 — 100.00%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L5.1** | Zero Raw HTML & XSS Canary Immunity | 100.00 | **100.00** | 0.00 | browserXSS=14/14 SAFE, dangerDOM=0, rawHTML=16/16 | 40% Chrome XSS canary SAFE rate + 30% zero dangerous DOM APIs in React + 30% 16 raw HTML parser vectors |
| **L5.2** | URL Scheme Sanitization (Hostile + Safe Corpus) | 100.00 | **100.00** | 0.00 | 30/30 passed | 100 * passed / 30 adversarial + safe URL vectors (javascript/data/vbscript/control/entity/unicode/protocol-relative) |
| **L5.3** | Custom Tag Allowlist & Attribute Hygiene | 100.00 | **100.00** | 0.00 | 20/20 passed | 100 * passed / 20 allowlist, disallowed-tag, on*-handler & __proto__ attribute hygiene checks |
| **L5.4** | S5 5MB Single-Line Browser LT>100ms & p99 | 99.80 | **100.00** | +0.20 | LT>100=0, maxLT=0ms, finalRender=10.5ms, frameP99=16.7ms | 40% LT>100ms + 30% maxLT ms + 15% finalRender ms + 15% frame p99 ms |
| **L5.5** | S5 10k-Deep Nesting, 5MB Soft-Wrap & Unclosed Fences | 99.85 | **100.00** | +0.15 | nest10k=true (maxD=16), 5MBwrap=true (maxB=16384), fence=true, nodeS5=9.27ms | 35% 10k nesting clamp + 30% 5MB soft-wrap bound + 15% unclosed fence close + 20% Node S5 wall ms |
| **L5.6** | Zero-Import WASM & Zero Runtime Deps Hygiene | 100.00 | **100.00** | 0.00 | wasmImports=0, wasm=6.58KB, zeroDeps=3/3, boundaries=2/2 | 25% WASM imports===[] + 15% WASM exports & compact size + 30% zero runtime deps (core/chat/markdown) + 30% import boundary hygiene |

## Level 6: Mobile/Edge, Bundle & Engineering Quality (556.92 / 600 — 92.82%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L6.1** | S7 Chrome 4x CPU Throttle Frame p99 & Responsiveness | 96.09 | **99.53** | +3.44 | frameP99=16.8ms, LTpen=0, inputP99=14.6ms, finalRender=11.7ms | 35% frame p99 + 25% LT penalty + 25% input latency p99 + 15% final render |
| **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | 92.20 | **89.56** | -2.64 | 11.11 KB gz (28.06 KB min) | piecewise(8KB->100, 11KB->90, 14KB->78, 20KB->55, 40KB->0) |
| **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | 80.16 | **77.40** | -2.76 | 11.13 KB gz (33.53 KB min) | piecewise(6KB->100, 8.5KB->90, 11KB->78, 16KB->55, 30KB->0) |
| **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | 93.26 | **91.83** | -1.43 | 35.21 KB gz (98.09 KB min, antd external) | piecewise(25KB->100, 40KB->88, 55KB->72, 75KB->50, 120KB->0) |
| **L6.5** | Monorepo Build, Typecheck, Lint & Verify-Pack Gate | 100.00 | **100.00** | 0.00 | 4/4 gates passing (build:OK, typecheck:OK, lint:OK, verify-pack:OK) | 25 pts each for build, typecheck, lint, verify-pack |
| **L6.6** | Test Suite Depth & Artifact Reproducibility | 98.57 | **98.60** | +0.03 | tests=683/683 (89/89 files), repro=6/6 | 40% test pass rate + 30% test suite depth curve + 30% reproducible artifact completeness |

## Live Probe Diagnostics

- **Lean 4 Proof**: exists=true, theorems=[runFrameBytes_append, runFrameChunks_eq_flatten, parseIncremental_eq_parseFull, nesting_depth_bounded, stepFrameByte_carryLen_lt, runFrameBytes_carryLen_lt], sorry=0, axiom=0, leanCLI=not installed on host
- **URL Sanitization Failures (0)**: none
- **Custom Tag / Attr Hygiene Failures (0)**: none
- **Raw HTML / XSS Vector Failures (0)**: none
- **SSE / UTF-8 Failures (0)**: none

