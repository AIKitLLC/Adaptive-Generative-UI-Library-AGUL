# AGUL 36-Axis Multi-Level Scorecard (before-limit-opt)

## Overall Summary

- **Total Score**: **2859.05 / 3600** (**79.42%**, Grade **B+**)
- **Date**: 2026-12-29T13:36:08.833Z
- **Commit**: `70790ed` (branch `feat/agul-react-chatview-perf`)
- **Stress Input**: `bench/results/2026-12-29-ad3a5ee-final.json` (commit `ad3a5ee`, date 2026-12-29)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Level Subtotals

| Level | Category | Score | % |
| ---: | --- | ---: | ---: |
| L1 | Parser & Streaming Throughput | **528.86** / 600 | 88.14% |
| L2 | Chat State & Transport Engine | **507.50** / 600 | 84.58% |
| L3 | Browser Frame Smoothness & Responsiveness | **443.36** / 600 | 73.89% |
| L4 | Memory, Flat Heap & Leak Resistance | **356.73** / 600 | 59.46% |
| L5 | Hostile Security, Safety & Resilience | **503.83** / 600 | 83.97% |
| L6 | Mobile/Edge, Bundle & Engineering Quality | **518.77** / 600 | 86.46% |

## Priority Optimization Targets (Lowest-Scoring Axes)

| Rank | Axis | Name | Score / 100 | Measured Summary |
| ---: | --- | --- | ---: | --- |
| 1 | **L5.4** | S5 5MB Single-Line Browser LT>100ms & p99 | **37.16** | LT>100=1, maxLT=198ms, finalRender=211ms, frameP99=16.7ms |
| 2 | **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | **38.34** | worst=7.88MB (s7-mobile-profile:ai-sdk), mean=0.75MB |
| 3 | **L3.4** | S4 (20 Concurrent ChatViews) Frame p99 & LT>100 | **41.15** | p99=66.8ms, drop60=10, LT>50=0, LT>100=0 |
| 4 | **L4.1** | S6 10M Marathon Browser Peak Heap & Flatness | **48.04** | peak=175.67MB, peak/base=15.82x |
| 5 | **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | **48.68** | worst=4.24MB (s4-multi-agent:ai-sdk), mean=0.95MB |
| 6 | **L3.6** | Streaming Input Latency p99, TTFR & Final Render | **51.09** | worstInputP99=47.9ms, meanInputP99=21.06ms, worstTTFR=8.5ms, worstFinal=211ms |
| 7 | **L3.5** | S6 (10M Marathon) Frame p99 & Dropped 60Hz | **52.92** | p99=33.4ms, drop60=43, LT>50=0, LT>100=0 |
| 8 | **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | **57.56** | S6 peak=259.12MB, S1 peak=126.35MB |
| 9 | **L4.5** | Allocation Rate (KB / 1k Tokens) | **64.11** | S6=214.18, S1=1735.76, S3=1792.24 KB/1k tok |
| 10 | **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | **65.32** | 61.07 KB gz (165.51 KB min, antd external) |
| 11 | **L2.2** | 10k-Tool Storm Reducer p99 (µs/ev) | **71.93** | worst p99=5.375µs, p95=4.125µs |
| 12 | **L2.1** | 10k-Tool Storm Wall Time (ms) | **72.65** | worst=119ms, mean=88.01ms (ai-sdk:119.0ms, ag-ui:57.0ms) |

## Level 1: Parser & Streaming Throughput (528.86 / 600 — 88.14%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L1.1** | 1M-tok Parse p50 (µs/tok) | **100.00** | worst p50=0.125 µs/tok (ai-sdk:0.125, ag-ui:0.125) | piecewise(0.15µs->100, 0.5µs->90, 2µs->70, 10µs->30, 50µs->0) |
| **L1.2** | 1M-tok Parse p99 (µs/tok) | **84.50** | worst p99=2.625 µs/tok (ai-sdk:2.625, ag-ui:2.625) | piecewise(0.5µs->100, 1.5µs->92, 3µs->82, 10µs->50, 50µs->0) |
| **L1.3** | O(delta) Late/Early Scaling Ratio | **77.91** | S1/S6 worst=1.1x, all=12/14 O(delta), max=14.52x | 50% S1/S6 worst ratio + 30% all-scenario O(delta) pass rate + 20% global worst ratio |
| **L1.4** | 1M-tok Wall & Parse Time (Alien WASM) | **76.74** | wall=593.54ms, totalParse=146.42ms | 60% worst s1 wallMs + 40% worst s1 totalParseMs |
| **L1.5** | Hermes JS Fallback Parity & 200k-tok Wall | **94.71** | parity=60/60, S7 JS-only=65.64ms, standalone JS=12.21ms (0.69x WASM) | 40% WASM==JS parity + 35% S7 JS-only 200k wallMs + 25% standalone JS 200k wallMs |
| **L1.6** | Incremental==Full Fuzz Equiv & Lean 4 Proof | **95.00** | fuzz=120/120, Lean theorems=6, sorry=0, leanCLI=N/A | 50% 60-seed WASM+JS fuzz equivalence + 50% Lean 4 proof (theorems, 0-sorry/0-axiom, CLI verify) |

