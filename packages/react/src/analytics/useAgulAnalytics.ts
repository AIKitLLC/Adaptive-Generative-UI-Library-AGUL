import { useEffect, useMemo, useState } from 'react';
import {
  columnarizeRows,
  createAdaptiveAnalyticsEngine,
  type AdaptiveAnalyticsOptions,
  type AgulAnalyticsEngine,
  type AnalyticsBackend,
  type ColumnSpec,
} from './engine.js';

export interface UseAgulAnalyticsOptions extends AdaptiveAnalyticsOptions {
  /** Column specifications to extract from `rows`. */
  columns: readonly (string | ColumnSpec)[];
  /** Optional primary-key column to index eagerly once the engine loads. */
  pkColumn?: number | string;
}

export interface UseAgulAnalyticsResult {
  ready: boolean;
  backend: AnalyticsBackend | null;
  rowCount: number;
  loadMs: number;
  engine: AgulAnalyticsEngine | null;
}

/**
 * React hook that builds an adaptive columnar analytics engine over `rows`:
 * zero WASM download below `wasmThreshold`, automatic lazy `rul-sqlite-wasm`
 * acceleration above `wasmThreshold`, and automatic WASM memory cleanup on unmount.
 */
export function useAgulAnalytics(
  rows: readonly Record<string, unknown>[],
  options: UseAgulAnalyticsOptions,
): UseAgulAnalyticsResult {
  const { columns, pkColumn, wasmThreshold, forceBackend, wasmModuleUrl, wasmBinaryUrl, wasmModule, tableName } = options;

  const dataset = useMemo(() => columnarizeRows(rows, columns), [rows, columns]);
  const [engine, setEngine] = useState<AgulAnalyticsEngine | null>(null);

  useEffect(() => {
    let cancelled = false;
    let current: AgulAnalyticsEngine | null = null;

    void createAdaptiveAnalyticsEngine(dataset, {
      wasmThreshold,
      forceBackend,
      wasmModuleUrl,
      wasmBinaryUrl,
      wasmModule,
      tableName,
    }).then((inst) => {
      if (cancelled) {
        inst.dispose();
        return;
      }
      if (pkColumn !== undefined && inst.rowCount > 0) {
        inst.buildPkIndex(pkColumn);
      }
      current = inst;
      setEngine(inst);
    });

    return () => {
      cancelled = true;
      current?.dispose();
    };
  }, [dataset, pkColumn, wasmThreshold, forceBackend, wasmModuleUrl, wasmBinaryUrl, wasmModule, tableName]);

  return {
    ready: engine !== null,
    backend: engine?.backend ?? null,
    rowCount: dataset.rowCount,
    loadMs: engine?.loadMs ?? 0,
    engine,
  };
}
