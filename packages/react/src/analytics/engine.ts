/**
 * Adaptive columnar analytics engine for AGUL (`@aikitstudio/agul-react/analytics`).
 *
 * - Below `wasmThreshold` (default 10,000 rows): runs a zero-download typed-array JS fast path.
 * - At or above `wasmThreshold`: lazily loads `rul-sqlite-wasm` (+simd128, verified-once Tier-2
 *   columnar plans, O(N) group index, binary-search PK index) and falls back cleanly to JS if
 *   the WASM binary is unavailable.
 */

export type FilterPred = 'gt' | 'lt' | 'eq';
export type AnalyticsBackend = 'js' | 'rul-sqlite-wasm';

export interface GroupByResult {
  keys: Float64Array;
  counts: Float64Array;
  sums: Float64Array;
  /** Optional string labels when the group column was dictionary-encoded via `columnarizeRows`. */
  labels?: string[];
}

export interface AgulAnalyticsEngine {
  readonly backend: AnalyticsBackend;
  readonly rowCount: number;
  readonly columnNames: readonly string[];
  readonly loadMs: number;
  buildPkIndex(keyCol: number | string): void;
  count(): number;
  sum(valueCol: number | string): number;
  countSum(valueCol: number | string): [number, number];
  filterCountSum(filterCol: number | string, pred: FilterPred, threshold: number, valueCol: number | string): [number, number];
  rangeCountSum(lo: number, hi: number, valueCol: number | string): [number, number];
  point(key: number, valueCol: number | string): number;
  groupBy(groupCol: number | string, valueCol: number | string): GroupByResult;
  dispose(): void;
}

/** Minimal surface exposed by `rul-sqlite-wasm`'s wasm-bindgen `Engine` class. */
export interface RulSqliteWasmEngineLike {
  create_table(name: string): void;
  add_column(table: string, data: Float64Array): void;
  build_pk_index(table: string, keyCol: number): void;
  row_count(table: string): number;
  count(table: string): number;
  sum(table: string, valueCol: number): number;
  count_sum(table: string, valueCol: number): Float64Array;
  filter_count_sum(table: string, filterCol: number, pred: string, thr: number, valueCol: number): Float64Array;
  range_count_sum(table: string, lo: number, hi: number, valueCol: number): Float64Array;
  point(table: string, key: number, valueCol: number): number;
  group_by(table: string, groupCol: number, valueCol: number): { keys: Float64Array; counts: Float64Array; sums: Float64Array };
  free?(): void;
}

export interface RulSqliteWasmModuleLike {
  default?: (moduleOrPath?: string | URL | Response | BufferSource | WebAssembly.Module) => Promise<unknown>;
  Engine: new () => RulSqliteWasmEngineLike;
}

export interface ColumnarDataset {
  names: string[];
  columns: Float64Array[];
  /** Per-column string dictionary for categorical/enum columns encoded as 0..K-1. */
  dictionaries: Record<number, string[]>;
  rowCount: number;
}

export interface ColumnSpec {
  name: string;
  /** 'number' reads numeric fields (default 0); 'category' dictionary-encodes strings/values to 0..K-1. */
  kind?: 'number' | 'category';
  /** Optional custom value extractor per row. */
  get?: (row: Record<string, unknown>, index: number) => unknown;
}

/**
 * Converts an array of JSON records into Structure-of-Arrays `Float64Array` columns
 * compatible with both the JS fast path and `rul-sqlite-wasm`.
 */
