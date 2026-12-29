# Incremental Markdown Parser 3-Way Benchmark

- **Date**: 2026-12-29T15:10:09.611Z
- **Commit**: `5c7e8ee`
- **Machine**: Apple M5 Pro (18 cores, 48 GB, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Bundle Size (min + gzip, React/Shiki/Mermaid/KaTeX external)

| Parser | Minified (KB) | Gzip (KB) |
| --- | ---: | ---: |
| streamdown@2.8.4 | 633.81 | 195.18 |
| deltadown@1.1.0 | 141.42 | 48.68 |
| @aikitstudio/agul-markdown (Alien WASM + JS fallback) | 28.06 | 11.11 |

## Scenario 1a: 100,000 Tokens (64-token frame batches)

| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 100,010 | 2055.06 | 20.922 | 39.11 | 41.958 | 246.369 | 25.34x | O(total)/O(n^2) | OK |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 100,010 | 65.95 | 0.455 | 0.882 | 2.254 | 47.442 | 1.57x | O(delta) | OK |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 100,010 | 6.78 | 0.04 | 0.118 | 0.208 | 12.54 | 0.47x | O(delta) | OK |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 100,010 | 4.74 | 0.034 | 0.092 | 0.175 | 3.638 | 0.53x | O(delta) | OK |

## Scenario 1b: 1,000,000 Tokens (64-token frame batches)

| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 236,000 | 15341.09 | 51.196 | 160.416 | 244.494 | 1563.009 | 1x | O(total)/O(n^2) | TIMEOUT |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 1,000,032 | 3727.49 | 3.035 | 6.061 | 33.743 | 346.577 | 5.81x | O(total)/O(n^2) | OK |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 1,000,032 | 43.63 | 0.033 | 0.061 | 0.096 | 21.677 | 0.73x | O(delta) | OK |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 1,000,032 | 39.09 | 0.03 | 0.053 | 0.118 | 18.47 | 0.79x | O(delta) | OK |

## Scenario 5: Hostile Input (10k nesting + 5 MB single line + unclosed fences + XSS)

| Parser | Wall (ms) | Status | Notes |
| --- | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 160.51 | CRASH | Maximum call stack size exceeded |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 237.17 | CRASH | Maximum call stack size exceeded |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 7.6 | OK | completed |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 8.16 | OK | completed |
