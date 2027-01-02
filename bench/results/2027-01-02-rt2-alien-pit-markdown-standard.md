## Alien-PIT Mutation Report: `alien/markdown_scanner.aln`

- **Mutation Score**: **99.64%** (9964/9500 bps — PASS)
- **Total**: 278 | **Killed**: 272 | **Timeout**: 5 | **Survived**: 1 | **Unviable**: 0 (0.00%) | **Suppressed**: 56 | **Elapsed**: 200414 ms

### Survived Mutants

| ID | Function | Location | Family | Mutation | Source | Repro |
|---|---|---|---|---|---|---|
| #179 | `classify-normal` | L205:29 | `arith` | `fx+` -> `fx-` | `(fx< (fx+ p-all 1) e) ; pit:ignore[boundary] equivalent: ptr[e] is LF/CR (!= 32/9); < kept for OOB safety` | `--lines 205 --kinds arith` |
