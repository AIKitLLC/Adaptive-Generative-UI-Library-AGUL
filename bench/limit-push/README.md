# AGUL Limit-Push Full-Stack Benchmark Suite (`bench/limit-push/`)

Reproducible, zero-new-dependency limit-push performance suite measuring throughput, `p50/p95/p99/max` latency, peak heap, post-GC retained memory, hostile DoS ceilings, SSR latency, Real-Chrome CDP 7-scenario stress (`S1`–`S7`), and full bundle footprints across all **12 publishable packages** in the AGUL monorepo.

## Coverage (14 Suites)

1. `@aikitstudio/agul-frame-loop` — 100k & 1M task queue/dequeue/re-entrant throughput + 1,000 concurrent streams single-tick latency.
2. `@aikitstudio/agul-markdown` — WASM vs Hermes JS cold-start, `192 KiB` linear memory cap, `100K` / `1M` / `10M` / `25M` / `50M` token streaming (`O(delta)`), hostile `10k`/`50k` deep nesting, `5 MB`/`20 MB` unbroken lines, `8 KB`/`64 KB` autolink DoS, `10k` footnotes cap, and all RT-2 helpers (`update`, `remend`, `mask`, `detectTextDirection`, `tableToCSV/TSV/Markdown`, `parseInline`, `sanitizeUrl`).
3. `@aikitstudio/agul-codec` — `CRC32C` (1 MB/10 MB), `LZ4` & `RULZ` chunked Zstd (512 KB/5 MB), `Base64`, F1 columnar tiles (`Raw`/`Delta`/`DoubleDelta`/`Gorilla`/`Lz4` on 100k & 1M rows, `1.00×` backing slab check), `RULB1` snapshot pack/unpack, and tamper/zip-bomb rejection.
4. `@aikitstudio/agul-patch` — RFC 6902/6901 `applyJsonPatch` & pointer lookups on 10k & 100k ops, 32-level nesting, 10k-key structural sharing, atomic rollback, proto-key & `maxOps(1024)` rejection.
5. `@aikitstudio/agul-highlight` — All 10 languages (`ts/js`, `py`, `rs`, `go`, `aln`, `json`, `yaml`, `bash`, `sql`, `diff`) on 100 KB, 1 MB, and 5 MB hostile single-line (capped & uncapped O(N)).
6. `@aikitstudio/agul-chat` — `reduceChatBatch` 10k/50k/100k interleaved tools, `readStream` 20k/100k SSE & NDJSON frames + DoS caps, AG-UI `STATE_SNAPSHOT` + 20k/50k `STATE_DELTA` + `ACTIVITY_DELTA`, `parsePartialJson` (50k), `ChatMiddleware` (100k events, `4,096` FIFO cap), `compactEvents`, `createMessageTree` (2k/10k/25k), `createColdTurnArchive` (500 turns), `5 MiB` `localStorage` max turns, and 100 concurrent `createChatClient` leak check.
7. `@aikitstudio/agul-core` — `parseOpenAPISync` + `planUi` + `buildResources` on 1,000-ep & 5,000-ep specs, 4-hop `$ref` envelopes, cyclic & proto-key `$ref` rejection, and 1M calls each to `readInfoCard`/`readChoices`/`readScore`.
8. `@aikitstudio/agul-desktop` — IR plan/validate, chord normalization, split-pane layout solver, and JSONL RPC router (10k & 100k ops).
9. `@aikitstudio/agul-canvas` — `createBoard` (1k & 5k cards/edges: `setData`, pan/zoom, O(1) `select`, `startConnect`, `fit`).
10. `@aikitstudio/agul-production` — `createTaskList` (1k tasks), `createReview` (10k updates), `createForm`, and `createCast`.
11. `@aikitstudio/agul-mcp` — `generateUIFromOpenAPI`, `generateUIFromJsonSchema`, live loopback HTTP server JSON-RPC tools (`agul_get_started`, `agul_list_packages`, `agul_validate_spec`, `agul_plan_info_card`), and `400`/`403`/`413` security rejection throughput.
12. `@aikitstudio/agul-react` — SSR `renderToString` (1k renders × 9 zero-`antd` components including `MarkdownContent`) + Fresh Real-Chrome CDP 7-Scenario ADE Stress (`S1`–`S7`).
13. Complete Bundle Matrix (`esbuild` min + gzip-9) across all 12 packages, subpaths, and full-stack WITH `antd`.
14. Multi-Framework Breaking-Point Ceiling & Uncovered Bottlenecks.

## Reproduce

```bash
npm run build
node bench/ade-stress/run.mjs --mode browser --tag limit-push --suffix cdp-tmp
node --expose-gc --max-old-space-size=8192 bench/limit-push/run-all-cases.mjs --cdp-json bench/results/<date>-<sha>-cdp-tmp.json
```
