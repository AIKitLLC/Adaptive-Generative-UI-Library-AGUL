# AGUL ADE Stress Benchmark Report (after-rul-sqlite-compression)

## Environment

- **Date**: 2026-12-29T17:44:22.596Z
- **Commit**: `8fc5d6c` (branch `feat/rul-sqlite-compression`)
- **Machine**: Apple M5 Pro (18 cores, 48 GB RAM, darwin 27.3.0 arm64)
- **Node**: v26.15.1
- **Browser**: chromium-159.0.8154.113
- **Hermes / RN JS path**: hermes binary not installed on host; Scenario 7 runs JS-only no-WASM path in Node + 4x CPU throttle in Chrome
- **Seed**: `1337` | **Rate**: `max` | **Scale**: `1`

## Bundle Sizes (min + gzip, host externals excluded)

| Package | Entry | Minified (KB) | Gzip (KB) |
| --- | --- | ---: | ---: |
| @aikitstudio/agul-chat | `.` | 33.53 | 11.13 |
| @aikitstudio/agul-chat/react | `./react` | 33.96 | 11.26 |
| @aikitstudio/agul-react (ChatView, antd external) | `ChatView` | 98.86 | 35.50 |
| @aikitstudio/agul-markdown | `.` | 28.06 | 11.11 |

## Node / JS Core Path (Protocol Decode + Parse + Reducer + Heap)

| Scenario | Protocol | Tokens | Wall (ms) | Parse µs/tok (p50/p95/p99/max) | Total Parse (ms) | O(delta) late/early | Reducer µs/ev (p50/p95/p99/max) | Heap Peak (MB) | Retained Δ (MB) | Alloc KB/1k tok | Status |
| --- | --- | ---: | ---: | --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| s1-long-reply | ai-sdk | 1,000,000 | 525.4 | 0.125/0.125/1.375/4782.792 | 64.2 | 0.603x (O(delta)) | 0.125/0.125/0.125/5503.583 | 132.6 | 0.26 | 1197.6 | OK |
| s1-long-reply | ag-ui | 1,000,000 | 512.9 | 0.125/0.125/1.375/3684.834 | 61.1 | 1.339x (O(delta)) | 0.125/0.125/0.125/3975.167 | 125.1 | 0.06 | 1203.3 | OK |
| s2-multi-file-edit | ai-sdk | 1,032,084 | 27.9 | 0.125/0.125/0.125/0.456 | 0.8 | 0.02x (O(delta)) | 0.125/0.625/1.125/93.625 | 68.4 | 0.12 | 71.8 | OK |
| s2-multi-file-edit | ag-ui | 1,032,084 | 28.6 | 0.125/0.125/0.125/10.577 | 1.3 | 0.02x (O(delta)) | 0.375/1.125/6.125/490 | 57.2 | 0.08 | 80.7 | OK |
| s3-tool-storm | ai-sdk | 180,016 | 45.5 | 0.125/0.125/0.125/0.521 | 0.8 | 0.08x (O(delta)) | 0.375/0.625/0.875/2062.875 | 60.5 | 0.73 | 734.7 | OK |
| s3-tool-storm | ag-ui | 180,016 | 43.2 | 0.125/0.125/0.125/4.472 | 1.0 | 0.1x (O(delta)) | 0.375/0.875/1.125/978.333 | 61.6 | 0.00 | 969.4 | OK |
| s4-multi-agent | ai-sdk | 200,000 | 74.7 | 0.125/0.125/1.625/641.98 | 12.7 | 0.432x (O(delta)) | 0.125/0.375/0.625/2178.125 | 63.9 | 0.10 | 420.2 | OK |
| s4-multi-agent | ag-ui | 200,000 | 63.7 | 0.125/0.125/1.375/21.396 | 10.4 | 1.323x (O(delta)) | 0.125/0.375/0.375/1608.833 | 61.1 | 0.11 | 357.3 | OK |
| s5-hostile-input | ai-sdk | 1,330,871 | 9.3 | 0.125/0.125/0.125/0.987 | 5.9 | 1.2x (O(delta)) | 0.375/0.375/0.875/679.792 | 45.2 | 0.12 | 8.2 | OK |
| s5-hostile-input | ag-ui | 1,330,871 | 7.4 | 0.125/0.125/0.125/0.779 | 5.8 | 0.48x (O(delta)) | 0.375/0.375/2.125/212.833 | 45.0 | 0.01 | 8.1 | OK |
| s6-marathon | ai-sdk | 10,000,000 | 759.0 | 0.125/0.125/0.375/630.75 | 221.4 | 0.5x (O(delta)) | 0.125/0.125/0.375/5910.708 | 265.1 | 0.06 | 141.4 | OK |
| s6-marathon | ag-ui | 10,000,000 | 777.1 | 0.125/0.125/0.375/557.554 | 229.0 | 0.38x (O(delta)) | 0.125/0.125/0.375/6131.666 | 275.2 | 0.00 | 144.4 | OK |
| s7-mobile-profile | ai-sdk | 200,000 | 57.4 | 0.125/0.125/1.625/18.833 | 9.2 | 0.75x (O(delta)) | 0.125/0.375/0.375/735.167 | 59.1 | 0.05 | 570.3 | OK |
| s7-mobile-profile | ag-ui | 200,000 | 62.0 | 0.125/0.125/1.375/742.594 | 13.9 | 0.574x (O(delta)) | 0.125/0.125/0.375/2824.292 | 60.2 | 0.03 | 602.1 | OK |