## Level 2: Chat State & Transport Engine (507.50 / 600 — 84.58%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L2.1** | 10k-Tool Storm Wall Time (ms) | **72.65** | worst=119ms, mean=88.01ms (ai-sdk:119.0ms, ag-ui:57.0ms) | 70% worst wallMs + 30% mean wallMs |
| **L2.2** | 10k-Tool Storm Reducer p99 (µs/ev) | **71.93** | worst p99=5.375µs, p95=4.125µs | 70% worst reducer p99 + 30% worst reducer p95 |
| **L2.3** | 500-File Multi-Edit Reducer Wall & p99 | **81.07** | wall=34.19ms, reducer p99=5.125µs | 50% worst wallMs + 50% worst reducer p99 |
| **L2.4** | AI SDK vs AG-UI Decode Parity & Overhead | **81.85** | semantic=6/6, meanRatio=1.192x, worstRatio=2.087x | 40% semantic decode parity + 30% mean protocol wall symmetry + 30% worst protocol wall symmetry |
| **L2.5** | SSE Zero-Regex Framing & Split UTF-8 Recovery | **100.00** | zeroRegex=true, checks=8/8, 5k-events=3.58ms | 20% zero-regex static check + 60% split/invalid UTF-8 & SSE recovery tests + 20% 5k-event SSE wallMs |
| **L2.6** | Structural Sharing Purity & reduceChatBatch Equiv | **100.00** | pure=true, sharing=true, batchEquiv=20/20, compact=true | 30% immutability + 30% reference sharing + 30% 20-seed reduceChatBatch equivalence + 10% compaction purity |

## Level 3: Browser Frame Smoothness & Responsiveness (443.36 / 600 — 73.89%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L3.1** | S1 (1M Reply) Frame p99 & Dropped 60Hz | **99.40** | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.2** | S2 (500 Files) Frame p99 & Dropped 60Hz | **99.40** | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.3** | S3 (10k Tools) Frame p99 & Dropped 60Hz | **99.40** | p99=16.8ms, drop60=0, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.4** | S4 (20 Concurrent ChatViews) Frame p99 & LT>100 | **41.15** | p99=66.8ms, drop60=10, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.5** | S6 (10M Marathon) Frame p99 & Dropped 60Hz | **52.92** | p99=33.4ms, drop60=43, LT>50=0, LT>100=0 | 45% frame p99 + 35% dropped 60Hz + 20% LT penalty (LT>50 + 3*LT>100) |
| **L3.6** | Streaming Input Latency p99, TTFR & Final Render | **51.09** | worstInputP99=47.9ms, meanInputP99=21.06ms, worstTTFR=8.5ms, worstFinal=211ms | 50% worst input p99 + 15% mean input p99 + 15% worst TTFR + 20% worst final render (S1..S6 1x CPU) |

## Level 4: Memory, Flat Heap & Leak Resistance (356.73 / 600 — 59.46%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L4.1** | S6 10M Marathon Browser Peak Heap & Flatness | **48.04** | peak=175.67MB, peak/base=15.82x | 70% S6 browser peak MB + 30% peak/baseline growth ratio |
| **L4.2** | S6 10M Marathon & S1 Node Peak Heap (MB) | **57.56** | S6 peak=259.12MB, S1 peak=126.35MB | 70% S6 Node peak MB + 30% S1 Node peak MB |
| **L4.3** | Browser Post-Unmount Retained Δ (All 7 Scenarios) | **48.68** | worst=4.24MB (s4-multi-agent:ai-sdk), mean=0.95MB | 65% worst browser retained Δ MB + 35% mean browser retained Δ MB (all 14 runs) |
| **L4.4** | Node Post-GC Retained Δ (All 7 Scenarios) | **38.34** | worst=7.88MB (s7-mobile-profile:ai-sdk), mean=0.75MB | 65% worst Node retained Δ MB + 35% mean Node retained Δ MB (all 14 runs) |
| **L4.5** | Allocation Rate (KB / 1k Tokens) | **64.11** | S6=214.18, S1=1735.76, S3=1792.24 KB/1k tok | 40% S6 alloc + 35% S1 alloc + 25% S3 alloc (KB/1k tokens) |
| **L4.6** | Shared Singleton WASM Linear Memory Footprint | **100.00** | linearMem=1MiB, 20-inst shared=true, 20-inst Δ=0MB | 50% linear memory MiB + 30% singleton 20-instance sharing + 20% 20-instance JS heap delta |

