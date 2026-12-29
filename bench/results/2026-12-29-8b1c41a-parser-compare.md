# Incremental Markdown Parser 3-Way Benchmark

- **Date**: 2026-12-29T13:10:40.853Z
- **Commit**: `8b1c41a`
- **Machine**: Apple M5 Pro (18 cores, 48 GB, darwin 27.3.0 arm64)
- **Node**: v26.15.1

## Bundle Size (min + gzip, React/Shiki/Mermaid/KaTeX external)

| Parser | Minified (KB) | Gzip (KB) |
| --- | ---: | ---: |
| streamdown@2.8.4 | 633.81 | 195.18 |
| deltadown@1.1.0 | 141.42 | 48.68 |
| @aikitstudio/agul-markdown (Alien WASM + JS fallback) | 30.75 | 12.57 |

## Scenario 1a: 100,000 Tokens (64-token frame batches)

| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 100,010 | 2062.69 | 20.727 | 39.212 | 42.925 | 229.719 | 29.29x | O(total)/O(n^2) | OK |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 100,010 | 62.96 | 0.491 | 0.809 | 1.825 | 42.472 | 1.63x | O(delta) | OK |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 100,010 | 8.75 | 0.059 | 0.153 | 0.28 | 10.594 | 0.63x | O(delta) | OK |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 100,010 | 7.1 | 0.056 | 0.103 | 0.21 | 6.745 | 0.86x | O(delta) | OK |

## Scenario 1b: 1,000,000 Tokens (64-token frame batches)

| Parser | Tokens | Wall (ms) | p50 µs/tok | p95 µs/tok | p99 µs/tok | max µs/tok | Late/Early Ratio | Complexity | Status |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 270,336 | 15207.15 | 56.187 | 107 | 115.398 | 133.113 | 1x | O(total)/O(n^2) | TIMEOUT |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 1,000,032 | 3104.02 | 2.588 | 5.12 | 27.407 | 183.02 | 7.06x | O(total)/O(n^2) | OK |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 1,000,032 | 68.07 | 0.053 | 0.09 | 0.112 | 32.009 | 0.62x | O(delta) | OK |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 1,000,032 | 62.37 | 0.051 | 0.064 | 0.15 | 22.782 | 0.9x | O(delta) | OK |

## Scenario 5: Hostile Input (10k nesting + 5 MB single line + unclosed fences + XSS)

| Parser | Wall (ms) | Status | Notes |
| --- | ---: | --- | --- |
| streamdown@2.8.4 (parseMarkdownIntoBlocks) | 151.26 | CRASH | Maximum call stack size exceeded |
| deltadown@1.1.0 (marked@18.4.4, incremental=true) | 226.19 | CRASH | Maximum call stack size exceeded |
| @aikitstudio/agul-markdown (Alien WASM, frame-batched) | 16.46 | OK | completed |
| @aikitstudio/agul-markdown (JS Hermes fallback, frame-batched) | 18.52 | OK | completed |
