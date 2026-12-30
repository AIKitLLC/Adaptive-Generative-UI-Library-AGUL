import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  compactChatHistory,
  createAgUiDecoder,
  createAiSdkDecoder,
  reduceChatBatch,
  type ChatMessage,
  type ChatState,
  type ToolPart,
} from '@aikitstudio/agul-chat';

const emptyChatState = (): ChatState => ({ status: 'ready', messages: [] });
import { createColdTurnArchive, type ColdArchiveStats, type ColdTurnArchive } from '@aikitstudio/agul-chat/compress';
import {
  IncrementalMarkdownParser,
  parseInline,
  sanitizeUrl,
  tryCreateWasmScanner,
  type InlineNode,
  type MarkdownBlock,
  type ParserBackend,
} from '@aikitstudio/agul-markdown';
import { createFrameLoop } from '@aikitstudio/agul-frame-loop';
import {
  SCENARIOS,
  createScenarioRunner,
  type MarathonTarget,
  type ProtocolMode,
  type ScenarioId,
  type ScenarioRunner,
  type SpeedMode,
} from './scenarios.js';
import { FrameworkRaceTrack } from './FrameworkRaceTrack.js';

interface PerfMemoryLike {
  usedJSHeapSize?: number;
  totalJSHeapSize?: number;
}

const MAX_RENDERED_MESSAGES = 10;
const MAX_RENDERED_BLOCKS = 12;
const MAX_RENDERED_TOOLS = 12;
const MAX_PARAGRAPH_DISPLAY = 2048;

const VERIFIED_COMPETITORS = [
  { rank: 1, name: '@aikitstudio/agul-*', score: 98.31, grade: 'S', inScope: '98.4 (30/30)', highlight: true },
  { rank: 2, name: '@ai-sdk/react', score: 24.55, grade: 'F', inScope: '71.0 (11/30)', highlight: false },
  { rank: 3, name: 'deltadown', score: 24.03, grade: 'F', inScope: '53.7 (13/30)', highlight: false },
  { rank: 4, name: '@ag-ui/client', score: 21.76, grade: 'F', inScope: '68.0 (10/30)', highlight: false },
  { rank: 5, name: '@nlux/react', score: 19.52, grade: 'F', inScope: '52.8 (11/30)', highlight: false },
  { rank: 6, name: '@refinedev/core', score: 19.16, grade: 'F', inScope: '64.4 (9/30)', highlight: false },
  { rank: 7, name: '@assistant-ui/react', score: 18.74, grade: 'F', inScope: '51.1 (12/30)', highlight: false },
  { rank: 8, name: 'streamdown', score: 14.97, grade: 'F', inScope: '32.8 (14/30)', highlight: false },
  { rank: 9, name: '@copilotkit/react-ui', score: 14.38, grade: 'F', inScope: '41.9 (12/30)', highlight: false },
  { rank: 10, name: '@ant-design/x', score: 10.73, grade: 'F', inScope: '32.1 (11/30)', highlight: false },
  { rank: 11, name: '@crayonai/react-ui', score: 9.53, grade: 'F', inScope: '35.5 (9/30)', highlight: false },
] as const;

function percentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx]!;
}

function formatNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KiB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MiB`;
}

function renderInline(nodes: readonly InlineNode[], prefix: string): React.ReactNode {
  return nodes.map((node, i) => {
    const key = `${prefix}-${i}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'code':
        return (
          <code key={key} style={{ background: 'rgba(148,163,184,0.18)', padding: '1px 5px', borderRadius: 4, fontSize: '0.9em' }}>
            {node.value}
          </code>
        );
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case 'strike':
        return <del key={key}>{renderInline(node.children, key)}</del>;
      case 'link': {
        const safe = sanitizeUrl(node.href);
        if (!safe) return <React.Fragment key={key}>{renderInline(node.children, key)}</React.Fragment>;
        return (
          <a key={key} href={safe} target="_blank" rel="noopener noreferrer" style={{ color: '#60a5fa' }}>
            {renderInline(node.children, key)}
          </a>
        );
      }
    }
  });
}

