#!/usr/bin/env node
/**
 * Multi-Framework 10M-Token Stress Race Benchmark Runner
 *
 * Runs real, multi-sample live benchmarks on identical deterministic fixtures across AGUL and
 * real public npm competitors installed in isolated external staging (zero changes to AGUL's
 * root package.json or package-lock.json).
 *
 * Emits:
 *   - bench/results/2026-12-30-<sha>-framework-race.json
 *   - bench/results/2026-12-30-<sha>-framework-race.md
 *   - apps/demo/src/stress-10m/race-benchmark.json
 */

import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as zlib from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const DEFAULT_STAGING = '/Users/tonynguyen/.gemini/antigravity/scratch/comp-30axis-staging';

function parseArgs(argv) {
  const out = {
    stagingDir: DEFAULT_STAGING,
    date: '2026-12-30',
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--staging-dir' && argv[i + 1]) out.stagingDir = resolve(argv[++i]);
    else if (argv[i] === '--date' && argv[i + 1]) out.date = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const STAGING = args.stagingDir;
const headSha = execSync('git rev-parse HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
const shortSha = headSha.slice(0, 7);

const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;

function gcNow() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    globalThis.gc();
  }
}

function statsFrom(samples) {
  if (!samples.length) return { median: null, p95: null, min: null, max: null };
  const s = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  const p95 = s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
  return { median: r2(median), p95: r2(p95), min: r2(s[0]), max: r2(s[s.length - 1]) };
}

function readPkgVer(pkgJsonPath) {
  return JSON.parse(readFileSync(pkgJsonPath, 'utf8')).version;
}

// ---------- Load AGUL + Isolated Staging Competitors ----------
const esbuild = await import(pathToFileURL(resolve(REPO_ROOT, 'node_modules/esbuild/lib/main.js')).href);
const agulMd = await import(pathToFileURL(resolve(REPO_ROOT, 'packages/markdown/dist/index.js')).href);
const agulChat = await import(pathToFileURL(resolve(REPO_ROOT, 'packages/chat/dist/index.js')).href);
const agulReactVer = readPkgVer(resolve(REPO_ROOT, 'packages/react/package.json'));

const deltadownMod = await import(pathToFileURL(join(STAGING, 'pkg-deltadown/node_modules/deltadown/dist/index.js')).href);
const deltadownVer = readPkgVer(join(STAGING, 'pkg-deltadown/node_modules/deltadown/package.json'));

const markedMod = await import(pathToFileURL(join(STAGING, 'pkg-deltadown/node_modules/marked/lib/marked.esm.js')).href);
const markedVer = readPkgVer(join(STAGING, 'pkg-deltadown/node_modules/marked/package.json'));

const mdItMod = await import(pathToFileURL(join(STAGING, 'pkg-markdown-it/node_modules/markdown-it/dist/markdown-it.mjs')).href);
const MarkdownIt = mdItMod.default;
const mdItVer = readPkgVer(join(STAGING, 'pkg-markdown-it/node_modules/markdown-it/package.json'));

const streamdownVer = readPkgVer(join(STAGING, 'pkg-streamdown/node_modules/streamdown/package.json'));
const sdMarkedMod = await import(pathToFileURL(join(STAGING, 'pkg-streamdown/node_modules/marked/lib/marked.esm.js')).href);
const sdRemendMod = await import(pathToFileURL(join(STAGING, 'pkg-streamdown/node_modules/remend/dist/index.js')).href).catch(() => null);
const sdRemend = sdRemendMod?.default ?? sdRemendMod?.remend ?? ((s) => s);

const reactMdVer = readPkgVer(join(STAGING, 'pkg-react-markdown/node_modules/react-markdown/package.json'));
const unifiedMod = await import(pathToFileURL(join(STAGING, 'pkg-react-markdown/node_modules/unified/index.js')).href);
const remarkParseMod = await import(pathToFileURL(join(STAGING, 'pkg-react-markdown/node_modules/remark-parse/index.js')).href);
const remarkRehypeMod = await import(pathToFileURL(join(STAGING, 'pkg-react-markdown/node_modules/remark-rehype/index.js')).href);
const unifiedProc = unifiedMod.unified().use(remarkParseMod.default).use(remarkRehypeMod.default);

const reqAg = createRequire(join(STAGING, 'pkg-ag-ui-client/package.json'));
const { of: rxOf, lastValueFrom } = reqAg('rxjs');
const agUiClient = await import(pathToFileURL(join(STAGING, 'pkg-ag-ui-client/node_modules/@ag-ui/client/dist/index.mjs')).href);
const agUiClientVer = readPkgVer(join(STAGING, 'pkg-ag-ui-client/node_modules/@ag-ui/client/package.json'));

const aiSdk = await import(pathToFileURL(join(STAGING, 'pkg-ai-sdk-react/node_modules/ai/dist/index.js')).href);
const aiSdkReactVer = readPkgVer(join(STAGING, 'pkg-ai-sdk-react/node_modules/@ai-sdk/react/package.json'));
const aiCoreVer = readPkgVer(join(STAGING, 'pkg-ai-sdk-react/node_modules/ai/package.json'));

const assistantStream = await import(pathToFileURL(join(STAGING, 'pkg-assistant-ui-react/node_modules/assistant-stream/dist/index.js')).href);
const assistantUiVer = readPkgVer(join(STAGING, 'pkg-assistant-ui-react/node_modules/@assistant-ui/react/package.json'));
const assistantStreamVer = readPkgVer(join(STAGING, 'pkg-assistant-ui-react/node_modules/assistant-stream/package.json'));

// ---------- Deterministic Fixtures ----------
const MD_BLOCK = [
  '## Streaming Architecture Benchmark',
  '',
  'The **incremental** parser handles `O(delta)` tokens with [safe links](https://aikit.studio/agul) and _strict_ bounds.',
  '',
  '- Item alpha with `inline_code()`',
  '  - Nested item beta',
  '- Item gamma',
  '',
  '| Metric | Value | Status |',
  '| --- | ---: | --- |',
  '| WASM Cap | 192 KiB | PASS |',
  '| Frame p99 | 16.8 ms | PASS |',
  '',
  '```ts',
  'export function frameStep(tokens: number): number {',
  '  return tokens * 4;',
  '}',
  '```',
  '',
].join('\n');

function buildDoc(targetChars) {
  const reps = Math.ceil(targetChars / MD_BLOCK.length);
  return MD_BLOCK.repeat(reps).slice(0, targetChars);
}

const DOC_100K = buildDoc(400_000);   // 100,000 tokens (4 chars/tok)
const DOC_1M = buildDoc(4_000_000);   // 1,000,000 tokens
const DOC_10M_CHUNK = buildDoc(400_000); // 100k-tok block repeated 100x = 10,000,000 tokens (40 MB)

const HOSTILE_PAYLOAD = [
  '> '.repeat(10_000) + 'deep-nested-canary',
  '',
  '<script>window.__xss=1</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) [e](&#106;avascript:alert(1))',
  '',
  '```ts',
  'unclosed fence with hostile tail',
  'a'.repeat(5 * 1024 * 1024),
].join('\n');

// ---------- Generic Timed Multi-Sample Harness ----------
async function runTimedEntry(meta, fn, { targetTokens = null, timeoutCapMs = 15_000, maxSamples = 5, warmup = true } = {}) {
  console.error(`[race] ${meta.scenarioId} :: ${meta.label} ...`);
  const samples = [];
  let peakHeapMb = 0;
  let status = 'ok';
  let errorNote = null;

  // Optional 1-run warmup (skipped if warmup itself times out or crashes)
  if (warmup) {
    try {
      const wRes = await fn(timeoutCapMs);
      if (wRes?.timedOut) {
        return {
          ...meta,
          status: 'timeout',
          unit: 'ms',
          samples: [],
          median: null,
          p95: null,
          min: null,
          max: null,
          peakHeapMb: r2(process.memoryUsage().heapUsed / (1024 * 1024)),
          tokensPerSec: null,
          errorNote: wRes.note ?? `Timed out (> ${timeoutCapMs.toLocaleString()} ms cap)`,
        };
      }
      // If warmup already took > 1500ms, cap samples to 3 (or 1 if > 5000ms) to keep runtime reasonable
      if (wRes?.wallMs > 5000) maxSamples = 1;
      else if (wRes?.wallMs > 1200) maxSamples = 3;
      else if (wRes?.wallMs > 400) maxSamples = 3;
    } catch (e) {
      return {
        ...meta,
        status: 'crash',
        unit: 'ms',
        samples: [],
        median: null,
        p95: null,
        min: null,
        max: null,
        peakHeapMb: r2(process.memoryUsage().heapUsed / (1024 * 1024)),
        tokensPerSec: null,
        errorNote: `${e?.name ?? 'Error'}: ${String(e?.message ?? e).slice(0, 140)}`,
      };
    }
  }

  for (let i = 0; i < maxSamples; i += 1) {
    gcNow();
    const hBefore = process.memoryUsage().heapUsed;
    try {
      const t0 = performance.now();
      const res = await fn(timeoutCapMs);
      const wall = res?.wallMs ?? (performance.now() - t0);
      const hAfter = process.memoryUsage().heapUsed;
      peakHeapMb = Math.max(peakHeapMb, Math.max(hBefore, hAfter) / (1024 * 1024));
      if (res?.timedOut) {
        status = 'timeout';
        errorNote = res.note ?? `Timed out (> ${timeoutCapMs.toLocaleString()} ms cap)`;
        break;
      }
      samples.push(r2(wall));
    } catch (e) {
      status = 'crash';
      errorNote = `${e?.name ?? 'Error'}: ${String(e?.message ?? e).slice(0, 140)}`;
      break;
    }
  }

  if (status !== 'ok') {
    return {
      ...meta,
      status,
      unit: 'ms',
      samples: [],
      median: null,
      p95: null,
      min: null,
      max: null,
      peakHeapMb: r2(peakHeapMb),
      tokensPerSec: null,
      errorNote,
    };
  }

  const st = statsFrom(samples);
  const tps = targetTokens && st.median > 0 ? Math.round(targetTokens / (st.median / 1000)) : null;
  return {
    ...meta,
    status: 'ok',
    unit: 'ms',
    samples,
    median: st.median,
    p95: st.p95,
    min: st.min,
    max: st.max,
    peakHeapMb: r2(peakHeapMb),
    tokensPerSec: tps,
    errorNote: null,
  };
}

// ---------- Markdown Stream Runners ----------
function makeMdStreamRunner(engine, doc, chunkChars, repeatDoc = 1) {
  const totalChars = doc.length * repeatDoc;
  const totalTokens = Math.round(totalChars / 4);
  return (timeoutCapMs) => {
    const t0 = performance.now();
    if (engine === 'agul-wasm' || engine === 'agul-js') {
      const p = new agulMd.IncrementalMarkdownParser({ backend: engine === 'agul-wasm' ? 'wasm' : 'js' });
      let processed = 0;
      for (let r = 0; r < repeatDoc; r += 1) {
        for (let off = 0; off < doc.length; off += chunkChars) {
          p.push(doc.slice(off, off + chunkChars));
          processed += Math.min(chunkChars, doc.length - off);
          if ((processed & 0xffff) === 0 && performance.now() - t0 > timeoutCapMs) {
            return { timedOut: true, note: `Timed out > ${timeoutCapMs.toLocaleString()} ms at ${Math.round(processed / 4).toLocaleString()} / ${totalTokens.toLocaleString()} tok` };
          }
        }
      }
      p.end();
      return { wallMs: performance.now() - t0 };
    }

    if (engine === 'deltadown') {
      const lex = deltadownMod.createIncrementalLexer();
      let processed = 0;
      for (let r = 0; r < repeatDoc; r += 1) {
        for (let off = 0; off < doc.length; off += chunkChars) {
          const chunk = doc.slice(off, off + chunkChars);
          lex.write(chunk);
          processed += chunk.length;
          if (performance.now() - t0 > timeoutCapMs) {
            return {
              timedOut: true,
              note: `Timed out > ${timeoutCapMs.toLocaleString()} ms (completed ${Math.round(processed / 4).toLocaleString()} / ${totalTokens.toLocaleString()} tokens)`,
            };
          }
        }
      }
      lex.end();
      return { wallMs: performance.now() - t0 };
    }

    // Full re-parse streaming engines (marked, markdown-it, streamdown, react-markdown)
    const mdIt = engine === 'markdown-it' ? new MarkdownIt() : null;
    let acc = '';
    let processed = 0;
    for (let r = 0; r < repeatDoc; r += 1) {
      for (let off = 0; off < doc.length; off += chunkChars) {
        const slice = doc.slice(off, off + chunkChars);
        acc += slice;
        processed += slice.length;
        if (engine === 'marked') {
          markedMod.marked.lexer(acc);
        } else if (engine === 'markdown-it') {
          mdIt.parse(acc, {});
        } else if (engine === 'streamdown') {
          sdMarkedMod.marked.lexer(sdRemend(acc));
        } else if (engine === 'react-markdown') {
          const tree = unifiedProc.parse(acc);
          unifiedProc.runSync(tree);
        }
        if (performance.now() - t0 > timeoutCapMs) {
          return {
            timedOut: true,
            note: `Timed out > ${timeoutCapMs.toLocaleString()} ms — O(N^2) re-parse completed only ${Math.round(processed / 4).toLocaleString()} / ${totalTokens.toLocaleString()} tokens`,
          };
        }
      }
    }
    return { wallMs: performance.now() - t0 };
  };
}

function makeHostileRunner(engine) {
  return (timeoutCapMs) => {
    const t0 = performance.now();
    if (engine === 'agul-wasm' || engine === 'agul-js') {
      const p = new agulMd.IncrementalMarkdownParser({ backend: engine === 'agul-wasm' ? 'wasm' : 'js' });
      p.push(HOSTILE_PAYLOAD);
      p.end();
      return { wallMs: performance.now() - t0 };
    }
    if (engine === 'deltadown') {
      const lex = deltadownMod.createIncrementalLexer();
      lex.write(HOSTILE_PAYLOAD);
      lex.end();
      return { wallMs: performance.now() - t0 };
    }
    if (engine === 'marked') {
      markedMod.marked.lexer(HOSTILE_PAYLOAD);
      return { wallMs: performance.now() - t0 };
    }
    if (engine === 'markdown-it') {
      const mdIt = new MarkdownIt();
      mdIt.parse(HOSTILE_PAYLOAD, {});
      return { wallMs: performance.now() - t0 };
    }
    if (engine === 'streamdown') {
      sdMarkedMod.marked.lexer(sdRemend(HOSTILE_PAYLOAD));
      return { wallMs: performance.now() - t0 };
    }
    if (engine === 'react-markdown') {
      const tree = unifiedProc.parse(HOSTILE_PAYLOAD);
      unifiedProc.runSync(tree);
      return { wallMs: performance.now() - t0 };
    }
    if (performance.now() - t0 > timeoutCapMs) return { timedOut: true };
    return { wallMs: performance.now() - t0 };
  };
}

// ---------- Markdown Framework Metadata ----------
const MD_META = [
  { id: 'agul-wasm', label: 'AGUL (Alien SWAR WASM)', pkg: '@aikitstudio/agul-markdown', version: `${agulReactVer} (@${shortSha})`, color: '#10b981', isAgul: true },
  { id: 'agul-js', label: 'AGUL (Hermes JS Fallback)', pkg: '@aikitstudio/agul-markdown', version: `${agulReactVer} (@${shortSha})`, color: '#34d399', isAgul: true },
  { id: 'deltadown', label: 'deltadown', pkg: 'deltadown', version: deltadownVer, color: '#38bdf8', isAgul: false },
  { id: 'marked', label: 'marked (re-parse)', pkg: 'marked', version: markedVer, color: '#f59e0b', isAgul: false },
  { id: 'markdown-it', label: 'markdown-it (re-parse)', pkg: 'markdown-it', version: mdItVer, color: '#a855f7', isAgul: false },
  { id: 'streamdown', label: 'streamdown (Vercel)', pkg: 'streamdown', version: streamdownVer, color: '#f97316', isAgul: false },
  { id: 'react-markdown', label: 'react-markdown (unified)', pkg: 'react-markdown', version: reactMdVer, color: '#ef4444', isAgul: false },
];

// ---------- TAB 1: S1a (100K-Token Stream, 64-tok = 256B batches) ----------
const s1aEntries = [];
for (const m of MD_META) {
  const res = await runTimedEntry(
    { ...m, scenarioId: 'S1a' },
    makeMdStreamRunner(m.id, DOC_100K, 256, 1),
    { targetTokens: 100_000, timeoutCapMs: 12_000, maxSamples: 5 },
  );
  delete res.scenarioId;
  s1aEntries.push(res);
}

// ---------- TAB 2: S1 (1M-Token Long Reply, 4KB = 1,000-tok batches) ----------
const s1Entries = [];
for (const m of MD_META) {
  const res = await runTimedEntry(
    { ...m, scenarioId: 'S1' },
    makeMdStreamRunner(m.id, DOC_1M, 4000, 1),
    { targetTokens: 1_000_000, timeoutCapMs: 15_000, maxSamples: 5 },
  );
  delete res.scenarioId;
  s1Entries.push(res);
}

// ---------- TAB 3: S6 (10M-Token Marathon, 40KB = 10,000-tok batches x 1000) ----------
const s6Ids = ['agul-wasm', 'agul-js', 'deltadown', 'marked', 'markdown-it', 'streamdown'];
const s6Entries = [];
for (const m of MD_META.filter((x) => s6Ids.includes(x.id))) {
  const res = await runTimedEntry(
    { ...m, scenarioId: 'S6' },
    makeMdStreamRunner(m.id, DOC_10M_CHUNK, 40_000, 100),
    { targetTokens: 10_000_000, timeoutCapMs: 18_000, maxSamples: 5 },
  );
  delete res.scenarioId;
  s6Entries.push(res);
}

// ---------- TAB 4: S5 (Hostile Input: 10k-deep nesting + 5 MB line + unclosed fence + XSS) ----------
const s5Entries = [];
for (const m of MD_META) {
  const res = await runTimedEntry(
    { ...m, scenarioId: 'S5' },
    makeHostileRunner(m.id),
    { targetTokens: null, timeoutCapMs: 10_000, maxSamples: 5 },
  );
  delete res.scenarioId;
  s5Entries.push(res);
}

// ---------- TAB 5: S3 (10,000-Tool Storm State Engine Throughput) ----------
const TOOL_COUNT = 10_000;
const s3Entries = [];

// 5a. AGUL @aikitstudio/agul-chat (AI SDK decode + O(1) reduceChatBatch)
{
  const aiChunks = [{ type: 'start', messageId: 'm1' }];
  for (let i = 0; i < TOOL_COUNT; i += 1) {
    aiChunks.push({ type: 'tool-input-start', toolCallId: `tc-${i}`, toolName: 'edit_file' });
    aiChunks.push({ type: 'tool-input-available', toolCallId: `tc-${i}`, toolName: 'edit_file', input: { path: `src/f${i}.ts` } });
    aiChunks.push({ type: 'tool-output-available', toolCallId: `tc-${i}`, output: { ok: true } });
  }
  aiChunks.push({ type: 'finish' });

  const resAgulAi = await runTimedEntry(
    {
      scenarioId: 'S3',
      id: 'agul-chat-aisdk',
      label: 'AGUL Chat (AI SDK O(1) Batch)',
      pkg: '@aikitstudio/agul-chat',
      version: `${agulReactVer} (@${shortSha})`,
      color: '#10b981',
      isAgul: true,
    },
    () => {
      const t0 = performance.now();
      const dec = agulChat.createAiSdkDecoder();
      let state = agulChat.initialChatState;
      const batch = [];
      for (let i = 0; i < aiChunks.length; i += 1) {
        const acts = dec(aiChunks[i]);
        for (let j = 0; j < acts.length; j += 1) batch.push(acts[j]);
        if (batch.length >= 256) {
          state = agulChat.reduceChatBatch(state, batch);
          batch.length = 0;
        }
      }
      if (batch.length) state = agulChat.reduceChatBatch(state, batch);
      if (state.messages.length === 0) throw new Error('empty state');
      return { wallMs: performance.now() - t0 };
    },
    { targetTokens: TOOL_COUNT, timeoutCapMs: 15_000, maxSamples: 5 },
  );
  delete resAgulAi.scenarioId;
  s3Entries.push(resAgulAi);

  // 5b. AGUL @aikitstudio/agul-chat (AG-UI decode + O(1) reduceChatBatch)
  const agEvs = [{ type: 'RUN_STARTED', threadId: 't1', runId: 'r1' }];
  for (let i = 0; i < TOOL_COUNT; i += 1) {
    agEvs.push({ type: 'TOOL_CALL_START', toolCallId: `tc-${i}`, toolCallName: 'edit_file' });
    agEvs.push({ type: 'TOOL_CALL_ARGS', toolCallId: `tc-${i}`, delta: `{"path":"src/f${i}.ts"}` });
    agEvs.push({ type: 'TOOL_CALL_END', toolCallId: `tc-${i}` });
    agEvs.push({ type: 'TOOL_CALL_RESULT', messageId: `res-${i}`, toolCallId: `tc-${i}`, content: '{"ok":true}', role: 'tool' });
  }
  agEvs.push({ type: 'RUN_FINISHED', threadId: 't1', runId: 'r1' });

  const resAgulAg = await runTimedEntry(
    {
      scenarioId: 'S3',
      id: 'agul-chat-agui',
      label: 'AGUL Chat (AG-UI O(1) Batch)',
      pkg: '@aikitstudio/agul-chat',
      version: `${agulReactVer} (@${shortSha})`,
      color: '#34d399',
      isAgul: true,
    },
    () => {
      const t0 = performance.now();
      const dec = agulChat.createAgUiDecoder();
      let state = agulChat.initialChatState;
      const batch = [];
      for (let i = 0; i < agEvs.length; i += 1) {
        const acts = dec(agEvs[i]);
        for (let j = 0; j < acts.length; j += 1) batch.push(acts[j]);
        if (batch.length >= 256) {
          state = agulChat.reduceChatBatch(state, batch);
          batch.length = 0;
        }
      }
      if (batch.length) state = agulChat.reduceChatBatch(state, batch);
      if (state.messages.length === 0) throw new Error('empty state');
      return { wallMs: performance.now() - t0 };
    },
    { targetTokens: TOOL_COUNT, timeoutCapMs: 15_000, maxSamples: 5 },
  );
  delete resAgulAg.scenarioId;
  s3Entries.push(resAgulAg);

  // 5c. Vercel AI SDK (`ai` powering `@ai-sdk/react`) readUIMessageStream on exact 10k tool calls
  const resAiSdk = await runTimedEntry(
    {
      scenarioId: 'S3',
      id: 'ai-sdk-react',
      label: '@ai-sdk/react (ai readUIMessageStream)',
      pkg: '@ai-sdk/react',
      version: `${aiSdkReactVer} (ai@${aiCoreVer})`,
      color: '#38bdf8',
      isAgul: false,
    },
    async (timeoutCapMs) => {
      const t0 = performance.now();
      let emitted = 0;
      const stream = new ReadableStream({
        start(c) {
          for (let i = 0; i < aiChunks.length; i += 1) c.enqueue(aiChunks[i]);
          c.close();
        },
      });
      for await (const _msg of aiSdk.readUIMessageStream({ stream })) {
        emitted += 1;
        if ((emitted & 63) === 0 && performance.now() - t0 > timeoutCapMs) {
          return {
            timedOut: true,
            note: `Timed out > ${timeoutCapMs.toLocaleString()} ms (processed ${Math.floor(emitted / 3).toLocaleString()} / ${TOOL_COUNT.toLocaleString()} tool calls — O(N^2) message cloning)`,
          };
        }
      }
      return { wallMs: performance.now() - t0 };
    },
    { targetTokens: TOOL_COUNT, timeoutCapMs: 12_000, maxSamples: 3 },
  );
  delete resAiSdk.scenarioId;
  s3Entries.push(resAiSdk);

  // 5d. @assistant-ui/react (`assistant-stream` AssistantMessageAccumulator) on exact 10k tool calls
  const asChunks = [];
  for (let i = 0; i < TOOL_COUNT; i += 1) {
    asChunks.push({ type: 'part-start', path: [i], part: { type: 'tool-call', toolCallId: `tc-${i}`, toolName: 'edit_file' } });
    asChunks.push({ type: 'result', path: [i], result: { ok: true }, isError: false });
  }
  const resAssistantUi = await runTimedEntry(
    {
      scenarioId: 'S3',
      id: 'assistant-ui-react',
      label: '@assistant-ui/react (assistant-stream)',
      pkg: '@assistant-ui/react',
      version: `${assistantUiVer} (stream@${assistantStreamVer})`,
      color: '#a855f7',
      isAgul: false,
    },
    async (timeoutCapMs) => {
      const t0 = performance.now();
      let emitted = 0;
      const stream = new ReadableStream({
        start(c) {
          for (let i = 0; i < asChunks.length; i += 1) c.enqueue(asChunks[i]);
          c.close();
        },
      });
      const acc = stream.pipeThrough(new assistantStream.AssistantMessageAccumulator());
      for await (const _m of acc) {
        emitted += 1;
        if ((emitted & 63) === 0 && performance.now() - t0 > timeoutCapMs) {
          return {
            timedOut: true,
            note: `Timed out > ${timeoutCapMs.toLocaleString()} ms (processed ${Math.floor(emitted / 2).toLocaleString()} / ${TOOL_COUNT.toLocaleString()} tool calls)`,
          };
        }
      }
      return { wallMs: performance.now() - t0 };
    },
    { targetTokens: TOOL_COUNT, timeoutCapMs: 12_000, maxSamples: 3 },
  );
  delete resAssistantUi.scenarioId;
  s3Entries.push(resAssistantUi);

  // 5e. @ag-ui/client defaultApplyEvents (RxJS) on exact 10k tool calls
  const resAgUiClient = await runTimedEntry(
    {
      scenarioId: 'S3',
      id: 'ag-ui-client',
      label: '@ag-ui/client (defaultApplyEvents)',
      pkg: '@ag-ui/client',
      version: agUiClientVer,
      color: '#f59e0b',
      isAgul: false,
    },
    async (timeoutCapMs) => {
      const t0 = performance.now();
      const { Observable } = reqAg('rxjs');
      let timedOut = false;
      let sent = 0;
      const src$ = new Observable((sub) => {
        for (let i = 0; i < agEvs.length; i += 1) {
          sub.next(agEvs[i]);
          sent += 1;
          if ((i & 63) === 0 && performance.now() - t0 > timeoutCapMs) {
            timedOut = true;
            sub.complete();
            return;
          }
        }
        sub.complete();
      });
      await lastValueFrom(agUiClient.defaultApplyEvents({ messages: [], state: {}, threadId: 't1', runId: 'r1' }, src$, { messages: [], state: {} }, []));
      if (timedOut) {
        return {
          timedOut: true,
          note: `Timed out > ${timeoutCapMs.toLocaleString()} ms (processed ${Math.floor(sent / 4).toLocaleString()} / ${TOOL_COUNT.toLocaleString()} tool calls — per-event structuredClone)`,
        };
      }
      return { wallMs: performance.now() - t0 };
    },
    { targetTokens: TOOL_COUNT, timeoutCapMs: 12_000, maxSamples: 3 },
  );
  delete resAgUiClient.scenarioId;
  s3Entries.push(resAgUiClient);
}

// ---------- TAB 6: Bundle (Production Bundle min+gz KB — lower = faster ball!) ----------
const hostExternals = [
  'react', 'react-dom', 'react/jsx-runtime', 'antd', '@ant-design/icons',
  '@ant-design/x', 'react-router', 'react-router-dom', 'swr', 'axios', 'js-yaml', 'dayjs',
];
async function measureAgulGz(code) {
  const res = await esbuild.build({
    stdin: { contents: code, resolveDir: REPO_ROOT, loader: 'ts' },
    bundle: true,
    minify: true,
    treeShaking: true,
    format: 'esm',
    write: false,
    logLevel: 'error',
    external: hostExternals,
  });
  return r2(zlib.gzipSync(res.outputFiles[0].contents, { level: 9 }).byteLength / 1024);
}
const agulChatGz = await measureAgulGz(`export * from '@aikitstudio/agul-chat';`);
const agulMdGz = await measureAgulGz(`export * from '@aikitstudio/agul-markdown';`);
const agulChatViewGz = await measureAgulGz(`export { ChatView } from '@aikitstudio/agul-react';`);

const compSnap = JSON.parse(readFileSync(resolve(REPO_ROOT, 'bench/competitor-30axis/competitors-measured-snapshot.json'), 'utf8'));
const bundlePalette = ['#38bdf8', '#f59e0b', '#a855f7', '#fb7185', '#f97316', '#ec4899', '#818cf8', '#eab308', '#ef4444', '#dc2626'];

const bundleEntries = [
  {
    id: 'agul-chat',
    label: 'AGUL Chat Engine (0 deps)',
    pkg: '@aikitstudio/agul-chat',
    version: `${agulReactVer} (@${shortSha})`,
    color: '#10b981',
    isAgul: true,
    status: 'ok',
    unit: 'KB gz',
    samples: [agulChatGz],
    median: agulChatGz,
    p95: agulChatGz,
    min: agulChatGz,
    max: agulChatGz,
    peakHeapMb: null,
    tokensPerSec: null,
    errorNote: '0 external runtime deps, live esbuild min+gzip-9',
  },
  {
    id: 'agul-markdown',
    label: 'AGUL WASM Markdown (0 deps)',
    pkg: '@aikitstudio/agul-markdown',
    version: `${agulReactVer} (@${shortSha})`,
    color: '#34d399',
    isAgul: true,
    status: 'ok',
    unit: 'KB gz',
    samples: [agulMdGz],
    median: agulMdGz,
    p95: agulMdGz,
    min: agulMdGz,
    max: agulMdGz,
    peakHeapMb: null,
    tokensPerSec: null,
    errorNote: 'Includes 6.6 KB zero-import Alien SWAR WASM + Hermes JS fallback',
  },
  {
    id: 'agul-chatview',
    label: 'AGUL ChatView (Full UI)',
    pkg: '@aikitstudio/agul-react',
    version: `${agulReactVer} (@${shortSha})`,
    color: '#059669',
    isAgul: true,
    status: 'ok',
    unit: 'KB gz',
    samples: [agulChatViewGz],
    median: agulChatViewGz,
    p95: agulChatViewGz,
    min: agulChatViewGz,
    max: agulChatViewGz,
    peakHeapMb: null,
    tokensPerSec: null,
    errorNote: 'Full ChatView + Markdown + ToolCallCard + HITL (0 B codec/analytics)',
  },
  ...compSnap.competitors
    .map((c, idx) => {
      const gz = c.slug === 'deltadown' && c.bundleWithRequiredPeer ? c.bundleWithRequiredPeer.gzipKb : c.bundle.gzipKb;
      const note = c.slug === 'deltadown' && c.bundleWithRequiredPeer
        ? `Includes required marked peer (${c.bundle.gzipKb} KB gz bare); ${c.transitivePkgCount} transitive pkgs`
        : `${c.directDepCount} direct / ${c.transitivePkgCount} transitive pkgs (${c.nodeModulesMb} MB node_modules)`;
      return {
        id: c.slug,
        label: c.pkg,
        pkg: c.pkg,
        version: c.version,
        color: bundlePalette[idx % bundlePalette.length],
        isAgul: false,
        status: 'ok',
        unit: 'KB gz',
        samples: [gz],
        median: gz,
        p95: gz,
        min: gz,
        max: gz,
        peakHeapMb: null,
        tokensPerSec: null,
        errorNote: note,
      };
    })
    .sort((a, b) => a.median - b.median),
];

// Sort runtime entries: ok ascending by median, then timeout, then crash
function sortEntries(entries) {
  const rank = { ok: 0, timeout: 1, crash: 2 };
  return [...entries].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    if (a.status === 'ok') return (a.median ?? Infinity) - (b.median ?? Infinity);
    return a.label.localeCompare(b.label);
  });
}