export function columnarizeRows(
  rows: readonly Record<string, unknown>[],
  specs: readonly (string | ColumnSpec)[],
): ColumnarDataset {
  const n = rows.length;
  const normalized: ColumnSpec[] = specs.map((s) => (typeof s === 'string' ? { name: s, kind: 'number' } : s));
  const names = normalized.map((s) => s.name);
  const columns = normalized.map(() => new Float64Array(n));
  const dictionaries: Record<number, string[]> = {};
  const dictMaps: Array<Map<string, number> | null> = normalized.map((spec, colIdx) => {
    if (spec.kind === 'category') {
      dictionaries[colIdx] = [];
      return new Map<string, number>();
    }
    return null;
  });

  for (let i = 0; i < n; i++) {
    const row = rows[i];
    for (let c = 0; c < normalized.length; c++) {
      const spec = normalized[c];
      const raw = spec.get ? spec.get(row, i) : row[spec.name];
      const dmap = dictMaps[c];
      if (dmap) {
        const label = raw === null || raw === undefined ? '' : String(raw);
        let code = dmap.get(label);
        if (code === undefined) {
          code = dictionaries[c].length;
          dmap.set(label, code);
          dictionaries[c].push(label);
        }
        columns[c][i] = code;
      } else {
        const num = typeof raw === 'number' ? raw : Number(raw);
        columns[c][i] = Number.isFinite(num) ? num : 0;
      }
    }
  }

  return { names, columns, dictionaries, rowCount: n };
}

function resolveColIndex(col: number | string, names: readonly string[]): number {
  if (typeof col === 'number') {
    if (col < 0 || col >= names.length) throw new RangeError(`Column index ${col} out of range (0..${names.length - 1})`);
    return col;
  }
  const idx = names.indexOf(col);
  if (idx < 0) throw new RangeError(`Unknown column '${col}'`);
  return idx;
}

