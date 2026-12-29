# AGUL 36-Axis Multi-Level Scorecard (after-rul-sqlite-compression)

## Overall Summary

- **Total Score**: **3406.31 / 3600** (**94.62%**, Grade **S**)
- **Delta vs `after-alien-wasm-opt`**: **-8.26 pts** (-0.23%)
- **Date**: 2026-12-29T17:44:22.378Z
- **Commit**: `8fc5d6c` (branch `feat/rul-sqlite-compression`)
- **Stress Input**: `bench/results/2026-12-29-8fc5d6c-rul-compress-stress.json` (commit `8fc5d6c`, date 2026-12-29)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Level Subtotals

| Level | Category | Before | After | Δ | % |
| ---: | --- | ---: | ---: | ---: | ---: |
| L1 | Parser & Streaming Throughput | 571.13 | **567.70** / 600 | -3.43 | 94.62% |
| L2 | Chat State & Transport Engine | 573.84 | **572.91** / 600 | -0.93 | 95.49% |
| L3 | Browser Frame Smoothness & Responsiveness | 589.85 | **589.81** / 600 | -0.04 | 98.30% |
| L4 | Memory, Flat Heap & Leak Resistance | 522.83 | **519.06** / 600 | -3.77 | 86.51% |
| L5 | Hostile Security, Safety & Resilience | 600.00 | **599.80** / 600 | -0.20 | 99.97% |
| L6 | Mobile/Edge, Bundle & Engineering Quality | 556.92 | **557.03** / 600 | +0.11 | 92.84% |

## Priority Optimization Targets (Lowest-Scoring Axes)

| Rank | Axis | Name | Score / 100 | Measured Summary |
| ---: | --- | --- | ---: | --- |
| 1 | **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | **53.21** | S6 peak=275.24MB, S1 peak=132.61MB |
| 2 | **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | **77.40** | 11.13 KB gz (33.53 KB min) |
| 3 | **L4.5** | Allocation Rate (KB / 1k Tokens) | **80.42** | S6=144.38, S1=1203.33, S3=969.38 KB/1k tok |
| 4 | **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | **81.34** | wall=28.6ms, reducer p99=6.125µs |
| 5 | **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | **87.36** | wall=525.44ms, totalParse=64.23ms |
| 6 | **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | **89.56** | 11.11 KB gz (28.06 KB min) |
| 7 | **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | **91.60** | 35.5 KB gz (98.86 KB min, antd external) |
| 8 | **L3.6** | Streaming Input Latency p99, TTFR & Final Render | **92.81** | worstInputP99=17.3ms, meanInputP99=13.4ms, worstTTFR=4.6ms, worstFinal=28.8ms |
| 9 | **L1.2** | 1M-tok Parse p99 (µs/tok) | **93.00** | worst p99=1.375 µs/tok (ai-sdk:1.375, ag-ui:1.375) |
| 10 | **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | **93.14** | worst=0.76MB (s1-long-reply:ai-sdk), mean=0.17MB |
| 11 | **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | **93.76** | worst=0.73MB (s3-tool-storm:ai-sdk), mean=0.13MB |
| 12 | **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | **95.00** | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A |

## Level 1: Parser & Streaming Throughput (567.70 / 600 — 94.62%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L1.1** | 1M-tok Parse p50 (µs/tok) | 100.00 | **100.00** | 0.00 | worst p50=0.125 µs/tok (ai-sdk:0.125, ag-ui:0.125) | piecewise(0.15µs->100, 0.5µs->90, 2µs->70, 10µs->30, 50µs->0) |
| **L1.2** | 1M-tok Parse p99 (µs/tok) | 93.00 | **93.00** | 0.00 | worst p99=1.375 µs/tok (ai-sdk:1.375, ag-ui:1.375) | piecewise(0.5µs->100, 1.5µs->92, 3µs->82, 10µs->50, 50µs->0) |
| **L1.3** | O(delta) Late/Early Scaling Ratio | 100.00 | **97.02** | -2.98 | S1/S6 worst=1.339x, all=14/14 O(delta), max=1.339x | 50% S1/S6 worst ratio + 30% all-scenario O(delta) pass rate + 20% global worst ratio |
| **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | 87.22 | **87.36** | +0.14 | wall=525.44ms, totalParse=64.23ms | 60% worst s1 wallMs + 40% worst s1 totalParseMs |
| **L1.5** | Hermes JS Fallback Parity & 200k-tok Wall | 95.91 | **95.32** | -0.59 | parity=60/60, S7 JS-only=62.02ms, standalone JS=6.83ms (1.22x WASM) | 40% WASM==JS parity + 35% S7 JS-only 200k wallMs + 25% standalone JS 200k wallMs |
| **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | 95.00 | **95.00** | 0.00 | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A | 50% 60-seed WASM+JS fuzz equivalence + 50% Lean 4 proof (theorems, 0-sorry/0-axiom, CLI verify) |