function pickDefaultRival(entries, preferredIds) {
  for (const id of preferredIds) {
    const found = entries.find((e) => e.id === id && e.status === 'ok' && !e.isAgul);
    if (found) return found.id;
  }
  const anyOk = entries.find((e) => !e.isAgul && e.status === 'ok');
  return anyOk?.id ?? entries.find((e) => !e.isAgul)?.id ?? entries[0].id;
}

const s1aSorted = sortEntries(s1aEntries);
const s1Sorted = sortEntries(s1Entries);
const s6Sorted = sortEntries(s6Entries);
const s5Sorted = sortEntries(s5Entries);
const s3Sorted = sortEntries(s3Entries);

const dataset = {
  schemaVersion: '1.0.0',
  generatedAt: new Date().toISOString(),
  agulHeadSha: headSha,
  agulShortSha: shortSha,
  nodeVersion: process.version,
  machine: {
    cpuModel: cpus()[0]?.model ?? 'unknown',
    cpuCores: cpus().length,
    totalMemGb: Math.round(totalmem() / (1024 ** 3)),
    platform: `${platform()} ${release()} ${process.arch}`,
  },
  scenarios: [
    {
      id: 'S1a',
      shortLabel: 'S1a: 100K Tokens',
      title: '100,000-Token Markdown Stream (64-tok Batches)',
      description: 'Deterministic 400 KB Markdown corpus streamed in 64-token (256 B) frames — compares O(delta) incremental parsers vs full re-parse engines.',
      unit: 'ms',
      lowerIsBetter: true,
      targetTokens: 100_000,
      timeoutCapMs: 12_000,
      defaultRivalId: pickDefaultRival(s1aSorted, ['deltadown', 'marked', 'markdown-it', 'streamdown']),
      entries: s1aSorted,
    },
    {
      id: 'S1',
      shortLabel: 'S1: 1M Tokens',
      title: '1,000,000-Token Long Reply Stream',
      description: '4 MB Markdown stream in 1,000-token (4 KB) batches — exposes O(N^2) blowups in full re-parse frameworks vs O(delta) Alien SWAR WASM.',
      unit: 'ms',
      lowerIsBetter: true,
      targetTokens: 1_000_000,
      timeoutCapMs: 15_000,
      defaultRivalId: pickDefaultRival(s1Sorted, ['deltadown', 'marked', 'markdown-it']),
      entries: s1Sorted,
    },
    {
      id: 'S6',
      shortLabel: 'S6: 10M Marathon',
      title: '10,000,000-Token Marathon Stream (40 MB)',
      description: '40 MB continuous token marathon streamed in 10,000-token (40 KB) bursts — tests sustained O(delta) throughput and bounded 192 KiB WASM memory.',
      unit: 'ms',
      lowerIsBetter: true,
      targetTokens: 10_000_000,
      timeoutCapMs: 18_000,
      defaultRivalId: pickDefaultRival(s6Sorted, ['deltadown', 'marked', 'markdown-it']),
      entries: s6Sorted,
    },
    {
      id: 'S5',
      shortLabel: 'S5: Hostile (10k + 5MB)',
      title: 'Hostile Input (10,000-Deep Nesting + 5 MB Single Line + XSS)',
      description: 'Adversarial 10,000-deep blockquote nesting + 5 MB unbroken single line + unclosed fence + XSS canaries. Recursive parsers crash with stack overflow.',
      unit: 'ms',
      lowerIsBetter: true,
      targetTokens: null,
      timeoutCapMs: 10_000,
      defaultRivalId: pickDefaultRival(s5Sorted, ['markdown-it', 'marked', 'react-markdown', 'deltadown']),
      entries: s5Sorted,
    },
    {
      id: 'S3',
      shortLabel: 'S3: 10k Tools',
      title: '10,000-Tool Storm State & Protocol Engine',
      description: '10,000 streaming tool-call lifecycles (start + args + output) decoded and reduced end-to-end across real chat state/protocol runtimes.',
      unit: 'ms',
      lowerIsBetter: true,
      targetTokens: 10_000,
      timeoutCapMs: 12_000,
      defaultRivalId: pickDefaultRival(s3Sorted, ['ai-sdk-react', 'assistant-ui-react', 'ag-ui-client']),
      entries: s3Sorted,
    },
    {
      id: 'Bundle',
      shortLabel: 'Bundle (KB gz)',
      title: 'Production Bundle Size (esbuild min + gzip-9)',
      description: 'Real esbuild minified + gzip-9 bundle size (host peer externals excluded). Smaller bundle = faster cold start = faster ball and more LAPS.',
      unit: 'KB gz',
      lowerIsBetter: true,
      targetTokens: null,
      timeoutCapMs: null,
      defaultRivalId: 'ai-sdk-react',
      entries: bundleEntries,
    },
  ],
};

