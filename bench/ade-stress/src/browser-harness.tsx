import React, { Profiler, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { OperationPage } from '../../../packages/core/dist/index.js';
import { AgulRuntimeProvider, agulHttp, ChatView, type AgulRuntime } from '../../../packages/react/dist/index.js';
import { encodeHostileUtf8SseChunks, encodeProtocolEvents, encodeSseFrame, type ProtocolVariant, type SyntheticEvent } from './protocols.js';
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
import { round3, summarizeArray, type SummaryStats } from './stats.js';

export interface BrowserBenchConfig {
  scenario: ScenarioId;
  protocol: ProtocolVariant;
  seed: number;
  /** Target tokens/sec (0 = max speed). */
  rate: number;
  /** Scale factor for browser DOM stress (defaults to full stream with frame-paced chunks). */
  scale: number;
  /** Max wall time in ms before graceful abort so O(n^2) baselines never hang Chrome. */
  timeoutMs: number;
}

export interface BrowserScenarioMetrics {
  scenario: ScenarioId;
  protocol: ProtocolVariant;
  seed: number;
  tokensStreamed: number;
  eventsStreamed: number;
  timedOut: boolean;
  wallMs: number;
  timeToFirstRenderMs: number;
  timeToFinalRenderMs: number;
  frameTimeMs: SummaryStats;
  droppedFrames60Hz: number;
  droppedFrames120Hz: number;
  totalFrames: number;
  longTasksOver50ms: number;
  longTasksOver100ms: number;
  maxLongTaskMs: number;
  inputLatencyMs: SummaryStats;
  reactCommits: number;
  reactCommitsPerSec: number;
  rerenderedComponentsPerToken: number;
  xssTriggered: boolean;
}

function makeChatPage(id: string, protocol: ProtocolVariant): OperationPage {
  return {
    operationId: id,
    label: `ADE Bench ${id}`,
    kind: 'chat',
    group: 'bench',
    path: `/bench/${id}`,
    method: 'post',
    apiEndpoint: `/bench/${id}`,
    parameters: [],
    decidedBy: 'spec',
    stream: protocol === 'ai-sdk' ? 'ai-sdk' : 'ag-ui',
    chat: {
      messageField: 'message',
    },
  } as OperationPage;
}

function buildBrowserGenerator(cfg: BrowserBenchConfig): Array<Generator<SyntheticEvent>> {
  const s = cfg.scale;
  switch (cfg.scenario) {
    case 's1-long-reply':
      // Stream 1M tokens in browser (chunked at 20 tokens/SSE frame so network serialization doesn't dominate UI work)
      return [generateLongReply(cfg.seed, Math.max(2000, Math.round(1_000_000 * s)), 20, 's1')];
    case 's2-multi-file-edit':
      return [generateMultiFileEdit(cfg.seed, Math.max(5, Math.round(500 * s)), 512)];
    case 's3-tool-storm':
      return [generateToolStorm(cfg.seed, Math.max(40, Math.round(10_000 * s)), Math.min(200, Math.max(10, Math.round(200 * s))))];
    case 's4-multi-agent':
      return generateMultiAgentStreams(cfg.seed, 20, Math.max(500, Math.round(10_000 * s)), 10);
    case 's5-hostile-input':
      return [generateHostileInput(cfg.seed)];
    case 's6-marathon':
      return [generateMarathon(cfg.seed, Math.max(20_000, Math.round(10_000_000 * s)), 100, 100)];
    case 's7-mobile-profile':
      return [generateMobileProfile(cfg.seed, Math.max(2000, Math.round(200_000 * s)), 10)];
  }
}

function createSyntheticFetch(
  generators: Array<Generator<SyntheticEvent>>,
  cfg: BrowserBenchConfig,
  counters: {
    tokens: number;
    events: number;
    lastTokenAt: number;
    firstTokenAt: number;
    timedOut: boolean;
    streamStartAt: number;
    activeStreams: number;
    triggerNextTurn: (endpointIndex: number) => void;
    onAllDone: () => void;
  },
): typeof fetch {
  const byEndpoint = new Map<string, { idx: number; gen: Generator<SyntheticEvent>; done: boolean }>();
  generators.forEach((gen, idx) => {
    byEndpoint.set(`/bench/agent-${idx}`, { idx, gen, done: false });
  });

  const mime = 'text/event-stream';

  return (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const key = urlStr.replace(/^https?:\/\/[^/]+/, '');
    const slot = byEndpoint.get(key) ?? byEndpoint.values().next().value!;
    counters.activeStreams += 1;
    if (counters.streamStartAt === 0) counters.streamStartAt = performance.now();

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const batchStart = performance.now();
        const sliceBudgetMs = 4;
        let emittedInSlice = 0;

        while (performance.now() - batchStart < sliceBudgetMs) {
          if (performance.now() - counters.streamStartAt > cfg.timeoutMs) {
            counters.timedOut = true;
            slot.done = true;
            const endPayload = cfg.protocol === 'ai-sdk' ? { type: 'finish' } : { type: 'RUN_FINISHED' };
            controller.enqueue(encodeSseFrame(endPayload));
            controller.close();
            counters.activeStreams -= 1;
            if (counters.activeStreams === 0) counters.onAllDone();
            return;
          }

          const next = slot.gen.next();
          if (next.done) {
            slot.done = true;
            controller.close();
            counters.activeStreams -= 1;
            if (counters.activeStreams === 0) counters.onAllDone();
            return;
          }

          const ev = next.value;
          if (ev.kind === 'user-turn') continue;
          if (ev.kind === 'raw-utf8-bytes') {
            for (const c of encodeHostileUtf8SseChunks(cfg.protocol, ev.messageId, ev.partId)) {
              controller.enqueue(c);
            }
            continue;
          }

          const payloads = encodeProtocolEvents(ev, cfg.protocol);
          for (const p of payloads) {
            controller.enqueue(encodeSseFrame(p));
            counters.events += 1;
            emittedInSlice += 1;
          }
          if (ev.kind === 'text-delta' || ev.kind === 'tool-input-delta') {
            const now = performance.now();
            if (counters.firstTokenAt === 0) counters.firstTokenAt = now;
            counters.lastTokenAt = now;
            counters.tokens += ev.tokens ?? 1;
          }

          // Multi-turn scenarios (e.g. s6-marathon) close one HTTP response on run-finish and immediately kick off the next turn
          if (ev.kind === 'run-finish') {
            controller.close();
            counters.activeStreams -= 1;
            // Peek ahead by scheduling next turn if generator still has turns (marathon has 100 turns)
            if (cfg.scenario === 's6-marathon') {
              counters.triggerNextTurn(slot.idx);
              return;
            }
            slot.done = true;
            if (counters.activeStreams === 0) counters.onAllDone();
            return;
          }

          if (cfg.rate > 0 && counters.tokens > 0) {
            const elapsedSec = (performance.now() - counters.streamStartAt) / 1000;
            const expectedSec = counters.tokens / cfg.rate;
            if (expectedSec > elapsedSec + 0.004) {
              await new Promise((r) => setTimeout(r, Math.min(16, (expectedSec - elapsedSec) * 1000)));
              break;
            }
          }

          if (emittedInSlice >= 64) break;
        }
        await new Promise((r) => setTimeout(r, 0));
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'x-vercel-ai-ui-message-stream': 'v1',
      },
    });
  }) as typeof fetch;
}

