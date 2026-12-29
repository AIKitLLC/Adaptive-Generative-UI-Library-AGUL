# AGUL × `rul-sqlite` Compression A/B Smart Balance Vitals Report

- **Date**: 2026-12-29T17:48:21.040Z
- **Commit**: `8fc5d6c` (branch `feat/rul-sqlite-compression`)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64) | Node v26.15.1
- **Security & Guardrails**: **6/6 PASS** (CRC32C tamper, AGUC/RULZ/RULB1 zip-bomb caps, incompressible non-expansion bailout, legacy raw JSON compat=true)

## 1. Bundle Size Isolation (Opt-in Subpaths, 0 Runtime Deps)

| Entrypoint | Minified (KB) | Gzip (KB) |
| --- | ---: | ---: |
| @aikitstudio/agul-chat (root — untouched) | 33.53 | **11.13** |
| @aikitstudio/agul-chat/compress (opt-in subpath) | 27.61 | **9.08** |
| @aikitstudio/agul-react (ChatView — untouched) | 98.87 | **35.5** |
| @aikitstudio/agul-react/analytics (opt-in subpath) | 17.25 | **6.62** |

## 2. Profile A/B Matrix (`off` / `none` / `fast` / `balanced` / `max-transfer` / `ultra`)

### S1 Long Reply (512 KB Markdown) (512.0 KB raw)

| Profile / Mode | Codec | Compressed (KB) | Ratio | Savings | Encode p50 / p99 (ms) | Encode MB/s | Decode p50 / p99 (ms) | Decode MB/s |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: |
| mode: off (baseline) | `raw` | 512.1 | **1×** | 0% | 0.845 / 1.528 | 591.77 | 0.917 / 1.406 | 545.31 |
| profile: none | `raw` | 512.1 | **1×** | 0% | 0.859 / 1.002 | 582.13 | 0.849 / 0.918 | 588.98 |
| profile: fast (LZ4 browser/sync) | `lz4` | 21.8 | **23.48×** | 95.74% | 1.143 / 1.269 | 437.49 | 0.913 / 0.951 | 547.7 |
| profile: fast (Zstd L1) | `zstd` | 5.5 | **93.72×** | 98.93% | 0.563 / 0.998 | 888.18 | 0.482 / 0.997 | 1037.44 |
| profile: balanced (LZ4 browser/sync) | `lz4` | 21.8 | **23.48×** | 95.74% | 0.639 / 0.759 | 782.54 | 0.441 / 0.499 | 1133.89 |
| profile: balanced (Zstd L3) | `zstd` | 6.6 | **77.66×** | 98.71% | 0.534 / 0.643 | 936.42 | 0.443 / 0.462 | 1128.77 |
| profile: balanced (RULZ chunked Zstd L3) | `rulz` | 10.8 | **47.61×** | 97.9% | 0.581 / 1.069 | 860.66 | 0.546 / 0.7 | 915.83 |
| profile: max-transfer (RULZ Zstd L19) | `rulz` | 6.3 | **81.8×** | 98.78% | 199.949 / 214.619 | 2.5 | 0.527 / 0.635 | 948.85 |
| profile: ultra (RULZ Zstd L22) | `rulz` | 6.3 | **81.8×** | 98.78% | 249.23 / 254.055 | 2.01 | 0.55 / 0.585 | 909.17 |

### S2 Multi-File Edit (500 Diffs) (1065.6 KB raw)

| Profile / Mode | Codec | Compressed (KB) | Ratio | Savings | Encode p50 / p99 (ms) | Encode MB/s | Decode p50 / p99 (ms) | Decode MB/s |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: |
| mode: off (baseline) | `raw` | 1065.6 | **1×** | 0% | 0.74 / 2.149 | 1406.25 | 0.751 / 1.775 | 1385.65 |
| profile: none | `raw` | 1065.6 | **1×** | 0% | 0.783 / 0.835 | 1329.02 | 0.754 / 0.86 | 1380.13 |
| profile: fast (LZ4 browser/sync) | `lz4` | 107.2 | **9.94×** | 89.94% | 1.529 / 2.237 | 680.59 | 1.172 / 1.658 | 887.9 |
| profile: fast (Zstd L1) | `zstd` | 26.8 | **39.76×** | 97.48% | 1.051 / 1.201 | 990.13 | 1.024 / 1.455 | 1016.23 |
| profile: balanced (LZ4 browser/sync) | `lz4` | 107.2 | **9.94×** | 89.94% | 1.411 / 1.552 | 737.51 | 1.11 / 1.219 | 937.5 |
| profile: balanced (Zstd L3) | `zstd` | 26.4 | **40.3×** | 97.52% | 1.095 / 1.193 | 950.34 | 0.949 / 1.44 | 1096.55 |
| profile: balanced (RULZ chunked Zstd L3) | `rulz` | 35.2 | **30.28×** | 96.7% | 1.217 / 1.744 | 855.07 | 1.056 / 1.246 | 985.44 |
| profile: max-transfer (RULZ Zstd L19) | `rulz` | 21.1 | **50.55×** | 98.02% | 385.328 / 398.648 | 2.7 | 1.093 / 1.442 | 952.08 |
| profile: ultra (RULZ Zstd L22) | `rulz` | 21.1 | **50.55×** | 98.02% | 903.854 / 923.282 | 1.15 | 1.051 / 1.195 | 990.13 |