## Level 2: Chat State & Transport Engine (572.91 / 600 — 95.49%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L2.1** | 10k-Tool Storm Wall Time (ms) | 97.85 | **97.95** | +0.10 | worst=45.48ms, mean=44.34ms (ai-sdk:45.5ms, ag-ui:43.2ms) | 70% worst wallMs + 30% mean wallMs |
| **L2.2** | 10k-Tool Storm Reducer p99 (µs/ev) | 99.04 | **98.29** | -0.75 | worst p99=1.125µs, p95=0.875µs | 70% worst reducer p99 + 30% worst reducer p95 |
| **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | 81.26 | **81.34** | +0.08 | wall=28.6ms, reducer p99=6.125µs | 50% worst wallMs + 50% worst reducer p99 |
| **L2.4** | AI SDK vs AG-UI Decode Parity & Overhead | 95.69 | **95.33** | -0.36 | semantic=6/6, meanRatio=1.091x, worstRatio=1.257x | 40% semantic decode parity + 30% mean protocol wall symmetry + 30% worst protocol wall symmetry |
| **L2.5** | SSE Zero-Regex Framing & Split UTF-8 Recovery | 100.00 | **100.00** | 0.00 | zeroRegex=true, checks=8/8, 5k-events=2.64ms | 20% zero-regex static check + 60% split/invalid UTF-8 & SSE recovery tests + 20% 5k-event SSE wallMs |
| **L2.6** | Structural Sharing Purity & reduceChatBatch Equiv | 100.00 | **100.00** | 0.00 | pure=true, sharing=true, batchEquiv=20/20, compact=true | 30% immutability + 30% reference sharing + 30% 20-seed reduceChatBatch equivalence + 10% compaction purity |

## Level 3: Browser Frame Smoothness & Responsiveness (589.81 / 600 — 98.30%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L3.1** | S1 (1M Reply) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.2** | S2 (500 Files) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.3** | S3 (10k Tools) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.4** | S4 (20 Concurrent ChatViews) Frame p99 & LT>100 | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.5** | S6 (10M Marathon) Frame p99 & Dropped 60Hz | 99.40 | **99.40** | 0.00 | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.6** | Streaming Input Latency p99, TTFR & Final Render | 92.85 | **92.81** | -0.04 | worstInputP99=17.3ms, meanInputP99=13.4ms, worstTTFR=4.6ms, worstFinal=28.8ms | 50% worst input p99 + 15% mean input p99 + 15% worst TTFR + 20% worst final render (S1..S6 1x CPU) |

## Level 4: Memory, Flat Heap & Leak Resistance (519.06 / 600 — 86.51%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L4.1** | S6 10M Marathon Browser Peak Heap & Flatness | 98.13 | **98.53** | +0.40 | peak=49.83MB, peak/base=4.98x | 70% S6 browser peak MB + 30% peak/baseline growth ratio |
| **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | 50.38 | **53.21** | +2.83 | S6 peak=275.24MB, S1 peak=132.61MB | 70% S6 Node peak MB + 30% S1 Node peak MB |
| **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | 94.04 | **93.14** | -0.90 | worst=0.76MB (s1-long-reply:ai-sdk), mean=0.17MB | 65% worst browser retained Δ MB + 35% mean browser retained Δ MB (all 14 runs) |
| **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | 99.87 | **93.76** | -6.11 | worst=0.73MB (s3-tool-storm:ai-sdk), mean=0.13MB | 65% worst Node retained Δ MB + 35% mean Node retained Δ MB (all 14 runs) |
| **L4.5** | Allocation Rate (KB / 1k Tokens) | 80.41 | **80.42** | +0.01 | S6=144.38, S1=1203.33, S3=969.38 KB/1k tok | 40% S6 alloc + 35% S1 alloc + 25% S3 alloc (KB/1k tokens) |
| **L4.6** | Shared Singleton WASM Linear Memory Footprint | 100.00 | **100.00** | 0.00 | linearMem=0.063MiB, 20-inst shared=true, 20-inst Δ=0MB | 50% linear memory MiB + 30% singleton 20-instance sharing + 20% 20-instance JS heap delta |

