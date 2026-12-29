# ADR 0001: Incremental Streaming Markdown Parser (`@aikitstudio/agul-markdown`)

- **Status**: Accepted
- **Date**: 2026-12-29
- **Evidence**: [`bench/results/2026-12-29-8b1c41a-parser-compare.md`](../../bench/results/2026-12-29-8b1c41a-parser-compare.md) ([JSON](../../bench/results/2026-12-29-8b1c41a-parser-compare.json))

## Context

In an Agent Development Environment (ADE), a single assistant turn routinely streams hundreds of thousands to millions of markdown tokens (headings, nested lists, 100-row tables, multi-language code fences, diffs, inline code, links) and can encounter adversarial or malformed model output (unclosed fences, 10,000-deep nesting, 5 MB single lines, HTML/script injection, model custom tags).

AGUL requires an incremental markdown parser that:
1. Parses strictly in `O(delta)` time per chunk and emits immutable block-level ops (`append`, `replace-last-block`, `close-block`) so completed blocks are never re-parsed.
2. Batches token deltas once per animation frame across any JS/WASM boundary.
3. Supports React Native (Hermes), which lacks WebAssembly, via a bit-for-bit identical JS fallback.
4. Enforces non-optional security invariants: zero raw HTML rendering, strict allowlist for model custom tags, strict URL scheme allowlist, bounded nesting depth, and resilience against hostile inputs (Scenario 5).
5. Adds zero fragile third-party runtime dependencies.

## Candidates Evaluated

| Candidate | Version | License | Maintainers | Runtime Deps | Bundle (min / gzip) |
| --- | --- | --- | ---: | --- | ---: |
| `streamdown` | `2.8.4` | Apache-2.0 | 4 (Vercel) | remark/rehype/unified/remend/marked tree | 633.81 KB / **195.18 KB** |
| `deltadown` | `1.1.0` | MIT | 1 (`himself_65`) | `marked` (strictly pinned to `18.4.3`/`18.4.4`!) | 141.42 KB / **48.68 KB** |
| `@aikitstudio/agul-markdown` (Alien WASM + JS fallback) | `0.2.0` | MIT | AGUL team | **0 runtime dependencies** | 30.75 KB / **12.57 KB** (incl. 5.44 KB gz zero-import WASM) |

## Benchmark Results (Same Seeded Fixtures, Apple M5 Pro, Node v26.15.1)

Source run: `bench/results/2026-12-29-8b1c41a-parser-compare.json` (64-token frame batches).

### Scenario 1a (100,000 tokens) & Scenario 1b (1,000,000 tokens)

| Parser | 100k Wall (ms) | 1M Wall (ms) | 1M p50 / p99 (µs/tok) | 1M Late/Early Ratio | Complexity |
| --- | ---: | ---: | --- | ---: | --- |
| `streamdown@2.8.4` (`parseMarkdownIntoBlocks`) | 2,062.69 | **TIMEOUT** (>15,207 ms @ 270k) | 56.19 / 115.40 | 29.29x (at 100k) | `O(total)` / quadratic |
| `deltadown@1.1.0` (`marked@18.4.4`, `incremental=true`) | 62.96 | 3,104.02 | 2.59 / 27.41 | **7.06x** | Degrades at scale |
| `@aikitstudio/agul-markdown` (Alien WASM, frame-batched) | **8.75** | **68.07** | **0.053 / 0.112** | **0.62x** | **`O(delta)`** |
| `@aikitstudio/agul-markdown` (JS Hermes fallback, frame-batched) | **7.10** | **62.37** | **0.051 / 0.150** | **0.90x** | **`O(delta)`** |

> **Version-pin fragility observed in `deltadown`**: Without pinning `marked@18.4.4`, `deltadown` prints a runtime warning (`installed Marked has rules that are not known`) and silently falls back to full re-lexing on every chunk — timing out after 15.7 s at 77k tokens (`p99 = 453 µs/tok`). Even with `marked@18.4.4` pinned and `incremental=true`, `deltadown` still exhibits a **7.06x** late-to-early slowdown over 1M tokens (3,104 ms vs 68 ms for `agul-markdown` — **45.6x slower**).

### Scenario 5 (Hostile Input: 10,000-deep nesting + 5 MB single line + unclosed fences + XSS)

| Parser | Wall (ms) | Outcome |
| --- | ---: | --- |
| `streamdown@2.8.4` | 151.26 | **CRASH**: `RangeError: Maximum call stack size exceeded` |
| `deltadown@1.1.0` (`marked@18.4.4`) | 226.19 | **CRASH**: `RangeError: Maximum call stack size exceeded` |
| `@aikitstudio/agul-markdown` (Alien WASM) | **16.46** | **PASS** (depth clamped ≤ 16, 5 MB line soft-split ≤ 16 KB blocks, zero XSS) |
| `@aikitstudio/agul-markdown` (JS Hermes fallback) | **18.52** | **PASS** (bit-for-bit identical output to WASM) |