## Browser / React ChatView Path (Real Chrome + CDP)

| Scenario | Protocol | CPU | Tokens | Wall (ms) | TTFR (ms) | Final Render (ms) | Frame ms (p50/p95/p99/max) | Dropped 60Hz / 120Hz | LT >50 / >100 (max ms) | Input Lat ms (p50/p95/p99/max) | Commits/s | Commits/tok | Heap Peak / RetΔ (MB) | XSS | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| s1-long-reply | ai-sdk | 1x | 1,000,000 | 4341.9 | 0.5 | 2.1 | 16.7/16.7/16.8/16.8 | 0 / 259 | 0 / 0 (0) | 12.7/14.7/15.3/15.3 | 121.8 | 0.0010 | 90.6 / 0.76 | SAFE | FAIL |
| s1-long-reply | ag-ui | 1x | 1,000,000 | 4341.3 | 0.7 | 2.0 | 16.7/16.7/16.8/16.8 | 0 / 259 | 0 / 0 (0) | 13.1/14.5/15.2/15.2 | 121.9 | 0.0010 | 75.3 / 0.14 | SAFE | FAIL |
| s2-multi-file-edit | ai-sdk | 1x | 1,075,199 | 1325.0 | 0.5 | 6.2 | 16.7/16.7/16.8/16.8 | 0 / 78 | 0 / 0 (0) | 11.1/16.5/16.5/16.5 | 185.7 | 0.0000 | 41.4 / 0.43 | SAFE | FAIL |
| s2-multi-file-edit | ag-ui | 1x | 1,075,199 | 1310.7 | 0.4 | 5.4 | 16.7/16.8/16.8/16.8 | 0 / 77 | 0 / 0 (0) | 10.8/15.9/15.9/15.9 | 185.4 | 0.0000 | 46.5 / 0.04 | SAFE | FAIL |
| s3-tool-storm | ai-sdk | 1x | 180,016 | 5175.7 | 0.4 | 5.2 | 16.7/16.8/16.8/16.8 | 0 / 309 | 0 / 0 (0) | 13.3/15.5/16/16 | 505.1 | 0.0150 | 42.4 / 0.18 | SAFE | FAIL |
| s3-tool-storm | ag-ui | 1x | 180,016 | 4978.0 | 0.1 | 0.0 | 16.7/16.7/16.8/16.8 | 0 / 297 | 0 / 0 (0) | 13.2/16.4/17.3/17.3 | 2.4 | 0.0000 | 22.2 / 0.00 | SAFE | FAIL |
| s4-multi-agent | ai-sdk | 1x | 200,000 | 321.0 | 4.6 | 5.2 | 16.7/16.7/16.7/16.7 | 0 / 18 | 0 / 0 (0) | 1.9/11.6/11.6/11.6 | 1109.0 | 0.0020 | 39.7 / 0.37 | SAFE | FAIL |
| s4-multi-agent | ag-ui | 1x | 200,000 | 321.7 | 3.6 | 3.3 | 16.7/16.8/16.8/16.8 | 0 / 18 | 0 / 0 (0) | 2.6/3.1/3.1/3.1 | 1097.3 | 0.0020 | 41.7 / 0.21 | SAFE | FAIL |
| s5-hostile-input | ai-sdk | 1x | 1,330,871 | 136.3 | 0.2 | 6.6 | 16.7/16.8/16.8/16.8 | 0 / 7 | 0 / 0 (0) | 8.3/8.3/8.3/8.3 | 212.8 | 0.0000 | 36.8 / 0.00 | SAFE | FAIL |
| s5-hostile-input | ag-ui | 1x | 1,330,871 | 123.3 | 0.3 | 6.3 | 16.7/16.7/16.7/16.7 | 0 / 6 | 0 / 0 (0) | 9.2/9.2/9.2/9.2 | 227.1 | 0.0000 | 22.4 / 0.03 | SAFE | FAIL |
| s6-marathon | ai-sdk | 1x | 10,000,000 | 11938.7 | 0.4 | 28.8 | 16.7/16.7/16.8/16.8 | 0 / 715 | 0 / 0 (0) | 10.7/15.2/15.5/17.2 | 201.1 | 0.0000 | 49.8 / 0.12 | SAFE | FAIL |
| s6-marathon | ag-ui | 1x | 10,000,000 | 11990.2 | 0.5 | 27.2 | 16.7/16.7/16.8/16.8 | 0 / 718 | 0 / 0 (0) | 10.9/14.9/16.9/17.2 | 200.0 | 0.0000 | 47.4 / 0.07 | SAFE | FAIL |
| s7-mobile-profile | ai-sdk | 4x | 200,000 | 2693.6 | 1.1 | 5.9 | 16.7/16.7/16.8/16.8 | 0 / 160 | 0 / 0 (0) | 1.1/7.2/13.6/13.6 | 122.9 | 0.0020 | 57.9 / 0.04 | SAFE | PASS |
| s7-mobile-profile | ag-ui | 4x | 200,000 | 2726.8 | 1.0 | 11.7 | 16.7/16.7/16.8/16.8 | 0 / 162 | 0 / 0 (0) | 3.1/12.9/13.9/13.9 | 122.9 | 0.0020 | 53.0 / 0.01 | SAFE | PASS |

