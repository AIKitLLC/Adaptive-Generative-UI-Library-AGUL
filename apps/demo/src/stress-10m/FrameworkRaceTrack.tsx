import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IncrementalMarkdownParser } from '@aikitstudio/agul-markdown';
import raceDataRaw from './race-benchmark.json';

export interface RaceFrameworkEntry {
  id: string;
  label: string;
  pkg: string;
  version: string;
  color: string;
  isAgul: boolean;
  status: 'ok' | 'crash' | 'timeout';
  unit: 'ms' | 'KB gz';
  samples: number[];
  median: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
  peakHeapMb: number | null;
  tokensPerSec: number | null;
  errorNote: string | null;
}

export interface RaceScenario {
  id: 'S1a' | 'S1' | 'S6' | 'S5' | 'S3' | 'Bundle';
  shortLabel: string;
  title: string;
  description: string;
  unit: 'ms' | 'KB gz';
  lowerIsBetter: true;
  targetTokens: number | null;
  timeoutCapMs: number | null;
  defaultRivalId: string;
  entries: RaceFrameworkEntry[];
}

export interface RaceBenchmarkDataset {
  schemaVersion: '1.0.0';
  generatedAt: string;
  agulHeadSha: string;
  agulShortSha: string;
  nodeVersion: string;
  machine: { cpuModel: string; cpuCores: number; totalMemGb: number; platform: string };
  scenarios: RaceScenario[];
}

type StatKind = 'median' | 'p95' | 'min' | 'max';

const REPLAY_MS = 2200;
const RACE_DATASET = raceDataRaw as unknown as RaceBenchmarkDataset;

function getStat(entry: RaceFrameworkEntry, stat: StatKind): number | null {
  if (entry.status !== 'ok') return null;
  const val = entry[stat];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof entry.median === 'number' && Number.isFinite(entry.median)) return entry.median;
  return entry.samples[0] ?? null;
}

function fmtMetric(val: number, unit: 'ms' | 'KB gz'): string {
  if (unit === 'KB gz') return `${val.toFixed(2)} KB`;
  if (val < 1) return `${(val * 1000).toFixed(0)} µs`;
  if (val < 100) return `${val.toFixed(2)} ms`;
  if (val < 1000) return `${val.toFixed(1)} ms`;
  return `${(val / 1000).toFixed(2)} s`;
}

function fmtRatio(r: number): string {
  if (!Number.isFinite(r) || r <= 0) return '—';
  if (r >= 100) return `${Math.round(r).toLocaleString('en-US')}×`;
  if (r >= 10) return `${r.toFixed(1)}×`;
  return `${r.toFixed(2)}×`;
}

function computeStats(samples: number[]): { median: number; p95: number; min: number; max: number } {
  const s = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  const p95 = s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]!;
  return { median, p95, min: s[0]!, max: s[s.length - 1]! };
}

function familyOf(entry: RaceFrameworkEntry): string {
  if (entry.id.startsWith('agul')) return 'agul';
  return entry.id;
}