function lowerBound(arr: Float64Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function attachLabels(res: GroupByResult, dict?: string[]): GroupByResult {
  if (!dict) return res;
  const labels = new Array<string>(res.keys.length);
  for (let i = 0; i < res.keys.length; i++) {
    const k = res.keys[i];
    labels[i] = dict[k] ?? String(k);
  }
  return { ...res, labels };
}

/**
 * Pure-JS typed-array columnar engine matching `rul-sqlite-wasm`'s exact frame semantics.
 * Zero WASM overhead — ideal for datasets under `wasmThreshold` or restricted environments.
 */
export function createJsAnalyticsEngine(dataset: ColumnarDataset): AgulAnalyticsEngine {
  const t0 = performance.now();
  const { names, columns, dictionaries, rowCount } = dataset;
  let pkKeyCol: number | null = null;
  let pkSortedCols: Float64Array[] | null = null;
  const loadMs = performance.now() - t0;

  return {
    backend: 'js',
    rowCount,
    columnNames: names,
    loadMs,
    buildPkIndex(keyCol) {
      const kIdx = resolveColIndex(keyCol, names);
      const keys = columns[kIdx];
      // Match rul-sqlite-wasm: a NaN primary key is rejected at index build time.
      if (keys.includes(Number.NaN)) throw new Error('NaN primary key');
      let sorted = true;
      for (let i = 1; i < rowCount; i++) {
        if (keys[i - 1] > keys[i]) {
          sorted = false;
          break;
        }
      }
      if (sorted) {
        pkSortedCols = columns.map((c) => c.slice());
      } else {
        const order = new Int32Array(rowCount);
        for (let i = 0; i < rowCount; i++) order[i] = i;
        order.sort((a, b) => keys[a] - keys[b]);
        pkSortedCols = columns.map((c) => {
          const out = new Float64Array(rowCount);
          for (let i = 0; i < rowCount; i++) out[i] = c[order[i]];
          return out;
        });
      }
      pkKeyCol = kIdx;
    },
    count() {
      return rowCount;
    },
    sum(valueCol) {
      const col = columns[resolveColIndex(valueCol, names)];
      let s = 0;
      for (let i = 0; i < rowCount; i++) s += col[i];
      return s;
    },
    countSum(valueCol) {
      return [rowCount, this.sum(valueCol)];
    },
    filterCountSum(filterCol, pred, threshold, valueCol) {
      const f = columns[resolveColIndex(filterCol, names)];
      const v = columns[resolveColIndex(valueCol, names)];
      let cnt = 0;
      let sum = 0;
      if (pred === 'gt') {
        for (let i = 0; i < rowCount; i++) if (f[i] > threshold) { cnt++; sum += v[i]; }
      } else if (pred === 'lt') {
        for (let i = 0; i < rowCount; i++) if (f[i] < threshold) { cnt++; sum += v[i]; }
      } else {
        for (let i = 0; i < rowCount; i++) if (f[i] === threshold) { cnt++; sum += v[i]; }
      }
      return [cnt, sum];
    },
    rangeCountSum(lo, hi, valueCol) {
      const vIdx = resolveColIndex(valueCol, names);
      if (Number.isNaN(lo) || Number.isNaN(hi) || hi <= lo) return [0, 0];
      if (pkSortedCols && pkKeyCol !== null) {
        const keys = pkSortedCols[pkKeyCol];
        const vals = pkSortedCols[vIdx];
        const start = lowerBound(keys, lo);
        const end = lowerBound(keys, hi);
        let sum = 0;
        for (let i = start; i < end; i++) sum += vals[i];
        return [end - start, sum];
      }
      const k = columns[0];
      const v = columns[vIdx];
      let cnt = 0;
      let sum = 0;
      for (let i = 0; i < rowCount; i++) {
        if (k[i] >= lo && k[i] < hi) {
          cnt++;
          sum += v[i];
        }
      }
      return [cnt, sum];
    },
    point(key, valueCol) {
      const vIdx = resolveColIndex(valueCol, names);
      if (Number.isNaN(key)) return Number.NaN;
      if (pkSortedCols && pkKeyCol !== null) {
        const keys = pkSortedCols[pkKeyCol];
        const idx = lowerBound(keys, key);
        return idx < rowCount && keys[idx] === key ? pkSortedCols[vIdx][idx] : Number.NaN;
      }
      const k = columns[0];
      const v = columns[vIdx];
      let sum = 0;
      for (let i = 0; i < rowCount; i++) if (k[i] === key) sum += v[i];
      return sum;
    },
    groupBy(groupCol, valueCol) {
      const gIdx = resolveColIndex(groupCol, names);
      const vIdx = resolveColIndex(valueCol, names);
      const g = columns[gIdx];
      const v = columns[vIdx];
      // Match rul-sqlite-wasm: NaN is not a valid group key (do not rely on
      // the JS Map grouping it, which would make results depend on row count).
      if (g.includes(Number.NaN)) throw new Error('NaN group key');
      const map = new Map<number, [number, number]>();
      for (let i = 0; i < rowCount; i++) {
        const key = g[i] === 0 ? 0 : g[i];
        const acc = map.get(key);
        if (acc) {
          acc[0] += 1;
          acc[1] += v[i];
        } else {
          map.set(key, [1, v[i]]);
        }
      }
      const sortedKeys = Array.from(map.keys()).sort((a, b) => a - b);
      const keys = new Float64Array(sortedKeys.length);
      const counts = new Float64Array(sortedKeys.length);
      const sums = new Float64Array(sortedKeys.length);
      for (let i = 0; i < sortedKeys.length; i++) {
        const k = sortedKeys[i];
        const [c, s] = map.get(k)!;
        keys[i] = k;
        counts[i] = c;
        sums[i] = s;
      }
      return attachLabels({ keys, counts, sums }, dictionaries[gIdx]);
    },
    dispose() {
      pkSortedCols = null;
    },
  };
}

const loadedModules = new Map<string, Promise<RulSqliteWasmModuleLike>>();

export interface AdaptiveAnalyticsOptions {
  /** Minimum row count before switching from JS fast-path to `rul-sqlite-wasm`. Default: `10_000`. */
  wasmThreshold?: number;
  /** Force a specific backend regardless of row count. */
  forceBackend?: AnalyticsBackend;
  /** URL to `rul_sqlite_wasm.js` (`--target web` ESM glue). */
  wasmModuleUrl?: string;
  /** Optional explicit URL to `rul_sqlite_wasm_bg.wasm` passed to `init()`. */
  wasmBinaryUrl?: string;
  /** Pre-loaded `rul-sqlite-wasm` module (for Node/Worker/test environments). */
  wasmModule?: RulSqliteWasmModuleLike;
  /** Table name inside the WASM Engine. Default: `'t'`. */
  tableName?: string;
}

async function loadWasmModule(moduleUrl: string, binaryUrl?: string): Promise<RulSqliteWasmModuleLike> {
  const cacheKey = `${moduleUrl}|${binaryUrl ?? ''}`;
  let pending = loadedModules.get(cacheKey);
  if (!pending) {
    const pendingModule = (async () => {
      const mod = (await import(/* @vite-ignore */ moduleUrl)) as RulSqliteWasmModuleLike;
      if (typeof mod.default === 'function') {
        await mod.default(binaryUrl);
      }
      return mod;
    })();
    // Never retain a rejected load forever: a transient CSP/network/init failure
    // must not disable WASM acceleration for the rest of the page session.
    // Keep successful loads cached (the common path); evict only this entry on failure.
    pendingModule.catch(() => {
      if (loadedModules.get(cacheKey) === pendingModule) {
        loadedModules.delete(cacheKey);
      }
    });
    loadedModules.set(cacheKey, pendingModule);
    pending = pendingModule;
  }
  return pending;
}

/**
 * Wraps a `rul-sqlite-wasm` `Engine` instance behind the unified `AgulAnalyticsEngine` interface.
 */
export function createWasmAnalyticsEngine(
  mod: RulSqliteWasmModuleLike,
  dataset: ColumnarDataset,
  tableName = 't',
): AgulAnalyticsEngine {
  const t0 = performance.now();
  const { names, columns, dictionaries, rowCount } = dataset;
  const raw = new mod.Engine();
  raw.create_table(tableName);
  for (const col of columns) {
    raw.add_column(tableName, col);
  }
  const loadMs = performance.now() - t0;

  return {
    backend: 'rul-sqlite-wasm',
    rowCount,
    columnNames: names,
    loadMs,
    buildPkIndex(keyCol) {
      raw.build_pk_index(tableName, resolveColIndex(keyCol, names));
    },
    count() {
      return raw.count(tableName);
    },
    sum(valueCol) {
      return raw.sum(tableName, resolveColIndex(valueCol, names));
    },
    countSum(valueCol) {
      const out = raw.count_sum(tableName, resolveColIndex(valueCol, names));
      return [out[0], out[1]];
    },
    filterCountSum(filterCol, pred, threshold, valueCol) {
      const out = raw.filter_count_sum(
        tableName,
        resolveColIndex(filterCol, names),
        pred,
        threshold,
        resolveColIndex(valueCol, names),
      );
      return [out[0], out[1]];
    },
    rangeCountSum(lo, hi, valueCol) {
      const out = raw.range_count_sum(tableName, lo, hi, resolveColIndex(valueCol, names));
      return [out[0], out[1]];
    },
    point(key, valueCol) {
      return raw.point(tableName, key, resolveColIndex(valueCol, names));
    },
    groupBy(groupCol, valueCol) {
      const gIdx = resolveColIndex(groupCol, names);
      const res = raw.group_by(tableName, gIdx, resolveColIndex(valueCol, names));
      return attachLabels(res, dictionaries[gIdx]);
    },
    dispose() {
      raw.free?.();
    },
  };
}

/**
 * Adaptive entry point: selects pure-JS fast path for small datasets and lazily loads
 * `rul-sqlite-wasm` once `rowCount >= wasmThreshold`, gracefully falling back to JS if
 * WASM is unavailable or fails to instantiate.
 */
export async function createAdaptiveAnalyticsEngine(
  dataset: ColumnarDataset,
  options: AdaptiveAnalyticsOptions = {},
): Promise<AgulAnalyticsEngine> {
  const threshold = options.wasmThreshold ?? 10_000;
  const wantWasm =
    options.forceBackend === 'rul-sqlite-wasm' ||
    (options.forceBackend !== 'js' && dataset.rowCount >= threshold);

  if (wantWasm && (options.wasmModule || options.wasmModuleUrl)) {
    try {
      const mod = options.wasmModule ?? (await loadWasmModule(options.wasmModuleUrl!, options.wasmBinaryUrl));
      return createWasmAnalyticsEngine(mod, dataset, options.tableName);
    } catch {
      // Fall through cleanly to JS engine if WASM is blocked by CSP or offline
    }
  }
  return createJsAnalyticsEngine(dataset);
}