function BenchApp({
  cfg,
  onComplete,
}: {
  cfg: BrowserBenchConfig;
  onComplete: (metrics: BrowserScenarioMetrics) => void;
}) {
  const generators = useMemo(() => buildBrowserGenerator(cfg), [cfg]);
  const agentCount = generators.length;
  const pages = useMemo(
    () => Array.from({ length: agentCount }, (_, i) => makeChatPage(`agent-${i}`, cfg.protocol)),
    [agentCount, cfg.protocol],
  );

  const metricsRef = useRef({
    tokens: 0,
    events: 0,
    firstTokenAt: 0,
    lastTokenAt: 0,
    firstRenderAt: 0,
    lastCommitAt: 0,
    streamStartAt: 0,
    timedOut: false,
    activeStreams: 0,
    commits: 0,
    rerenderedNodes: 0,
    frameTimes: [] as number[],
    longTasks: [] as number[],
    inputLatencies: [] as number[],
    done: false,
  });

  const finishRef = useRef<() => void>(() => {});
  finishRef.current = () => {
    const m = metricsRef.current;
    if (m.done) return;
    m.done = true;
    // Wait two animation frames after the last token so final commit is captured
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const wallMs = round3(performance.now() - m.streamStartAt);
        const frameStats = summarizeArray(m.frameTimes);
        let dropped60 = 0;
        let dropped120 = 0;
        for (const ft of m.frameTimes) {
          if (ft > 16.7) dropped60 += Math.max(1, Math.floor(ft / 16.67) - 1);
          if (ft > 8.33) dropped120 += Math.max(1, Math.floor(ft / 8.33) - 1);
        }
        let over50 = 0;
        let over100 = 0;
        let maxLt = 0;
        for (const lt of m.longTasks) {
          if (lt > 50) over50 += 1;
          if (lt > 100) over100 += 1;
          if (lt > maxLt) maxLt = lt;
        }
        const elapsedSec = Math.max(0.001, wallMs / 1000);
        const tokens = Math.max(1, m.tokens);
        const xssTriggered = Boolean((window as unknown as { __AGUL_XSS__?: unknown }).__AGUL_XSS__);

        onComplete({
          scenario: cfg.scenario,
          protocol: cfg.protocol,
          seed: cfg.seed,
          tokensStreamed: m.tokens,
          eventsStreamed: m.events,
          timedOut: m.timedOut,
          wallMs,
          timeToFirstRenderMs: m.firstRenderAt > 0 && m.firstTokenAt > 0 ? round3(Math.max(0, m.firstRenderAt - m.firstTokenAt)) : 0,
          timeToFinalRenderMs: m.lastCommitAt > 0 && m.lastTokenAt > 0 ? round3(Math.max(0, m.lastCommitAt - m.lastTokenAt)) : 0,
          frameTimeMs: frameStats,
          droppedFrames60Hz: dropped60,
          droppedFrames120Hz: dropped120,
          totalFrames: m.frameTimes.length,
          longTasksOver50ms: over50,
          longTasksOver100ms: over100,
          maxLongTaskMs: round3(maxLt),
          inputLatencyMs: summarizeArray(m.inputLatencies),
          reactCommits: m.commits,
          reactCommitsPerSec: round3(m.commits / elapsedSec),
          rerenderedComponentsPerToken: round3(m.rerenderedNodes / tokens),
          xssTriggered,
        });
      });
    });
  };

  const syntheticFetch = useMemo(
    () =>
      createSyntheticFetch(generators, cfg, {
        get tokens() { return metricsRef.current.tokens; },
        set tokens(v) { metricsRef.current.tokens = v; },
        get events() { return metricsRef.current.events; },
        set events(v) { metricsRef.current.events = v; },
        get firstTokenAt() { return metricsRef.current.firstTokenAt; },
        set firstTokenAt(v) { metricsRef.current.firstTokenAt = v; },
        get lastTokenAt() { return metricsRef.current.lastTokenAt; },
        set lastTokenAt(v) { metricsRef.current.lastTokenAt = v; },
        get timedOut() { return metricsRef.current.timedOut; },
        set timedOut(v) { metricsRef.current.timedOut = v; },
        get streamStartAt() { return metricsRef.current.streamStartAt; },
        set streamStartAt(v) { metricsRef.current.streamStartAt = v; },
        get activeStreams() { return metricsRef.current.activeStreams; },
        set activeStreams(v) { metricsRef.current.activeStreams = v; },
        triggerNextTurn: (idx: number) => {
          setTimeout(() => {
            if (metricsRef.current.done) return;
            const inputs = document.querySelectorAll<HTMLTextAreaElement>('[data-testid="agul-chat-input"]');
            const buttons = document.querySelectorAll<HTMLButtonElement>('[data-testid="agul-chat-send"]');
            const input = inputs[idx];
            const btn = buttons[idx];
            if (!input || !btn) {
              finishRef.current();
              return;
            }
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(input, `Continue marathon turn`);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            setTimeout(() => btn.click(), 10);
          }, 10);
        },
        onAllDone: () => finishRef.current(),
      }),
    [generators, cfg],
  );

  // Measure rAF frame times, Long Tasks, and synthetic input latency while streaming
  useEffect(() => {
    let alive = true;
    let lastRaf = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      if (!alive || metricsRef.current.done) return;
      const dt = now - lastRaf;
      lastRaf = now;
      if (metricsRef.current.streamStartAt > 0 && dt < 60_000) {
        metricsRef.current.frameTimes.push(dt);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    let observer: PerformanceObserver | undefined;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          metricsRef.current.longTasks.push(entry.duration);
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      // Browser without longtask API
    }

    // Periodically dispatch synthetic input event into the first ChatView textarea to measure input latency
    const inputTimer = setInterval(() => {
      if (!alive || metricsRef.current.done || metricsRef.current.streamStartAt === 0) return;
      const el = document.querySelector<HTMLTextAreaElement>('[data-testid="agul-chat-input"]');
      if (!el) return;
      const t0 = performance.now();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      requestAnimationFrame(() => {
        metricsRef.current.inputLatencies.push(performance.now() - t0);
      });
    }, 100);

    // Kick off all mounted ChatViews after mount
    const startTimer = setTimeout(() => {
      const inputs = document.querySelectorAll<HTMLTextAreaElement>('[data-testid="agul-chat-input"]');
      const buttons = document.querySelectorAll<HTMLButtonElement>('[data-testid="agul-chat-send"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      inputs.forEach((input, idx) => {
        setter?.call(input, `Start benchmark ${cfg.scenario} #${idx}`);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      setTimeout(() => {
        buttons.forEach((btn) => btn.click());
      }, 20);
    }, 50);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      clearInterval(inputTimer);
      clearTimeout(startTimer);
      observer?.disconnect();
    };
  }, [cfg.scenario]);

  const onRender: React.ProfilerOnRenderCallback = () => {
    const m = metricsRef.current;
    m.commits += 1;
    m.rerenderedNodes += 1;
    const now = performance.now();
    m.lastCommitAt = now;
    if (m.firstRenderAt === 0 && m.firstTokenAt > 0) {
      m.firstRenderAt = now;
    }
  };

  const runtime: AgulRuntime = useMemo(
    () => ({
      baseUrl: 'https://bench.local',
      schemas: {},
      http: agulHttp,
      routeBase: '',
      fetch: syntheticFetch as AgulRuntime['fetch'],
    }),
    [syntheticFetch],
  );

  return (
    <AgulRuntimeProvider value={runtime}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: agentCount > 1 ? 'repeat(4, minmax(260px, 1fr))' : '1fr',
          gap: 12,
          padding: 12,
        }}
      >
        {pages.map((page) => (
          <Profiler key={page.operationId} id={page.operationId} onRender={onRender}>
            <ChatView page={page} />
          </Profiler>
        ))}
      </div>
    </AgulRuntimeProvider>
  );
}

