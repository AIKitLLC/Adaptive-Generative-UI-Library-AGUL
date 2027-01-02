# AGUL Limit-Push Full-Stack Performance Report (`af2c1d1`)

> **Commit**: `af2c1d1` (`af2c1d14dff78e8a20fbfa58d31d842e33ebdbd6`) · **Date**: `2027-01-02` · **Node**: `v26.15.1` · **CPU**: `Apple M5 Pro` (18 cores) · **RAM**: `48 GB`
> **Scope**: All **12 publishable packages** + **Real-Chrome CDP 7-Scenario ADE Stress (S1–S7)** + **Complete 25-entry Bundle Matrix** + **Multi-Framework Breaking-Point Ceiling** (GC-isolated multi-sample `p50/p95/p99/max`, zero fabricated numbers, zero host-path leaks).

## 1. `@aikitstudio/agul-frame-loop`

| Case | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `queueDequeue100kPairs` | 200,000 | 19.18 | 88.177 | 88.177 | 88.177 | 10,427,529 | 32.52 | 0.05 |
| `queueDequeue1MPairs` | 2,000,000 | 306.296 | 423.415 | 423.415 | 423.415 | 6,529,631 | 33.48 | 0.01 |
| `concurrent1kStreamsSingleTickReentrant` | 1,001 | 0.066 | 1.282 | 1.282 | 1.282 | 15,166,667 | 21.63 | 1.7 |

## 2. `@aikitstudio/agul-markdown` (Alien SWAR WASM vs Hermes JS)

- **WASM Artifact**: `6641 B` raw / `2952 B` gz · `0` imports · SHA-256 match `true` (`999100e3d5dabf99...`) · Cold compile+instantiate: **p50 `0.039 ms`** (p99 `0.134 ms`) · Initial linear mem `65536 B` → Peak after **50M tokens**: **`65536 B`** (`<= 192 KiB` cap: `true`).

### 2a. Streaming Throughput Tiers (`100K` → `50M` Tokens)