/** Runs a real 3-way incremental Markdown stream right on the visitor's browser CPU. */
function runLiveBrowserRace(): RaceScenario {
  const batchCount = 120;
  const chunks: string[] = [];
  for (let i = 0; i < batchCount; i += 1) {
    chunks.push(
      `### Segment ${i}\n\nStreaming **incremental** chunk \`#${i}\` with | colA | colB | and [link](https://aikit.dev/${i}).\n\n`,
    );
  }
  const totalChars = chunks.reduce((a, b) => a + b.length, 0);
  const approxTokens = Math.round(totalChars / 4);

  const measure = (fn: () => void, runs = 3): number[] => {
    fn(); // warmup
    const out: number[] = [];
    for (let r = 0; r < runs; r += 1) {
      const t0 = performance.now();
      fn();
      out.push(Math.max(0.05, performance.now() - t0));
    }
    return out;
  };

  const wasmSamples = measure(() => {
    const p = new IncrementalMarkdownParser({ backend: 'wasm' });
    for (let i = 0; i < chunks.length; i += 1) p.push(chunks[i]!);
    p.end();
    p.reset();
  });

  const jsSamples = measure(() => {
    const p = new IncrementalMarkdownParser({ backend: 'js' });
    for (let i = 0; i < chunks.length; i += 1) p.push(chunks[i]!);
    p.end();
    p.reset();
  });

  // Real O(N^2) full-reparse baseline (what non-incremental renderers do when re-parsing on every streaming frame)
  const naiveSamples = measure(() => {
    let acc = '';
    for (let i = 0; i < chunks.length; i += 1) {
      acc += chunks[i]!;
      const p = new IncrementalMarkdownParser({ backend: 'js' });
      p.push(acc);
      p.end();
      p.reset();
    }
  });

  const makeEntry = (
    id: string,
    label: string,
    pkg: string,
    color: string,
    isAgul: boolean,
    samples: number[],
  ): RaceFrameworkEntry => {
    const st = computeStats(samples);
    return {
      id,
      label,
      pkg,
      version: 'live',
      color,
      isAgul,
      status: 'ok',
      unit: 'ms',
      samples: samples.map((x) => Number(x.toFixed(3))),
      median: Number(st.median.toFixed(3)),
      p95: Number(st.p95.toFixed(3)),
      min: Number(st.min.toFixed(3)),
      max: Number(st.max.toFixed(3)),
      peakHeapMb: null,
      tokensPerSec: Math.round((approxTokens / st.median) * 1000),
      errorNote: null,
    };
  };

  return {
    id: 'S1a',
    shortLabel: 'Live CPU',
    title: `Live In-Browser Race (${approxTokens.toLocaleString('en-US')} tokens, ${batchCount} streaming batches)`,
    description:
      'Executed live on your own browser CPU right now: AGUL Alien SWAR WASM O(delta) vs AGUL Hermes JS O(delta) vs naive O(N²) full-buffer re-parse per batch.',
    unit: 'ms',
    lowerIsBetter: true,
    targetTokens: approxTokens,
    timeoutCapMs: null,
    defaultRivalId: 'naive-reparse',
    entries: [
      makeEntry('agul-wasm', 'AGUL Alien SWAR WASM', '@aikitstudio/agul-markdown', '#78edbe', true, wasmSamples),
      makeEntry('agul-js', 'AGUL Hermes JS', '@aikitstudio/agul-markdown', '#38bdf8', true, jsSamples),
      makeEntry('naive-reparse', 'Full Re-Parse Baseline (O(N²))', 'non-incremental baseline', '#ffce73', false, naiveSamples),
    ],
  };
}

interface LapTracker {
  counterEl: HTMLSpanElement;
  animation: Animation;
  duration: number;
}