function HarnessHost() {
  const [cfg, setCfg] = useState<BrowserBenchConfig | null>(null);
  const resolverRef = useRef<((res: BrowserScenarioMetrics) => void) | null>(null);

  useEffect(() => {
    (window as unknown as {
      __RUN_ADE_BENCH__?: (c: BrowserBenchConfig) => Promise<BrowserScenarioMetrics>;
      __CLEAR_ADE_BENCH__?: () => Promise<void>;
    }).__RUN_ADE_BENCH__ = (nextCfg: BrowserBenchConfig) => {
      (window as unknown as { __AGUL_XSS__?: unknown }).__AGUL_XSS__ = undefined;
      return new Promise<BrowserScenarioMetrics>((resolve) => {
        resolverRef.current = resolve;
        setCfg({ ...nextCfg });
      });
    };
    (window as unknown as { __CLEAR_ADE_BENCH__?: () => Promise<void> }).__CLEAR_ADE_BENCH__ = () =>
      new Promise<void>((resolve) => {
        setCfg(null);
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
  }, []);

  if (!cfg) return <div id="bench-idle">idle</div>;
  return (
    <BenchApp
      key={`${cfg.scenario}-${cfg.protocol}-${cfg.seed}-${Date.now()}`}
      cfg={cfg}
      onComplete={(res) => {
        const fn = resolverRef.current;
        resolverRef.current = null;
        fn?.(res);
      }}
    />
  );
}

const rootEl = document.getElementById('root')!;
createRoot(rootEl).render(<HarnessHost />);