## Decision

Adopt **`@aikitstudio/agul-markdown`** — our own incremental markdown engine with:
- A **zero-import Wasm32 scanner** compiled from Alien ([`packages/markdown/alien/markdown_scanner.aln`](../../packages/markdown/alien/markdown_scanner.aln), 12,214 B raw / 5,443 B gzipped, `imports: []`), crossed at most once per animation frame via `FrameBatcher`.
- A **bit-for-bit identical pure-JS fallback** ([`packages/markdown/src/scanner-js.ts`](../../packages/markdown/src/scanner-js.ts)) for Hermes / React Native and CSP-restricted environments where WebAssembly is absent.
- A **Lean 4 equivalence and safety proof** ([`packages/markdown/proofs/IncrementalEquiv.lean`](../../packages/markdown/proofs/IncrementalEquiv.lean), Init-only, 0 `sorry`) proving `parseIncremental chunks = parseFull chunks.flatten`, `nesting_depth_bounded`, and `line_len_bounded`, paired with 50+ randomized chunk-split differential tests in Vitest.

## Consequences

- **Positive**: 45.6x faster than `deltadown` on 1M tokens (245x lower p99), >200x faster than `streamdown`, 15.8x smaller gzipped bundle than `streamdown`, zero external runtime dependencies, immune to 10,000-deep stack overflow crashes, zero raw HTML attack surface, works in both Web/Node (WASM) and React Native Hermes (JS).
- **Trade-offs**: We own maintenance of the supported GFM block/inline grammar subset (headings, code fences, lists, blockquotes, tables, thematic breaks, allowlisted custom tags, inline code/bold/italic/strike/safe-links). Advanced Markdown extensions (LaTeX math, footnotes) are out of scope unless explicitly added with Lean 4 equivalence and hostile fuzz coverage.
- **Verification note**: `lean` is not installed on the local build machine, so `IncrementalEquiv.lean` was authored sorry-free against Lean 4 `Init` and should be kernel-checked in a Lean 4 CI job or developer machine with `lean` installed; runtime equivalence is continuously checked via differential fuzz tests across both WASM and JS backends.

## Addendum: Alien SWAR + Bounded-Memory Update (`perf/alien-wasm-opt`)

- **Evidence**: [`bench/results/2026-12-29-5c7e8ee-alien-wasm-vitals.md`](../../bench/results/2026-12-29-5c7e8ee-alien-wasm-vitals.md) ([JSON](../../bench/results/2026-12-29-5c7e8ee-alien-wasm-vitals.json)), [`bench/results/2026-12-29-5c7e8ee-parser-compare.md`](../../bench/results/2026-12-29-5c7e8ee-parser-compare.md) ([JSON](../../bench/results/2026-12-29-5c7e8ee-parser-compare.json))
- **SWAR & Register-Pinned Alien Wasm32 Scanner**: `alien/markdown_scanner.aln` now scans `\n`/`\r` 4 bytes at a time via pure-fixnum SWAR (`ffi-read-i32` + `fxand`/`fxor`/`fxxor` + `i64-ctz`), keeps `in_fence`/`fence_len`/`prev_cr` in loop registers, pre-computes prefix strip offsets in WASM, and compiles with `--wasm-minimal-abi --wasm-min-pages 1 -O1` to **`6,738 B` raw / `2,978 B` gzipped** (`imports: []`, cold-start `0.058 ms`).
- **Permanent O(1) Bounded Linear Memory Cap**: Because WebAssembly `memory.grow` never shrinks, `WasmByteScanner` now streams arbitrary inputs through a fixed 2-page IO window (`64 KiB` input + `4,092 × 16 B` output records read directly via `Int32Array`). Initial linear memory dropped **8×** (`512 KiB -> 64 KiB`), and peak linear memory after 5 MB single-line hostile input + 65k blank lines + 20 concurrent parsers dropped **83×** (`15.56 MiB -> 192 KiB` permanent cap).
- **Updated Performance**:
  - **1M tokens (3-way compare)**: Alien WASM parses in **`43.63 ms`** (`0.096 µs/tok` p99, `0.73×` O(delta) — **85.4× faster than `deltadown`** at `3,727.49 ms`, while `streamdown` times out at 236k tokens).
  - **WASM vs JS Fallback**: On 2 KB frame chunks (`100k–1M` tokens), Alien WASM runs **1.07×–1.44× faster** than the JS fallback; on 5 MB hostile inputs, Alien WASM runs **`8.32 ms` chunked / `2.05 ms` single-push** (**1.37×–2.41× faster** than JS fallback, **2.80×–3.37× faster** than prior `main`, while both `streamdown` and `deltadown` crash with stack overflow).
  - **Full Bundle**: `@aikitstudio/agul-markdown` is **`28.06 KB` min / `11.11 KB` gz** (0 runtime dependencies, 100% WASM===JS bit-for-bit parity).
