import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  createAdaptiveAnalyticsEngine,
  createJsAnalyticsEngine,
  type AgulAnalyticsEngine,
  type ColumnarDataset,
  type GroupByResult,
} from '@aikitstudio/agul-react/analytics';

const CATEGORIES = [
  'Compute', 'Storage', 'Network', 'Database',
  'AI / GPU', 'Auth', 'CDN', 'Observability',
  'Queues', 'Search', 'Billing', 'Workflows',
  'Secrets', 'Sandbox', 'Analytics', 'Edge',
];

function generateDataset(n: number): { dataset: ColumnarDataset; genMs: number } {
  const t0 = performance.now();
  const id = new Float64Array(n);
  const category = new Float64Array(n);
  const amount = new Float64Array(n);
  // Deterministic SplitMix64 matching rul-sqlite/wasm/smoke.mjs (1M sum == 5005159729)
  const MASK = (1n << 64n) - 1n;
  let state = 0xA175EED00000001n;
  for (let i = 0; i < n; i++) {
    id[i] = i;
    state = (state + 0x9E3779B97F4A7C15n) & MASK;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & MASK;
    z = z ^ (z >> 31n);
    category[i] = Number(z % 16n);

    state = (state + 0x9E3779B97F4A7C15n) & MASK;
    z = state;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & MASK;
    z = z ^ (z >> 31n);
    amount[i] = Number(1n + (z % 10000n));
  }
  return {
    dataset: {
      names: ['id', 'category', 'amount'],
      columns: [id, category, amount],
      dictionaries: { 1: CATEGORIES },
      rowCount: n,
    },
    genMs: performance.now() - t0,
  };
}

interface QueryRow {
  id: string;
  label: string;
  jsMs: number;
  wasmMs: number;
  exact: boolean;
  summary: string;
}

interface BenchReport {
  rowCount: number;
  genMs: number;
  wasmBackend: string;
  wasmLoadMs: number;
  pkIndexJsMs: number;
  pkIndexWasmMs: number;
  totalSum: number;
  highValueCount: number;
  highValueSum: number;
  nativePinnedOk: boolean | null;
  allExact: boolean;
  queries: QueryRow[];
  groups: GroupByResult;
}

function avgMs(runs: number, fn: () => void): number {
  fn(); // warm once (fills verified-once RUL plan cache)
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) fn();
  return (performance.now() - t0) / runs;
}