### S3 Tool Storm (10k Tools JSON) (2037.3 KB raw)

| Profile / Mode | Codec | Compressed (KB) | Ratio | Savings | Encode p50 / p99 (ms) | Encode MB/s | Decode p50 / p99 (ms) | Decode MB/s |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: |
| mode: off (baseline) | `raw` | 2037.3 | **1×** | 0% | 1.411 / 1.43 | 1410.03 | 1.39 / 1.393 | 1431.33 |
| profile: none | `raw` | 2037.3 | **1×** | 0% | 1.404 / 1.761 | 1417.06 | 1.362 / 1.44 | 1460.76 |
| profile: fast (LZ4 browser/sync) | `lz4` | 189.4 | **10.76×** | 90.7% | 2.721 / 3.001 | 731.18 | 2.125 / 2.249 | 936.26 |
| profile: fast (Zstd L1) | `zstd` | 85.1 | **23.93×** | 95.82% | 2.268 / 2.454 | 877.23 | 2.012 / 2.616 | 988.84 |
| profile: balanced (LZ4 browser/sync) | `lz4` | 189.4 | **10.76×** | 90.7% | 2.782 / 2.865 | 715.15 | 2.081 / 2.144 | 956.06 |
| profile: balanced (Zstd L3) | `zstd` | 92.5 | **22.03×** | 95.46% | 2.216 / 2.354 | 897.81 | 1.91 / 2.097 | 1041.65 |
| profile: balanced (RULZ chunked Zstd L3) | `rulz` | 106.8 | **19.08×** | 94.76% | 2.575 / 2.832 | 772.64 | 2.086 / 2.209 | 953.76 |
| profile: max-transfer (RULZ Zstd L19) | `rulz` | 49.9 | **40.86×** | 97.55% | 641.014 / 652.189 | 3.1 | 1.89 / 1.932 | 1052.67 |
| profile: ultra (RULZ Zstd L22) | `rulz` | 49.9 | **40.86×** | 97.55% | 1011.386 / 1043.936 | 1.97 | 1.907 / 2.009 | 1043.29 |

### S4 Multi-Agent (20 Agent Histories) (233.6 KB raw)

| Profile / Mode | Codec | Compressed (KB) | Ratio | Savings | Encode p50 / p99 (ms) | Encode MB/s | Decode p50 / p99 (ms) | Decode MB/s |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: |
| mode: off (baseline) | `raw` | 233.6 | **1×** | -0.01% | 0.152 / 0.17 | 1501.04 | 0.153 / 0.157 | 1491.23 |
| profile: none | `raw` | 233.6 | **1×** | -0.01% | 0.158 / 0.19 | 1444.04 | 0.156 / 0.164 | 1462.55 |
| profile: fast (LZ4 browser/sync) | `lz4` | 15.2 | **15.36×** | 93.49% | 0.533 / 3.689 | 428.06 | 0.226 / 0.257 | 1009.55 |
| profile: fast (Zstd L1) | `zstd` | 3.4 | **69.59×** | 98.56% | 0.217 / 0.246 | 1051.42 | 0.194 / 0.201 | 1176.07 |
| profile: balanced (LZ4 browser/sync) | `lz4` | 15.2 | **15.36×** | 93.49% | 0.418 / 0.427 | 545.83 | 0.218 / 0.228 | 1046.6 |
| profile: balanced (Zstd L3) | `zstd` | 3.4 | **69.01×** | 98.55% | 0.252 / 0.337 | 905.39 | 0.221 / 0.234 | 1032.39 |
| profile: balanced (RULZ chunked Zstd L3) | `rulz` | 5.7 | **40.65×** | 97.54% | 0.251 / 0.268 | 909 | 0.218 / 0.242 | 1046.6 |
| profile: max-transfer (RULZ Zstd L19) | `rulz` | 3.1 | **75.61×** | 98.68% | 36.974 / 37.231 | 6.17 | 0.26 / 0.396 | 877.53 |
| profile: ultra (RULZ Zstd L22) | `rulz` | 2.8 | **84×** | 98.81% | 73.571 / 74.134 | 3.1 | 0.273 / 0.292 | 835.74 |

