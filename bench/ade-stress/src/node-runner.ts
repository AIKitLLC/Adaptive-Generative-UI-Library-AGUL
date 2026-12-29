import { performance } from 'node:perf_hooks';
import {
  chatReducer,
  compactChatHistory,
  createAgUiDecoder,
  createAiSdkDecoder,
  initialChatState,
  readStream,
  type ChatState,
} from '../../../packages/chat/dist/index.js';
import {
  encodeHostileUtf8SseChunks,
  encodeProtocolEvents,
  type ProtocolVariant,
  type SyntheticEvent,
} from './protocols.js';
import {
  generateHostileInput,
  generateLongReply,
  generateMarathon,
  generateMobileProfile,
  generateMultiAgentStreams,
  generateMultiFileEdit,
  generateToolStorm,
  type ScenarioId,
} from './scenarios.js';
import { ComplexityTracker, round3, StreamingHistogram, type ComplexityWindow, type SummaryStats } from './stats.js';

export interface NodeScenarioResult {
  scenario: ScenarioId;
  protocol: ProtocolVariant;
  runtime: string;
  seed: number;
  tokensProcessed: number;
  eventsProcessed: number;
  timedOut: boolean;
  wallMs: number;
  parseUsPerToken: SummaryStats;
  totalParseMs: number;
  complexity: {
    windows: ComplexityWindow[];
    earlyMeanUs: number;
    lateMeanUs: number;
    lateToEarlyRatio: number;
    isODelta: boolean;
  };
  reducerUsPerEvent: SummaryStats;
  heapBaselineMb: number;
  heapPeakMb: number;
  heapRetainedMb: number;
  heapRetainedDeltaMb: number;
  allocKbPer1kTokens: number;
  utf8SplitCheckPassed?: boolean;
}

export interface NodeRunOptions {
  seed: number;
  scenarios: ScenarioId[];
  protocols: ProtocolVariant[];
  timeoutMs: number;
  scale?: number;
  /** Optional incremental markdown parser hook (baseline has none; populated in Part 2). */
  createParser?: (opts: { forceJs?: boolean }) => {
    push(delta: string): void;
    end(): void;
    reset(): void;
  };
}

function forceGc(): void {
  const gc = (globalThis as unknown as { gc?: () => void }).gc;
  if (typeof gc === 'function') {
    gc();
    gc();
  }
}

function heapMb(): number {
  return process.memoryUsage().heapUsed / (1024 * 1024);
}

async function runHostileUtf8TransportCheck(protocol: ProtocolVariant): Promise<boolean> {
  const chunks = encodeHostileUtf8SseChunks(protocol, 's5-utf8-msg', 's5-utf8-part');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
  const response = new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
  const decode = protocol === 'ai-sdk' ? createAiSdkDecoder({ messageId: 's5-utf8-msg' }) : createAgUiDecoder();
  let state: ChatState = initialChatState;
  await readStream(response, 'sse', {
    onText: () => {},
    onChunk: (val) => {
      for (const action of decode(val)) {
        state = chatReducer(state, action);
      }
    },
  });
  const text = state.messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('');
  return text.includes('🚀') && text.includes('ệ') && text.includes('ok');
}

function buildScenarioStream(scenario: ScenarioId, seed: number, scale: number): Generator<SyntheticEvent> {
  switch (scenario) {
    case 's1-long-reply':
      return generateLongReply(seed, Math.max(1000, Math.round(1_000_000 * scale)), 1, 's1');
    case 's2-multi-file-edit':
      return generateMultiFileEdit(seed, Math.max(5, Math.round(500 * scale)), 128);
    case 's3-tool-storm':
      return generateToolStorm(seed, Math.max(50, Math.round(10_000 * scale)), Math.min(200, Math.max(10, Math.round(200 * scale))));
    case 's5-hostile-input':
      return generateHostileInput(seed);
    case 's6-marathon':
      return generateMarathon(seed, Math.max(10_000, Math.round(10_000_000 * scale)), 100, 10);
    case 's7-mobile-profile':
      return generateMobileProfile(seed, Math.max(2000, Math.round(200_000 * scale)), 4);
    default:
      return generateLongReply(seed, Math.max(1000, Math.round(200_000 * scale)), 2, 's4');
  }
}