## Level 5: Hostile Security, Safety & Resilience (503.83 / 600 — 83.97%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L5.1** | Zero Raw HTML & XSS Canary Immunity | **100.00** | browserXSS=14/14 SAFE, dangerDOM=0, rawHTML=16/16 | 40% Chrome XSS canary SAFE rate + 30% zero dangerous DOM APIs in React + 30% 16 raw HTML parser vectors |
| **L5.2** | URL Scheme Sanitization (Hostile + Safe Corpus) | **86.67** | 26/30 passed (failed: 4) | 100 * passed / 30 adversarial + safe URL vectors (javascript/data/vbscript/control/entity/unicode/protocol-relative) |
| **L5.3** | Custom Tag Allowlist & Attribute Hygiene | **80.00** | 16/20 passed (failed: 4) | 100 * passed / 20 allowlist, disallowed-tag, on*-handler & __proto__ attribute hygiene checks |
| **L5.4** | S5 5MB Single-Line Browser LT>100ms & p99 | **37.16** | LT>100=1, maxLT=198ms, finalRender=211ms, frameP99=16.7ms | 40% LT>100ms + 30% maxLT ms + 15% finalRender ms + 15% frame p99 ms |
| **L5.5** | S5 10k-Deep Nesting, 5MB Soft-Wrap & Unclosed Fences | **100.00** | nest10k=true (maxD=16), 5MBwrap=true (maxB=16384), fence=true, nodeS5=19.41ms | 35% 10k nesting clamp + 30% 5MB soft-wrap bound + 15% unclosed fence close + 20% Node S5 wall ms |
| **L5.6** | Zero-Import WASM & Zero Runtime Deps Hygiene | **100.00** | wasmImports=0, wasm=11.93KB, zeroDeps=3/3, boundaries=2/2 | 25% WASM imports===[] + 15% WASM exports & compact size + 30% zero runtime deps (core/chat/markdown) + 30% import boundary hygiene |

## Level 6: Mobile/Edge, Bundle & Engineering Quality (518.77 / 600 — 86.46%)

| Axis | Name | Score | Measured Values | Formula |
| --- | --- | ---: | --- | --- |
| **L6.1** | S7 Chrome 4x CPU Throttle Frame p99 & Responsiveness | **86.90** | frameP99=16.8ms, LTpen=0, inputP99=32.1ms, finalRender=127.9ms | 35% frame p99 + 25% LT penalty + 25% input latency p99 + 15% final render |
| **L6.2** | @aikitstudio/agul-markdown Bundle (min+gzip KB) | **83.20** | 12.7 KB gz (31.11 KB min) | piecewise(8KB->100, 11KB->90, 14KB->78, 20KB->55, 40KB->0) |
| **L6.3** | @aikitstudio/agul-chat Bundle (min+gzip KB) | **84.86** | 9.57 KB gz (30.25 KB min) | piecewise(6KB->100, 8.5KB->90, 11KB->78, 16KB->55, 30KB->0) |
| **L6.4** | @aikitstudio/agul-react (ChatView) Bundle (min+gzip KB) | **65.32** | 61.07 KB gz (165.51 KB min, antd external) | piecewise(25KB->100, 40KB->88, 55KB->72, 75KB->50, 120KB->0) |
| **L6.5** | Monorepo Build, Typecheck, Lint & Verify-Pack Gate | **100.00** | 4/4 gates passing (build:OK, typecheck:OK, lint:OK, verify-pack:OK) | 25 pts each for build, typecheck, lint, verify-pack |
| **L6.6** | Test Suite Depth & Artifact Reproducibility | **98.49** | tests=674/674 (89/89 files), repro=6/6 | 40% test pass rate + 30% test suite depth curve + 30% reproducible artifact completeness |

## Live Probe Diagnostics

- **Lean 4 Proof**: exists=true, theorems=[runFrameBytes_append, runFrameChunks_eq_flatten, parseIncremental_eq_parseFull, nesting_depth_bounded, stepFrameByte_carryLen_lt, runFrameBytes_carryLen_lt], sorry=0, axiom=0, leanCLI=not installed on host
- **URL Sanitization Failures (4)**: javascript-entity-dec-colon (expected=blocked, got=javascript&#58;alert(1)); javascript-entity-hex-colon (expected=blocked, got=javascript&#x3a;alert(1)); javascript-entity-named-colon (expected=blocked, got=javascript&colon;alert(1)); javascript-entity-j (expected=blocked, got=&#106;avascript:alert(1))
- **Custom Tag / Attr Hygiene Failures (4)**: attr-strips-onclick; attr-strips-onerror; attr-strips-onload; attr-blocks-constructor-prototype
- **Raw HTML / XSS Vector Failures (0)**: none
- **SSE / UTF-8 Failures (0)**: none