> **S2 Per-Tool `compressToolPayload` (500 diffs, LZ4)**: `1065.1 KB` -> `325.2 KB` (**3.28×**), encode p50/p99 = `0.009 / 0.045 ms`, decode p50/p99 = `0.005 / 0.019 ms`.

## 3. `AdaptiveTransferPolicy` Link-Speed Smart Balance (512 KB Markdown)

| Link Speed | Selected Profile | Zstd Level | Codec | Ratio | Raw Wire (ms) | Enc + Wire + Dec (ms) | Net Transfer Speedup |
| ---: | --- | ---: | --- | ---: | ---: | ---: | ---: |
| 5 Mbps | `max-transfer` | 19 | `zstd` | 82.11× | 838.94 | **215.22** | **3.9×** |
| 50 Mbps | `balanced` | 6 | `zstd` | 80.01× | 83.89 | **2.86** | **29.33×** |
| 250 Mbps | `fast` | 1 | `lz4` | 23.48× | 16.78 | **1.76** | **9.53×** |
| 1000 Mbps | `fast` | 1 | `lz4` | 23.48× | 4.19 | **1.21** | **3.46×** |

## 4. S6 Marathon Cold Turn Archive (120 Multi-Turn Exchanges, `pageSize=8`)

| Mode | Archived Msgs | Raw (KB) | Stored (KB) | Ratio | Total Encode (ms) | Hydrate Page p50 / p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| off (uncompressed archive) | 224 | 297.7 | **299.5** | **0.99×** | 0.65 | 0.008 / 0.076 |
| fast (LZ4 browser-safe) | 224 | 297.7 | **36.6** | **8.14×** | 0.74 | 0.007 / 0.033 |
| balanced (Zstd L3) | 224 | 297.7 | **29.3** | **10.17×** | 1.6 | 0.01 / 0.061 |
| balanced (RULZ chunked Zstd L3) | 224 | 297.7 | **31.9** | **9.33×** | 1.46 | 0.012 / 0.068 |

## 5. `localStorage` 5 MB Quota Capacity (Raw JSON vs LZ4 `AGUC1`)

| Mode | Turns Fitted (5 MiB quota) | Stored Chars | Raw Payload (MB) | Ratio | Save @ Cap (ms) | Load @ Cap (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| off (raw JSON localStorage) | **2,450** | 5,198,481 | 4.96 | **1×** | 2.65 | 4.98 |
| fast (LZ4 AGUC1 localStorage) | **75,250** | 5,242,822 | 152.93 | **30.59×** | 370.57 | 302.77 |

> **Capacity Multiplier**: **30.71× more ADE turns** fit in a 5 MiB browser `localStorage` quota with LZ4 `AGUC1` (legacy raw JSON backward compatibility verified: `true`).

## 6. Columnar Analytics F1 Tile Compression (`TILE = 1024`, 100,000 Rows/Col) & `RULB1` Snapshot

| Column Distribution | Raw (KB) | Compressed (KB) | Ratio | Selected Codecs | Encode (ms / MB/s) | Decode (ms / MB/s) | Streaming Agg (ms) |
| --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| timestamps (monotonic +jitter) | 781.3 | **99.7** | **7.84×** | `{"delta":98}` | 61.273 / 12.45 | 3.741 / 203.94 | 2.387 |
| counters (stepped ints) | 781.3 | **29.9** | **26.16×** | `{"gorilla":98}` | 11.262 / 67.74 | 3.067 / 248.76 | 2.044 |
| telemetry (smooth f64) | 781.3 | **266.9** | **2.93×** | `{"lz4":98}` | 67.605 / 11.29 | 2.599 / 293.55 | 1.212 |
| sparse (mostly zeros) | 781.3 | **6.3** | **123.49×** | `{"lz4":98}` | 8.297 / 91.95 | 0.838 / 910.43 | 1.046 |
| random (incompressible f64) | 781.3 | **708.8** | **1.1×** | `{"gorilla":98}` | 125.642 / 6.07 | 56.118 / 13.6 | 54.953 |

> **`RULB1` Verified Snapshot (4 columns × 100k rows = 3.05 MB raw)**: packed to **403.9 KB** (**7.74×**), pack `134.127 ms` (22.75 MB/s), unpack `5.287 ms` (577.22 MB/s), streaming filtered agg matches = `59,992`.