interface ScenarioBodyResult {
  tokensProcessed: number;
  eventsProcessed: number;
  totalParseUs: number;
  timedOut: boolean;
  utf8SplitCheckPassed?: boolean;
  heapPeak: number;
  allocBytesAccum: number;
  parseSummary: SummaryStats;
  reducerSummary: SummaryStats;
  complexity: NodeScenarioResult['complexity'];
  wallMs: number;
}

/**
 * Executes the scenario body in its own stack frame so all local temporaries
 * (generators, decoders, parsers, state references) are popped off V8's stack
 * before the caller runs `forceGc()` to measure true post-GC retained heap.
 */
async function executeScenarioBody(
  scenario: ScenarioId,
  protocol: ProtocolVariant,
  opts: NodeRunOptions,
  heapBaseline: number,
  initialHeapBytes: number,
): Promise<ScenarioBodyResult> {
  const scale = opts.scale ?? 1;
  const forceJs = scenario === 's7-mobile-profile';

  let heapPeak = heapBaseline;
  let lastHeapBytes = initialHeapBytes;
  let allocBytesAccum = 0;

  const parseHist = new StreamingHistogram();
  const reducerHist = new StreamingHistogram();

  const expectedTokens =
    scenario === 's6-marathon'
      ? Math.round(10_000_000 * scale)
      : scenario === 's1-long-reply'
        ? Math.round(1_000_000 * scale)
        : Math.round(250_000 * scale);
  const complexity = new ComplexityTracker(expectedTokens, 10);

  let tokensProcessed = 0;
  let eventsProcessed = 0;
  let totalParseUs = 0;
  let timedOut = false;
  let utf8SplitCheckPassed: boolean | undefined;

  const wallStart = performance.now();

  if (scenario === 's4-multi-agent') {
    const agentCount = 20;
    const tokensPerAgent = Math.max(500, Math.round(10_000 * scale));
    const gens = generateMultiAgentStreams(opts.seed, agentCount, tokensPerAgent, 2);
    const states: ChatState[] = Array.from({ length: agentCount }, () => initialChatState);
    const decoders = Array.from({ length: agentCount }, (_, i) =>
      protocol === 'ai-sdk' ? createAiSdkDecoder({ messageId: `s4-agent-${i}-msg` }) : createAgUiDecoder(),
    );
    const parsers = opts.createParser
      ? Array.from({ length: agentCount }, () => opts.createParser!({ forceJs }))
      : null;
    const done = new Uint8Array(agentCount);
    let remaining = agentCount;

    while (remaining > 0) {
      if (performance.now() - wallStart > opts.timeoutMs) {
        timedOut = true;
        break;
      }
      for (let a = 0; a < agentCount; a += 1) {
        if (done[a]) continue;
        const step = gens[a]!.next();
        if (step.done) {
          done[a] = 1;
          remaining -= 1;
          parsers?.[a]?.end();
          continue;
        }
        const ev = step.value;
        if (ev.kind === 'user-turn') {
          const t0 = performance.now();
          states[a] = chatReducer(states[a]!, { type: 'user-message', id: `u-${a}`, text: ev.text });
          reducerHist.record((performance.now() - t0) * 1000);
          eventsProcessed += 1;
          continue;
        }
        const encoded = encodeProtocolEvents(ev, protocol);
        for (const raw of encoded) {
          const tp0 = performance.now();
          const actions = decoders[a]!(raw);
          if (parsers && ev.kind === 'text-delta') parsers[a]!.push(ev.delta);
          const parseUs = (performance.now() - tp0) * 1000;
          const toks = ev.kind === 'text-delta' ? (ev.tokens ?? 1) : 1;
          parseHist.record(parseUs / toks);
          totalParseUs += parseUs;
          complexity.record(parseUs, toks);
          tokensProcessed += ev.kind === 'text-delta' ? toks : 0;

          for (const action of actions) {
            const tr0 = performance.now();
            states[a] = chatReducer(states[a]!, action);
            reducerHist.record((performance.now() - tr0) * 1000);
            eventsProcessed += 1;
          }
        }
      }
      if ((eventsProcessed & 2047) === 0) {
        const cur = process.memoryUsage().heapUsed;
        if (cur > lastHeapBytes) allocBytesAccum += cur - lastHeapBytes;
        lastHeapBytes = cur;
        const mb = cur / (1024 * 1024);
        if (mb > heapPeak) heapPeak = mb;
      }
    }
    // Release references for leak check
    states.length = 0;
    decoders.length = 0;
    parsers?.forEach((p) => p.reset());
  } else {
    let state: ChatState = initialChatState;
    let decoder = protocol === 'ai-sdk' ? createAiSdkDecoder({ messageId: `${scenario}-msg` }) : createAgUiDecoder();
    const parser = opts.createParser ? opts.createParser({ forceJs }) : null;
    const gen = buildScenarioStream(scenario, opts.seed, scale);
    let userTurnIdx = 0;

    for (const ev of gen) {
      if ((eventsProcessed & 1023) === 0) {
        if (performance.now() - wallStart > opts.timeoutMs) {
          timedOut = true;
          break;
        }
        const cur = process.memoryUsage().heapUsed;
        if (cur > lastHeapBytes) allocBytesAccum += cur - lastHeapBytes;
        lastHeapBytes = cur;
        const mb = cur / (1024 * 1024);
        if (mb > heapPeak) heapPeak = mb;
      }

      if (ev.kind === 'user-turn') {
        userTurnIdx += 1;
        // New run in multi-turn marathon resets protocol decoder per HTTP response
        decoder = protocol === 'ai-sdk' ? createAiSdkDecoder({ messageId: `${scenario}-msg-${userTurnIdx}` }) : createAgUiDecoder();
        parser?.reset();
        const tr0 = performance.now();
        state = chatReducer(state, { type: 'user-message', id: `u-${userTurnIdx}`, text: ev.text });
        reducerHist.record((performance.now() - tr0) * 1000);
        eventsProcessed += 1;
        continue;
      }

      if (ev.kind === 'raw-utf8-bytes') {
        utf8SplitCheckPassed = await runHostileUtf8TransportCheck(protocol);
        continue;
      }

      if (ev.kind === 'tool-approval-response' && protocol === 'ag-ui') {
        const tr0 = performance.now();
        state = chatReducer(state, {
          type: 'tool-approval-response',
          approvalId: ev.approvalId,
          approved: ev.approved,
          ...(ev.reason ? { reason: ev.reason } : {}),
          at: Date.now(),
        });
        reducerHist.record((performance.now() - tr0) * 1000);
        eventsProcessed += 1;
        continue;
      }

      const encoded = encodeProtocolEvents(ev, protocol);
      const toks = ev.kind === 'text-delta' || ev.kind === 'tool-input-delta' ? (ev.tokens ?? 1) : 0;

      for (const raw of encoded) {
        const tp0 = performance.now();
        const actions = decoder(raw);
        if (parser && ev.kind === 'text-delta') parser.push(ev.delta);
        const parseUs = (performance.now() - tp0) * 1000;

        if (toks > 0) {
          parseHist.record(parseUs / toks);
          totalParseUs += parseUs;
          complexity.record(parseUs, toks);
          tokensProcessed += toks;
        }

        for (const action of actions) {
          const tr0 = performance.now();
          state = chatReducer(state, action);
          reducerHist.record((performance.now() - tr0) * 1000);
          eventsProcessed += 1;
        }
      }

      // Simulate history window retention for Scenario 6 marathon (keeps state bounded only if virtualization/compaction exists;
      // in baseline, state keeps all messages so we measure true heap behavior!).
      if (ev.kind === 'text-end') parser?.end();
      if (scenario === 's6-marathon' && ev.kind === 'run-finish') {
        state = compactChatHistory(state, { maxMessages: 16, maxTotalChars: 1_500_000 });
      }
    }

    // Clear state to test for memory leaks in decoders / parsers / module caches
    state = initialChatState;
    parser?.reset();
  }

  const wallMs = round3(performance.now() - wallStart);
  const peakNow = heapMb();
  if (peakNow > heapPeak) heapPeak = peakNow;

  return {
    tokensProcessed,
    eventsProcessed,
    totalParseUs,
    timedOut,
    ...(utf8SplitCheckPassed !== undefined ? { utf8SplitCheckPassed } : {}),
    heapPeak,
    allocBytesAccum,
    parseSummary: parseHist.summary(),
    reducerSummary: reducerHist.summary(),
    complexity: complexity.finish(),
    wallMs,
  };
}

