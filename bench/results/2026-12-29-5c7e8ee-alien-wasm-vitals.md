# AGUL Full Vitals Report: Alien WASM + String/JSON/Object Optimization

- **Before**: `origin/main` (`5c7e8ee`)
- **After**: `perf/alien-wasm-opt`
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64) | Node v26.15.1
- **36-Axis Scorecard**: **3414.57 / 3600** (**94.85%**, Grade **S**) | Level 5 Security: **600.00 / 600 (100.00%)** | Level 3 UX: **589.85 / 600 (98.31%)**

## 1. Memory Footprint Vitals (Bounded-Window WASM + Flat Heap + Leak Resistance)

| Vital | Before (`main`) | After (`perf/alien-wasm-opt`) | Delta / Factor |
| --- | ---: | ---: | ---: |
| WASM Initial Linear Memory | 512 KiB (8 pages) | **64 KiB (1 page)** | **8.0× smaller** |
| **WASM Peak Linear Memory (after 5 MB hostile + 65k blank lines + 20 parsers)** | **15,936 KiB (15.56 MiB, 249 pages)** | **192 KiB (0.1875 MiB, 3 pages)** | **83.0× reduction (O(1) cap)** |
| WASM Binary Size (raw / gzip) | 5,697 B / 2,626 B | 6,738 B / 2,978 B | +1041 B (SWAR + prefix strip) |
| WASM Imports | 0 | **0** | zero-import invariant |
| Browser S4 (20 ChatViews) Peak Heap (ai-sdk / ag-ui) | 67.3 / 57.1 MB | **39.5 / 40.3 MB** | **-40.8% / -29.3%** |
| Browser S1 Peak Heap (ai-sdk / ag-ui) | 86.8 / 74.7 MB | **73.4 / 72.4 MB** | **-15.4% / -3.1%** |
| Browser Worst Post-Unmount Retained Δ (14 runs) | 0.79 MB (mean 0.17 MB) | **0.69 MB (mean 0.17 MB)** | **-12.7%** |
| Node Worst Post-GC Retained Δ (14 runs) | 0.45 MB (mean 0.11 MB) | **0.26 MB (mean 0.09 MB)** | **-42.2%** |

## 2. Speed Vitals (Alien WASM SWAR, Cold-Start, Streaming, Hostile & 3-Way Parser Compare)

| Benchmark | Before (`main`) | After (`perf/alien-wasm-opt`) | Speedup |
| --- | ---: | ---: | ---: |
| WASM Cold-Start (compile + instantiate) | 0.065 ms (0.037+0.028) | **0.058 ms (0.032+0.025)** | **1.12×** |
| 1M-tok WASM Parse (no inline, wall / p99) | 33.96 ms / 0.111 µs | **23.87 ms / 0.065 µs** | **1.42×** |
| 1M-tok WASM Parse (+ inline, wall / p99) | 54.079 ms / 0.12 µs | **42.068 ms / 0.082 µs** | **1.29×** |
| S5 5 MB Hostile WASM (chunked / single-push) | 23.34 / 6.91 ms | **8.324 / 2.049 ms** (vs JS 11.432 / 4.94 ms) | **2.80× / 3.37×** |
| Node S1 1M Total Parse ms (ai-sdk / ag-ui) | 89.4 / 90.0 ms | **68.5 / 68.9 ms** | **-23.5%** |
| Node S1 1M Parse p99 (ai-sdk / ag-ui) | 1.625 / 1.625 µs | **1.125 / 1.375 µs** | **-30.8% / -15.4%** |
| Node S5 Hostile Wall ms (ai-sdk / ag-ui) | 21.5 / 19.5 ms | **9.3 / 7.3 ms** | **2.3× / 2.7×** |
| Node S6 10M Marathon Wall / Parse p99 | 844 ms / 0.625 µs | **781 ms / 0.375 µs** | **-7.4% / 1.67×** |
| SSE 5,000-event framing probe | 3.37 ms | **2.26 ms** | **1.49×** |

