/**
 * O(1)-memory streaming latency histogram supporting 10,000,000+ samples without heap growth.
 * Resolution:
 *  - [0, 1000) in 0.25 unit steps (4000 linear buckets, ideal for 0..1000 µs or 0..1000 ms)
 *  - [1000, 1e9) in logarithmic buckets (1% relative resolution)
 */
export interface SummaryStats {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  total: number;
}

const LINEAR_MAX = 1000;
const LINEAR_SCALE = 4; // 0.25 step
const LINEAR_BUCKETS = LINEAR_MAX * LINEAR_SCALE; // 4000
const LOG_BASE = 1.01;
const LOG_INV = 1 / Math.log(LOG_BASE);
const LOG_BUCKETS = 2048; // covers up to 1000 * 1.01^2048 (~7e11)

export class StreamingHistogram {
  private readonly linear = new Uint32Array(LINEAR_BUCKETS);
  private readonly log = new Uint32Array(LOG_BUCKETS);
  private count = 0;
  private total = 0;
  private maxVal = 0;

  record(value: number): void {
    const v = value < 0 || !Number.isFinite(value) ? 0 : value;
    this.count += 1;
    this.total += v;
    if (v > this.maxVal) this.maxVal = v;
    if (v < LINEAR_MAX) {
      const idx = Math.floor(v * LINEAR_SCALE);
      this.linear[idx < LINEAR_BUCKETS ? idx : LINEAR_BUCKETS - 1] += 1;
    } else {
      const idx = Math.floor(Math.log(v / LINEAR_MAX) * LOG_INV);
      this.log[idx < LOG_BUCKETS ? idx : LOG_BUCKETS - 1] += 1;
    }
  }

  private quantile(q: number): number {
    if (this.count === 0) return 0;
    const target = Math.ceil(this.count * q);
    let seen = 0;
    for (let i = 0; i < LINEAR_BUCKETS; i += 1) {
      seen += this.linear[i]!;
      if (seen >= target) return (i + 0.5) / LINEAR_SCALE;
    }
    for (let i = 0; i < LOG_BUCKETS; i += 1) {
      seen += this.log[i]!;
      if (seen >= target) return LINEAR_MAX * Math.pow(LOG_BASE, i + 0.5);
    }
    return this.maxVal;
  }

  summary(): SummaryStats {
    if (this.count === 0) {
      return { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0, total: 0 };
    }
    return {
      count: this.count,
      mean: round3(this.total / this.count),
      p50: round3(Math.min(this.quantile(0.5), this.maxVal)),
      p95: round3(Math.min(this.quantile(0.95), this.maxVal)),
      p99: round3(Math.min(this.quantile(0.99), this.maxVal)),
      max: round3(this.maxVal),
      total: round3(this.total),
    };
  }
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function summarizeArray(values: readonly number[]): SummaryStats {
  const n = values.length;
  if (n === 0) return { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0, total: 0 };
  const sorted = Float64Array.from(values).sort();
  let total = 0;
  for (let i = 0; i < n; i += 1) total += sorted[i]!;
  const q = (p: number) => sorted[Math.min(n - 1, Math.max(0, Math.ceil(n * p) - 1))]!;
  return {
    count: n,
    mean: round3(total / n),
    p50: round3(q(0.5)),
    p95: round3(q(0.95)),
    p99: round3(q(0.99)),
    max: round3(sorted[n - 1]!),
    total: round3(total),
  };
}

/**
 * Tracks per-window average cost across the stream to prove O(delta) vs O(total) complexity.
 */
export interface ComplexityWindow {
  windowIndex: number;
  tokensEnd: number;
  meanUsPerToken: number;
}

export class ComplexityTracker {
  private readonly windows: ComplexityWindow[] = [];
  private readonly windowSize: number;
  private winCount = 0;
  private winSumUs = 0;
  private totalTokens = 0;

  constructor(expectedTokens: number, buckets = 10) {
    this.windowSize = Math.max(100, Math.floor(expectedTokens / buckets));
  }

  record(us: number, tokens = 1): void {
    this.winCount += tokens;
    this.winSumUs += us;
    this.totalTokens += tokens;
    if (this.winCount >= this.windowSize) {
      this.windows.push({
        windowIndex: this.windows.length,
        tokensEnd: this.totalTokens,
        meanUsPerToken: round3(this.winSumUs / this.winCount),
      });
      this.winCount = 0;
      this.winSumUs = 0;
    }
  }

  finish(): {
    windows: ComplexityWindow[];
    earlyMeanUs: number;
    lateMeanUs: number;
    lateToEarlyRatio: number;
    isODelta: boolean;
  } {
    if (this.winCount > 0) {
      this.windows.push({
        windowIndex: this.windows.length,
        tokensEnd: this.totalTokens,
        meanUsPerToken: round3(this.winSumUs / this.winCount),
      });
      this.winCount = 0;
      this.winSumUs = 0;
    }
    if (this.windows.length < 2) {
      const m = this.windows[0]?.meanUsPerToken ?? 0;
      return { windows: this.windows, earlyMeanUs: m, lateMeanUs: m, lateToEarlyRatio: 1, isODelta: true };
    }
    // Skip window 0 JIT warmup if we have >= 4 windows
    const earlyIdx = this.windows.length >= 4 ? 1 : 0;
    const earlyMeanUs = this.windows[earlyIdx]!.meanUsPerToken;
    const lateMeanUs = this.windows[this.windows.length - 1]!.meanUsPerToken;
    const denom = Math.max(earlyMeanUs, 0.05);
    const lateToEarlyRatio = round3(lateMeanUs / denom);
    return {
      windows: this.windows,
      earlyMeanUs,
      lateMeanUs,
      lateToEarlyRatio,
      isODelta: lateToEarlyRatio <= 2.0,
    };
  }
}