async function runSingleScenario(
  scenario: ScenarioId,
  protocol: ProtocolVariant,
  opts: NodeRunOptions,
): Promise<NodeScenarioResult> {
  const forceJs = scenario === 's7-mobile-profile';

  forceGc();
  const initialHeapBytes = process.memoryUsage().heapUsed;
  const heapBaseline = initialHeapBytes / (1024 * 1024);

  const body = await executeScenarioBody(scenario, protocol, opts, heapBaseline, initialHeapBytes);

  forceGc();
  const heapRetained = heapMb();

  const effectiveTokens = Math.max(1, body.tokensProcessed);
  const allocKbPer1kTokens = round3((body.allocBytesAccum / 1024) / (effectiveTokens / 1000));

  return {
    scenario,
    protocol,
    runtime: forceJs ? `node-${process.version}-js-only-hermes-compat` : `node-${process.version}`,
    seed: opts.seed,
    tokensProcessed: body.tokensProcessed,
    eventsProcessed: body.eventsProcessed,
    timedOut: body.timedOut,
    wallMs: body.wallMs,
    parseUsPerToken: body.parseSummary,
    totalParseMs: round3(body.totalParseUs / 1000),
    complexity: body.complexity,
    reducerUsPerEvent: body.reducerSummary,
    heapBaselineMb: round3(heapBaseline),
    heapPeakMb: round3(body.heapPeak),
    heapRetainedMb: round3(heapRetained),
    heapRetainedDeltaMb: round3(Math.max(0, heapRetained - heapBaseline)),
    allocKbPer1kTokens,
    ...(body.utf8SplitCheckPassed !== undefined ? { utf8SplitCheckPassed: body.utf8SplitCheckPassed } : {}),
  };
}

