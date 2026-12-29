# AGUL ADE Stress Benchmark (`bench/ade-stress`)

Deterministic, seeded synthetic stream benchmark ($0 cost, zero LLM calls) reproducing heavy ADE (Agent Development Environment) workloads across both **AI SDK UI message stream** and **AG-UI** protocols.

## Scenarios

1. **s1-long-reply**: One assistant reply of 1,000,000 tokens with mixed markdown (headings, nested lists, 100-row tables, 50 code fences across 10 languages, links, inline code).
2. **s2-multi-file-edit**: 500 files edited in one turn (`read_file`, `apply_patch`, `run_tests` = 1,500 tool calls) with streamed JSON args and 50–2,000 line unified diffs.
3. **s3-tool-storm**: 10,000 tool calls in one session, 200 concurrent, interleaved approvals (`approve`, `deny`, `edit`) and out-of-order results.
4. **s4-multi-agent**: 20 concurrent chats streaming simultaneously into 20 `ChatView` instances.
5. **s5-hostile-input**: Unclosed fences, 10,000-deep nesting, 5 MB single line, invalid/split UTF-8 chunks, HTML/script injection, and model custom tags.
6. **s6-marathon**: 10,000,000 total tokens across one multi-turn session with history virtualization enabled.
7. **s7-mobile-profile**: 4x CPU throttle in Chrome via CDP + JS-only (no-WASM / Hermes-compatible) path.

## Running

```bash
npm run build
node bench/ade-stress/run.mjs --seed 1337 --mode all --tag baseline
```

Options:
- `--seed <int>`: PRNG seed (default `1337`)
- `--rate <tok/s>`: Target token rate for browser playback (`0` = max speed)
- `--mode all|node|browser`: Run Node core path, real Chrome browser path, or both
- `--scenarios all|s1-long-reply,...`: Subset of scenarios
- `--protocols ai-sdk,ag-ui`: Subset of protocol variants
- `--scale <float>`: Scale factor (`1` = full 1M / 10M token counts)
- `--tag <label>`: Label recorded in the output report (`bench/results/<date>-<sha>.{json,md}`)