function App() {
  const [rowCount, setRowCount] = useState<number>(250_000);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BenchReport | null>(null);
  const enginesRef = useRef<AgulAnalyticsEngine[]>([]);

  const cleanup = () => {
    for (const eng of enginesRef.current) eng.dispose();
    enginesRef.current = [];
  };

  const runBenchmark = useCallback(async (rows: number) => {
    setRunning(true);
    setError(null);
    cleanup();
    // Let button state paint before synchronous column generation
    await new Promise((r) => setTimeout(r, 20));
    try {
      const { dataset, genMs } = generateDataset(rows);
      const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
      const wasmModuleUrl = new URL(`${base}wasm/rul_sqlite_wasm.js`, window.location.href).href;
      const wasmBinaryUrl = new URL(`${base}wasm/rul_sqlite_wasm_bg.wasm`, window.location.href).href;

      const jsEng = createJsAnalyticsEngine(dataset);
      const wasmEng = await createAdaptiveAnalyticsEngine(dataset, {
        forceBackend: 'rul-sqlite-wasm',
        wasmModuleUrl,
        wasmBinaryUrl,
      });
      enginesRef.current = [jsEng, wasmEng];

      const runs = rows >= 500_000 ? 8 : 15;
      const lo = Math.floor(rows * 0.5);
      const hi = Math.min(rows, lo + 1000);
      const probeKey = Math.floor(rows * 0.731947);

      const q1JsVal = jsEng.sum('amount');
      const q1WasmVal = wasmEng.sum('amount');
      const q1JsMs = avgMs(runs, () => { jsEng.sum('amount'); });
      const q1WasmMs = avgMs(runs, () => { wasmEng.sum('amount'); });

      const q2JsVal = jsEng.filterCountSum('amount', 'gt', 9900, 'amount');
      const q2WasmVal = wasmEng.filterCountSum('amount', 'gt', 9900, 'amount');
      const q2JsMs = avgMs(runs, () => { jsEng.filterCountSum('amount', 'gt', 9900, 'amount'); });
      const q2WasmMs = avgMs(runs, () => { wasmEng.filterCountSum('amount', 'gt', 9900, 'amount'); });

      const pkJs0 = performance.now();
      jsEng.buildPkIndex('id');
      const pkIndexJsMs = performance.now() - pkJs0;

      const pkW0 = performance.now();
      wasmEng.buildPkIndex('id');
      const pkIndexWasmMs = performance.now() - pkW0;

      const q3JsVal = jsEng.rangeCountSum(lo, hi, 'amount');
      const q3WasmVal = wasmEng.rangeCountSum(lo, hi, 'amount');
      const q3JsMs = avgMs(50, () => { jsEng.rangeCountSum(lo, hi, 'amount'); });
      const q3WasmMs = avgMs(50, () => { wasmEng.rangeCountSum(lo, hi, 'amount'); });

      const q4JsVal = jsEng.point(probeKey, 'amount');
      const q4WasmVal = wasmEng.point(probeKey, 'amount');
      const q4JsMs = avgMs(50, () => { jsEng.point(probeKey, 'amount'); });
      const q4WasmMs = avgMs(50, () => { wasmEng.point(probeKey, 'amount'); });

      const q5JsVal = jsEng.groupBy('category', 'amount');
      const q5WasmVal = wasmEng.groupBy('category', 'amount');
      const q5JsMs = avgMs(runs, () => { jsEng.groupBy('category', 'amount'); });
      const q5WasmMs = avgMs(runs, () => { wasmEng.groupBy('category', 'amount'); });

      const q5Exact =
        q5JsVal.keys.length === q5WasmVal.keys.length &&
        q5JsVal.counts.every((v, i) => v === q5WasmVal.counts[i]) &&
        q5JsVal.sums.every((v, i) => v === q5WasmVal.sums[i]);

      const queries: QueryRow[] = [
        {
          id: 'Q1',
          label: 'SUM(amount) — Tier-2 SIMD128',
          jsMs: q1JsMs,
          wasmMs: q1WasmMs,
          exact: q1JsVal === q1WasmVal,
          summary: q1WasmVal.toLocaleString(),
        },
        {
          id: 'Q2',
          label: 'FILTER amount > 9900 (COUNT + SUM)',
          jsMs: q2JsMs,
          wasmMs: q2WasmMs,
          exact: q2JsVal[0] === q2WasmVal[0] && q2JsVal[1] === q2WasmVal[1],
          summary: `${q2WasmVal[0].toLocaleString()} rows · ${q2WasmVal[1].toLocaleString()}`,
        },
        {
          id: 'Q3',
          label: `PK RANGE [${lo.toLocaleString()}, ${hi.toLocaleString()})`,
          jsMs: q3JsMs,
          wasmMs: q3WasmMs,
          exact: q3JsVal[0] === q3WasmVal[0] && q3JsVal[1] === q3WasmVal[1],
          summary: `${q3WasmVal[0].toLocaleString()} rows · ${q3WasmVal[1].toLocaleString()}`,
        },
        {
          id: 'Q4',
          label: `PK POINT id = ${probeKey.toLocaleString()}`,
          jsMs: q4JsMs,
          wasmMs: q4WasmMs,
          exact: q4JsVal === q4WasmVal,
          summary: `amount = ${q4WasmVal.toLocaleString()}`,
        },
        {
          id: 'Q5',
          label: 'GROUP BY category (16 groups)',
          jsMs: q5JsMs,
          wasmMs: q5WasmMs,
          exact: q5Exact,
          summary: `${q5WasmVal.keys.length} groups`,
        },
      ];

      setReport({
        rowCount: rows,
        genMs,
        wasmBackend: wasmEng.backend,
        wasmLoadMs: wasmEng.loadMs,
        pkIndexJsMs,
        pkIndexWasmMs,
        totalSum: q1WasmVal,
        highValueCount: q2WasmVal[0],
        highValueSum: q2WasmVal[1],
        nativePinnedOk: rows === 1_000_000 ? q1WasmVal === 5_005_159_729 : null,
        allExact: queries.every((q) => q.exact),
        queries,
        groups: q5WasmVal,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    void runBenchmark(rowCount);
    return cleanup;
  }, [runBenchmark, rowCount]);

  const maxGroupSum = report ? Math.max(...Array.from(report.groups.sums), 1) : 1;

  return (
    <div style={{ fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', background: '#0b0f19', color: '#e7eaf2', minHeight: '100vh', padding: '24px' }}>
      <div style={{ maxWidth: 1040, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
          <div>
            <div style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 999, background: '#15233d', color: '#6ea8ff', fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
              @aikitstudio/agul-react/analytics × rul-sqlite-wasm (+simd128 + F8 plan cache)
            </div>
            <h1 style={{ margin: 0, fontSize: 28, letterSpacing: '-0.02em' }}>AGUL Columnar WASM Analytics</h1>
            <p style={{ margin: '6px 0 0', color: '#9aa3b7', fontSize: 14 }}>
              Zero initial bundle cost for small screens (&lt; 10K rows). Lazily activates verified-once RUL Tier-2 WASM SIMD128 on large tables.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <a href="./" style={{ color: '#9aa3b7', textDecoration: 'none', fontSize: 13, padding: '8px 12px', border: '1px solid #232b3d', borderRadius: 8 }}>← AGUL Demo</a>
            <a href="../studio/" style={{ color: '#6ea8ff', textDecoration: 'none', fontSize: 13, padding: '8px 12px', border: '1px solid #232b3d', borderRadius: 8 }}>AI Kit Studio →</a>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 20 }}>
          {[100_000, 250_000, 500_000, 1_000_000].map((n) => (
            <button
              key={n}
              type="button"
              disabled={running}
              onClick={() => setRowCount(n)}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: rowCount === n ? '1px solid #6ea8ff' : '1px solid #232b3d',
                background: rowCount === n ? '#15233d' : '#121827',
                color: rowCount === n ? '#6ea8ff' : '#e7eaf2',
                fontWeight: 600,
                fontSize: 13,
                cursor: running ? 'wait' : 'pointer',
              }}
            >
              {(n / 1000).toLocaleString()}K rows
            </button>
          ))}
          <button
            type="button"
            disabled={running}
            onClick={() => void runBenchmark(rowCount)}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: '#1668dc',
              color: '#fff',
              fontWeight: 600,
              fontSize: 13,
              cursor: running ? 'wait' : 'pointer',
            }}
          >
            {running ? 'Running benchmark…' : 'Re-run benchmark'}
          </button>
        </div>

        {error && (
          <div style={{ padding: 14, borderRadius: 10, background: '#3a161c', border: '1px solid #7f1d1d', color: '#fecaca', marginBottom: 16 }}>
            {error}
          </div>
        )}

        {report && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 20 }}>
              <KpiCard
                title="Active Engine"
                value={report.wasmBackend}
                sub={`Column load: ${report.wasmLoadMs.toFixed(1)} ms · Gen: ${report.genMs.toFixed(0)} ms`}
                accent={report.wasmBackend === 'rul-sqlite-wasm' ? '#34d399' : '#fbbf24'}
              />
              <KpiCard
                title="Total Rows & Sum"
                value={report.totalSum.toLocaleString()}
                sub={`${report.rowCount.toLocaleString()} rows${report.nativePinnedOk === true ? ' · Native pinned ✓' : ''}`}
              />
              <KpiCard
                title="High-Value (> 9,900)"
                value={report.highValueCount.toLocaleString()}
                sub={`Sum: ${report.highValueSum.toLocaleString()}`}
              />
              <KpiCard
                title="Parity Verification"
                value={report.allExact ? 'EXACT MATCH ✓' : 'MISMATCH'}
                sub={`PK index: WASM ${report.pkIndexWasmMs.toFixed(1)} ms vs JS ${report.pkIndexJsMs.toFixed(1)} ms`}
                accent={report.allExact ? '#34d399' : '#f87171'}
              />
            </div>

            <div style={{ background: '#121827', border: '1px solid #232b3d', borderRadius: 12, overflow: 'hidden', marginBottom: 20 }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid #232b3d', fontWeight: 600, fontSize: 14 }}>
                Warm Frame Execution — Plain JS vs rul-sqlite-wasm (+simd128 + F8 verify-once)
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: '#9aa3b7', borderBottom: '1px solid #232b3d' }}>
                    <th style={{ padding: '10px 16px' }}>Frame</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>JS (ms)</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>WASM (ms)</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Speedup</th>
                    <th style={{ padding: '10px 12px' }}>Result</th>
                    <th style={{ padding: '10px 16px', textAlign: 'center' }}>Parity</th>
                  </tr>
                </thead>
                <tbody>
                  {report.queries.map((q) => {
                    const ratio = q.wasmMs > 0 ? q.jsMs / q.wasmMs : 1;
                    return (
                      <tr key={q.id} style={{ borderBottom: '1px solid #1c2436' }}>
                        <td style={{ padding: '10px 16px', fontWeight: 600 }}>{q.id} · {q.label}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{q.jsMs.toFixed(3)}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#6ea8ff', fontWeight: 600 }}>{q.wasmMs.toFixed(3)}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: ratio >= 1 ? '#34d399' : '#fbbf24', fontWeight: 700 }}>
                          {ratio.toFixed(2)}×
                        </td>
                        <td style={{ padding: '10px 12px', color: '#9aa3b7', fontVariantNumeric: 'tabular-nums' }}>{q.summary}</td>
                        <td style={{ padding: '10px 16px', textAlign: 'center', color: q.exact ? '#34d399' : '#f87171', fontWeight: 700 }}>
                          {q.exact ? '✓' : '✗'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ background: '#121827', border: '1px solid #232b3d', borderRadius: 12, padding: 16 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>
                Q5 GROUP BY Category ({report.groups.keys.length} groups · Dictionary-decoded labels)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {Array.from(report.groups.keys).map((k, idx) => {
                  const label = report.groups.labels?.[idx] ?? `Group ${k}`;
                  const sum = report.groups.sums[idx];
                  const count = report.groups.counts[idx];
                  const pct = Math.max(4, Math.round((sum / maxGroupSum) * 100));
                  return (
                    <div key={k} style={{ background: '#0d1322', border: '1px solid #1e273a', borderRadius: 8, padding: '8px 10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600 }}>{label}</span>
                        <span style={{ color: '#9aa3b7' }}>{count.toLocaleString()} rows</span>
                      </div>
                      <div style={{ height: 6, background: '#1c2436', borderRadius: 999, overflow: 'hidden', marginBottom: 4 }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #1668dc, #34d399)' }} />
                      </div>
                      <div style={{ fontSize: 12, color: '#6ea8ff', fontVariantNumeric: 'tabular-nums' }}>{sum.toLocaleString()}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function KpiCard({ title, value, sub, accent }: { title: string; value: string; sub: string; accent?: string }) {
  return (
    <div style={{ background: '#121827', border: '1px solid #232b3d', borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 12, color: '#9aa3b7', marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: accent ?? '#e7eaf2', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 12, color: '#7a8499', marginTop: 4 }}>{sub}</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
