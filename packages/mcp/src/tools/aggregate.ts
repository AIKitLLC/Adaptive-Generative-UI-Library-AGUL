import type { McpServer } from '@modelcontextprotocol/server';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { z } from 'zod';

export type AggregateOp = 'sum' | 'count_sum' | 'filter_count_sum' | 'range_count_sum' | 'group_by';
export type FilterPred = 'gt' | 'lt' | 'eq';

export interface AggregateFrameInput {
  op: AggregateOp;
  /** Columnar numeric arrays keyed by column name (e.g. `{ id: [...], amount: [...] }`). */
  columns: Record<string, number[]>;
  valueColumn: string;
  filterColumn?: string;
  pred?: FilterPred;
  threshold?: number;
  lo?: number;
  hi?: number;
  groupColumn?: string;
  /** Optional path to `rul-sqlite-wasm/pkg-node/rul_sqlite_wasm.js`. */
  wasmNodePath?: string;
}

export interface AggregateFrameOutput {
  backend: 'js' | 'rul-sqlite-wasm';
  op: AggregateOp;
  rowCount: number;
  elapsedMs: number;
  count?: number;
  sum?: number;
  groups?: Array<{ key: number; count: number; sum: number }>;
}

interface NativeWasmEngine {
  create_table(name: string): void;
  add_column(table: string, data: Float64Array): void;
  sum(table: string, valueCol: number): number;
  count_sum(table: string, valueCol: number): Float64Array;
  filter_count_sum(table: string, filterCol: number, pred: string, thr: number, valueCol: number): Float64Array;
  range_count_sum(table: string, lo: number, hi: number, valueCol: number): Float64Array;
  group_by(table: string, groupCol: number, valueCol: number): { keys: Float64Array; counts: Float64Array; sums: Float64Array };
  free?(): void;
}

let cachedWasmCtor: (new () => NativeWasmEngine) | null | undefined;
let cachedWasmPath: string | undefined;

function tryLoadWasmCtor(explicitPath?: string): (new () => NativeWasmEngine) | null {
  const path = explicitPath ?? process.env.RUL_SQLITE_WASM_NODE;
  if (!path) return null;
  if (cachedWasmCtor !== undefined && cachedWasmPath === path) return cachedWasmCtor;
  cachedWasmPath = path;
  if (!existsSync(path)) {
    cachedWasmCtor = null;
    return null;
  }
  try {
    const req = createRequire(import.meta.url);
    const mod = req(path) as { Engine?: new () => NativeWasmEngine };
    cachedWasmCtor = typeof mod.Engine === 'function' ? mod.Engine : null;
  } catch {
    cachedWasmCtor = null;
  }
  return cachedWasmCtor;
}

/**
 * Executes a single typed analytics frame without SQL generation.
 * Uses `rul-sqlite-wasm` in-process when available (`wasmNodePath` or `RUL_SQLITE_WASM_NODE`)
 * and falls back cleanly to exact typed-array JS execution otherwise.
 */