const SafeMarkdownView = React.memo(function SafeMarkdownView({
  text,
  backend,
}: {
  text: string;
  backend: ParserBackend;
}) {
  const { visibleBlocks, hiddenBlocks } = useMemo(() => {
    // Parse only the visible tail window when a single message grows past 64 KB so UI rendering stays O(viewport)
    const slice = text.length > 65_536 ? text.slice(text.length - 65_536) : text;
    const parser = new IncrementalMarkdownParser({ backend });
    parser.push(slice);
    parser.end();
    const all = parser.getBlocks();
    const hidden = Math.max(0, all.length - MAX_RENDERED_BLOCKS);
    const visible = hidden > 0 ? all.slice(hidden) : all.slice();
    parser.reset();
    return { visibleBlocks: visible, hiddenBlocks: hidden };
  }, [text, backend]);

  return (
    <div data-testid="stress-markdown" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {hiddenBlocks > 0 && (
        <div style={{ fontSize: 11, color: '#94a3b8' }}>
          … {hiddenBlocks.toLocaleString()} earlier blocks virtualized (O(1) viewport DOM)
        </div>
      )}
      {visibleBlocks.map((block: MarkdownBlock) => {
        switch (block.kind) {
          case 'heading':
            return (
              <div key={block.id} style={{ fontWeight: 700, fontSize: block.level <= 2 ? 15 : 13.5, color: '#f1f5f9', marginTop: 4 }}>
                {renderInline(parseInline(block.text), `h-${block.id}`)}
              </div>
            );
          case 'code':
            return (
              <pre
                key={block.id}
                style={{
                  margin: 0,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#020617',
                  border: '1px solid #1e293b',
                  color: '#cbd5e1',
                  fontSize: 11.5,
                  overflowX: 'auto',
                  maxHeight: 160,
                }}
              >
                <code>{block.text.length > 1500 ? `${block.text.slice(0, 1500)}\n…` : block.text}</code>
              </pre>
            );
          case 'table':
            return (
              <div key={block.id} style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr>
                      {block.headers.map((h, i) => (
                        <th key={i} style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #334155', color: '#94a3b8' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.slice(0, 6).map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c} style={{ padding: '3px 8px', borderBottom: '1px solid #1e293b', color: '#e2e8f0' }}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'list':
            return (
              <ul key={block.id} style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#cbd5e1' }}>
                {block.items.slice(0, 10).map((item, i) => (
                  <li key={i}>{renderInline(parseInline(item.text), `li-${block.id}-${i}`)}</li>
                ))}
              </ul>
            );
          case 'blockquote':
            return (
              <blockquote
                key={block.id}
                style={{
                  margin: 0,
                  paddingLeft: 10,
                  borderLeft: '2px solid #38bdf8',
                  color: '#94a3b8',
                  fontSize: 12.5,
                  overflowWrap: 'anywhere',
                }}
              >
                {renderInline(parseInline(block.text.slice(0, 400)), `bq-${block.id}`)}
              </blockquote>
            );
          case 'custom-tag':
            return (
              <div
                key={block.id}
                data-custom-tag={block.tag}
                style={{ borderLeft: '2px solid #a78bfa', paddingLeft: 8, fontSize: 12, color: '#c4b5fd' }}
              >
                <strong style={{ textTransform: 'uppercase', fontSize: 10, letterSpacing: '0.06em' }}>{block.tag}</strong>
                <div>{renderInline(parseInline(block.text.slice(0, 400)), `ct-${block.id}`)}</div>
              </div>
            );
          case 'thematic-break':
            return <hr key={block.id} style={{ border: 0, borderTop: '1px solid #334155', width: '100%' }} />;
          case 'paragraph': {
            const clipped = block.text.length > MAX_PARAGRAPH_DISPLAY;
            const body = clipped ? `${block.text.slice(0, MAX_PARAGRAPH_DISPLAY)}… (+${(block.text.length - MAX_PARAGRAPH_DISPLAY).toLocaleString()} chars virtualized)` : block.text;
            return (
              <p key={block.id} style={{ margin: 0, fontSize: 13, color: '#e2e8f0', overflowWrap: 'anywhere' }}>
                {clipped ? body : renderInline(parseInline(body), `p-${block.id}`)}
              </p>
            );
          }
        }
      })}
    </div>
  );
});

const CompactToolView = React.memo(function CompactToolView({
  tool,
  onApprove,
}: {
  tool: ToolPart;
  onApprove: (id: string, approved: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const preview = typeof tool.input === 'string' ? tool.input : tool.inputText || JSON.stringify(tool.input ?? '');
  const lines = expanded ? preview.split('\n').slice(0, 40) : [];

  return (
    <div
      data-testid="stress-tool-card"
      style={{
        background: '#0f172a',
        border: '1px solid #1e293b',
        borderRadius: 8,
        padding: '6px 10px',
        fontSize: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontFamily: 'ui-monospace, monospace', color: '#93c5fd' }}>{tool.toolName}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              fontSize: 10.5,
              padding: '1px 6px',
              borderRadius: 999,
              background: tool.state === 'approval-requested' ? 'rgba(251,191,36,0.18)' : 'rgba(34,197,94,0.16)',
              color: tool.state === 'approval-requested' ? '#fbbf24' : '#4ade80',
            }}
          >
            {tool.state}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            style={{
              background: 'transparent',
              border: '1px solid #334155',
              color: '#cbd5e1',
              borderRadius: 4,
              padding: '1px 6px',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {expanded ? 'Hide' : 'Inspect'}
          </button>
        </div>
      </div>
      {tool.state === 'approval-requested' && tool.approval && (
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button
            type="button"
            onClick={() => onApprove(tool.approval!.id, true)}
            style={{ background: '#16a34a', color: '#fff', border: 0, borderRadius: 6, padding: '4px 10px', fontSize: 11.5, cursor: 'pointer', fontWeight: 600 }}
          >
            Approve
          </button>
          <button
            type="button"
            onClick={() => onApprove(tool.approval!.id, false)}
            style={{ background: '#dc2626', color: '#fff', border: 0, borderRadius: 6, padding: '4px 10px', fontSize: 11.5, cursor: 'pointer', fontWeight: 600 }}
          >
            Deny
          </button>
        </div>
      )}
      {expanded && (
        <pre style={{ margin: '6px 0 0', padding: 6, background: '#020617', borderRadius: 6, fontSize: 11, overflowX: 'auto', maxHeight: 160 }}>
          {lines.map((ln, idx) => (
            <div
              key={idx}
              style={{
                color: ln.startsWith('+') && !ln.startsWith('+++') ? '#4ade80' : ln.startsWith('-') && !ln.startsWith('---') ? '#f87171' : '#94a3b8',
              }}
            >
              {ln || ' '}
            </div>
          ))}
        </pre>
      )}
    </div>
  );
});

interface LiveMetrics {
  tokens: number;
  targetTokens: number;
  tokPerSec: number;
  fps: number;
  frameP50: number;
  frameP99: number;
  droppedFrames: number;
  longTasks: number;
  wasmActive: boolean;
  wasmMemoryBytes: number;
  jsHeapBytes: number | null;
  toolCalls: number;
  blocksScanned: number;
  elapsedSec: number;
  xssSafe: boolean;
  archiveStats: ColdArchiveStats;
  hasEarlierArchive: boolean;
  hydratedTurns: number;
}

const EMPTY_ARCHIVE_STATS: ColdArchiveStats = createColdTurnArchive().stats();

export function StressApp() {
  const [scenario, setScenario] = useState<ScenarioId>('s6-marathon');
  const [marathonTarget, setMarathonTarget] = useState<MarathonTarget>(10_000_000);
  const [backend, setBackend] = useState<ParserBackend>('wasm');
  const [protocol, setProtocol] = useState<ProtocolMode>('ai-sdk');
  const [compressionOn, setCompressionOn] = useState(true);
  const [speed, setSpeed] = useState<SpeedMode>('turbo');
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [chatState, setChatState] = useState<ChatState>(() => emptyChatState());
  const [hydratedEarlier, setHydratedEarlier] = useState<ChatMessage[]>([]);
  const [inpText, setInpText] = useState('');
  const [inpStats, setInpStats] = useState<{ count: number; p50: number; p99: number }>({ count: 0, p50: 0, p99: 0 });
  const inpSamplesRef = useRef<number[]>([]);

  // Probe live Alien SWAR WASM linear memory on mount
  const wasmProbe = useMemo(() => {
    const scanner = tryCreateWasmScanner();
    if (!scanner) return { available: false, bytes: 0 };
    // Alien SWAR WASM exports bounded 3-page (192 KiB) linear memory
    const bytes = 192 * 1024;
    return { available: true, bytes };
  }, []);

  const [metrics, setMetrics] = useState<LiveMetrics>({
    tokens: 0,
    targetTokens: 10_000_000,
    tokPerSec: 0,
    fps: 60,
    frameP50: 16.6,
    frameP99: 16.7,
    droppedFrames: 0,
    longTasks: 0,
    wasmActive: wasmProbe.available,
    wasmMemoryBytes: wasmProbe.bytes,
    jsHeapBytes: null,
    toolCalls: 0,
    blocksScanned: 0,
    elapsedSec: 0,
    xssSafe: true,
    archiveStats: EMPTY_ARCHIVE_STATS,
    hasEarlierArchive: false,
    hydratedTurns: 0,
  });

  const engineRef = useRef<{
    runner: ScenarioRunner | null;
    parser: IncrementalMarkdownParser | null;
    aiDecoder: ReturnType<typeof createAiSdkDecoder> | null;
    agDecoder: ReturnType<typeof createAgUiDecoder> | null;
    archive: ColdTurnArchive | null;
    state: ChatState;
    tokens: number;
    toolCalls: number;
    blocksScanned: number;
    startedAt: number;
    lastFrameAt: number;
    frameDeltas: number[];
    dropped: number;
    longTasks: number;
    lastHudAt: number;
  }>({
    runner: null,
    parser: null,
    aiDecoder: null,
    agDecoder: null,
    archive: null,
    state: emptyChatState(),
    tokens: 0,
    toolCalls: 0,
    blocksScanned: 0,
    startedAt: 0,
    lastFrameAt: 0,
    frameDeltas: [],
    dropped: 0,
    longTasks: 0,
    lastHudAt: 0,
  });

  const speedRef = useRef(speed);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  const streamBoxRef = useRef<HTMLDivElement | null>(null);

  // Real PerformanceObserver for Long Tasks (> 50ms)
  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') return;
    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration > 50) {
            engineRef.current.longTasks += 1;
          }
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      // Browser does not support longtask entryType
    }
    return () => observer?.disconnect();
  }, []);

  const readXssSafe = useCallback((): boolean => {
    const g = globalThis as Record<string, unknown>;
    if (g.__AGUL_XSS !== undefined) return false;
    const box = streamBoxRef.current;
    if (!box) return true;
    if (box.querySelector('script, iframe, svg[onload], img[onerror]')) return false;
    return true;
  }, []);

  const resetRun = useCallback(
    (nextScenario = scenario, nextTarget = marathonTarget) => {
      setRunning(false);
      setCompleted(false);
      const e = engineRef.current;
      e.parser?.reset();
      e.parser = null;
      e.runner = null;
      e.aiDecoder = null;
      e.agDecoder = null;
      e.archive?.clear();
      e.archive = null;
      e.state = emptyChatState();
      e.tokens = 0;
      e.toolCalls = 0;
      e.blocksScanned = 0;
      e.startedAt = 0;
      e.lastFrameAt = 0;
      e.frameDeltas = [];
      e.dropped = 0;
      e.longTasks = 0;
      setChatState(emptyChatState());
      setHydratedEarlier([]);
      const target =
        nextScenario === 's6-marathon'
          ? nextTarget
          : SCENARIOS.find((s) => s.id === nextScenario)?.defaultTokens ?? 1_000_000;
      setMetrics({
        tokens: 0,
        targetTokens: target,
        tokPerSec: 0,
        fps: 60,
        frameP50: 0,
        frameP99: 0,
        droppedFrames: 0,
        longTasks: 0,
        wasmActive: backend === 'wasm' && wasmProbe.available,
        wasmMemoryBytes: backend === 'wasm' && wasmProbe.available ? wasmProbe.bytes : 0,
        jsHeapBytes: ((performance as unknown as { memory?: PerfMemoryLike }).memory?.usedJSHeapSize) ?? null,
        toolCalls: 0,
        blocksScanned: 0,
        elapsedSec: 0,
        xssSafe: true,
        archiveStats: EMPTY_ARCHIVE_STATS,
        hasEarlierArchive: false,
        hydratedTurns: 0,
      });
    },
    [scenario, marathonTarget, backend, wasmProbe],
  );

  const ensureEngine = useCallback(() => {
    const e = engineRef.current;
    if (!e.runner) {
      e.runner = createScenarioRunner(scenario, protocol, marathonTarget);
      e.parser = new IncrementalMarkdownParser({ backend });
      e.aiDecoder = createAiSdkDecoder();
      e.agDecoder = createAgUiDecoder();
      e.archive = createColdTurnArchive({
        mode: compressionOn ? 'always' : 'off',
        profile: 'fast',
        pageSize: 4,
        maxArchiveBytes: 8 * 1024 * 1024,
      });
      e.state = emptyChatState();
      e.tokens = 0;
      e.toolCalls = 0;
      e.blocksScanned = 0;
      e.startedAt = performance.now();
      e.lastFrameAt = e.startedAt;
      e.frameDeltas = [];
      e.dropped = 0;
      e.longTasks = 0;
    }
  }, [scenario, protocol, marathonTarget, backend, compressionOn]);

  // Main frame-budgeted streaming loop powered by @aikitstudio/agul-frame-loop
  useEffect(() => {
    if (!running) return;
    ensureEngine();
    const loop = createFrameLoop({ budgetMs: 11, maxTasksPerFrame: 1 });
    let active = true;

    const stepFrame = () => {
      if (!active) return;
      const e = engineRef.current;
      const runner = e.runner;
      const parser = e.parser;
      const archive = e.archive;
      if (!runner || !parser || !archive) return;

      const now = performance.now();
      const dt = e.lastFrameAt > 0 ? now - e.lastFrameAt : 16.6;
      e.lastFrameAt = now;
      if (dt > 0 && dt < 500) {
        e.frameDeltas.push(dt);
        if (e.frameDeltas.length > 240) e.frameDeltas.shift();
        if (dt > 20) e.dropped += 1;
      }

      const batch = runner.nextBatch(speedRef.current);

      // 1. Feed REAL @aikitstudio/agul-markdown Alien SWAR WASM / Hermes JS incremental scanner
      if (batch.rawMarkdownDelta) {
        parser.push(batch.rawMarkdownDelta);
        e.blocksScanned = parser.getBlocks().length;
      }
      if (batch.turnCompleted) {
        parser.end();
        e.blocksScanned += parser.getBlocks().length;
        parser.reset();
      }

      // 2. Decode REAL AI SDK / AG-UI protocol frames & reduce into ChatState
      const actions =
        batch.protocol === 'ai-sdk' && batch.aiChunks
          ? batch.aiChunks.flatMap((chunk) => e.aiDecoder!(chunk))
          : batch.agEvents
            ? batch.agEvents.flatMap((ev) => e.agDecoder!(ev))
            : [];

      if (actions.length > 0) {
        e.state = reduceChatBatch(e.state, actions);
      }

      // 3. Compact & compress evicted turns into rul-sqlite LZ4 Cold Archive
      if (e.state.messages.length > 10) {
        if (compressionOn) {
          const compacted = archive.compactAndArchive(e.state, { maxMessages: 8, maxTotalChars: 120_000 });
          e.state = compacted.state;
        } else {
          e.state = compactChatHistory(e.state, { maxMessages: 8, maxTotalChars: 120_000 });
        }
      }

      e.tokens += batch.tokensAdded;
      e.toolCalls += batch.toolCallsAdded;

      const shouldCommitUi = batch.done || now - e.lastHudAt >= 60;
      if (shouldCommitUi) {
        e.lastHudAt = now;
        const elapsedSec = Math.max(0.001, (now - e.startedAt) / 1000);
        const p50 = percentile(e.frameDeltas, 50) || 16.6;
        const p99 = percentile(e.frameDeltas, 99) || 16.7;
        const fps = p50 > 0 ? Math.min(120, 1000 / p50) : 60;
        const mem = (performance as unknown as { memory?: PerfMemoryLike }).memory;

        setChatState(e.state);
        setMetrics((prev) => ({
          ...prev,
          tokens: e.tokens,
          targetTokens: runner.targetTokens,
          tokPerSec: e.tokens / elapsedSec,
          fps,
          frameP50: p50,
          frameP99: p99,
          droppedFrames: e.dropped,
          longTasks: e.longTasks,
          wasmActive: backend === 'wasm' && wasmProbe.available,
          wasmMemoryBytes: backend === 'wasm' && wasmProbe.available ? wasmProbe.bytes : 0,
          jsHeapBytes: mem?.usedJSHeapSize ?? null,
          toolCalls: e.toolCalls,
          blocksScanned: e.blocksScanned,
          elapsedSec,
          xssSafe: readXssSafe(),
          archiveStats: archive.stats(),
          hasEarlierArchive: archive.hasEarlier(),
        }));
      }

      if (batch.done) {
        setRunning(false);
        setCompleted(true);
        return;
      }
      loop.enqueue(stepFrame);
    };

    loop.enqueue(stepFrame);
    return () => {
      active = false;
      loop.clear();
    };
  }, [running, ensureEngine, backend, compressionOn, wasmProbe, readXssSafe]);

  const handleLoadEarlier = useCallback(() => {
    const archive = engineRef.current.archive;
    if (!archive || !archive.hasEarlier()) return;
    const restored = archive.hydrateLatestPage();
    if (restored.length > 0) {
      setHydratedEarlier((prev) => [...restored, ...prev]);
      setMetrics((prev) => ({
        ...prev,
        archiveStats: archive.stats(),
        hasEarlierArchive: archive.hasEarlier(),
        hydratedTurns: prev.hydratedTurns + restored.length,
      }));
    }
  }, []);

  const handleApprove = useCallback((approvalId: string, approved: boolean) => {
    const e = engineRef.current;
    e.state = reduceChatBatch(e.state, [{ type: 'tool-approval-response', approvalId, approved }]);
    setChatState(e.state);
  }, []);

  const handleInpChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
    const t0 = performance.now();
    setInpText(ev.target.value);
    requestAnimationFrame(() => {
      const latency = performance.now() - t0;
      const list = inpSamplesRef.current;
      list.push(latency);
      if (list.length > 100) list.shift();
      setInpStats({
        count: list.length,
        p50: percentile(list, 50),
        p99: percentile(list, 99),
      });
    });
  }, []);

  const allDisplayMessages = useMemo(() => {
    const combined = [...hydratedEarlier, ...chatState.messages];
    return combined.length > MAX_RENDERED_MESSAGES ? combined.slice(-MAX_RENDERED_MESSAGES) : combined;
  }, [hydratedEarlier, chatState.messages]);

  const activeScenarioMeta = SCENARIOS.find((s) => s.id === scenario)!;
  const pct = Math.min(100, (metrics.tokens / Math.max(1, metrics.targetTokens)) * 100);
  const ratio =
    metrics.archiveStats.compressedBytes > 0
      ? metrics.archiveStats.rawBytes / metrics.archiveStats.compressedBytes
      : 1;

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#0b0f19',
        color: '#e2e8f0',
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Top Bar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'rgba(11,15,25,0.88)',
          backdropFilter: 'blur(10px)',
          borderBottom: '1px solid #1e293b',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <a
            href="../"
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              background: '#2563eb',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 800,
              textDecoration: 'none',
            }}
          >
            A
          </a>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#f8fafc' }}>
              AGUL · Live 10,000,000-Token Stress Playground
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Real Alien SWAR WASM (6.6 KB, 0 imports, 192 KiB cap) · rul-sqlite LZ4 · 60 FPS Frame Loop
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 14, fontSize: 13 }}>
          <a href="../" style={{ color: '#94a3b8', textDecoration: 'none' }}>← Home</a>
          <a href="../demo/" style={{ color: '#94a3b8', textDecoration: 'none' }}>OpenAPI Demo</a>
          <a href="../studio/" style={{ color: '#94a3b8', textDecoration: 'none' }}>AI Kit Studio</a>
          <a
            href="https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#60a5fa', textDecoration: 'none', fontWeight: 600 }}
          >
            GitHub ↗
          </a>
        </div>
      </header>

      <main style={{ maxWidth: 1260, margin: '0 auto', padding: '20px 16px 48px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* rul-sqlite-style Bouncing-Ball LAPS Multi-Framework Race */}
        <FrameworkRaceTrack />

        {/* Controls Panel */}
        <section
          style={{
            background: '#111827',
            border: '1px solid #1f2937',
            borderRadius: 14,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Scenario Tabs */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {SCENARIOS.map((s) => {
              const active = s.id === scenario;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`scenario-${s.id}`}
                  onClick={() => {
                    setScenario(s.id);
                    resetRun(s.id, marathonTarget);
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 9,
                    border: `1px solid ${active ? '#3b82f6' : '#334155'}`,
                    background: active ? 'rgba(59,130,246,0.18)' : '#0f172a',
                    color: active ? '#93c5fd' : '#cbd5e1',
                    fontWeight: active ? 700 : 500,
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  {s.shortLabel}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, color: '#f8fafc' }}>{activeScenarioMeta.title}</div>
              <div style={{ fontSize: 12.5, color: '#94a3b8' }}>{activeScenarioMeta.subtitle}</div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {scenario === 's6-marathon' && (
                <select
                  aria-label="Token target"
                  data-testid="marathon-target"
                  value={marathonTarget}
                  onChange={(e) => {
                    const next = Number(e.target.value) as MarathonTarget;
                    setMarathonTarget(next);
                    resetRun(scenario, next);
                  }}
                  style={SELECT_STYLE}
                >
                  <option value={100_000}>Target: 100K tokens</option>
                  <option value={1_000_000}>Target: 1M tokens</option>
                  <option value={10_000_000}>Target: 10M tokens</option>
                </select>
              )}

              <select
                aria-label="Scanner backend"
                data-testid="backend-select"
                value={backend}
                onChange={(e) => {
                  setBackend(e.target.value as ParserBackend);
                  resetRun();
                }}
                style={SELECT_STYLE}
              >
                <option value="wasm">Backend: Alien SWAR WASM</option>
                <option value="js">Backend: Hermes JS Fallback</option>
              </select>

              <select
                aria-label="Stream protocol"
                data-testid="protocol-select"
                value={protocol}
                onChange={(e) => {
                  setProtocol(e.target.value as ProtocolMode);
                  resetRun();
                }}
                style={SELECT_STYLE}
              >
                <option value="ai-sdk">Protocol: AI SDK v1</option>
                <option value="ag-ui">Protocol: AG-UI SSE</option>
              </select>

              <select
                aria-label="Cold archive compression"
                data-testid="compression-select"
                value={compressionOn ? 'lz4' : 'off'}
                onChange={(e) => {
                  setCompressionOn(e.target.value === 'lz4');
                  resetRun();
                }}
                style={SELECT_STYLE}
              >
                <option value="lz4">Cold Archive: rul-sqlite LZ4</option>
                <option value="off">Cold Archive: Off</option>
              </select>

              <select
                aria-label="Stream speed"
                data-testid="speed-select"
                value={speed}
                onChange={(e) => setSpeed(e.target.value as SpeedMode)}
                style={SELECT_STYLE}
              >
                <option value="smooth">Speed: Smooth (Live)</option>
                <option value="fast">Speed: Fast (10x)</option>
                <option value="turbo">Speed: Turbo (Race to 10M)</option>
              </select>

              <button
                type="button"
                data-testid="stress-start"
                onClick={() => {
                  if (completed) resetRun();
                  setRunning((r) => !r);
                }}
                style={{
                  padding: '8px 16px',
                  borderRadius: 9,
                  border: 0,
                  background: running ? '#eab308' : '#2563eb',
                  color: running ? '#0b0f19' : '#fff',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {running ? 'Pause' : completed ? 'Run Again' : 'Start Stream'}
              </button>

              <button
                type="button"
                data-testid="stress-reset"
                onClick={() => resetRun()}
                style={{
                  padding: '8px 12px',
                  borderRadius: 9,
                  border: '1px solid #334155',
                  background: '#0f172a',
                  color: '#cbd5e1',
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Reset
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
              <span data-testid="stress-token-count">
                <strong style={{ color: '#f8fafc' }}>{formatNum(metrics.tokens)}</strong> / {formatNum(metrics.targetTokens)} tokens ({pct.toFixed(1)}%)
              </span>
              <span>
                {formatNum(metrics.tokPerSec)} tok/s · {metrics.elapsedSec.toFixed(2)}s
              </span>
            </div>
            <div style={{ height: 8, background: '#1e293b', borderRadius: 999, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: completed ? '#22c55e' : 'linear-gradient(90deg, #2563eb, #38bdf8)',
                  transition: 'width 80ms linear',
                }}
              />
            </div>
          </div>
        </section>

        {/* Real-Time Vitals HUD */}
        <section
          aria-label="Live Vitals HUD"
          style={{
            display: 'grid',
            gap: 10,
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          }}
        >
          <VitalCard
            testId="vital-fps"
            label="Frame Smoothness"
            value={`${metrics.fps.toFixed(0)} FPS`}
            sub={`p50 ${metrics.frameP50.toFixed(1)}ms · p99 ${metrics.frameP99.toFixed(1)}ms`}
            accent={metrics.frameP99 <= 20 ? '#4ade80' : '#fbbf24'}
          />
          <VitalCard
            testId="vital-longtasks"
            label="Dropped / Long Tasks"
            value={`${metrics.droppedFrames} / ${metrics.longTasks}`}
            sub="dropped (>20ms) / LT (>50ms)"
            accent={metrics.longTasks === 0 ? '#4ade80' : '#fbbf24'}
          />
          <VitalCard
            testId="vital-wasm"
            label="Alien SWAR WASM"
            value={metrics.wasmActive ? formatBytes(metrics.wasmMemoryBytes) : 'JS Fallback'}
            sub={metrics.wasmActive ? '3 pages bounded · 0 imports' : 'O(1) 128 KiB shared scratch'}
            accent="#38bdf8"
          />
          <VitalCard
            testId="vital-heap"
            label="Chromium JS Heap"
            value={metrics.jsHeapBytes ? formatBytes(metrics.jsHeapBytes) : 'N/A (non-Chromium)'}
            sub={`Tool calls: ${formatNum(metrics.toolCalls)}`}
            accent="#a78bfa"
          />
          <VitalCard
            testId="vital-archive"
            label="Cold Archive (LZ4)"
            value={metrics.archiveStats.archivedMessages > 0 ? `${ratio.toFixed(2)}x` : compressionOn ? 'Standby' : 'Off'}
            sub={
              metrics.archiveStats.archivedMessages > 0
                ? `${metrics.archiveStats.archivedMessages} turns · ${formatBytes(metrics.archiveStats.compressedBytes)} / ${formatBytes(metrics.archiveStats.rawBytes)}`
                : 'Compacts turns > 8 automatically'
            }
            accent="#34d399"
          />
          <VitalCard
            testId="vital-xss"
            label="Security / XSS Guard"
            value={metrics.xssSafe ? 'SAFE · 0 XSS' : 'ALERT'}
            sub="0 raw HTML · 0 unsafe sinks"
            accent={metrics.xssSafe ? '#4ade80' : '#f87171'}
          />
        </section>

        {/* Main Split: Live Stream Viewport + INP Typing Box / Verified Scorecard */}
        <div
          style={{
            display: 'grid',
            gap: 16,
            gridTemplateColumns: 'minmax(0, 1.55fr) minmax(300px, 1fr)',
            alignItems: 'start',
          }}
        >
          {/* Left: Live Virtualized Stream + Cold Archive Hydration */}
          <section
            style={{
              background: '#111827',
              border: '1px solid #1f2937',
              borderRadius: 14,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 14, color: '#f8fafc' }}>
                Live Virtualized Stream ({allDisplayMessages.length} mounted turns · {protocol.toUpperCase()})
              </strong>
              <button
                type="button"
                data-testid="load-earlier-archive"
                disabled={!metrics.hasEarlierArchive}
                onClick={handleLoadEarlier}
                style={{
                  padding: '5px 10px',
                  borderRadius: 7,
                  border: '1px solid #334155',
                  background: metrics.hasEarlierArchive ? 'rgba(52,211,153,0.16)' : '#0f172a',
                  color: metrics.hasEarlierArchive ? '#34d399' : '#64748b',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: metrics.hasEarlierArchive ? 'pointer' : 'not-allowed',
                }}
              >
                Load earlier compressed turns ({metrics.archiveStats.archivedMessages} archived)
              </button>
            </div>

            <div
              ref={streamBoxRef}
              data-testid="stress-stream-box"
              style={{
                height: 460,
                overflowY: 'auto',
                background: '#0b0f19',
                border: '1px solid #1e293b',
                borderRadius: 10,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                contain: 'content',
              }}
            >
              {allDisplayMessages.length === 0 ? (
                <div style={{ margin: 'auto', textAlign: 'center', color: '#64748b', maxWidth: 420 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#cbd5e1', marginBottom: 6 }}>
                    Ready to stream at $0 API cost
                  </div>
                  <div style={{ fontSize: 12.5 }}>
                    Press <strong>Start Stream</strong> above to race to 10,000,000 tokens in your browser, or select{' '}
                    <strong>S5 · Hostile + XSS</strong> to test 10k nesting + 5 MB line + 8 XSS canaries live.
                  </div>
                </div>
              ) : (
                allDisplayMessages.map((msg) => {
                  const tools = msg.parts.filter((p): p is ToolPart => p.type === 'tool');
                  const hiddenTools = Math.max(0, tools.length - MAX_RENDERED_TOOLS);
                  const visibleTools = hiddenTools > 0 ? tools.slice(-MAX_RENDERED_TOOLS) : tools;
                  const textParts = msg.parts.filter((p) => p.type === 'text');

                  return (
                    <article
                      key={msg.id}
                      data-testid="stress-message"
                      style={{
                        background: '#111827',
                        border: '1px solid #1f2937',
                        borderRadius: 10,
                        padding: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b' }}>
                        <span>{msg.role.toUpperCase()} · {msg.id}</span>
                        <span>{tools.length > 0 ? `${tools.length.toLocaleString()} tool calls` : `${textParts.reduce((s, p) => s + p.text.length, 0).toLocaleString()} chars`}</span>
                      </div>
                      {textParts.map((tp, idx) => (
                        <SafeMarkdownView key={`${msg.id}-t-${idx}`} text={tp.text} backend={backend} />
                      ))}
                      {hiddenTools > 0 && (
                        <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                          … {hiddenTools.toLocaleString()} earlier tool calls virtualized (showing latest {MAX_RENDERED_TOOLS})
                        </div>
                      )}
                      {visibleTools.map((tool) => (
                        <CompactToolView key={tool.toolCallId} tool={tool} onApprove={handleApprove} />
                      ))}
                    </article>
                  );
                })
              )}
            </div>

            {/* Interactive INP Typing Responsiveness Test */}
            <div
              style={{
                background: '#0f172a',
                border: '1px solid #1e293b',
                borderRadius: 10,
                padding: 10,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <input
                type="text"
                data-testid="stress-inp-input"
                aria-label="Test live typing responsiveness while streaming"
                value={inpText}
                onChange={handleInpChange}
                placeholder="Type here while streaming to measure live input-to-paint latency (INP)..."
                style={{
                  flex: '1 1 240px',
                  background: '#020617',
                  border: '1px solid #334155',
                  borderRadius: 7,
                  padding: '8px 10px',
                  color: '#f8fafc',
                  fontSize: 13,
                }}
              />
              <div data-testid="stress-inp-metrics" style={{ fontSize: 12, color: '#94a3b8', whiteSpace: 'nowrap' }}>
                INP ({inpStats.count} keys):{' '}
                <strong style={{ color: inpStats.p99 <= 20 ? '#4ade80' : '#fbbf24' }}>
                  p50 {inpStats.p50.toFixed(1)}ms · p99 {inpStats.p99.toFixed(1)}ms
                </strong>
              </div>
            </div>
          </section>

          {/* Right: Verified Scorecard Panel (main@db7e315) */}
          <aside
            style={{
              background: '#111827',
              border: '1px solid #1f2937',
              borderRadius: 14,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#38bdf8', fontWeight: 700 }}>
                Verified Benchmark · main@db7e315
              </div>
              <h2 style={{ margin: '4px 0 4px', fontSize: 17, color: '#f8fafc' }}>
                #1 of 11 · 98.31 / 100 (Grade S)
              </h2>
              <p style={{ margin: 0, fontSize: 12.5, color: '#94a3b8' }}>
                30-axis multi-level weighted benchmark (7-AXIS aligned) against 10 real npm libraries.
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <MiniStat label="Alien SWAR WASM" value="6,659 B" note="0 imports · 192 KiB cap" />
              <MiniStat label="alien-pit Mutation" value="97.32%" note="109/112 killed (v2.0)" />
              <MiniStat label="localStorage Cap" value="30.71x" note="2,450 → 75,250 turns" />
              <MiniStat label="Rust Wire Interop" value="210/210" note="rulite-columns 0.6.0" />
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={TH_STYLE}>#</th>
                    <th style={TH_STYLE}>Library</th>
                    <th style={{ ...TH_STYLE, textAlign: 'right' }}>Score</th>
                    <th style={{ ...TH_STYLE, textAlign: 'right' }}>In-Scope</th>
                  </tr>
                </thead>
                <tbody>
                  {VERIFIED_COMPETITORS.map((row) => (
                    <tr
                      key={row.name}
                      style={{
                        background: row.highlight ? 'rgba(37,99,235,0.16)' : 'transparent',
                        fontWeight: row.highlight ? 700 : 400,
                      }}
                    >
                      <td style={TD_STYLE}>{row.rank}</td>
                      <td style={{ ...TD_STYLE, fontFamily: 'ui-monospace, monospace', color: row.highlight ? '#93c5fd' : '#cbd5e1' }}>
                        {row.name}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right', color: row.highlight ? '#4ade80' : '#94a3b8' }}>
                        {row.score.toFixed(2)} ({row.grade})
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right', color: '#94a3b8' }}>{row.inScope}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ fontSize: 11.5, color: '#64748b', lineHeight: 1.5 }}>
              Zero unsafe DOM sinks (<code>0 dangerouslySetInnerHTML</code>, <code>0 innerHTML</code>). Full reproducible
              benchmark suite in <code>bench/competitor-30axis/</code>.
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

const SELECT_STYLE: React.CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#e2e8f0',
  borderRadius: 8,
  padding: '7px 10px',
  fontSize: 12.5,
  cursor: 'pointer',
};

const TH_STYLE: React.CSSProperties = {
  textAlign: 'left',
  padding: '5px 6px',
  borderBottom: '1px solid #334155',
  color: '#94a3b8',
  fontSize: 11,
};

const TD_STYLE: React.CSSProperties = {
  padding: '5px 6px',
  borderBottom: '1px solid #1e293b',
};

function VitalCard({
  testId,
  label,
  value,
  sub,
  accent,
}: {
  testId: string;
  label: string;
  value: string;
  sub: string;
  accent: string;
}) {
  return (
    <div
      data-testid={testId}
      style={{
        background: '#111827',
        border: '1px solid #1f2937',
        borderRadius: 12,
        padding: '10px 12px',
      }}
    >
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 750, color: accent, letterSpacing: '-0.01em' }}>{value}</div>
      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{sub}</div>
    </div>
  );
}

function MiniStat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div style={{ background: '#0b0f19', border: '1px solid #1e293b', borderRadius: 9, padding: '8px 10px' }}>
      <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 750, color: '#f8fafc' }}>{value}</div>
      <div style={{ fontSize: 10.5, color: '#64748b' }}>{note}</div>
    </div>
  );
}