/**
 * Tiny 1-message cold-start warmup for WASM + JS-only parsers and both protocol decoders
 * so one-time V8 JIT compilation is excluded from per-scenario retainedΔ leak measurements.
 */
async function warmNodeRuntime(opts: NodeRunOptions): Promise<void> {
  for (const forceJs of [false, true]) {
    for (const protocol of opts.protocols) {
      const parser = opts.createParser ? opts.createParser({ forceJs }) : null;
      const decoder = protocol === 'ai-sdk' ? createAiSdkDecoder({ messageId: 'warm-msg' }) : createAgUiDecoder();
      let state: ChatState = chatReducer(initialChatState, { type: 'user-message', id: 'warm-u', text: 'warmup' });
      const sample: SyntheticEvent[] = [
        { kind: 'run-start', runId: 'warm-r', messageId: 'warm-msg' },
        { kind: 'text-start', messageId: 'warm-msg', partId: 'warm-p' },
        { kind: 'text-delta', messageId: 'warm-msg', partId: 'warm-p', delta: '# Warmup\n\n- item **bold** `code`\n\n```ts\nconst x = 1;\n```\n', tokens: 12 },
        { kind: 'text-end', messageId: 'warm-msg', partId: 'warm-p' },
        { kind: 'run-finish', runId: 'warm-r' },
      ];
      for (const ev of sample) {
        if (ev.kind === 'text-delta') parser?.push(ev.delta);
        if (ev.kind === 'text-end') parser?.end();
        for (const raw of encodeProtocolEvents(ev, protocol)) {
          for (const action of decoder(raw)) {
            state = chatReducer(state, action);
          }
        }
      }
      parser?.reset();
      state = initialChatState;
    }
  }
  forceGc();
}

export async function runNodeBenchmarks(opts: NodeRunOptions): Promise<NodeScenarioResult[]> {
  await warmNodeRuntime(opts);
  const results: NodeScenarioResult[] = [];
  for (const scenario of opts.scenarios) {
    for (const protocol of opts.protocols) {
      console.error(`[node] running ${scenario} (${protocol})...`);
      const res = await runSingleScenario(scenario, protocol, opts);
      console.error(
        `[node] done ${scenario} (${protocol}): ${res.tokensProcessed.toLocaleString()} tok in ${res.wallMs}ms ` +
          `(parse p99=${res.parseUsPerToken.p99}µs, reducer p99=${res.reducerUsPerEvent.p99}µs, ` +
          `peak=${res.heapPeakMb}MB, retainedΔ=${res.heapRetainedDeltaMb}MB${res.timedOut ? ' TIMED_OUT' : ''})`,
      );
      results.push(res);
    }
  }
  return results;
}