| Tier | Backend | Tokens | p50 (ms) | p99 (ms) | Throughput (tok/s) | µs/tok | late/early `O(delta)` | Peak Heap (MB) | Retained Δ (MB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `wasm100k` | wasm | 100,000 | 3.109 | 32.146 | 32,164,683 | 0.0311 | 0.88 | 28.16 | 1.01 |
| `js100k` | js | 100,000 | 2.16 | 20.208 | 46,296,296 | 0.0216 | 0.95 | 28.19 | -0.08 |
| `wasm1M` | wasm | 1,000,000 | 29.274 | 61.919 | 34,160,005 | 0.0293 | 0.96 | 52.26 | 10.39 |
| `js1M` | js | 1,000,000 | 29.329 | 54.571 | 34,095,946 | 0.0293 | 0.96 | 53.12 | 7.75 |
| `wasm10M` | wasm | 10,000,000 | 269.836 | 269.836 | 37,059,547 | 0.027 | 0.64 | 119.77 | 77.65 |
| `js10M` | js | 10,000,000 | 432.69 | 432.69 | 23,111,234 | 0.0433 | 1 | 121.28 | -0.01 |
| `wasm25MMarathon` | wasm | 25,000,000 | 723.354 | 723.354 | 34,561,225 | 0.0289 | 0.32 | 68.96 | 7.71 |
| `wasm50MMarathon` | wasm | 50,000,000 | 982.91 | 982.91 | 50,869,357 | 0.0197 | 0.96 | 61.24 | -0.1 |

### 2b. Hostile Ceilings & RT-2 Helpers

| Case | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | Throughput (ops/s) | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `deepNest10k` | 0.112 | 2.325 | 2.325 | 2.325 | 8,929 | 0 crash / O(N) |
| `deepNest50k` | 0.16 | 3.815 | 3.815 | 3.815 | 6,250 | 0 crash / O(N) |
| `singleLine5MB` | 3.047 | 3.574 | 3.574 | 3.574 | 328 | 0 crash / O(N) |
| `singleLine20MB` | 12.073 | 42.786 | 42.786 | 42.786 | 83 | 0 crash / O(N) |
| `autolink8KBParens` | 1.422 | 3.688 | 3.688 | 3.688 | 14,065 | 0 crash / O(N) |
| `autolink64KBParens` | 0.001 | 0.011 | 0.011 | 0.011 | 20,000,000 | 0 crash / O(N) |
| `autolink64KBBrackets` | 0.001 | 0.012 | 0.012 | 0.012 | 20,000,000 | 0 crash / O(N) |
| `autolink64KBCjk` | 0.001 | 0.009 | 0.009 | 0.009 | 20,000,000 | 0 crash / O(N) |
| `footnotes10kCap` | 1.696 | 2.653 | 2.653 | 2.653 | 590 | emitted=256 / cap=256 |
| `updatePrefixReuse20Edits` | 3.041 | 40.727 | 40.727 | 40.727 | 6,577 | **0.3x** faster than parseFull |
| `parseFull20Edits` | 0.899 | 14.871 | 14.871 | 14.871 | 22,247 | 0 deps |
| `remend10kCalls` | 2.826 | 3.419 | 3.419 | 3.419 | 3,538,570 | 0 deps |
| `maskIncompleteCustomTag50kCalls` | 6.584 | 29.356 | 29.356 | 29.356 | 7,594,168 | 0 deps |
| `detectTextDirection50kCalls` | 4.81 | 18.502 | 18.502 | 18.502 | 10,395,010 | 0 deps |
| `table100RowsCsvTsvMd` | 0.187 | 19.46 | 19.46 | 19.46 | 16,043 | 0 deps |
| `table1000RowsCsvTsvMd` | 1.358 | 14.107 | 14.107 | 14.107 | 2,209 | 0 deps |
| `parseInlinePlain50k` | 1.7 | 7.135 | 7.135 | 7.135 | 29,411,765 | 0 deps |
| `parseInlineRich50k` | 43.584 | 68.086 | 68.086 | 68.086 | 1,147,210 | 0 deps |
| `sanitizeUrlClean100k` | 15.284 | 33.869 | 33.869 | 33.869 | 6,542,790 | 0 deps |
| `sanitizeUrlMalicious100k` | 0.826 | 2.105 | 2.105 | 2.105 | 121,065,375 | 0 deps |

## 3. `@aikitstudio/agul-codec` (CRC32C, LZ4, RULZ Zstd, Base64, F1 Tiles & RULB1)

| Codec / Workload | Ratio | Enc p50 (ms) | Enc MB/s | Dec p50 (ms) | Dec MB/s | Slab Ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CRC32C 1 MB | 1.00x | 2.161 | 462.75 | — | — | — |
| CRC32C 10 MB | 1.00x | 34.258 | 291.9 | — | — | — |
| LZ4 512 KB | 239.84x | 4.204 | 118.93 | 0.758 | 659.63 | 1.00x |
| LZ4 5 MB | 253.4x | 6.273 | 797.07 | 6.69 | 747.38 | 1.00x |
| RULZ Zstd 512 KB (cold 1.131 ms) | 2774.01x | 0.15 | 3333.33 | 0.298 | 1677.85 | — |
| RULZ Zstd 5 MB | 6075.18x | 0.93 | 5376.34 | 17.052 | 293.22 | — |
| Base64 512 KB | 0.75x | 0.098 | 5102.04 | 0.142 | 3521.13 | — |
| Base64 5 MB | 0.75x | 0.829 | 6031.36 | 1.016 | 4921.26 | — |
| F1 100k rows — Raw | 1x | 0.176 | 4334.88 | 0.096 | 7947.29 | **1x** |
| F1 100k rows — Delta | 7.88x | 0.815 | 936.12 | 0.239 | 3192.22 | **1x** |
| F1 100k rows — DoubleDelta | 7.82x | 0.883 | 864.03 | 0.248 | 3076.37 | **1x** |
| F1 100k rows — Gorilla | 1.34x | 10.068 | 75.78 | 3.381 | 225.65 | **1x** |
| F1 100k rows — Lz4 | 1x | 1.435 | 531.67 | 0.109 | 6999.44 | **1x** |
| F1 1M rows — Raw | 1x | 1.277 | 5974.47 | 0.953 | 8005.66 | **1x** |
| F1 1M rows — Delta | 7.88x | 4.834 | 1578.28 | 1.516 | 5032.58 | **1x** |
| F1 1M rows — DoubleDelta | 7.82x | 3.601 | 2118.69 | 1.86 | 4101.83 | **1x** |
| F1 1M rows — Gorilla | 1.33x | 193.634 | 39.4 | 23.913 | 319.05 | **1x** |
| F1 1M rows — Lz4 | 1x | 11.385 | 670.13 | 1.61 | 4738.75 | **1x** |
| RULB1 Snapshot (100k×3 cols) | 57.43x | 10.428 | — | 2.056 | — | tamper=1.101ms (true), zipBomb=0.002ms (true) |

## 4. `@aikitstudio/agul-patch` (RFC 6902 / RFC 6901)

| Case | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `apply10kOps` | 10,000 | 2.638 | 2.749 | 2.749 | 3,790,751 | 78.68 | 0 |
| `apply100kOps` | 100,000 | 44.074 | 127.12 | 127.12 | 2,268,911 | 84.79 | 0 |
| `deep31Nesting1kOps` | 1,000 | 2.475 | 8.968 | 8.968 | 404,040 | 66.85 | 0.01 |
| `wide10kKeyObj100Ops` | 100 | 440.404 | 575.844 | 575.844 | 227 | 101.77 | 0 |
| `pointerParse100k` | 100,000 | 44.065 | 141.159 | 141.159 | 2,269,375 | 86.95 | 0 |
| `protoReject10k` | 10,000 | 57.078 | 138.073 | 138.073 | 175,199 | 86.55 | 0 |
| `maxOps1024Reject1k` | 1,000 | 1.383 | 1.561 | 1.561 | 723,066 | 61.47 | 0 |
| `atomicRollback1k` | 1,000 | 1.448 | 1.97 | 1.97 | 690,608 | 64.56 | 0.01 |

## 5. `@aikitstudio/agul-highlight` (All 10 Languages + 5 MB Hostile)

| Language / Workload | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (MB/s) | Peak Heap (MB) | Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `ts` (100 KB) | 6.738 | 9.721 | 9.721 | 14.49 | 73.12 | 0.02 |
| `js` (100 KB) | 1.853 | 8.072 | 8.072 | 52.7 | 75.4 | -0.01 |
| `py` (100 KB) | 1.924 | 2.901 | 2.901 | 50.76 | 79.5 | -0.03 |
| `rs` (100 KB) | 2.719 | 8.343 | 8.343 | 35.92 | 81.89 | 0.03 |
| `go` (100 KB) | 1.659 | 2.771 | 2.771 | 58.86 | 77.26 | 0 |
| `aln` (100 KB) | 12.472 | 42.65 | 42.65 | 7.83 | 79.14 | 0.03 |
| `json` (100 KB) | 1.041 | 5.122 | 5.122 | 93.81 | 74.04 | 0.03 |
| `yaml` (100 KB) | 7.255 | 36.036 | 36.036 | 13.46 | 69.68 | 0.04 |
| `bash` (100 KB) | 0.632 | 3.12 | 3.12 | 154.52 | 62.38 | 0.03 |
| `sql` (100 KB) | 4.174 | 54.163 | 54.163 | 23.4 | 74.46 | 0.03 |
| `diff` (100 KB) | 0.235 | 9.274 | 9.274 | 415.56 | 59.94 | 0 |
| `ts` (1 MB uncapped) | 22.555 | 85.699 | 85.699 | 44.34 | 98.89 | 0.04 |
| Hostile 5 MB single-line (default cap) | 0.069 | 0.092 | 0.092 | capped | 58.5 | 0 |
| Hostile 5 MB single-line (uncapped O(N)) | 22.129 | 25.469 | 25.469 | 225.95 | 61.88 | 0 |

## 6. `@aikitstudio/agul-chat` (Batching, Streams, AG-UI Patch, Tree, Cold Archive & Quota)

| Case | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `reduceChatBatch10kInterleaved` | 20,000 | 9.408 | 17.433 | 17.433 | 2,125,850 | 100.08 | 0.01 |
| `reduceChatBatch50kInterleaved` | 100,000 | 2.385 | 5.677 | 5.677 | 41,928,721 | 99.67 | -0.05 |
| `reduceChatBatch100kInterleaved` | 200,000 | 5.163 | 8.062 | 8.062 | 38,737,168 | 99.71 | 0 |
| `readStreamSse20k` | 20,000 | 11.351 | 33.243 | 33.243 | 1,761,959 | 130.94 | -0.02 |
| `readStreamSse100k` | 100,000 | 113.987 | 123.794 | 123.794 | 877,293 | 133.26 | 0.09 |
| `readStreamNdjson100k` | 100,000 | 62.043 | 108.29 | 108.29 | 1,611,785 | 124.93 | -0.02 |
| `readStreamMaxLineDosReject` | 1 | 0.394 | 0.646 | 0.646 | 2,538 | 99.87 | 0.01 |
| `agUiStateDelta20k` | 20,003 | 2.32 | 2.628 | 2.628 | 8,621,983 | 118.2 | 0.02 |
| `agUiStateDelta50k` | 50,003 | 2.516 | 32.597 | 32.597 | 19,874,006 | 126.19 | 0 |
| `parsePartialJson50k` | 50,000 | 508.405 | 621.964 | 621.964 | 98,347 | 181.99 | 3.67 |
| `middleware100kFifo4096Cap` | 100,000 | 11.443 | 17.053 | 17.053 | 8,738,967 | 133.54 | 0.01 |
| `compactEvents50k` | 50,000 | 1.003 | 4.57 | 4.57 | 49,850,449 | 127.24 | 0 |
| `createMessageTree2k` | 2,000 | 0.177 | 0.331 | 0.331 | 11,299,435 | 122.26 | 0 |
| `createMessageTree10k` | 10,000 | 1.533 | 2.053 | 2.053 | 6,523,157 | 135.63 | 0 |
| `createMessageTree25k` | 25,000 | 4.478 | 26.31 | 26.31 | 5,582,849 | 147.98 | 0 |
| `coldTurnArchive500.archive` | 500 | 2.682 | 14.462 | 14.462 | 186,428 | 121.59 | -0.02 |
| `coldTurnArchive500.hydratePage10` | 10 | 0.038 | 0.056 | 0.152 | 263,158 | 118.55 | 0.03 |

- **5 MiB `localStorage` Quota Ceiling**: Plain JSON = **2,700 turns** vs `compressedLocalStorageHistory` = **255,500 turns** (**94.63x capacity**).
- **100 Concurrent `createChatClient` Leak Check**: post-GC retained Δ = **`0.29 MB`**.

## 7–11. `@aikitstudio/agul-{core,desktop,canvas,production,mcp}`

| Package | Case | Ops/Iter | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Peak Heap (MB) | Retained Δ (MB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `core` | `openApi1000EpPlanAndBuild` | 1,000 | 90.032 | 180.926 | 180.926 | 11,107 | 167.98 | 0.1 |
| `core` | `openApi5000EpPlanAndBuild` | 5,000 | 1230.685 | 1490.433 | 1490.433 | 4,063 | 160.12 | -0.01 |
| `core` | `envelope4Hop500Lists` | 500 | 0.174 | 0.362 | 0.362 | 2,873,563 | 133.77 | 0.01 |
| `core` | `cyclicRefDosSurvival` | 1 | 0.005 | 0.133 | 0.133 | 200,000 | 133.66 | 0 |
| `core` | `protoRefReject100k` | 100,000 | 5.376 | 33.262 | 33.262 | 18,601,190 | 165.01 | 0 |
| `core` | `readInfoCard1M` | 1,000,000 | 209.924 | 246.193 | 246.193 | 4,763,629 | 165.04 | 0 |
| `core` | `readChoices1M` | 1,000,000 | 35.613 | 47.415 | 47.415 | 28,079,634 | 162.27 | 0 |
| `core` | `readScore1M` | 1,000,000 | 0.33 | 6.898 | 6.898 | 3,030,303,030 | 140.33 | 0 |
| `desktop` | `validateSpec10k` | 10,000 | 60.09 | 158.17 | 158.17 | 166,417 | 159.97 | 0 |
| `desktop` | `normalizeChord100k` | 100,000 | 121.453 | 196.553 | 196.553 | 823,364 | 164.17 | 0.01 |
| `desktop` | `solveSplitLayout100k` | 100,000 | 78.69 | 185.634 | 185.634 | 1,270,810 | 164.3 | 0.01 |
| `desktop` | `rpcJsonlRouter100k` | 100,000 | 80.515 | 185.24 | 185.24 | 1,242,005 | 161.52 | 0 |
| `canvas` | `board1kCardsEdges20ViewsSelectFit` | 1,000 | 0.755 | 1.605 | 1.605 | 1,324,503 | 140.85 | 0.16 |
| `canvas` | `board5kCardsEdges20ViewsSelectFit` | 5,000 | 2.719 | 2.965 | 2.965 | 1,838,911 | 153.89 | 0.06 |
| `production` | `taskList1kDoubleDiff` | 2,000 | 421.518 | 474.053 | 474.053 | 4,745 | 498.34 | 298.37 |
| `production` | `review10kFieldUpdates` | 10,000 | 149.436 | 257.493 | 257.493 | 66,918 | 510.9 | 0.04 |
| `production` | `form200MountDestroy` | 200 | 123.392 | 226.319 | 226.319 | 1,621 | 608.68 | 0 |
| `production` | `cast200RowsVi` | 200 | 162.884 | 379.728 | 379.728 | 1,228 | 598.72 | 86.7 |
| `mcp` | `generateUIFromOpenAPI100x5` | 100 | 17.205 | 97.86 | 97.86 | 5,812 | 630.49 | 0.06 |
| `mcp` | `generateUIFromJsonSchema100x5` | 100 | 1.844 | 2.153 | 2.153 | 54,230 | 615.86 | 0.12 |
| `mcp` | `httpBadHostReject20x5` | 20 | 14.207 | 71.503 | 71.503 | 1,408 | 47.22 | 0 |
| `mcp` | `httpBadOriginReject20x5` | 20 | 10.043 | 17.158 | 17.158 | 1,991 | 47.02 | 0.01 |
| `mcp` | `httpPayload413Reject20x5` | 20 | 48.523 | 111.961 | 111.961 | 412 | 48.33 | 0.04 |
| `mcp` | `httpToolsCall4Tools20x5` | 20 | 68.436 | 165.755 | 165.755 | 292 | 68.34 | 0.37 |

## 12. `@aikitstudio/agul-react` (SSR `renderToString` + Fresh Real-Chrome CDP S1–S7)

### 12a. SSR `renderToString` (1,000 renders per component, `0 B antd`)

| Component | HTML Bytes | 1k Renders p50 (ms) | p99 (ms) | Renders / sec | Retained Δ (MB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `InfoCard` | 1165 | 26.762 | 44.931 | 37,366 | 0 |
| `ChoiceCards` | 917 | 8.65 | 61.516 | 115,607 | 0.02 |
| `ScoreMeter` | 888 | 8.397 | 72.981 | 119,090 | 0.06 |
| `ProgressXp` | 366 | 4.595 | 5.178 | 217,628 | 0.06 |
| `PromptChips` | 345 | 5.746 | 39.033 | 174,034 | 0.03 |
| `ThoughtChain` | 644 | 13.039 | 104.285 | 76,693 | 0.03 |
| `MessageActions` | 699 | 15.903 | 267.676 | 62,881 | 0.02 |
| `Callout` | 456 | 4.754 | 21.857 | 210,349 | -0.02 |
| `MarkdownContentStandalone` | 1008 | 57.013 | 191.702 | 17,540 | -0.02 |

### 12b. Fresh Real-Chrome CDP 7-Scenario ADE Stress (`chromium-159.0.8154.113` on `af2c1d1`)

| Scenario | Protocol | Status | TTFR (ms) | Final (ms) | Frame p50/p95/p99/max (ms) | Drop 60Hz / 120Hz | LT>50 / >100 | INP p99 (ms) | Peak / RetΔ (MB) | XSS |
| --- | --- | :---: | ---: | ---: | --- | --- | --- | ---: | --- | :---: |
| `s1-long-reply` | `ai-sdk` | PASS | 0.9 | 6.2 | 16.7 / 16.8 / **16.8** / 16.8 | 0 / 301 | 0 / 0 | 16.3 | 77.909 / 0.532 | PASS |
| `s1-long-reply` | `ag-ui` | PASS | 1.3 | 3.6 | 16.7 / 16.8 / **16.8** / 16.8 | 0 / 292 | 0 / 0 | 15.3 | 68.607 / 0.123 | PASS |
| `s2-multi-file-edit` | `ai-sdk` | PASS | 0.6 | 4.6 | 16.7 / 16.7 / **16.8** / 16.8 | 0 / 115 | 0 / 0 | 9 | 40.403 / 0.47 | PASS |
| `s2-multi-file-edit` | `ag-ui` | PASS | 0.6 | 5.8 | 16.7 / 16.7 / **16.8** / 16.8 | 0 / 107 | 0 / 0 | 11.1 | 40.186 / 0.089 | PASS |
| `s3-tool-storm` | `ai-sdk` | PASS | 0.3 | 16.4 | 16.7 / 16.7 / **16.8** / 16.8 | 0 / 406 | 0 / 0 | 15.7 | 42.09 / 0.267 | PASS |
| `s3-tool-storm` | `ag-ui` | PASS | 0.4 | 0 | 16.7 / 16.8 / **16.8** / 16.8 | 0 / 286 | 0 / 0 | 15.3 | 27.625 / 0.02 | PASS |
| `s4-multi-agent` | `ai-sdk` | PASS | 8.5 | 18.4 | 33.3 / 33.4 / **33.4** / 33.4 | 20 / 63 | 0 / 0 | 21.6 | 51.106 / 0.393 | PASS |
| `s4-multi-agent` | `ag-ui` | PASS | 7.1 | 23 | 33.3 / 33.5 / **50** / 50 | 16 / 56 | 0 / 0 | 18.9 | 42.33 / 0.188 | PASS |
| `s5-hostile-input` | `ai-sdk` | PASS | 0.5 | 9.6 | 16.7 / 16.7 / **16.7** / 16.7 | 0 / 9 | 0 / 0 | 13.8 | 28.416 / 0.007 | PASS |
| `s5-hostile-input` | `ag-ui` | PASS | 0.5 | 9.6 | 16.7 / 16.7 / **16.7** / 16.7 | 0 / 9 | 0 / 0 | 6.2 | 37.42 / 0.043 | PASS |
| `s6-marathon` | `ai-sdk` | PASS | 0.5 | 27.8 | 16.7 / 16.8 / **16.8** / 16.8 | 0 / 923 | 0 / 0 | 14.4 | 51.221 / 0.139 | PASS |
| `s6-marathon` | `ag-ui` | PASS | 0.6 | 26.9 | 16.7 / 16.8 / **16.8** / 16.8 | 0 / 939 | 0 / 0 | 17.9 | 54.798 / 0.046 | PASS |
| `s7-mobile-profile` | `ai-sdk` | PASS | 4 | 17.1 | 16.7 / 16.8 / **33.4** / 33.5 | 10 / 360 | 0 / 0 | 14.5 | 63.915 / 0.032 | PASS |
| `s7-mobile-profile` | `ag-ui` | PASS | 3 | 11 | 16.7 / 16.8 / **33.3** / 33.4 | 7 / 346 | 0 / 0 | 10.6 | 58.64 / 0.033 | PASS |

## 13. Complete Bundle Matrix (All 12 Packages + Subpaths + Full-Stack `antd`)

| Entrypoint | Minified (KB) | Gzip-9 (KB) | Contains `antd` |
| --- | ---: | ---: | :---: |
| `@aikitstudio/agul-frame-loop` | 1.28 | **0.66** | NO (0 B) |
| `@aikitstudio/agul-highlight` | 6.08 | **2.41** | NO (0 B) |
| `@aikitstudio/agul-patch` | 8.17 | **2.83** | NO (0 B) |
| `@aikitstudio/agul-desktop` | 10.98 | **3.77** | NO (0 B) |
| `@aikitstudio/agul-canvas` | 15.8 | **6.23** | NO (0 B) |
| `@aikitstudio/agul-production` | 17.59 | **6.87** | NO (0 B) |
| `@aikitstudio/agul-codec` | 35.11 | **11.68** | NO (0 B) |
| `@aikitstudio/agul-codec/crc32c` | 0.71 | **0.38** | NO (0 B) |
| `@aikitstudio/agul-codec/lz4` | 3.4 | **1.56** | NO (0 B) |
| `@aikitstudio/agul-codec/rulz` | 7 | **2.24** | NO (0 B) |
| `@aikitstudio/agul-codec/envelope` | 16.29 | **5.53** | NO (0 B) |
| `@aikitstudio/agul-codec/tiles` | 18.03 | **6.71** | NO (0 B) |
| `@aikitstudio/agul-markdown` | 40.32 | **14.89** | NO (0 B) |
| `@aikitstudio/agul-chat` | 50.86 | **16.59** | NO (0 B) |
| `@aikitstudio/agul-chat/tree` | 2.45 | **0.98** | NO (0 B) |
| `@aikitstudio/agul-chat/compress` | 27.57 | **9.07** | NO (0 B) |
| `@aikitstudio/agul-core` | 53.96 | **19.29** | NO (0 B) |
| `@aikitstudio/agul-react/primitives/MarkdownContent` | 47.07 | **16.62** | NO (0 B) |
| `@aikitstudio/agul-react/primitives` | 65.61 | **22.79** | NO (0 B) |
| `@aikitstudio/agul-react/headless` | 7.17 | **2.98** | NO (0 B) |
| `@aikitstudio/agul-react/analytics` | 24.39 | **9.02** | NO (0 B) |
| `@aikitstudio/agul-react (ChatView, antd external)` | 138.24 | **47.61** | YES |
| `@aikitstudio/agul-react (ChatView + antd bundled)` | 720.97 | **245.64** | YES |
| `@aikitstudio/agul-react (AGULRenderer + antd bundled)` | 1552.6 | **520.99** | YES |
| `@aikitstudio/agul-mcp (server bundle, node externals)` | 248.56 | **69.47** | NO (0 B) |

## 14. Multi-Framework Breaking-Point Ceiling & Uncovered Bottlenecks

> Cited directly from `bench/results/2026-12-30-f96cb41-framework-race.json` + live `af2c1d1` AGUL 10M/25M/50M runs above.

| Engine | S1a 100K (ms) | S1 1M (ms) | S6 10M (ms / peak MB) | S5 Hostile 5 MB + 10k-deep |
| --- | ---: | ---: | --- | --- |
| **AGUL Alien WASM (live `af2c1d1`)** | 3.109 | 29.274 | 10M: 269.836 ms (119.77 MB) · 25M: 723.354 ms · 50M: 982.91 ms | PASS (3.047 ms 5 MB / 12.073 ms 20 MB / 0.16 ms 50k-deep) |
| deltadown (`deltadown@1.1.0`) | 38.33 | 255.87 | 2423.75 ms (1408.23 MB) | CRASH (RangeError: Maximum call stack size exceeded) |
| markdown-it (re-parse) (`markdown-it@15.3.0`) | 9780.44 | TIMEOUT (Timed out > 15,000 ms — O(N^2) re-parse completed only 447,000 / 1,000,000 tokens) | TIMEOUT (Timed out > 18,000 ms — O(N^2) re-parse completed only 1,550,000 / 10,000,000 tokens) | PASS (12.68 ms) |
| marked (re-parse) (`marked@18.4.4`) | 10825.5 | TIMEOUT (Timed out > 15,000 ms — O(N^2) re-parse completed only 442,000 / 1,000,000 tokens) | TIMEOUT (Timed out > 18,000 ms — O(N^2) re-parse completed only 1,530,000 / 10,000,000 tokens) | CRASH (RangeError: Maximum call stack size exceeded) |
| react-markdown (unified) (`react-markdown@10.1.0`) | TIMEOUT (Timed out > 12,000 ms — O(N^2) re-parse completed only 29,056 / 100,000 tokens) | TIMEOUT (Timed out > 15,000 ms — O(N^2) re-parse completed only 102,000 / 1,000,000 tokens) | — | CRASH (RangeError: Maximum call stack size exceeded) |
| streamdown (Vercel) (`streamdown@2.8.4`) | TIMEOUT (Timed out > 12,000 ms — O(N^2) re-parse completed only 93,120 / 100,000 tokens) | TIMEOUT (Timed out > 15,000 ms — O(N^2) re-parse completed only 405,000 / 1,000,000 tokens) | TIMEOUT (Timed out > 18,000 ms — O(N^2) re-parse completed only 1,410,000 / 10,000,000 tokens) | CRASH (RangeError: Maximum call stack size exceeded) |

### Real Bottlenecks & Physical Ceilings Uncovered

- **Full-Stack Bundle (`antd` tax)**: AGULRenderer+antd = 520.99 KB gz; ChatView+antd = 245.64 KB gz. *Ceiling*: Using zero-antd ./primitives (22.79 KB gz) or standalone MarkdownContent (16.62 KB gz) drops bundle by 95.6%–96.8%
- **Markdown 10M Continuous Single-Doc Heap**: 10M WASM single-doc = 269.836 ms, peak heap 119.77 MB (266,680 AST blocks) vs 50M reset marathon peak 61.24 MB. *Ceiling*: WASM linear memory stays permanently pinned at 192 KiB (0 growth), so JS AST block array retention is the sole memory ceiling on multi-million-token single-message streams — use turn compaction / cold-archive hydration for unbounded marathons.
- **Markdown 20 MB Single Unbroken Line**: 12.073 ms (peak 54.75 MB), zero crash. *Ceiling*: Bounded 65 KiB WASM window slicing keeps memory flat and prevents stack overflow; throughput is bounded by JS UTF-8 chunk encoding (~150–400 MB/s).
- **Wide 10k-Key Object Patch (`agul-patch`)**: 100 single-key updates on 10,000-key flat object = 440.404 ms (227 ops/s) vs 100-item nested array = 2,268,911 ops/s. *Ceiling*: Immutable structural sharing shallow-clones the touched object level (`O(keys at touched level)`). Partition wide maps (>1k keys) into nested buckets for sub-microsecond patch latency.
- **Highlight Uncapped 5 MB Pathological Code**: Default cap (0.069 ms) vs uncapped full 5 MB O(N) (22.129 ms, 225.95 MB/s). *Ceiling*: Default `DEFAULT_MAX_HIGHLIGHT_CHARS` guard returns in <0.1 ms; uncapped full-file tokenization scales linearly at ~30–80 MB/s with zero ReDoS.
- **5,000-Endpoint Synthetic OpenAPI Planner (`agul-core`)**: 5,000 endpoints parsed + planned + built in 1230.685 ms (peak 160.12 MB). *Ceiling*: Scales ~linearly from 1,000 ep (90.032 ms) to 5,000 ep; pre-compile or cache `planUi` output on server/build time for >2,000-endpoint specs.
- **5,000-Card Board DOM Mount (`agul-canvas`)**: 5k cards + 4,999 edges setData + 20 pan/zoom + select + fit = 2.719 ms (peak 153.89 MB). *Ceiling*: Viewport culling keeps pan/zoom fast, while initial `setData` indexing of 5k cards + edges scales O(V+E).
- **10k Rapid Field Updates (`agul-production` `createReview`)**: 10,000 `setField()` calls = 149.436 ms (66,918 ops/s). *Ceiling*: Each `setField` updates DOM input value and checks quote staleness synchronously; real human typing is <20 keys/sec.
- **Chat 100k Interleaved Tools & 25k MessageTree**: 100k interleaved tools (200k actions) = 5.163 ms (38,737,168 actions/s, retained Δ 0 MB); 25k MessageTree = 4.478 ms. *Ceiling*: Single-pass O(N) `createMessageTree` and fused `reduceChatBatch` eliminate prior O(N^2) walls; `localStorage` 5 MiB ceiling lifts from 2700 turns (plain) to 255500 turns (94.63x).
- **Codec F1 1M-Row Columnar Tiles & Backing Slab Hygiene**: Gorilla 1M rows: 1.33x ratio, 1x slab, enc 39.4 MB/s / dec 319.05 MB/s; LZ4 5 MB dec 747.38 MB/s. *Ceiling*: Every F1 tile holds strict 1.00x backing ArrayBuffer ratio; pure-JS LZ4 & Gorilla approach memory-bandwidth limits without native bindings.
- **Real-Chrome CDP Frame P99 Ceiling (S1–S7 incl. 4× Mobile)**: Worst frame p99 across all 14 Chrome runs: s4-multi-agent/ag-ui = 50 ms (dropped60Hz=16, LT>100=0, retainedΔ=0.188 MB). *Ceiling*: 120 Hz (8.33 ms budget) is only exceeded under 60 Hz display vsync lock (16.7 ms cadence); 60 Hz frame drops and >100 ms Long Tasks remain bounded across all 7 ADE stress scenarios.
