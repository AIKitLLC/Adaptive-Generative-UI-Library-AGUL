import { buildSync } from 'esbuild';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';

export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeMs(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / Math.max(1, sorted.length);
  return {
    samples: sorted.length,
    minMs: Number(sorted[0].toFixed(3)),
    p50Ms: Number(percentile(sorted, 50).toFixed(3)),
    p95Ms: Number(percentile(sorted, 95).toFixed(3)),
    p99Ms: Number(percentile(sorted, 99).toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
    meanMs: Number(mean.toFixed(3)),
  };
}

export function gcNow() {
  if (typeof global.gc === 'function') global.gc();
}

export function heapMB() {
  return process.memoryUsage().heapUsed / (1024 * 1024);
}

/**
 * Runs `warmup` + `iterations` synchronous calls with GC isolation before and after,
 * reporting p50/p95/p99/max latency, ops/sec (when `opsPerIter` given), peak heap, and post-GC retained delta.
 */
export function benchSync(fn, { warmup = 1, iterations = 7, opsPerIter = 1 } = {}) {
  for (let i = 0; i < warmup; i += 1) fn();
  gcNow();
  const baseHeap = heapMB();
  let peakHeap = baseHeap;
  const times = [];
  let lastResult;
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    lastResult = fn();
    times.push(performance.now() - t0);
    const h = heapMB();
    if (h > peakHeap) peakHeap = h;
  }
  const stats = summarizeMs(times);
  lastResult = undefined;
  gcNow();
  const retainedDeltaMB = Number((heapMB() - baseHeap).toFixed(2));
  const peakHeapMB = Number(peakHeap.toFixed(2));
  const opsPerSec = stats.p50Ms > 0 ? Math.round((opsPerIter / stats.p50Ms) * 1000) : 0;
  return {
    ...stats,
    opsPerIter,
    opsPerSec,
    peakHeapMB,
    retainedDeltaMB,
  };
}

export async function benchAsync(fn, { warmup = 1, iterations = 5, opsPerIter = 1 } = {}) {
  for (let i = 0; i < warmup; i += 1) await fn();
  gcNow();
  const baseHeap = heapMB();
  let peakHeap = baseHeap;
  const times = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
    const h = heapMB();
    if (h > peakHeap) peakHeap = h;
  }
  const stats = summarizeMs(times);
  gcNow();
  const retainedDeltaMB = Number((heapMB() - baseHeap).toFixed(2));
  const peakHeapMB = Number(peakHeap.toFixed(2));
  const opsPerSec = stats.p50Ms > 0 ? Math.round((opsPerIter / stats.p50Ms) * 1000) : 0;
  return {
    ...stats,
    opsPerIter,
    opsPerSec,
    peakHeapMB,
    retainedDeltaMB,
  };
}

export function measureEsbuildBundle(repoRoot, code, externals = []) {
  const res = buildSync({
    stdin: { contents: code, resolveDir: repoRoot, loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    metafile: true,
    logLevel: 'error',
    external: externals,
  });
  const out = res.outputFiles[0].contents;
  const gz = gzipSync(out, { level: 9 });
  const inputs = Object.keys(res.metafile?.inputs ?? {});
  const outputMeta = Object.values(res.metafile?.outputs ?? {})[0];
  const extImports = (outputMeta?.imports ?? []).map((i) => i.path);
  const hasAntd =
    inputs.some((p) => /node_modules\/(antd|@ant-design)\//.test(p)) ||
    extImports.some((p) => p === 'antd' || p.startsWith('antd/') || p.startsWith('@ant-design/'));
  return {
    rawBytes: out.length,
    minKB: Number((out.length / 1024).toFixed(2)),
    gzBytes: gz.length,
    gzKB: Number((gz.length / 1024).toFixed(2)),
    hasAntd,
  };
}

export function assertNoHostPaths(text, label) {
  const re = new RegExp(['(?:/', 'Users|/', 'home)/|[A-Za-z]:\\\\', 'Users\\\\'].join(''), 'i');
  if (re.test(text)) {
    throw new Error(`Absolute host-path leak detected in ${label}`);
  }
}

export function assertAllFiniteNumbers(value, label = 'report', currentPath = '$') {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number (${value}) detected in ${label} at ${currentPath}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertAllFiniteNumbers(value[i], label, `${currentPath}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertAllFiniteNumbers(v, label, `${currentPath}.${k}`);
    }
  }
}
