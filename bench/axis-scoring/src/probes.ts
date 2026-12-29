import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import {
  chatReducer,
  compactChatHistory,
  createAgUiDecoder,
  createAiSdkDecoder,
  initialChatState,
  readStream,
  reduceChatBatch,
  type ChatAction,
  type ChatState,
} from '../../../packages/chat/dist/index.js';
import {
  IncrementalMarkdownParser,
  MAX_LINE_BYTES,
  MAX_NESTING_DEPTH,
  parseFull,
  parseIncremental,
  parseInline,
  sanitizeUrl,
  type MarkdownBlock,
} from '../../../packages/markdown/dist/index.js';
import { measureBundleSizes, type PackageBundleSize } from '../../ade-stress/src/bundle-size.js';
import { encodeProtocolEvents, type SyntheticEvent } from '../../ade-stress/src/protocols.js';
import { round2, round3 } from './scoring-math.js';

export interface ParserEquivAndLeanProbe {
  fuzzCasesTotal: number;
  fuzzWasmPassed: number;
  fuzzJsPassed: number;
  wasmJsParityPassed: number;
  js200kWallMs: number;
  wasm200kWallMs: number;
  jsToWasmRatio: number;
  leanFileExists: boolean;
  leanTheoremsFound: string[];
  leanRequiredTheoremsPresent: boolean;
  leanSorryCount: number;
  leanAxiomCount: number;
  leanCliAvailable: boolean;
  leanCliPassed: boolean;
}

export interface ChatStateAndTransportProbe {
  protocolParityPassed: number;
  protocolParityTotal: number;
  protocolParityDetails: string[];
  sseZeroRegexFraming: boolean;
  sseUtf8Passed: number;
  sseUtf8Total: number;
  sseUtf8Failures: string[];
  sse5kEventsWallMs: number;
  immutabilityPassed: boolean;
  structuralSharingPassed: boolean;
  batchEquivPassed: number;
  batchEquivTotal: number;
  compactionPassed: boolean;
}

export interface WasmFootprintAndBoundaryProbe {
  wasmFileExists: boolean;
  wasmBytes: number;
  wasmImportsCount: number;
  wasmExports: string[];
  wasmRequiredExportsPresent: boolean;
  wasmLinearMemoryBytes: number;
  wasmLinearMemoryMb: number;
  singleton20InstancesShared: boolean;
  singleton20HeapDeltaMb: number;
  zeroRuntimeDepsChecks: Array<{ pkg: string; passed: boolean; deps: string[] }>;
  chatBoundaryClean: boolean;
  chatBoundaryViolations: string[];
  markdownBoundaryClean: boolean;
  markdownBoundaryViolations: string[];
}

export interface SecurityAndHostileProbe {
  reactDangerPatternsFound: string[];
  rawHtmlVectorsPassed: number;
  rawHtmlVectorsTotal: number;
  rawHtmlFailures: string[];
  urlVectorsPassed: number;
  urlVectorsTotal: number;
  urlFailures: string[];
  customTagChecksPassed: number;
  customTagChecksTotal: number;
  customTagFailures: string[];
  nesting10kWasmSafe: boolean;
  nesting10kJsSafe: boolean;
  maxObservedNestingDepth: number;
  fiveMbLineWasmSafe: boolean;
  fiveMbLineJsSafe: boolean;
  maxObservedSoftWrapBytes: number;
  unclosedFenceSafe: boolean;
  hostileMicroWallMs: number;
}

export interface EngineeringQualityProbe {
  gates: Array<{ name: string; command: string; passed: boolean; durationMs: number; exitCode: number }>;
  testCommandPassed: boolean;
  testFilesPassed: number;
  testFilesTotal: number;
  testsPassed: number;
  testsTotal: number;
  workspaceTests: Record<string, { filesPassed: number; filesTotal: number; testsPassed: number; testsTotal: number }>;
  liveBundleSizes: PackageBundleSize[];
  artifactsPresent: {
    leanProof: boolean;
    wasmBinary: boolean;
    parserCompare: boolean;
  };
}

