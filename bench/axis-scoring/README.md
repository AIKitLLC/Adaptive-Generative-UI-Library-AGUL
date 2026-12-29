# AGUL 36-Axis Multi-Level Scoring Harness

Deterministic, reproducible 36-axis scorecard across 6 engineering levels (6 axes/level, 0–100 points/axis, **3,600 points total**). Every score is computed from measured objective benchmark data and live micro-probes (zero hardcoded scores).

## Usage

```bash
export PATH="$HOME/.alien/bin:$HOME/.local/node/bin:$PATH"

# Score against existing ADE stress report + live micro-probes
node bench/axis-scoring/run.mjs --tag before-limit-opt --suffix before

# Run a fresh full 7-scenario Node+Chrome ADE stress benchmark first, then score
node bench/axis-scoring/run.mjs --fresh --tag after-limit-opt --suffix after

# Compare against an earlier scorecard to emit before -> after deltas
node bench/axis-scoring/run.mjs \
  --input bench/results/<new-stress>.json \
  --compare bench/results/<before-axis-scorecard>.json \
  --tag after-limit-opt \
  --suffix after
```

## CLI Flags

- `--input <path>`: Path to an `ade-stress` JSON report (defaults to `bench/results/2026-12-29-ad3a5ee-final.json` or latest `*-final.json`).
- `--fresh`: Run `node bench/ade-stress/run.mjs` before scoring and use its generated JSON report.
- `--tag <label>`: Tag printed in report metadata (default: `scorecard`).
- `--suffix <name>`: Writes `bench/results/<date>-<sha>-<suffix>-axis-scorecard.{json,md}` (omitting writes `<date>-<sha>-axis-scorecard.{json,md}`).
- `--compare <path>`: Optional prior axis-scorecard JSON for per-axis & per-level delta tables.

## Levels (6 × 600 pts = 3,600 pts)

1. **Level 1 — Parser & Streaming Throughput (`L1.1`..`L1.6`)**
2. **Level 2 — Chat State & Transport Engine (`L2.1`..`L2.6`)**
3. **Level 3 — Browser Frame Smoothness & Responsiveness (`L3.1`..`L3.6`)**
4. **Level 4 — Memory, Flat Heap & Leak Resistance (`L4.1`..`L4.6`)**
5. **Level 5 — Hostile Security, Safety & Resilience (`L5.1`..`L5.6`)**
6. **Level 6 — Mobile/Edge, Bundle & Engineering Quality (`L6.1`..`L6.6`)**
