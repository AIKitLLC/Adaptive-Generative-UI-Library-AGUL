# 10-Competitor × 30-Axis Multi-Level Weighted Benchmark Suite

Deterministic, reproducible benchmark harness comparing **AGUL** against **10 real public npm competitors** across **6 Levels × 5 Axes = 30 Axes** (`0–100` pts/axis, `3,000` raw pts max, weighted composite `/ 100.00` with weights summing strictly to `10,000 bps = 1.0000`), aligned with **7-AXIS** (`WHY`, `GOALS`, `RULES`, `GATES`, `ARCH`, `SEC`, `PERF`) and **SKY/SSOT** provenance.

## 6-Level × 5-Axis Rubric (`10,000 bps = 1.0000`)

| Level | Weight | 7-AXIS Mapping | Axes (5 per Level) |
| --- | ---: | --- | --- |
| **L1 Architecture & Zero-Dep Composability** | `18.0%` (`1800 bps`) | `ARCH`, `RULES` | Direct deps, Transitive footprint, esbuild min+gz bundle, Headless/Edge portability, Subpaths & `sideEffects:false` |
| **L2 Streaming Core Speed & Complexity** | `20.0%` (`2000 bps`) | `PERF`, `GOALS` | 100k-tok throughput, 1M-tok `O(delta)` scaling, Tail `p99` (µs/tok), 10k-tool concurrency, Cold-start / WASM init |
| **L3 Memory Footprint, Compression & Flat Heap** | `18.0%` (`1800 bps`) | `PERF`, `ARCH` | Peak memory & 192 KiB WASM cap, Post-session leak Δ & LRU caps, Slab/alloc efficiency, LZ4/Zstd/F1 tiles, 5 MiB `localStorage` & cold archive |
| **L4 Browser Frame Smoothness & UX** | `16.0%` (`1600 bps`) | `PERF`, `GOALS`, `WHY` | 60 Hz frame `p99` & rAF loop, Zero long tasks & virtualization, Streaming INP & keystroke isolation, TTFR & final render, Mobile 4× CPU throttle |
| **L5 Security, Hostile Resilience & Formal Assurance** | `16.0%` (`1600 bps`) | `SEC`, `RULES` | Zero raw HTML/unsafe DOM sinks, URL & custom-tag sanitization, Hostile 10k-nesting + 5 MB line survival, CRC32C/zip-bomb/proto-key guards, Lean 4 + zero-import WASM + `alien-pit` |
| **L6 Protocol Breadth, GenUI & Engineering Gates** | `12.0%` (`1200 bps`) | `WHY`, `GOALS`, `GATES` | Multi-protocol interop, OpenAPI CRUD + Chat + Analytics unification, HITL tool approvals & interrupt/resume, Automated test/E2E/Rust-interop/mutation depth, License/.d.ts/packaging |

## Usage

```bash
# Run with committed verified 10-competitor snapshot + live AGUL measurements on HEAD
node bench/competitor-30axis/run-competitor-30axis.mjs

# Or point to a freshly generated isolated staging snapshot
node bench/competitor-30axis/run-competitor-30axis.mjs --competitors-json /path/to/competitors-enriched.json
```

Outputs `bench/results/<date>-<sha>-competitor-30axis.json` and `bench/results/<date>-<sha>-competitor-30axis.md` with zero modifications to root `package.json` or `package-lock.json`.

## Fairness & Provenance Policy

- **Zero fabricated cells**: Every one of the `330` cells (`11 × 30`) records `measurementType` (`measured-live`, `measured-static`, `verified-capability`, or `not-provided`), exact `measuredValue`, and `evidence`.
- **In-Scope Specialty Mean**: Single-domain packages (e.g. `deltadown`, `@ag-ui/client`, `@refinedev/core`) are scored transparently on both the full 30-axis platform composite AND their **In-Scope Mean** across the axes they actually ship.
