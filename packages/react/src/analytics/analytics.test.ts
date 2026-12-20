import { describe, it, expect } from 'vite-plus/test';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  columnarizeRows,
  createJsAnalyticsEngine,
  createAdaptiveAnalyticsEngine,
  createWasmAnalyticsEngine,
  type RulSqliteWasmModuleLike,
} from './engine.js';

describe('@aikitstudio/agul-react/analytics', () => {
  it('columnarizes JSON records with dictionary-encoded categories and computes exact frames in JS', () => {
    const rows = [
      { id: 10, region: 'us', amount: 100 },
      { id: 20, region: 'eu', amount: 250 },
      { id: 30, region: 'us', amount: 400 },
      { id: 40, region: 'ap', amount: 50 },
      { id: 50, region: 'eu', amount: 150 },
    ];
    const ds = columnarizeRows(rows, ['id', { name: 'region', kind: 'category' }, 'amount']);
    expect(ds.rowCount).toBe(5);
    expect(ds.dictionaries[1]).toEqual(['us', 'eu', 'ap']);

    const eng = createJsAnalyticsEngine(ds);
    expect(eng.backend).toBe('js');
    expect(eng.count()).toBe(5);
    expect(eng.sum('amount')).toBe(950);
    expect(eng.countSum('amount')).toEqual([5, 950]);
    expect(eng.filterCountSum('amount', 'gt', 150, 'amount')).toEqual([2, 650]);
    expect(eng.filterCountSum('amount', 'lt', 150, 'amount')).toEqual([2, 150]);
    expect(eng.filterCountSum('amount', 'eq', 150, 'amount')).toEqual([1, 150]);

    eng.buildPkIndex('id');
    expect(eng.rangeCountSum(20, 45, 'amount')).toEqual([3, 700]);
    expect(eng.point(30, 'amount')).toBe(400);
    expect(Number.isNaN(eng.point(999, 'amount'))).toBe(true);

    const g = eng.groupBy('region', 'amount');
    expect(g.labels).toEqual(['us', 'eu', 'ap']);
    expect(Array.from(g.counts)).toEqual([2, 2, 1]);
    expect(Array.from(g.sums)).toEqual([500, 400, 50]);
    eng.dispose();
  });

  it('keeps JS fast path below wasmThreshold and gracefully falls back when WASM fails', async () => {
    const ds = columnarizeRows(
      Array.from({ length: 100 }, (_, i) => ({ id: i, amount: i + 1 })),
      ['id', 'amount'],
    );
    const below = await createAdaptiveAnalyticsEngine(ds, {
      wasmThreshold: 10_000,
      wasmModuleUrl: 'https://nonexistent.invalid/rul_sqlite_wasm.js',
    });
    expect(below.backend).toBe('js');
    expect(below.sum('amount')).toBe(5050);

    const fallback = await createAdaptiveAnalyticsEngine(ds, {
      forceBackend: 'rul-sqlite-wasm',
      wasmModuleUrl: 'https://nonexistent.invalid/rul_sqlite_wasm.js',
    });
    expect(fallback.backend).toBe('js');
    expect(fallback.sum('amount')).toBe(5050);
  });

  it('evicts a rejected WASM load and retries the same module URL after a transient failure', async () => {
    const ds = columnarizeRows([{ id: 1, amount: 2 }], ['id', 'amount']);
    const moduleSource = `
      let attempts = 0;
      export default async function initialize() {
        attempts += 1;
        if (attempts === 1) throw new Error('transient wasm init failure');
      }
      export class Engine {
        create_table() {}
        add_column() {}
      }
    `;
    const wasmModuleUrl = `data:text/javascript,${encodeURIComponent(moduleSource)}`;

    const first = await createAdaptiveAnalyticsEngine(ds, {
      forceBackend: 'rul-sqlite-wasm',
      wasmModuleUrl,
    });
    expect(first.backend).toBe('js');
    first.dispose();

    const second = await createAdaptiveAnalyticsEngine(ds, {
      forceBackend: 'rul-sqlite-wasm',
      wasmModuleUrl,
    });
    expect(second.backend).toBe('rul-sqlite-wasm');
    second.dispose();
  });


  it('achieves exact numerical parity between JS and real rul-sqlite-wasm when pkg-node is present', async () => {
    const candidatePath = process.env.RUL_SQLITE_WASM_NODE ?? '/tmp/rul-sqlite-f8/wasm/pkg-node/rul_sqlite_wasm.js';
    if (!existsSync(candidatePath)) return;

    const req = createRequire(import.meta.url);
    const mod = req(candidatePath) as RulSqliteWasmModuleLike;
    const N = 100_000;
    const id = new Float64Array(N);
    const cat = new Float64Array(N);
    const amount = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      id[i] = i;
      cat[i] = i % 16;
      amount[i] = ((i * 73) % 10000) + 1;
    }
    const ds = { names: ['id', 'cat', 'amount'], columns: [id, cat, amount], dictionaries: {}, rowCount: N };
    const js = createJsAnalyticsEngine(ds);
    const wasm = createWasmAnalyticsEngine(mod, ds);
    expect(wasm.backend).toBe('rul-sqlite-wasm');

    expect(wasm.sum('amount')).toBe(js.sum('amount'));
    expect(wasm.filterCountSum('amount', 'gt', 9000, 'amount')).toEqual(
      js.filterCountSum('amount', 'gt', 9000, 'amount'),
    );
    js.buildPkIndex('id');
    wasm.buildPkIndex('id');
    expect(wasm.rangeCountSum(25_000, 26_000, 'amount')).toEqual(js.rangeCountSum(25_000, 26_000, 'amount'));
    expect(wasm.point(42_424, 'amount')).toBe(js.point(42_424, 'amount'));

    const gJs = js.groupBy('cat', 'amount');
    const gWasm = wasm.groupBy('cat', 'amount');
    expect(Array.from(gWasm.keys)).toEqual(Array.from(gJs.keys));
    expect(Array.from(gWasm.counts)).toEqual(Array.from(gJs.counts));
    expect(Array.from(gWasm.sums)).toEqual(Array.from(gJs.sums));

    js.dispose();
    wasm.dispose();
  });
});

  it('rejects NaN group and primary keys consistently below and at wasmThreshold', async () => {
    const wasmModuleUrl = new URL('../../../../apps/demo/public/wasm/rul_sqlite_wasm.js', import.meta.url).href;
    const wasmBinary = readFileSync(new URL('../../../../apps/demo/public/wasm/rul_sqlite_wasm_bg.wasm', import.meta.url));
    const wasmModule = (await import(/* @vite-ignore */ wasmModuleUrl)) as RulSqliteWasmModuleLike;
    await wasmModule.default?.(wasmBinary);

    for (const rowCount of [9_999, 10_000]) {
      const ids = new Float64Array(rowCount);
      const groups = new Float64Array(rowCount);
      const amounts = new Float64Array(rowCount).fill(1);
      for (let i = 1; i < rowCount; i++) {
        ids[i] = i;
        groups[i] = i % 7;
      }
      ids[0] = Number.NaN;
      groups[0] = Number.NaN;
      const ds = {
        names: ['id', 'group', 'amount'],
        columns: [ids, groups, amounts],
        dictionaries: {},
        rowCount,
      };
      const eng = await createAdaptiveAnalyticsEngine(ds, { wasmThreshold: 10_000, wasmModule });
      expect(eng.backend).toBe(rowCount < 10_000 ? 'js' : 'rul-sqlite-wasm');
      expect(() => eng.groupBy('group', 'amount')).toThrow('NaN group key');
      expect(() => eng.buildPkIndex('id')).toThrow('NaN primary key');
      eng.dispose();
    }
  });
