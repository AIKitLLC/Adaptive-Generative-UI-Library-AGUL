# Brutally Honest Red-Team 30-Axis Benchmark (`bench/redteam-30axis/`)

> Ref: [AIKitLLC/lumilink-be#8033](https://github.com/AIKitLLC/lumilink-be/issues/8033) (SKY & SSOT — zero vanity inflation)

## Why This Suite Exists

Unlike self-congratulatory benchmarks that hide peer dependencies or skip adoption and feature-completeness gaps, this suite grades **AGUL** against **10 real public npm competitors** across **30 axes (6 levels × 5 axes, `10,000 bps = 1.0000`, `330/330` audited cells)** while keeping external and full-stack weaknesses brutally uninflated:

- `R1.1` GitHub Stars (`0` stars → `0/100`)
- `R1.2` npm Weekly Downloads (`216/wk` → `33/100`)
- `R2.3` TRUE Full-Stack Bundle **WITH** `antd` (`AGULRenderer+antd` ~`494 KB gz`, `ChatView+antd` ~`234+ KB gz` → `32/100`)
- `R5.3` npm Release Completeness (`4/12` packages live on npm @ `0.2.0`, Owner-only publish → `35/100`)
- `R6.2` Turnkey Multi-Provider Server LLM Adapters (`42/100`)

## Files

- `rubric.mjs` — Exact 6-level × 5-axis rubric (`10,000 bps`), frozen `e066de1` BEFORE baseline (`67.39 / 100`, `#3`), audited 10-competitor baselines, and deterministic live-probe scoring formulas.
- `run-redteam-30axis.mjs` — Live runner executing real `esbuild` bundle checks (including `antd`), 100K/1M WASM streaming parse, 10k-tool storm, `createMessageTree(2000)`, 50k RFC 6902 patch ops, 10-lang syntax highlighter, hostile 5 MB + 8 KB autolink DoS tests, `innerHTML` static scan, WASM zero-import/SHA-256 verification, Lean 4 `sorry` check, and `alien-pit` report verification. Enforces zero absolute host-path leaks.
- `telemetry-snapshot.json` — Live npm & GitHub external SSOT telemetry captured `2027-01-02`.
- `strengths-10x3.json` — Complete 30-row `10 competitors × 3 best strengths` matrix with `#8033` priority scores (`I × C ÷ E`) and exact `SHIPPED` / `PARTIAL` / `ROADMAP` status + PR citations.

## Reproduce

```bash
npm run build
node --expose-gc bench/redteam-30axis/run-redteam-30axis.mjs
```

Outputs `bench/results/2027-01-02-<sha>-redteam-30axis.{json,md}` using strictly repo-relative paths.