export function FrameworkRaceTrack() {
  const scenarios = RACE_DATASET.scenarios;
  const [activeId, setActiveId] = useState<string>(scenarios[0]?.id ?? 'S1a');
  const [liveScenario, setLiveScenario] = useState<RaceScenario | null>(null);
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [statKind, setStatKind] = useState<StatKind>('median');
  const [playing, setPlaying] = useState(true);
  const [showAll, setShowAll] = useState(true);
  const [rivalId, setRivalId] = useState<string>('');
  const [inspected, setInspected] = useState<RaceFrameworkEntry | null>(null);
  const [runningLive, setRunningLive] = useState(false);

  const activeScenario = useMemo(() => {
    if (isLiveMode && liveScenario) return liveScenario;
    return scenarios.find((s) => s.id === activeId) ?? scenarios[0]!;
  }, [isLiveMode, liveScenario, scenarios, activeId]);

  // Sort lanes: ok entries ascending by selected stat (fastest first), then timeout, then crash
  const sortedEntries = useMemo(() => {
    const statusOrder = (s: RaceFrameworkEntry['status']) => (s === 'ok' ? 0 : s === 'timeout' ? 1 : 2);
    return [...activeScenario.entries].sort((a, b) => {
      const sa = statusOrder(a.status);
      const sb = statusOrder(b.status);
      if (sa !== sb) return sa - sb;
      const va = getStat(a, statKind) ?? Number.POSITIVE_INFINITY;
      const vb = getStat(b, statKind) ?? Number.POSITIVE_INFINITY;
      return va - vb;
    });
  }, [activeScenario, statKind]);

  const primaryEntry = useMemo(
    () => sortedEntries.find((e) => e.isAgul && e.status === 'ok') ?? sortedEntries[0]!,
    [sortedEntries],
  );

  const effectiveRival = useMemo(() => {
    if (rivalId) {
      const found = sortedEntries.find((e) => e.id === rivalId && e.id !== primaryEntry.id);
      if (found) return found;
    }
    const def = sortedEntries.find((e) => e.id === activeScenario.defaultRivalId && e.id !== primaryEntry.id);
    if (def) return def;
    return sortedEntries.find((e) => !e.isAgul) ?? sortedEntries[1] ?? primaryEntry;
  }, [rivalId, sortedEntries, activeScenario.defaultRivalId, primaryEntry]);

  const visibleEntries = useMemo(() => {
    if (showAll) return sortedEntries;
    const seen = new Set<string>();
    return sortedEntries.filter((entry) => {
      if (entry.id === effectiveRival?.id) return true;
      const fam = familyOf(entry);
      if (seen.has(fam)) return false;
      seen.add(fam);
      return true;
    });
  }, [sortedEntries, showAll, effectiveRival]);

  const { minVal, maxVal } = useMemo(() => {
    const okVals = visibleEntries
      .map((e) => getStat(e, statKind))
      .filter((v): v is number => v !== null && v > 0);
    if (okVals.length === 0) return { minVal: 1, maxVal: 1 };
    return { minVal: Math.min(...okVals), maxVal: Math.max(...okVals) };
  }, [visibleEntries, statKind]);

  const logScale = useCallback(
    (v: number): number => {
      if (minVal <= 0 || maxVal <= minVal) return 0.25;
      return Math.max(0.08, Math.log1p(v / minVal) / Math.log1p(maxVal / minVal));
    },
    [minVal, maxVal],
  );

  // Refs to ball & lap counter DOM elements for 60 FPS Web Animations API + rAF lap counting (0 React re-renders)
  const ballRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const lapRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const animationsRef = useRef<Animation[]>([]);
  const trackersRef = useRef<LapTracker[]>([]);
  const rafRef = useRef<number>(0);

  // Build synchronized Web Animations whenever scenario, stat, or visible entries change
  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    for (const anim of animationsRef.current) anim.cancel();
    animationsRef.current = [];
    trackersRef.current = [];

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const newAnims: Animation[] = [];
    const newTrackers: LapTracker[] = [];

    for (const entry of visibleEntries) {
      const ball = ballRefs.current.get(entry.id);
      const counterEl = lapRefs.current.get(entry.id);
      if (counterEl) {
        counterEl.textContent = '0';
        counterEl.setAttribute('aria-label', '0 completed laps');
      }
      if (!ball) continue;

      const val = getStat(entry, statKind);
      if (entry.status !== 'ok' || val === null) {
        ball.style.left = '8%';
        continue;
      }

      const frac = logScale(val);
      ball.style.left = `${(100 * frac).toFixed(2)}%`;

      if (!reduceMotion && typeof ball.animate === 'function') {
        const duration = Math.max(140, REPLAY_MS * frac);
        const animation = ball.animate([{ left: '0%' }, { left: '100%' }], {
          duration,
          iterations: Infinity,
          direction: 'alternate',
        });
        newAnims.push(animation);
        if (counterEl) {
          newTrackers.push({ counterEl, animation, duration });
        }
      }
    }

    const start = typeof document !== 'undefined' && document.timeline ? document.timeline.currentTime : 0;
    for (const anim of newAnims) {
      if (start !== null) anim.startTime = start;
      if (!playing) anim.pause();
    }
    animationsRef.current = newAnims;
    trackersRef.current = newTrackers;

    const tickLaps = () => {
      for (const { counterEl, animation, duration } of trackersRef.current) {
        const current = typeof animation.currentTime === 'number' ? animation.currentTime : 0;
        const completed = Math.max(0, Math.floor(current / (2 * duration)));
        const text = String(completed);
        if (counterEl.textContent !== text) {
          counterEl.textContent = text;
          counterEl.setAttribute('aria-label', `${completed} ${completed === 1 ? 'completed lap' : 'completed laps'}`);
        }
      }
      rafRef.current = requestAnimationFrame(tickLaps);
    };

    if (playing && newTrackers.length > 0) {
      rafRef.current = requestAnimationFrame(tickLaps);
    }

    return () => {
      cancelAnimationFrame(rafRef.current);
      for (const anim of newAnims) anim.cancel();
    };
    // `playing` is handled seamlessly in the effect below without resetting animation phase!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScenario, statKind, visibleEntries, logScale]);

  // Play / Pause toggle preserves current animation progress and resumes lap counting cleanly
  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    for (const anim of animationsRef.current) {
      if (playing) anim.play();
      else anim.pause();
    }
    if (!playing || trackersRef.current.length === 0) return;
    const tickLaps = () => {
      for (const { counterEl, animation, duration } of trackersRef.current) {
        const current = typeof animation.currentTime === 'number' ? animation.currentTime : 0;
        const completed = Math.max(0, Math.floor(current / (2 * duration)));
        const text = String(completed);
        if (counterEl.textContent !== text) {
          counterEl.textContent = text;
          counterEl.setAttribute('aria-label', `${completed} ${completed === 1 ? 'completed lap' : 'completed laps'}`);
        }
      }
      rafRef.current = requestAnimationFrame(tickLaps);
    };
    rafRef.current = requestAnimationFrame(tickLaps);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

  const handleRunLiveBrowserRace = useCallback(() => {
    setRunningLive(true);
    setInspected(null);
    // Defer 1 frame so the button updates visibly before synchronous measurement
    requestAnimationFrame(() => {
      const result = runLiveBrowserRace();
      setLiveScenario(result);
      setIsLiveMode(true);
      setRivalId('naive-reparse');
      setPlaying(true);
      setRunningLive(false);
    });
  }, []);

  const primaryVal = getStat(primaryEntry, statKind);
  const rivalVal = effectiveRival ? getStat(effectiveRival, statKind) : null;
  const speedupRatio = primaryVal && rivalVal && primaryVal > 0 ? rivalVal / primaryVal : null;
  const primarySamples = primaryEntry.samples.length > 0 ? primaryEntry.samples : primaryVal ? [primaryVal] : [];
  const samplePeak = primarySamples.length > 0 ? Math.max(...primarySamples) : 1;

  return (
    <section
      data-testid="framework-race-track"
      aria-label="Multi-Framework Bouncing-Ball LAPS Race"
      style={{
        background: '#102d2c',
        color: '#f4fcf9',
        border: '1px solid #193a39',
        borderRadius: 18,
        padding: '20px 24px 22px',
        boxShadow: '0 10px 28px rgba(4, 24, 20, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      {/* Header Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div
            style={{
              fontSize: 11,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              fontWeight: 700,
              color: '#95f3ce',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#95f3ce',
                boxShadow: '0 0 0 4px rgba(149, 243, 206, 0.16)',
                display: 'inline-block',
              }}
            />
            {isLiveMode
              ? 'LIVE ON YOUR BROWSER CPU · REAL-TIME LAPS RACE'
              : `MULTI-FRAMEWORK LAPS RACE · VERIFIED ON ${RACE_DATASET.machine.cpuModel} (main@${RACE_DATASET.agulShortSha})`}
          </div>
          <h2 style={{ margin: '6px 0 2px', fontSize: 20, fontWeight: 680, color: '#f4fcf9' }}>
            {activeScenario.title}
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: '#b5ccca', maxWidth: 780 }}>{activeScenario.description}</p>
        </div>

        <button
          type="button"
          data-testid="race-live-btn"
          disabled={runningLive}
          onClick={handleRunLiveBrowserRace}
          style={{
            padding: '9px 14px',
            borderRadius: 10,
            border: `1px solid ${isLiveMode ? '#95f3ce' : '#3a6c65'}`,
            background: isLiveMode ? '#95f3ce' : 'rgba(149, 243, 206, 0.14)',
            color: isLiveMode ? '#08342c' : '#95f3ce',
            fontWeight: 700,
            fontSize: 12.5,
            cursor: runningLive ? 'wait' : 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {runningLive ? 'Benchmarking your CPU…' : isLiveMode ? 'Re-run LIVE in this browser' : 'Race LIVE in this browser'}
        </button>
      </div>

      {/* Scenario Tabs Bar (rul-sqlite #092322 segmented control) */}
      <div
        role="tablist"
        aria-label="Framework Race Scenarios"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
          gap: 4,
          padding: 4,
          background: '#092322',
          border: '1px solid #2c4746',
          borderRadius: 11,
        }}
      >
        {scenarios.map((sc) => {
          const active = !isLiveMode && sc.id === activeScenario.id;
          return (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-pressed={active}
              data-testid={`race-tab-${sc.id}`}
              onClick={() => {
                setIsLiveMode(false);
                setActiveId(sc.id);
                setRivalId('');
                setInspected(null);
              }}
              style={{
                border: 0,
                borderRadius: 7,
                padding: '9px 8px',
                cursor: 'pointer',
                background: active ? '#95f3ce' : 'transparent',
                color: active ? '#08342c' : '#c6d8d4',
                fontWeight: active ? 750 : 550,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <span>{sc.id}</span>
              <span
                style={{
                  fontSize: 11,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  color: active ? '#16634f' : '#8eadab',
                }}
              >
                {sc.shortLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Controls Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="race-play-toggle"
            aria-label={playing ? 'Pause comparison animation' : 'Play comparison animation'}
            onClick={() => setPlaying((p) => !p)}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #486563',
              background: playing ? 'rgba(149, 243, 206, 0.14)' : 'transparent',
              color: '#effaf5',
              fontSize: 12.5,
              fontWeight: 650,
              cursor: 'pointer',
            }}
          >
            {playing ? '❚❚ Pause' : '▶ Play'}
          </button>

          <label style={{ fontSize: 12.5, color: '#b5ccca', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Stat
            <select
              data-testid="race-stat-select"
              value={statKind}
              onChange={(e) => setStatKind(e.target.value as StatKind)}
              style={RACE_SELECT_STYLE}
            >
              <option value="median">Median</option>
              <option value="p95">P95</option>
              <option value="min">Min</option>
              <option value="max">Max</option>
            </select>
          </label>

          <label style={{ fontSize: 12.5, color: '#b5ccca', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Compare vs
            <select
              data-testid="race-rival-select"
              value={effectiveRival?.id ?? ''}
              onChange={(e) => setRivalId(e.target.value)}
              style={RACE_SELECT_STYLE}
            >
              {sortedEntries
                .filter((e) => e.id !== primaryEntry.id)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label} ({e.status === 'ok' ? fmtMetric(getStat(e, statKind) ?? 0, e.unit) : e.status.toUpperCase()})
                  </option>
                ))}
            </select>
          </label>

          <label style={{ fontSize: 12.5, color: '#b5ccca', display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              data-testid="race-all-toggle"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
            All frameworks
          </label>
        </div>

        <span style={{ fontSize: 11.5, color: '#8eadab' }}>
          Click any lane to inspect raw samples · Shorter bar / faster bounce = more LAPS
        </span>
      </div>

      {/* Main Race Body: Lanes (left) + Headline Speedup & Sparkline (right) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(240px, 28%)',
          gap: 24,
          alignItems: 'start',
        }}
      >
        {/* Bouncing-Ball Lanes */}
        <div data-testid="race-lanes" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {visibleEntries.map((entry) => {
            const val = getStat(entry, statKind);
            const isHalted = entry.status !== 'ok' || val === null;
            const isSelected = inspected?.id === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                data-testid={`race-lane-${entry.id}`}
                data-status={entry.status}
                onClick={() => setInspected((prev) => (prev?.id === entry.id ? null : entry))}
                title={`Inspect ${entry.label} (${entry.pkg}@${entry.version})`}
                style={{
                  border: isSelected ? '1px solid rgba(149, 243, 206, 0.45)' : '1px solid transparent',
                  borderRadius: 8,
                  background: isSelected ? 'rgba(149, 243, 206, 0.08)' : 'transparent',
                  width: '100%',
                  display: 'grid',
                  gridTemplateColumns: 'minmax(160px, 27%) 1fr minmax(145px, max-content)',
                  alignItems: 'center',
                  textAlign: 'left',
                  padding: '0 8px',
                  gap: 14,
                  minHeight: 46,
                  cursor: 'pointer',
                  color: '#effaf5',
                }}
              >
                {/* Badge */}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: entry.isAgul ? 700 : 520, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <i
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: isHalted ? '#f87171' : entry.color,
                      flexShrink: 0,
                      display: 'inline-block',
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.label}</span>
                </span>

                {/* Track + Bouncing Ball */}
                <span
                  style={{
                    position: 'relative',
                    display: 'flex',
                    height: 36,
                    alignItems: 'center',
                    background: 'repeating-linear-gradient(90deg, rgba(166, 215, 211, 0.12) 0 1px, transparent 1px 20%)',
                    borderRight: '1px solid rgba(166, 215, 211, 0.15)',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      width: '100%',
                      height: 1,
                      background: isHalted ? 'rgba(248, 113, 113, 0.25)' : 'rgba(255, 255, 255, 0.1)',
                    }}
                  />
                  <span
                    ref={(el) => {
                      if (el) ballRefs.current.set(entry.id, el);
                      else ballRefs.current.delete(entry.id);
                    }}
                    data-testid={`race-ball-${entry.id}`}
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: '0%',
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: isHalted ? '#ef4444' : entry.color,
                      boxShadow: isHalted
                        ? '0 0 0 3px #102d2c, 0 0 10px rgba(239, 68, 68, 0.7)'
                        : `0 0 0 3px #102d2c, 0 0 12px ${entry.color}`,
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                </span>

                {/* Timing + Live LAPS (or CRASH / TIMEOUT badge) */}
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'flex-end',
                    gap: 8,
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {isHalted ? (
                    <span
                      data-testid={`race-halted-${entry.id}`}
                      style={{
                        fontSize: 11,
                        fontWeight: 750,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        padding: '2px 7px',
                        borderRadius: 6,
                        background: entry.status === 'crash' ? 'rgba(239, 68, 68, 0.22)' : 'rgba(245, 158, 11, 0.22)',
                        color: entry.status === 'crash' ? '#fca5a5' : '#fcd34d',
                        border: `1px solid ${entry.status === 'crash' ? 'rgba(239, 68, 68, 0.5)' : 'rgba(245, 158, 11, 0.45)'}`,
                      }}
                    >
                      {entry.status === 'crash' ? 'CRASH · 0 LAPS' : `TIMEOUT${activeScenario.timeoutCapMs ? ` >${(activeScenario.timeoutCapMs / 1000).toFixed(0)}s` : ''}`}
                    </span>
                  ) : (
                    <>
                      <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 650, fontSize: 13.5, color: '#e8f5f1' }}>
                        {fmtMetric(val, entry.unit)}
                      </span>
                      <span
                        style={{
                          color: '#00c805',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          fontWeight: 650,
                          fontSize: 12,
                          textShadow: '0 0 10px rgba(0, 200, 5, 0.35)',
                          minWidth: 66,
                          textAlign: 'right',
                        }}
                      >
                        <span style={{ fontSize: 8, marginRight: 3 }}>▲</span>
                        <span
                          ref={(el) => {
                            if (el) lapRefs.current.set(entry.id, el);
                            else lapRefs.current.delete(entry.id);
                          }}
                          data-testid={`race-laps-${entry.id}`}
                        >
                          0
                        </span>
                        <span style={{ marginLeft: 3, color: '#63a581', fontSize: 9, letterSpacing: '0.08em' }}>LAPS</span>
                      </span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Summary Column: Headline Speedup + AGUL Sample Sparkline */}
        <div
          style={{
            background: '#092322',
            border: '1px solid #224240',
            borderRadius: 14,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div data-testid="race-headline">
            {effectiveRival && effectiveRival.status !== 'ok' ? (
              <>
                <div style={{ fontSize: 32, fontWeight: 800, color: '#95f3ce', lineHeight: 1.05, letterSpacing: '-0.02em' }}>
                  SURVIVED
                </div>
                <div style={{ fontSize: 13, color: '#b5ccca', marginTop: 4 }}>
                  vs <strong style={{ color: '#fca5a5' }}>{effectiveRival.status.toUpperCase()}</strong> in {effectiveRival.label}
                </div>
              </>
            ) : speedupRatio !== null ? (
              <>
                <div style={{ fontSize: 36, fontWeight: 800, color: '#95f3ce', lineHeight: 1.02, letterSpacing: '-0.02em' }}>
                  {fmtRatio(speedupRatio >= 1 ? speedupRatio : 1 / speedupRatio)}
                </div>
                <div style={{ fontSize: 13, color: '#b5ccca', marginTop: 4 }}>
                  {activeScenario.unit === 'KB gz'
                    ? speedupRatio >= 1
                      ? `Smaller than ${effectiveRival?.label}`
                      : `Larger than ${effectiveRival?.label}`
                    : speedupRatio >= 1
                      ? `Faster than ${effectiveRival?.label}`
                      : `Slower than ${effectiveRival?.label}`}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 22, fontWeight: 700, color: '#95f3ce' }}>—</div>
            )}
          </div>

          {/* Sparkline of AGUL's recorded samples */}
          <div style={{ borderTop: '1px solid #1d3c3a', paddingTop: 12 }}>
            <div style={{ fontSize: 11, color: '#8eadab', marginBottom: 6 }}>
              {primaryEntry.label} · {primarySamples.length} {primarySamples.length === 1 ? 'measurement' : 'samples'}
            </div>
            <div
              aria-hidden="true"
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 4,
                height: 36,
                padding: '4px 0',
              }}
            >
              {primarySamples.map((s, idx) => (
                <div
                  key={idx}
                  style={{
                    flex: 1,
                    height: `${Math.max(18, (s / Math.max(samplePeak, 0.0001)) * 100)}%`,
                    background: '#78edbe',
                    borderRadius: '3px 3px 0 0',
                    opacity: 0.85,
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#8eadab', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
              <span>Min {primaryEntry.min !== null ? fmtMetric(primaryEntry.min, primaryEntry.unit) : '—'}</span>
              <span>Max {primaryEntry.max !== null ? fmtMetric(primaryEntry.max, primaryEntry.unit) : '—'}</span>
            </div>
          </div>

          <div style={{ fontSize: 11, color: '#7b9f9c', lineHeight: 1.45 }}>
            Each ball laps full track &amp; back on a log-scaled pace until paused. Dataset verified in{' '}
            <code style={{ color: '#95f3ce' }}>bench/results/</code> ({RACE_DATASET.nodeVersion}).
          </div>
        </div>
      </div>

      {/* Inline Sample Inspector (on clicking any lane) */}
      {inspected && (
        <div
          data-testid="race-inspector"
          style={{
            background: '#092322',
            border: '1px solid #2c4746',
            borderRadius: 12,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div>
              <strong style={{ color: '#f4fcf9', fontSize: 14 }}>{inspected.label}</strong>{' '}
              <code style={{ fontSize: 12, color: '#95f3ce' }}>
                {inspected.pkg}@{inspected.version}
              </code>
            </div>
            <button
              type="button"
              onClick={() => setInspected(null)}
              style={{
                background: 'transparent',
                border: '1px solid #486563',
                color: '#c6d8d4',
                borderRadius: 6,
                padding: '3px 8px',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              Close
            </button>
          </div>
          {inspected.errorNote ? (
            <div style={{ fontSize: 12.5, color: '#fca5a5', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
              Status: {inspected.status.toUpperCase()} — {inspected.errorNote}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: '#c6d8d4' }}>
              <span>Min: {inspected.min !== null ? fmtMetric(inspected.min, inspected.unit) : '—'}</span>
              <span>Median: {inspected.median !== null ? fmtMetric(inspected.median, inspected.unit) : '—'}</span>
              <span>P95: {inspected.p95 !== null ? fmtMetric(inspected.p95, inspected.unit) : '—'}</span>
              <span>Max: {inspected.max !== null ? fmtMetric(inspected.max, inspected.unit) : '—'}</span>
              {inspected.tokensPerSec !== null && <span>Throughput: {Math.round(inspected.tokensPerSec).toLocaleString('en-US')} tok/s</span>}
              {inspected.peakHeapMb !== null && <span>Peak Heap: {inspected.peakHeapMb.toFixed(1)} MB</span>}
            </div>
          )}
          {inspected.samples.length > 0 && (
            <div style={{ fontSize: 11.5, color: '#8eadab', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
              Samples ({inspected.samples.length}): [{inspected.samples.map((s) => fmtMetric(s, inspected.unit)).join(', ')}]
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const RACE_SELECT_STYLE: React.CSSProperties = {
  background: '#092322',
  border: '1px solid #486563',
  color: '#effaf5',
  borderRadius: 7,
  padding: '5px 8px',
  fontSize: 12.5,
  cursor: 'pointer',
};