## Level 5: Hostile Security, Safety & Resilience (599.80 / 600 — 99.97%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L5.1** | Zero Raw HTML & XSS Canary Immunity | 100.00 | **100.00** | 0.00 | browserXSS=14/14 SAFE, dangerDOM=0, rawHTML=16/16 | 40% Chrome XSS canary SAFE rate + 30% zero dangerous DOM APIs in React + 30% 16 raw HTML parser vectors |
| **L5.2** | URL Scheme Sanitization (Hostile + Safe Corpus) | 100.00 | **100.00** | 0.00 | 30/30 passed | 100 * passed / 30 adversarial + safe URL vectors (javascript/data/vbscript/control/entity/unicode/protocol-relative) |
| **L5.3** | Custom Tag Allowlist & Attribute Hygiene | 100.00 | **100.00** | 0.00 | 20/20 passed | 100 * passed / 20 allowlist, disallowed-tag, on*-handler & __proto__ attribute hygiene checks |
| **L5.4** | S5 5MB Single-Line Browser LT>100ms & p99 | 100.00 | **99.80** | -0.20 | LT>100=0, maxLT=0ms, finalRender=6.6ms, frameP99=16.8ms | 40% LT>100ms + 30% maxLT ms + 15% finalRender ms + 15% frame p99 ms |
| **L5.5** | S5 10k-Deep Nesting, 5MB Soft-Wrap & Unclosed Fences | 100.00 | **100.00** | 0.00 | nest10k=true (maxD=16), 5MBwrap=true (maxB=16384), fence=true, nodeS5=9.32ms | 35% 10k nesting clamp + 30% 5MB soft-wrap bound + 15% unclosed fence close + 20% Node S5 wall ms |
| **L5.6** | Zero-Import WASM & Zero Runtime Deps Hygiene | 100.00 | **100.00** | 0.00 | wasmImports=0, wasm=6.58KB, zeroDeps=3/3, boundaries=2/2 | 25% WASM imports===[] + 15% WASM exports & compact size + 30% zero runtime deps (core/chat/markdown) + 30% import boundary hygiene |

## Level 6: Mobile/Edge, Bundle & Engineering Quality (557.03 / 600 — 92.84%)

| Axis | Name | Before | After | Δ | Measured Values | Formula |
| --- | --- | ---: | ---: | ---: | --- | --- |
| **L6.1** | S7 Chrome 4x CPU Throttle Frame p99 & Responsiveness | 99.53 | **99.53** | 0.00 | frameP99=16.8ms, LTpen=0, inputP99=13.9ms, finalRender=11.7ms | 35% frame p99 + 25% LT penalty + 25% input latency p99 + 15% final render |
| **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | 89.56 | **89.56** | 0.00 | 11.11 KB gz (28.06 KB min) | piecewise(8KB->100, 11KB->90, 14KB->78, 20KB->55, 40KB->0) |
| **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | 77.40 | **77.40** | 0.00 | 11.13 KB gz (33.53 KB min) | piecewise(6KB->100, 8.5KB->90, 11KB->78, 16KB->55, 30KB->0) |
| **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | 91.83 | **91.60** | -0.23 | 35.5 KB gz (98.86 KB min, antd external) | piecewise(25KB->100, 40KB->88, 55KB->72, 75KB->50, 120KB->0) |
| **L6.5** | Monorepo Build, Typecheck, Lint & Verify-Pack Gate | 100.00 | **100.00** | 0.00 | 4/4 gates passing (build:OK, typecheck:OK, lint:OK, verify-pack:OK) | 25 pts each for build, typecheck, lint, verify-pack |
| **L6.6** | Test Suite Depth & Artifact Reproducibility | 98.60 | **98.94** | +0.34 | tests=712/712 (92/92 files), repro=6/6 | 40% test pass rate + 30% test suite depth curve + 30% reproducible artifact completeness |

## Live Probe Diagnostics

- **Lean 4 Proof**: exists=true, theorems=[runFrameBytes_append, runFrameChunks_eq_flatten, parseIncremental_eq_parseFull, nesting_depth_bounded, stepFrameByte_carryLen_lt, runFrameBytes_carryLen_lt], sorry=0, axiom=0, leanCLI=not installed on host
- **URL Sanitization Failures (0)**: none
- **Custom Tag / Attr Hygiene Failures (0)**: none
- **Raw HTML / XSS Vector Failures (0)**: none
- **SSE / UTF-8 Failures (0)**: none

