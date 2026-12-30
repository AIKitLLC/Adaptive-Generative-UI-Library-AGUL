## Alien-PIT Mutation Report: `alien/markdown_scanner.aln`

- **Mutation Score**: **97.32%** (9732/9500 bps — PASS)
- **Total**: 112 | **Killed**: 109 | **Timeout**: 0 | **Survived**: 3 | **Unviable**: 0 (0.00%) | **Suppressed**: 30 | **Elapsed**: 14203 ms

### Survived Mutants

| ID | Function | Location | Family | Mutation | Source | Repro |
|---|---|---|---|---|---|---|
| #10 | `count-bq-depth` | L84:12 | `boundary` | `fx>=` -> `fx>` | `(if (or (fx>= i end) (fx>= depth (max-nest-depth)))` | `--lines 84 --kinds boundary` |
| #17 | `strip-bq-end` | L92:12 | `boundary` | `fx>=` -> `fx>` | `(if (or (fx>= i end) (fx>= stripped (max-nest-depth)))` | `--lines 92 --kinds boundary` |
| #31 | `ordered-list-after` | L115:12 | `boundary` | `fx>=` -> `fx>` | `(if (or (fx>= i end) (fx> digits 9))` | `--lines 115 --kinds boundary` |