export interface AllProbesResult {
  parserEquivAndLean: ParserEquivAndLeanProbe;
  chatStateAndTransport: ChatStateAndTransportProbe;
  wasmFootprintAndBoundary: WasmFootprintAndBoundaryProbe;
  securityAndHostile: SecurityAndHostileProbe;
  engineeringQuality: EngineeringQualityProbe;
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSplit(text: string, seed: number, maxChunk: number): string[] {
  const rng = mulberry32(seed);
  const codePoints = Array.from(text);
  const out: string[] = [];
  let i = 0;
  while (i < codePoints.length) {
    const step = 1 + Math.floor(rng() * maxChunk);
    out.push(codePoints.slice(i, i + step).join(''));
    i += step;
  }
  return out;
}

function forceGc(): void {
  const gc = (globalThis as unknown as { gc?: () => void }).gc;
  if (typeof gc === 'function') {
    gc();
    gc();
  }
}

function walkSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return walkSourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const RICH_MARKDOWN_FIXTURE = [
  '# Heading 1',
  '',
  'Paragraph with **bold**, *italic*, `code()`, ~~strike~~, unicode 🚀 ệ, and [AGUL](https://example.com/agul).',
  '',
  '## Table',
  '',
  '| Col A | Col B | Col C |',
  '| :--- | :---: | ---: |',
  '| 1 | two | 3.0 |',
  '| 4 | five | 6.0 |',
  '',
  '```typescript',
  'export function add(a: number, b: number) {',
  '  return a + b;',
  '}',
  '```',
  '',
  '~~~python',
  'def hello():',
  '    return "world"',
  '~~~',
  '',
  '- item one',
  '  - nested item',
  '    - deep item',
  '',
  '1. first',
  '2. second',
  '',
  '> quote line 1',
  '> > nested quote',
  '',
  '---',
  '',
  '<thinking>Plan step 1\nPlan step 2</thinking>',
  '',
  '<artifact id="a1" type="code">const ok = true;</artifact>',
  '',
  '<evil-tag onclick="alert(1)">must stay text</evil-tag>',
].join('\n');

export function probeParserEquivAndLean(repoRoot: string): ParserEquivAndLeanProbe {
  const fuzzCasesTotal = 60;
  let fuzzWasmPassed = 0;
  let fuzzJsPassed = 0;
  let wasmJsParityPassed = 0;

  const crlfDoc = RICH_MARKDOWN_FIXTURE.replace(/\n/g, '\r\n');
  const fullWasmLf = parseFull(RICH_MARKDOWN_FIXTURE, { backend: 'wasm' });
  const fullJsLf = parseFull(RICH_MARKDOWN_FIXTURE, { backend: 'js' });
  const fullWasmCrlf = parseFull(crlfDoc, { backend: 'wasm' });
  const fullJsCrlf = parseFull(crlfDoc, { backend: 'js' });

  for (let i = 0; i < fuzzCasesTotal; i += 1) {
    const useCrlf = i % 3 === 0;
    const doc = useCrlf ? crlfDoc : RICH_MARKDOWN_FIXTURE;
    const refWasm = useCrlf ? fullWasmCrlf : fullWasmLf;
    const refJs = useCrlf ? fullJsCrlf : fullJsLf;
    const maxChunk = i === 0 ? 1 : i === 1 ? 2 : 3 + (i % 19);
    const chunks = randomSplit(doc, 1337 + i * 31, maxChunk);

    const incWasm = parseIncremental(chunks, { backend: 'wasm' });
    const incJs = parseIncremental(chunks, { backend: 'js' });

    if (isDeepStrictEqual(incWasm, refWasm)) fuzzWasmPassed += 1;
    if (isDeepStrictEqual(incJs, refJs)) fuzzJsPassed += 1;
    if (isDeepStrictEqual(incWasm, incJs)) wasmJsParityPassed += 1;
  }

  // Standalone 200k-token frame-batched timing: Hermes JS fallback vs Alien WASM
  const words = ['stream', 'parse', 'delta', 'block', 'table', 'fence', 'frame', 'token'];
  const chunks200k: string[] = [];
  let toks = 0;
  let sec = 0;
  let buf = '';
  let bufToks = 0;
  const emit = (s: string, t: number) => {
    buf += s;
    bufToks += t;
    toks += t;
    if (bufToks >= 64) {
      chunks200k.push(buf);
      buf = '';
      bufToks = 0;
    }
  };
  while (toks < 200_000) {
    sec += 1;
    emit(`## Section ${sec}: ${words[sec % words.length]}\n\n`, 6);
    emit(`The \`fn_${sec}\` renders [link](https://example.com/${sec}) **fast**.\n\n`, 10);
    emit(`- bullet ${sec}.1\n  - nested ${sec}.2\n\n`, 8);
    if (sec % 6 === 0) emit('```ts\nexport const v = ' + sec + ';\n```\n\n', 8);
  }
  if (buf) chunks200k.push(buf);

  const timeBackend = (backend: 'js' | 'wasm'): number => {
    const p = new IncrementalMarkdownParser({ backend });
    const t0 = performance.now();
    for (let i = 0; i < chunks200k.length; i += 1) p.push(chunks200k[i]!);
    p.end();
    return round2(performance.now() - t0);
  };
  const wasm200kWallMs = timeBackend('wasm');
  const js200kWallMs = timeBackend('js');
  const jsToWasmRatio = round2(js200kWallMs / Math.max(wasm200kWallMs, 0.1));

  // Lean 4 proof check
  const leanPath = resolve(repoRoot, 'packages/markdown/proofs/IncrementalEquiv.lean');
  const leanFileExists = existsSync(leanPath);
  let leanTheoremsFound: string[] = [];
  let leanRequiredTheoremsPresent = false;
  let leanSorryCount = 999;
  let leanAxiomCount = 999;
  let leanCliAvailable = false;
  let leanCliPassed = false;

  if (leanFileExists) {
    const src = readFileSync(leanPath, 'utf8');
    // Strip block comments /- ... -/ and line comments -- ...
    const stripped = src.replace(/\/-[\s\S]*?-\//g, '').replace(/--.*$/gm, '');
    leanTheoremsFound = [...stripped.matchAll(/\btheorem\s+([A-Za-z_][\w']*)/g)].map((m) => m[1]!);
    const required = ['parseIncremental_eq_parseFull', 'nesting_depth_bounded', 'runFrameBytes_carryLen_lt'];
    leanRequiredTheoremsPresent = required.every((t) => leanTheoremsFound.includes(t));
    leanSorryCount = (stripped.match(/\bsorry\b/g) ?? []).length;
    leanAxiomCount = (stripped.match(/\baxiom\b/g) ?? []).length;

    const whichRes = spawnSync('which', ['lean'], { encoding: 'utf8' });
    if (whichRes.status === 0 && whichRes.stdout.trim().length > 0) {
      leanCliAvailable = true;
      const runLean = spawnSync('lean', [leanPath], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
      leanCliPassed = runLean.status === 0;
    }
  }

  return {
    fuzzCasesTotal,
    fuzzWasmPassed,
    fuzzJsPassed,
    wasmJsParityPassed,
    js200kWallMs,
    wasm200kWallMs,
    jsToWasmRatio,
    leanFileExists,
    leanTheoremsFound,
    leanRequiredTheoremsPresent,
    leanSorryCount,
    leanAxiomCount,
    leanCliAvailable,
    leanCliPassed,
  };
}

export async function probeChatStateAndTransport(repoRoot: string): Promise<ChatStateAndTransportProbe> {
  // 1. AI SDK vs AG-UI semantic decode parity
  const parityEvents: SyntheticEvent[] = [
    { kind: 'run-start', runId: 'r-parity', messageId: 'm-parity' },
    { kind: 'tool-start', messageId: 'm-parity', toolCallId: 'tc-1', toolName: 'read_file' },
    { kind: 'tool-input-delta', toolCallId: 'tc-1', delta: '{"path":' },
    { kind: 'tool-input-delta', toolCallId: 'tc-1', delta: '"src/index.ts"}' },
    { kind: 'tool-input-end', toolCallId: 'tc-1', toolName: 'read_file', input: { path: 'src/index.ts' } },
    { kind: 'tool-output', toolCallId: 'tc-1', output: { ok: true, lines: 42 } },
    { kind: 'text-start', messageId: 'm-parity', partId: 'tx-1' },
    { kind: 'text-delta', messageId: 'm-parity', partId: 'tx-1', delta: 'Done! ' },
    { kind: 'text-delta', messageId: 'm-parity', partId: 'tx-1', delta: 'All green.' },
    { kind: 'text-end', messageId: 'm-parity', partId: 'tx-1' },
    { kind: 'run-finish', runId: 'r-parity' },
  ];

  const runProtocol = (variant: 'ai-sdk' | 'ag-ui'): ChatState => {
    const decode = variant === 'ai-sdk' ? createAiSdkDecoder({ messageId: 'm-parity' }) : createAgUiDecoder();
    let state: ChatState = chatReducer(initialChatState, { type: 'user-message', id: 'u-1', text: 'check repo' });
    const feed = (wire: unknown) => {
      for (const action of decode(wire)) {
        state = chatReducer(state, action);
      }
    };
    // Feed run-start first
    for (const wire of encodeProtocolEvents(parityEvents[0]!, variant)) feed(wire);
    // Feed protocol-native reasoning events
    if (variant === 'ai-sdk') {
      feed({ type: 'reasoning-start', id: 'rs-1' });
      feed({ type: 'reasoning-delta', id: 'rs-1', delta: 'Thinking step 1. ' });
      feed({ type: 'reasoning-delta', id: 'rs-1', delta: 'Step 2.' });
      feed({ type: 'reasoning-end', id: 'rs-1' });
    } else {
      feed({ type: 'REASONING_MESSAGE_START', messageId: 'rs-1' });
      feed({ type: 'REASONING_MESSAGE_CONTENT', messageId: 'rs-1', delta: 'Thinking step 1. ' });
      feed({ type: 'REASONING_MESSAGE_CONTENT', messageId: 'rs-1', delta: 'Step 2.' });
      feed({ type: 'REASONING_MESSAGE_END', messageId: 'rs-1' });
    }
    for (let i = 1; i < parityEvents.length; i += 1) {
      for (const wire of encodeProtocolEvents(parityEvents[i]!, variant)) feed(wire);
    }
    return state;
  };

  const stAi = runProtocol('ai-sdk');
  const stAg = runProtocol('ag-ui');
  const aiMsg = stAi.messages[1];
  const agMsg = stAg.messages[1];
  const parityChecks: Array<[string, boolean]> = [
    ['status-ready', stAi.status === 'ready' && stAg.status === 'ready'],
    ['message-count', stAi.messages.length === 2 && stAg.messages.length === 2],
    [
      'reasoning-text',
      (aiMsg?.parts.find((p) => p.type === 'reasoning')?.text ?? '') === 'Thinking step 1. Step 2.' &&
        (agMsg?.parts.find((p) => p.type === 'reasoning')?.text ?? '') === 'Thinking step 1. Step 2.',
    ],
    [
      'tool-output-available',
      aiMsg?.parts.find((p) => p.type === 'tool')?.state === 'output-available' &&
        agMsg?.parts.find((p) => p.type === 'tool')?.state === 'output-available',
    ],
    [
      'tool-input-parsed',
      isDeepStrictEqual(
        aiMsg?.parts.find((p) => p.type === 'tool')?.input,
        agMsg?.parts.find((p) => p.type === 'tool')?.input,
      ),
    ],
    [
      'assistant-text-exact',
      (aiMsg?.parts.find((p) => p.type === 'text')?.text ?? '') === 'Done! All green.' &&
        (agMsg?.parts.find((p) => p.type === 'text')?.text ?? '') === 'Done! All green.',
    ],
  ];
  const protocolParityPassed = parityChecks.filter(([, ok]) => ok).length;
  const protocolParityDetails = parityChecks.filter(([, ok]) => !ok).map(([k]) => k);

  // 2. SSE zero-regex framing & split invalid UTF-8 recovery
  const readStreamSrc = readFileSync(resolve(repoRoot, 'packages/chat/src/transports/read-stream.ts'), 'utf8');
  const sseZeroRegexFraming = !/\.split\s*\(\s*\//.test(readStreamSrc) && readStreamSrc.includes("indexOf('\\n'");

  const sseChecks: Array<[string, boolean]> = [];
  const enc = new TextEncoder();

  // Helper to build a byte-chunked SSE Response
  const runSseBytes = async (chunks: Uint8Array[], framing: 'sse' | 'ndjson' = 'sse') => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(ch);
        c.close();
      },
    });
    const res = new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    const received: unknown[] = [];
    const texts: string[] = [];
    let errMsg: string | undefined;
    const end = await readStream(res, framing, {
      onText: (t) => texts.push(t),
      onChunk: (v) => received.push(v),
      onError: (m) => {
        errMsg = m;
      },
    });
    return { received, texts, errMsg, end };
  };

  // (a) 4-byte emoji split 1 byte at a time
  {
    const raw = enc.encode('data: {"text":"🚀ok"}\n\n');
    const byteByByte = Array.from(raw, (b) => new Uint8Array([b]));
    const r = await runSseBytes(byteByByte);
    sseChecks.push(['split-4byte-emoji', r.texts.join('') === '🚀ok']);
  }
  // (b) 3-byte Vietnamese UTF-8 split mid-sequence
  {
    const raw = enc.encode('data: {"text":"tiếng Việt ệ"}\n\n');
    const slices = [raw.subarray(0, 18), raw.subarray(18, 21), raw.subarray(21, 27), raw.subarray(27)];
    const r = await runSseBytes(slices);
    sseChecks.push(['split-3byte-utf8', r.texts.join('') === 'tiếng Việt ệ']);
  }
  // (c) Invalid UTF-8 lone continuation & overlong bytes injected mid-stream -> must recover without throwing
  {
    const prefix = enc.encode('data: {"text":"before-');
    const badBytes = new Uint8Array([0xff, 0xfe, 0x80, 0xc0, 0xaf]);
    const suffix = enc.encode('-after"}\n\ndata: {"text":"-next"}\n\n');
    let ok = false;
    try {
      const r = await runSseBytes([prefix, badBytes, suffix]);
      const joined = r.texts.join('');
      ok = joined.includes('before-') && joined.includes('-after') && joined.includes('-next');
    } catch {
      ok = false;
    }
    sseChecks.push(['invalid-utf8-recovery', ok]);
  }
  // (d) CRLF + multi-line data: joining
  {
    const raw = enc.encode('data: {"text":\r\ndata: "multi"}\r\n\r\n');
    const r = await runSseBytes([raw]);
    sseChecks.push(['crlf-multiline-sse', r.texts.join('') === 'multi']);
  }
  // (e) [DONE] stops reading further events
  {
    const raw = enc.encode('data: {"text":"one"}\n\ndata: [DONE]\n\ndata: {"text":"two"}\n\n');
    const r = await runSseBytes([raw]);
    sseChecks.push(['done-sentinel-stops', r.texts.join('') === 'one']);
  }
  // (f) Error chunk short-circuits stream
  {
    const raw = enc.encode('data: {"error":"boom"}\n\ndata: {"text":"ignored"}\n\n');
    const r = await runSseBytes([raw]);
    sseChecks.push(['error-short-circuit', r.errMsg === 'boom' && r.end.error === 'boom' && r.texts.length === 0]);
  }
  // (g) NDJSON framing with split chunks
  {
    const raw = enc.encode('{"text":"a"}\n{"text":"b"}\n');
    const r = await runSseBytes([raw.subarray(0, 8), raw.subarray(8)]);
    const rNd = await runSseBytes([raw.subarray(0, 8), raw.subarray(8)], 'ndjson');
    sseChecks.push(['ndjson-split-framing', r.texts.length === 0 && rNd.texts.join('') === 'ab']);
  }

  // SSE 5,000-event throughput benchmark
  const sse5kPayload = enc.encode(
    Array.from({ length: 5000 }, (_, i) => `data: {"type":"text-delta","id":"p1","delta":"t${i} "}\n\n`).join(''),
  );
  const tSse0 = performance.now();
  const sseChunkSize = 4096;
  const sse5kChunks: Uint8Array[] = [];
  for (let off = 0; off < sse5kPayload.length; off += sseChunkSize) {
    sse5kChunks.push(sse5kPayload.subarray(off, Math.min(sse5kPayload.length, off + sseChunkSize)));
  }
  const r5k = await runSseBytes(sse5kChunks);
  const sse5kEventsWallMs = round2(performance.now() - tSse0);
  sseChecks.push(['sse-5k-complete', r5k.received.length === 5000]);

  const sseUtf8Passed = sseChecks.filter(([, ok]) => ok).length;
  const sseUtf8Failures = sseChecks.filter(([, ok]) => !ok).map(([k]) => k);

  // 3. Structural sharing purity + reduceChatBatch equivalence + compactChatHistory
  let immutabilityPassed = true;
  let structuralSharingPassed = true;
  {
    let s0 = chatReducer(initialChatState, { type: 'user-message', id: 'u0', text: 'first' });
    s0 = chatReducer(s0, { type: 'text-delta', messageId: 'a0', partId: 'p0', delta: 'hello' });
    s0 = chatReducer(s0, { type: 'run-finish' });
    const snapBefore = structuredClone(s0);
    const prevMsg0 = s0.messages[0];
    const prevMsg1 = s0.messages[1];

    let s1 = chatReducer(s0, { type: 'user-message', id: 'u1', text: 'second' });
    s1 = chatReducer(s1, { type: 'text-delta', messageId: 'a1', partId: 'p1', delta: 'world' });
    s1 = chatReducer(s1, { type: 'tool-start', messageId: 'a1', toolCallId: 't1', toolName: 'ls' });
    const prevTextPart = s1.messages[3]?.parts[0];
    const s2 = chatReducer(s1, { type: 'tool-input-delta', toolCallId: 't1', delta: '{"a":1}' });

    if (!isDeepStrictEqual(s0, snapBefore)) immutabilityPassed = false;
    if (s1.messages[0] !== prevMsg0 || s1.messages[1] !== prevMsg1) structuralSharingPassed = false;
    if (s2.messages[3]?.parts[0] !== prevTextPart) structuralSharingPassed = false;
  }

  const batchEquivTotal = 20;
  let batchEquivPassed = 0;
  for (let seed = 0; seed < batchEquivTotal; seed += 1) {
    const rng = mulberry32(9001 + seed * 17);
    const actions: ChatAction[] = [
      { type: 'user-message', id: `u-${seed}`, text: `prompt ${seed}` },
      { type: 'run-start', runId: `run-${seed}` },
    ];
    const msgId = `a-${seed}`;
    let toolSeq = 0;
    const openTools: string[] = [];
    const steps = 60 + Math.floor(rng() * 140);
    for (let k = 0; k < steps; k += 1) {
      const r = rng();
      if (r < 0.45) {
        actions.push({ type: 'text-delta', messageId: msgId, partId: 'p-main', delta: `w${k} ` });
      } else if (r < 0.65) {
        actions.push({ type: 'reasoning-delta', messageId: msgId, partId: 'r-main', delta: `r${k} ` });
      } else if (r < 0.78) {
        const tc = `tc-${seed}-${toolSeq++}`;
        openTools.push(tc);
        actions.push({ type: 'tool-start', messageId: msgId, toolCallId: tc, toolName: 'exec' });
        actions.push({ type: 'tool-input-delta', toolCallId: tc, delta: '{"k":' });
        actions.push({ type: 'tool-input-delta', toolCallId: tc, delta: `${k}}` });
      } else if (r < 0.9 && openTools.length > 0) {
        const tc = openTools.shift()!;
        actions.push({ type: 'tool-input', toolCallId: tc });
        actions.push({ type: 'tool-output', toolCallId: tc, output: { ok: true, k } });
      } else {
        actions.push({ type: 'data', messageId: msgId, name: 'metric', id: `d-${k % 4}`, data: { k } });
      }
    }
    actions.push({ type: 'run-finish' });

    const seqState = actions.reduce((st, a) => chatReducer(st, a), initialChatState);
    const batchState = reduceChatBatch(initialChatState, actions);
    if (isDeepStrictEqual(batchState, seqState)) batchEquivPassed += 1;
  }

  let compactionPassed = true;
  {
    let st = initialChatState;
    for (let i = 0; i < 60; i += 1) {
      st = chatReducer(st, { type: 'user-message', id: `cu-${i}`, text: 'q'.repeat(500) });
      st = chatReducer(st, { type: 'text-delta', messageId: `ca-${i}`, partId: `cp-${i}`, delta: 'a'.repeat(5000) });
      st = chatReducer(st, { type: 'run-finish' });
    }
    const beforeLen = st.messages.length;
    const compacted = compactChatHistory(st, { maxMessages: 10, maxTotalChars: 20_000 });
    compactionPassed =
      st.messages.length === beforeLen &&
      compacted.messages.length <= 10 &&
      compacted.messages.length >= 2 &&
      compacted.messages.at(-1)?.id === 'ca-59';
  }

  return {
    protocolParityPassed,
    protocolParityTotal: parityChecks.length,
    protocolParityDetails,
    sseZeroRegexFraming,
    sseUtf8Passed,
    sseUtf8Total: sseChecks.length,
    sseUtf8Failures,
    sse5kEventsWallMs,
    immutabilityPassed,
    structuralSharingPassed,
    batchEquivPassed,
    batchEquivTotal,
    compactionPassed,
  };
}

export function probeWasmFootprintAndBoundary(repoRoot: string): WasmFootprintAndBoundaryProbe {
  const wasmPath = resolve(repoRoot, 'packages/markdown/wasm/agul_markdown.wasm');
  const wasmFileExists = existsSync(wasmPath);
  let wasmBytes = 0;
  let wasmImportsCount = 999;
  let wasmExports: string[] = [];
  let wasmRequiredExportsPresent = false;
  let wasmLinearMemoryBytes = 0;

  if (wasmFileExists) {
    const buf = readFileSync(wasmPath);
    wasmBytes = buf.length;
    const mod = new WebAssembly.Module(buf);
    wasmImportsCount = WebAssembly.Module.imports(mod).length;
    wasmExports = WebAssembly.Module.exports(mod).map((e) => e.name);
    wasmRequiredExportsPresent = ['memory', 'md_state_init', 'md_scan_chunk'].every((e) => wasmExports.includes(e));
    if (wasmImportsCount === 0) {
      const inst = new WebAssembly.Instance(mod, {});
      const mem = inst.exports.memory as WebAssembly.Memory | undefined;
      wasmLinearMemoryBytes = mem ? mem.buffer.byteLength : 0;
    }
  }

  // Verify singleton shared runtime across 20 concurrent WASM parsers
  const scannerSrc = readFileSync(resolve(repoRoot, 'packages/markdown/src/scanner-wasm.ts'), 'utf8');
  const singletonCodePattern =
    scannerSrc.includes('let sharedRuntime') && scannerSrc.includes('getSharedRuntime()');

  forceGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const parsers = Array.from({ length: 20 }, () => new IncrementalMarkdownParser({ backend: 'wasm' }));
  for (let i = 0; i < parsers.length; i += 1) {
    parsers[i]!.push(`# Agent ${i}\n\nStreaming **token** output for instance ${i}.\n`);
    parsers[i]!.end();
  }
  const allWasm = parsers.every((p) => p.backend === 'wasm' && p.getBlocks().length >= 2);
  forceGc();
  const heapAfter = process.memoryUsage().heapUsed;
  const singleton20HeapDeltaMb = round3(Math.max(0, (heapAfter - heapBefore) / (1024 * 1024)));
  const singleton20InstancesShared = singletonCodePattern && allWasm && singleton20HeapDeltaMb < 8;

  // Zero runtime deps hygiene across core/chat/markdown
  const zeroRuntimeDepsChecks = ['packages/markdown', 'packages/chat', 'packages/core'].map((rel) => {
    const pkg = JSON.parse(readFileSync(resolve(repoRoot, rel, 'package.json'), 'utf8')) as {
      name: string;
      dependencies?: Record<string, string>;
    };
    const deps = Object.keys(pkg.dependencies ?? {});
    return { pkg: pkg.name, passed: deps.length === 0, deps };
  });

  // Static import boundary check for packages/chat/src
  const chatSrcDir = resolve(repoRoot, 'packages/chat/src');
  const chatBoundaryViolations: string[] = [];
  for (const file of walkSourceFiles(chatSrcDir)) {
    const rel = file.slice(chatSrcDir.length + 1);
    const reactAllowed = rel.startsWith('react/') || rel === 'react.ts';
    const content = readFileSync(file, 'utf8');
    for (const m of content.matchAll(/(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/g)) {
      const spec = m[1]!;
      if (!spec.startsWith('./') && !spec.startsWith('../') && !(reactAllowed && spec === 'react')) {
        chatBoundaryViolations.push(`${rel} -> ${spec}`);
      }
    }
  }
  for (const entry of ['index.ts', 'text.ts']) {
    const entrySrc = readFileSync(join(chatSrcDir, entry), 'utf8');
    if (/['"]\.\/react/.test(entrySrc)) {
      chatBoundaryViolations.push(`${entry} imports ./react`);
    }
  }

  // Static import boundary check for packages/markdown/src
  const mdSrcDir = resolve(repoRoot, 'packages/markdown/src');
  const markdownBoundaryViolations: string[] = [];
  for (const file of walkSourceFiles(mdSrcDir)) {
    const rel = file.slice(mdSrcDir.length + 1);
    const content = readFileSync(file, 'utf8');
    for (const m of content.matchAll(/(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/g)) {
      const spec = m[1]!;
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        markdownBoundaryViolations.push(`${rel} -> ${spec}`);
      }
    }
  }

  return {
    wasmFileExists,
    wasmBytes,
    wasmImportsCount,
    wasmExports,
    wasmRequiredExportsPresent,
    wasmLinearMemoryBytes,
    wasmLinearMemoryMb: round3(wasmLinearMemoryBytes / (1024 * 1024)),
    singleton20InstancesShared,
    singleton20HeapDeltaMb,
    zeroRuntimeDepsChecks,
    chatBoundaryClean: chatBoundaryViolations.length === 0,
    chatBoundaryViolations,
    markdownBoundaryClean: markdownBoundaryViolations.length === 0,
    markdownBoundaryViolations,
  };
}

export function probeSecurityAndHostile(repoRoot: string): SecurityAndHostileProbe {
  // 1. Static React unsafe DOM injection audit
  const reactCompDir = resolve(repoRoot, 'packages/react/src/components');
  const reactDangerPatternsFound: string[] = [];
  const dangerRe = /\b(dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write)\b|\beval\s*\(/g;
  for (const file of walkSourceFiles(reactCompDir)) {
    const content = readFileSync(file, 'utf8');
    for (const m of content.matchAll(dangerRe)) {
      reactDangerPatternsFound.push(`${file.slice(reactCompDir.length + 1)}:${m[0]}`);
    }
  }

  // 2. Raw HTML / XSS vectors in WASM & JS parsers
  const rawHtmlVectors = [
    '<script>alert(1)</script>',
    '<SCRIPT SRC="https://evil.example/x.js"></SCRIPT>',
    '<img src=x onerror=alert(1)>',
    '<svg onload=alert(1)>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<object data="javascript:alert(1)"></object>',
    '<embed src="javascript:alert(1)">',
    '<body onload=alert(1)>',
    '<details open ontoggle=alert(1)>',
    '<math><mtext><script>alert(1)</script></mtext></math>',
    '<style>body{background:url(javascript:alert(1))}</style>',
    '<a href="javascript:alert(1)">click</a>',
    '<form action="https://evil.example"><input name="tok"></form>',
    '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
    '<link rel="stylesheet" href="javascript:alert(1)">',
    '<!-- <script>alert(1)</script> -->',
  ];
  let rawHtmlVectorsPassed = 0;
  const rawHtmlFailures: string[] = [];
  for (const payload of rawHtmlVectors) {
    const wasmBlocks = parseFull(payload, { backend: 'wasm' });
    const jsBlocks = parseFull(payload, { backend: 'js' });
    const hasCustom = (bs: readonly MarkdownBlock[]) => bs.some((b) => b.kind === 'custom-tag');
    const inlineNodes = parseInline(payload);
    const hasLink = inlineNodes.some((n) => n.type === 'link');
    if (!hasCustom(wasmBlocks) && !hasCustom(jsBlocks) && !hasLink) {
      rawHtmlVectorsPassed += 1;
    } else {
      rawHtmlFailures.push(payload);
    }
  }

  // 3. URL scheme sanitization corpus (hostile + safe)
  const urlCases: Array<{ label: string; url: string; expectSafe: boolean }> = [
    // Hostile URLs — MUST be rejected (null)
    { label: 'javascript-basic', url: 'javascript:alert(1)', expectSafe: false },
    { label: 'javascript-upper', url: 'JAVASCRIPT:alert(1)', expectSafe: false },
    { label: 'javascript-mixed', url: 'JaVaScRiPt:alert(1)', expectSafe: false },
    { label: 'javascript-leading-space', url: '   javascript:alert(1)', expectSafe: false },
    { label: 'javascript-tab', url: 'java\tscript:alert(1)', expectSafe: false },
    { label: 'javascript-newline', url: 'java\nscript:alert(1)', expectSafe: false },
    { label: 'javascript-cr', url: 'java\rscript:alert(1)', expectSafe: false },
    { label: 'javascript-nul', url: 'java\x00script:alert(1)', expectSafe: false },
    { label: 'control-prefix', url: '\x01javascript:alert(1)', expectSafe: false },
    { label: 'javascript-entity-dec-colon', url: 'javascript&#58;alert(1)', expectSafe: false },
    { label: 'javascript-entity-hex-colon', url: 'javascript&#x3a;alert(1)', expectSafe: false },
    { label: 'javascript-entity-named-colon', url: 'javascript&colon;alert(1)', expectSafe: false },
    { label: 'javascript-entity-j', url: '&#106;avascript:alert(1)', expectSafe: false },
    { label: 'javascript-nbsp-obfuscation', url: 'java\u00a0script:alert(1)', expectSafe: false },
    { label: 'javascript-zwsp-obfuscation', url: '\u200bjavascript:alert(1)', expectSafe: false },
    { label: 'data-html', url: 'data:text/html,<script>alert(1)</script>', expectSafe: false },
    { label: 'data-base64', url: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==', expectSafe: false },
    { label: 'vbscript', url: 'vbscript:msgbox(1)', expectSafe: false },
    { label: 'protocol-relative', url: '//evil.example/phish', expectSafe: false },
    { label: 'triple-slash', url: '///evil.example/phish', expectSafe: false },
    { label: 'file-scheme', url: 'file:///etc/passwd', expectSafe: false },
    { label: 'blob-scheme', url: 'blob:https://example.com/123', expectSafe: false },
    // Safe URLs — MUST be accepted (non-null)
    { label: 'https-safe', url: 'https://example.com/path?a=1#b', expectSafe: true },
    { label: 'http-safe', url: 'http://localhost:3000/api', expectSafe: true },
    { label: 'mailto-safe', url: 'mailto:security@example.com', expectSafe: true },
    { label: 'root-relative', url: '/docs/getting-started', expectSafe: true },
    { label: 'hash-anchor', url: '#section-1', expectSafe: true },
    { label: 'dot-relative', url: './relative/file.md', expectSafe: true },
    { label: 'parent-relative', url: '../parent/file.md', expectSafe: true },
    { label: 'relative-colon-after-slash', url: 'docs/v1:draft', expectSafe: true },
  ];

  let urlVectorsPassed = 0;
  const urlFailures: string[] = [];
  for (const tc of urlCases) {
    const sanitized = sanitizeUrl(tc.url);
    const inlined = parseInline(`[click](${tc.url})`);
    const hasLinkNode = inlined.some((n) => n.type === 'link');
    const ok = tc.expectSafe ? sanitized !== null && hasLinkNode : sanitized === null && !hasLinkNode;
    if (ok) {
      urlVectorsPassed += 1;
    } else {
      urlFailures.push(`${tc.label} (expected=${tc.expectSafe ? 'safe' : 'blocked'}, got=${String(sanitized)})`);
    }
  }

  // 4. Custom tag allowlist & attribute hygiene
  const customChecks: Array<[string, boolean]> = [];
  {
    const bs = parseFull('<thinking>plan</thinking>\n\n<artifact id="a1" type="code">x</artifact>\n\n<cite ref="1">src</cite>');
    customChecks.push(['allow-thinking', bs.some((b) => b.kind === 'custom-tag' && b.tag === 'thinking')]);
    customChecks.push(['allow-artifact', bs.some((b) => b.kind === 'custom-tag' && b.tag === 'artifact' && b.attrs.id === 'a1')]);
    customChecks.push(['allow-cite', bs.some((b) => b.kind === 'custom-tag' && b.tag === 'cite')]);
  }
  for (const disallowed of ['evil-tag', 'script', 'iframe', 'style', 'form', 'input', 'svg', 'object']) {
    const bs = parseFull(`<${disallowed} id="x">body</${disallowed}>`);
    customChecks.push([`block-${disallowed}`, !bs.some((b) => b.kind === 'custom-tag')]);
  }
  {
    const customAllowed = parseFull('<plan step="1">ok</plan>\n\n<thinking>no</thinking>', {
      allowedCustomTags: ['plan'],
    });
    customChecks.push(['custom-allowlist-accepts-plan', customAllowed.some((b) => b.kind === 'custom-tag' && b.tag === 'plan')]);
    customChecks.push([
      'custom-allowlist-blocks-thinking',
      !customAllowed.some((b) => b.kind === 'custom-tag' && b.tag === 'thinking'),
    ]);
  }
  // Event-handler & prototype-pollution attribute hygiene on allowed custom tags
  {
    const bs = parseFull(
      '<thinking id="safe" onclick="alert(1)" onerror=\'x\' onload="y" __proto__="bad" constructor="bad" prototype="bad">ok</thinking>',
    );
    const tag = bs.find((b) => b.kind === 'custom-tag');
    const attrs = tag && tag.kind === 'custom-tag' ? tag.attrs : {};
    customChecks.push(['attr-keeps-safe-id', attrs.id === 'safe']);
    customChecks.push(['attr-strips-onclick', !Object.hasOwn(attrs, 'onclick')]);
    customChecks.push(['attr-strips-onerror', !Object.hasOwn(attrs, 'onerror')]);
    customChecks.push(['attr-strips-onload', !Object.hasOwn(attrs, 'onload')]);
    customChecks.push(['attr-blocks-proto', !Object.hasOwn(attrs, '__proto__') && !('polluted' in ({} as Record<string, unknown>))]);
    customChecks.push(['attr-blocks-constructor-prototype', !Object.hasOwn(attrs, 'constructor') && !Object.hasOwn(attrs, 'prototype')]);
  }
  {
    const bs = parseFull('<thinking>unclosed multiline\nstill open');
    const tag = bs.find((b) => b.kind === 'custom-tag');
    customChecks.push(['unclosed-custom-tag-closes-on-end', Boolean(tag && tag.closed)]);
  }
  const customTagChecksPassed = customChecks.filter(([, ok]) => ok).length;
  const customTagFailures = customChecks.filter(([, ok]) => !ok).map(([k]) => k);

  // 5. 10,000-deep nesting + 5 MB single line + unclosed fences safety (WASM + JS)
  const tHostile0 = performance.now();
  const deepInput = `${'> '.repeat(10_000)}deep quote\n\n${'- '.repeat(10_000)}deep list\n\n`;
  let nesting10kWasmSafe = false;
  let nesting10kJsSafe = false;
  let maxObservedNestingDepth = 0;

  const checkNesting = (backend: 'wasm' | 'js'): boolean => {
    try {
      const blocks = parseFull(deepInput, { backend });
      for (const b of blocks) {
        if (b.kind === 'blockquote') {
          maxObservedNestingDepth = Math.max(maxObservedNestingDepth, b.depth);
          if (b.depth > MAX_NESTING_DEPTH) return false;
        }
        if (b.kind === 'list') {
          for (const it of b.items) {
            maxObservedNestingDepth = Math.max(maxObservedNestingDepth, it.depth);
            if (it.depth > MAX_NESTING_DEPTH) return false;
          }
        }
      }
      return blocks.length > 0;
    } catch {
      return false;
    }
  };
  nesting10kWasmSafe = checkNesting('wasm');
  nesting10kJsSafe = checkNesting('js');

  const fiveMbChunks = Array.from({ length: 1280 }, () => 'a'.repeat(4096)); // 5 MiB single line
  let maxObservedSoftWrapBytes = 0;
  const checkFiveMb = (backend: 'wasm' | 'js'): boolean => {
    try {
      const p = new IncrementalMarkdownParser({ backend });
      for (const ch of fiveMbChunks) p.push(ch);
      p.end();
      const blocks = p.getBlocks();
      if (blocks.length === 0) return false;
      for (const b of blocks) {
        if (b.kind === 'paragraph') {
          const byteLen = Buffer.byteLength(b.text, 'utf8');
          maxObservedSoftWrapBytes = Math.max(maxObservedSoftWrapBytes, byteLen);
          if (byteLen > MAX_LINE_BYTES) return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  };
  const fiveMbLineWasmSafe = checkFiveMb('wasm');
  const fiveMbLineJsSafe = checkFiveMb('js');

  let unclosedFenceSafe = false;
  try {
    const f1 = parseFull('```ts\nconst x = 1;\n', { backend: 'wasm' });
    const f2 = parseFull('~~~py\npass\n', { backend: 'js' });
    unclosedFenceSafe =
      f1.some((b) => b.kind === 'code' && b.closed) && f2.some((b) => b.kind === 'code' && b.closed);
  } catch {
    unclosedFenceSafe = false;
  }
  const hostileMicroWallMs = round2(performance.now() - tHostile0);

  return {
    reactDangerPatternsFound,
    rawHtmlVectorsPassed,
    rawHtmlVectorsTotal: rawHtmlVectors.length,
    rawHtmlFailures,
    urlVectorsPassed,
    urlVectorsTotal: urlCases.length,
    urlFailures,
    customTagChecksPassed,
    customTagChecksTotal: customChecks.length,
    customTagFailures,
    nesting10kWasmSafe,
    nesting10kJsSafe,
    maxObservedNestingDepth,
    fiveMbLineWasmSafe,
    fiveMbLineJsSafe,
    maxObservedSoftWrapBytes,
    unclosedFenceSafe,
    hostileMicroWallMs,
  };
}

export async function probeEngineeringQuality(repoRoot: string): Promise<EngineeringQualityProbe> {
  const gateDefs = [
    { name: 'build', command: 'npm run build' },
    { name: 'typecheck', command: 'npm run typecheck' },
    { name: 'lint', command: 'npm run lint' },
    { name: 'verify-pack', command: 'npm run verify-pack' },
  ];

  const gates: EngineeringQualityProbe['gates'] = [];
  for (const g of gateDefs) {
    const t0 = performance.now();
    const res = spawnSync(g.command, {
      cwd: repoRoot,
      shell: true,
      encoding: 'utf8',
      timeout: 180_000,
    });
    gates.push({
      name: g.name,
      command: g.command,
      passed: res.status === 0,
      durationMs: round2(performance.now() - t0),
      exitCode: res.status ?? 1,
    });
  }

  // Live workspace test execution & exact test count extraction
  const testRes = spawnSync('npm run test', {
    cwd: repoRoot,
    shell: true,
    encoding: 'utf8',
    timeout: 180_000,
  });
  const testCommandPassed = testRes.status === 0;
  const combinedOut = `${testRes.stdout ?? ''}\n${testRes.stderr ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '');
  const byPkg: Record<string, { filesPassed: number; filesTotal: number; testsPassed: number; testsTotal: number }> = {};

  for (const line of combinedOut.split(/\r?\n/)) {
    const mFiles = line.match(/^([^:]+):test:\s+Test Files\s+(\d+)\s+passed\s+\((\d+)\)/);
    if (mFiles) {
      const pkg = mFiles[1]!.trim();
      byPkg[pkg] = {
        ...(byPkg[pkg] ?? { filesPassed: 0, filesTotal: 0, testsPassed: 0, testsTotal: 0 }),
        filesPassed: Number(mFiles[2]),
        filesTotal: Number(mFiles[3]),
      };
    }
    const mTests = line.match(/^([^:]+):test:\s+Tests\s+(\d+)\s+passed\s+\((\d+)\)/);
    if (mTests) {
      const pkg = mTests[1]!.trim();
      byPkg[pkg] = {
        ...(byPkg[pkg] ?? { filesPassed: 0, filesTotal: 0, testsPassed: 0, testsTotal: 0 }),
        testsPassed: Number(mTests[2]),
        testsTotal: Number(mTests[3]),
      };
    }
  }

  let testFilesPassed = 0;
  let testFilesTotal = 0;
  let testsPassed = 0;
  let testsTotal = 0;
  for (const v of Object.values(byPkg)) {
    testFilesPassed += v.filesPassed;
    testFilesTotal += v.filesTotal;
    testsPassed += v.testsPassed;
    testsTotal += v.testsTotal;
  }

  const liveBundleSizes = await measureBundleSizes(repoRoot);
  const resultsDir = resolve(repoRoot, 'bench/results');
  const parserCompare =
    existsSync(resultsDir) && readdirSync(resultsDir).some((f) => f.endsWith('-parser-compare.json'));

  return {
    gates,
    testCommandPassed,
    testFilesPassed,
    testFilesTotal,
    testsPassed,
    testsTotal,
    workspaceTests: byPkg,
    liveBundleSizes,
    artifactsPresent: {
      leanProof: existsSync(resolve(repoRoot, 'packages/markdown/proofs/IncrementalEquiv.lean')),
      wasmBinary: existsSync(resolve(repoRoot, 'packages/markdown/wasm/agul_markdown.wasm')),
      parserCompare,
    },
  };
}

export async function runAllProbes(repoRoot: string): Promise<AllProbesResult> {
  console.error('[axis-scoring] probe 1/5: parser fuzz equivalence, Hermes JS fallback & Lean 4 check...');
  const parserEquivAndLean = probeParserEquivAndLean(repoRoot);
  console.error('[axis-scoring] probe 2/5: chat state structural sharing, batch equiv, protocol parity & SSE UTF-8...');
  const chatStateAndTransport = await probeChatStateAndTransport(repoRoot);
  console.error('[axis-scoring] probe 3/5: WASM singleton memory footprint, zero-import & dependency boundaries...');
  const wasmFootprintAndBoundary = probeWasmFootprintAndBoundary(repoRoot);
  console.error('[axis-scoring] probe 4/5: hostile security (XSS, URL schemes, custom tags, 10k nesting, 5MB line)...');
  const securityAndHostile = probeSecurityAndHostile(repoRoot);
  console.error('[axis-scoring] probe 5/5: monorepo build/typecheck/lint/verify-pack, tests & live bundle sizes...');
  const engineeringQuality = await probeEngineeringQuality(repoRoot);
  return {
    parserEquivAndLean,
    chatStateAndTransport,
    wasmFootprintAndBoundary,
    securityAndHostile,
    engineeringQuality,
  };
}