export function executeAggregateFrame(input: AggregateFrameInput): AggregateFrameOutput {
  const t0 = performance.now();
  const colNames = Object.keys(input.columns);
  if (colNames.length === 0) throw new Error('columns must contain at least one numeric column');
  const valIdx = colNames.indexOf(input.valueColumn);
  if (valIdx < 0) throw new Error(`Unknown valueColumn '${input.valueColumn}'`);

  const arrays = colNames.map((k) => Float64Array.from(input.columns[k]));
  const rowCount = arrays[0].length;
  for (let i = 1; i < arrays.length; i++) {
    if (arrays[i].length !== rowCount) {
      throw new Error(`Column '${colNames[i]}' length (${arrays[i].length}) != ${rowCount}`);
    }
  }

  const EngineCtor = tryLoadWasmCtor(input.wasmNodePath);
  if (EngineCtor) {
    const eng = new EngineCtor();
    try {
      eng.create_table('t');
      for (const arr of arrays) eng.add_column('t', arr);
      if (input.op === 'sum') {
        const sum = eng.sum('t', valIdx);
        return { backend: 'rul-sqlite-wasm', op: input.op, rowCount, elapsedMs: performance.now() - t0, sum };
      }
      if (input.op === 'count_sum') {
        const out = eng.count_sum('t', valIdx);
        return { backend: 'rul-sqlite-wasm', op: input.op, rowCount, elapsedMs: performance.now() - t0, count: out[0], sum: out[1] };
      }
      if (input.op === 'filter_count_sum') {
        const fIdx = colNames.indexOf(input.filterColumn ?? input.valueColumn);
        if (fIdx < 0) throw new Error(`Unknown filterColumn '${input.filterColumn}'`);
        const out = eng.filter_count_sum('t', fIdx, input.pred ?? 'gt', input.threshold ?? 0, valIdx);
        return { backend: 'rul-sqlite-wasm', op: input.op, rowCount, elapsedMs: performance.now() - t0, count: out[0], sum: out[1] };
      }
      if (input.op === 'range_count_sum') {
        const out = eng.range_count_sum('t', input.lo ?? 0, input.hi ?? 0, valIdx);
        return { backend: 'rul-sqlite-wasm', op: input.op, rowCount, elapsedMs: performance.now() - t0, count: out[0], sum: out[1] };
      }
      const gIdx = colNames.indexOf(input.groupColumn ?? '');
      if (gIdx < 0) throw new Error(`Unknown groupColumn '${input.groupColumn}'`);
      const g = eng.group_by('t', gIdx, valIdx);
      const groups = Array.from(g.keys, (key, i) => ({ key, count: g.counts[i], sum: g.sums[i] }));
      return { backend: 'rul-sqlite-wasm', op: input.op, rowCount, elapsedMs: performance.now() - t0, groups };
    } finally {
      eng.free?.();
    }
  }

  // Exact typed-array JS fallback
  const vals = arrays[valIdx];
  if (input.op === 'sum' || input.op === 'count_sum') {
    let sum = 0;
    for (let i = 0; i < rowCount; i++) sum += vals[i];
    return input.op === 'sum'
      ? { backend: 'js', op: input.op, rowCount, elapsedMs: performance.now() - t0, sum }
      : { backend: 'js', op: input.op, rowCount, elapsedMs: performance.now() - t0, count: rowCount, sum };
  }
  if (input.op === 'filter_count_sum') {
    const fIdx = colNames.indexOf(input.filterColumn ?? input.valueColumn);
    if (fIdx < 0) throw new Error(`Unknown filterColumn '${input.filterColumn}'`);
    const f = arrays[fIdx];
    const pred = input.pred ?? 'gt';
    const thr = input.threshold ?? 0;
    let count = 0;
    let sum = 0;
    for (let i = 0; i < rowCount; i++) {
      const ok = pred === 'gt' ? f[i] > thr : pred === 'lt' ? f[i] < thr : f[i] === thr;
      if (ok) { count++; sum += vals[i]; }
    }
    return { backend: 'js', op: input.op, rowCount, elapsedMs: performance.now() - t0, count, sum };
  }
  if (input.op === 'range_count_sum') {
    const k = arrays[0];
    const lo = input.lo ?? 0;
    const hi = input.hi ?? 0;
    let count = 0;
    let sum = 0;
    for (let i = 0; i < rowCount; i++) {
      if (k[i] >= lo && k[i] < hi) { count++; sum += vals[i]; }
    }
    return { backend: 'js', op: input.op, rowCount, elapsedMs: performance.now() - t0, count, sum };
  }
  const gIdx = colNames.indexOf(input.groupColumn ?? '');
  if (gIdx < 0) throw new Error(`Unknown groupColumn '${input.groupColumn}'`);
  const g = arrays[gIdx];
  const map = new Map<number, [number, number]>();
  for (let i = 0; i < rowCount; i++) {
    const key = g[i] === 0 ? 0 : g[i];
    const acc = map.get(key);
    if (acc) { acc[0]++; acc[1] += vals[i]; }
    else map.set(key, [1, vals[i]]);
  }
  const groups = Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([key, [count, sum]]) => ({ key, count, sum }));
  return { backend: 'js', op: input.op, rowCount, elapsedMs: performance.now() - t0, groups };
}

export function registerAggregateTool(server: McpServer, options: { wasmNodePath?: string } = {}): void {
  server.registerTool(
    'agul_aggregate',
    {
      title: 'Columnar Frame Aggregate (rul-sqlite-wasm)',
      description:
        'Execute SQL-free columnar aggregations (sum, count_sum, filter_count_sum, range_count_sum, group_by) via rul-sqlite-wasm (when configured) or exact typed-array JS fallback.',
      inputSchema: z.object({
        op: z.enum(['sum', 'count_sum', 'filter_count_sum', 'range_count_sum', 'group_by']),
        columns: z.record(z.string(), z.array(z.number())),
        valueColumn: z.string(),
        filterColumn: z.string().optional(),
        pred: z.enum(['gt', 'lt', 'eq']).optional(),
        threshold: z.number().optional(),
        lo: z.number().optional(),
        hi: z.number().optional(),
        groupColumn: z.string().optional(),
      }),
      outputSchema: z.object({
        backend: z.enum(['js', 'rul-sqlite-wasm']),
        op: z.enum(['sum', 'count_sum', 'filter_count_sum', 'range_count_sum', 'group_by']),
        rowCount: z.number(),
        elapsedMs: z.number(),
        count: z.number().optional(),
        sum: z.number().optional(),
        groups: z.array(z.object({ key: z.number(), count: z.number(), sum: z.number() })).optional(),
      }),
    },
    async (args) => {
      const out = executeAggregateFrame({ ...args, wasmNodePath: options.wasmNodePath });
      const clean = Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
      return {
        content: [{ type: 'text', text: JSON.stringify(clean) }],
        structuredContent: clean,
      };
    },
  );
}