### 3-Way Parser Comparison (1M Tokens & S5 Hostile)

| Parser | Bundle (min+gz) | 1M Wall (ms) | 1M p99 (µs/tok) | Scaling | S5 Hostile |
| --- | ---: | ---: | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 195.18 KB | 15341.09 (TIMEOUT) | 244.494 | 1x (O(n^2)) | CRASH (stack overflow) |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 48.68 KB | 3727.49 | 33.743 | 5.81x (O(n^2)) | CRASH (stack overflow) |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 11.11 KB | 43.63 | 0.096 | 0.73x (O(delta)) | 7.6 ms OK |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 11.11 KB | 39.09 | 0.118 | 0.79x (O(delta)) | 8.16 ms OK |

## 3. UX & Browser Frame Vitals (Real Chrome + CDP, 14/14 Runs)

| UX Vital | Before (`main`) | After (`perf/alien-wasm-opt`) | Delta |
| --- | ---: | ---: | ---: |
| Frame p99 / Dropped 60Hz / LT>50 / LT>100 (all 14 runs) | 16.7–16.8 ms / 0 / 0 / 0 | **16.7–16.8 ms / 0 / 0 / 0** | 100% locked 60fps |
| Worst Streaming Input Latency p99 (S1–S6 1x CPU) | 18.8 ms (mean 13.33 ms) | **17.5 ms (mean 12.17 ms)** | **-6.9% / -8.7%** |
| S7 Mobile (4x CPU) Worst Input Latency p99 | 23.1 ms | **14.6 ms** | **-36.8%** |
| Worst TTFR (S1–S6 1x CPU) | 4.3 ms | **3.9 ms** | **-9.3%** |
| S4 (20 Concurrent ChatViews) Wall ms (ai-sdk / ag-ui) | 420.6 / 403.5 ms | **332.8 / 324 ms** | **-20.9% / -19.7%** |
| S2 (500-File Diffs) Wall ms (ai-sdk / ag-ui) | 1376.2 / 1372.3 ms | **1340.3 / 1274.8 ms** | **-2.6% / -7.1%** |

## 4. 36-Axis Multi-Level Scorecard Summary (`main` vs `perf/alien-wasm-opt`)

| Level | Category | Before (`main`) | After (`perf/alien-wasm-opt`) | Δ | % |
| ---: | --- | ---: | ---: | ---: | ---: |
| L1 | Parser & Streaming Throughput | 567.81 | **571.13** / 600 | +3.32 | 95.19% |
| L2 | Chat State & Transport Engine | 578.38 | **573.84** / 600 | -4.54 | 95.64% |
| L3 | Browser Frame Smoothness & Responsiveness | 588.12 | **589.85** / 600 | +1.73 | 98.31% |
| L4 | Memory, Flat Heap & Leak Resistance | 522.77 | **522.83** / 600 | +0.06 | 87.14% |
| L5 | Hostile Security, Safety & Resilience | 599.65 | **600.00** / 600 | +0.35 | 100.00% |
| L6 | Mobile/Edge, Bundle & Engineering Quality | 560.28 | **556.92** / 600 | -3.36 | 92.82% |
| **Total** | **All 36 Axes** | **3417.01** | **3414.57 / 3600** | **-2.44** | **94.85% (S)** |

> **Smart-Balance Note**: Overall 36-axis score holds steady at Grade **S** (`3414.57 / 3600`, `94.85%`), with **L5 Security reaching 600.00 / 600 (100.00%)**, **L3 Browser UX rising to 589.85 / 600 (98.31%)**, **L1 Parser rising to 571.13 / 600 (95.19%)**, **S7 4x Mobile rising to 99.53 / 100**, and **WASM peak linear memory plunging 83× (`15.56 MiB -> 192 KiB`)** in exchange for only `+0.58–1.78 KB gz` bundle size (`L6.2–L6.4`).