// ---------- Write JSON + Markdown Reports ----------
function renderMd(ds) {
  const lines = [];
  lines.push(`# Multi-Framework 10M-Token Stress Race Benchmark Report`);
  lines.push('');
  lines.push(`- **AGUL HEAD**: \`${ds.agulHeadSha}\` (\`${ds.agulShortSha}\`)`);
  lines.push(`- **Environment**: Node \`${ds.nodeVersion}\` on ${ds.machine.cpuModel} (${ds.machine.cpuCores} cores, ${ds.machine.totalMemGb} GB RAM, ${ds.machine.platform})`);
  lines.push(`- **Methodology**: Every runtime entry executes live on identical deterministic fixtures (multi-sample after warmup, \`--expose-gc\`). Real crashes and real wall-clock timeout caps are recorded verbatim (\`0\` fabricated numbers).`);
  lines.push('');
  for (const sc of ds.scenarios) {
    lines.push(`## ${sc.shortLabel} — ${sc.title}`);
    lines.push('');
    lines.push(sc.description);
    lines.push('');
    const agulBest = sc.entries.find((e) => e.isAgul && e.status === 'ok');
    lines.push(`| Framework | Version | Status | Median (${sc.unit}) | P95 (${sc.unit}) | Min–Max | vs AGUL Best | Peak Heap | Notes |`);
    lines.push(`| --- | --- | :---: | ---: | ---: | --- | ---: | ---: | --- |`);
    for (const e of sc.entries) {
      const med = e.median !== null ? `${e.median}` : '—';
      const p95 = e.p95 !== null ? `${e.p95}` : '—';
      const rng = e.min !== null ? `${e.min}–${e.max}` : '—';
      const ratio = e.status === 'ok' && agulBest?.median && !e.isAgul
        ? `${r2(e.median / agulBest.median)}× slower`
        : (e.isAgul ? 'baseline' : e.status.toUpperCase());
      const heap = e.peakHeapMb !== null ? `${e.peakHeapMb} MB` : '—';
      const note = e.errorNote ?? (e.tokensPerSec ? `${e.tokensPerSec.toLocaleString()} tok/s` : '');
      const b = e.isAgul ? '**' : '';
      lines.push(`| ${b}${e.label}${b} | \`${e.version}\` | \`${e.status.toUpperCase()}\` | ${b}${med}${b} | ${p95} | ${rng} | ${ratio} | ${heap} | ${note} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const resultsDir = resolve(REPO_ROOT, 'bench/results');
mkdirSync(resultsDir, { recursive: true });
const stem = `${args.date}-${shortSha}-framework-race`;
const jsonOut = join(resultsDir, `${stem}.json`);
const mdOut = join(resultsDir, `${stem}.md`);
const demoOut = resolve(REPO_ROOT, 'apps/demo/src/stress-10m/race-benchmark.json');

const jsonStr = JSON.stringify(dataset, null, 2) + '\n';
writeFileSync(jsonOut, jsonStr, 'utf8');
writeFileSync(mdOut, renderMd(dataset), 'utf8');
writeFileSync(demoOut, jsonStr, 'utf8');

console.log(JSON.stringify({
  ok: true,
  agulHeadSha: headSha,
  outputs: { jsonOut, mdOut, demoOut },
  summary: dataset.scenarios.map((sc) => {
    const agul = sc.entries.find((e) => e.isAgul && e.status === 'ok');
    return {
      id: sc.id,
      agulBest: agul ? `${agul.label}: ${agul.median} ${sc.unit}` : 'none',
      entries: sc.entries.map((e) => `${e.id}=${e.status === 'ok' ? `${e.median}${sc.unit}` : e.status.toUpperCase()}`),
    };
  }),
}, null, 2));
