/**
 * Deterministic, continuous scoring math primitives for the 36-Axis Multi-Level Scorecard.
 * Every axis scores in [0, 100] from strictly measured objective inputs (zero hardcoded scores).
 */

export type Anchor = readonly [value: number, score: number];

export interface SubScore {
  readonly label: string;
  readonly weight: number;
  readonly raw: number | string | boolean;
  readonly unit?: string;
  readonly score: number;
  readonly formula: string;
}

export interface AxisResult {
  readonly id: string;
  readonly level: number;
  readonly name: string;
  readonly score: number;
  readonly maxScore: 100;
  readonly summaryMetric: string;
  readonly formula: string;
  readonly source: string;
  readonly components: readonly SubScore[];
}

export interface LevelResult {
  readonly level: number;
  readonly name: string;
  readonly score: number;
  readonly maxScore: 600;
  readonly percent: number;
  readonly axes: readonly AxisResult[];
}

export function round2(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.round(x * 100) / 100;
}

export function round3(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.round(x * 1000) / 1000;
}

export function clamp(x: number, lo: number, hi: number): number {
  if (!Number.isFinite(x)) return lo;
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Continuous piecewise-linear interpolation for "lower is better" metrics.
 * `anchors` must be sorted in ascending order of `value` with descending `score` (e.g. [[16.7, 100], [33.4, 48], [100, 0]]).
 */
export function lowerIsBetterPiecewise(value: number, anchors: readonly Anchor[]): number {
  if (!Number.isFinite(value) || anchors.length === 0) return 0;
  const first = anchors[0]!;
  if (value <= first[0]) return round2(clamp(first[1], 0, 100));
  const last = anchors[anchors.length - 1]!;
  if (value >= last[0]) return round2(clamp(last[1], 0, 100));
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [x0, y0] = anchors[i]!;
    const [x1, y1] = anchors[i + 1]!;
    if (value >= x0 && value <= x1) {
      const t = x1 === x0 ? 0 : (value - x0) / (x1 - x0);
      return round2(clamp(y0 + t * (y1 - y0), 0, 100));
    }
  }
  return 0;
}

/**
 * Continuous piecewise-linear interpolation for "higher is better" metrics.
 * `anchors` must be sorted in ascending order of `value` with ascending `score` (e.g. [[0, 0], [300, 70], [800, 100]]).
 */
export function higherIsBetterPiecewise(value: number, anchors: readonly Anchor[]): number {
  if (!Number.isFinite(value) || anchors.length === 0) return 0;
  const first = anchors[0]!;
  if (value <= first[0]) return round2(clamp(first[1], 0, 100));
  const last = anchors[anchors.length - 1]!;
  if (value >= last[0]) return round2(clamp(last[1], 0, 100));
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [x0, y0] = anchors[i]!;
    const [x1, y1] = anchors[i + 1]!;
    if (value >= x0 && value <= x1) {
      const t = x1 === x0 ? 0 : (value - x0) / (x1 - x0);
      return round2(clamp(y0 + t * (y1 - y0), 0, 100));
    }
  }
  return 0;
}

export function ratioScore(passed: number, total: number): number {
  if (total <= 0) return 0;
  return round2(clamp((passed / total) * 100, 0, 100));
}

export function weightedScore(components: readonly SubScore[]): number {
  let totalW = 0;
  let acc = 0;
  for (const c of components) {
    totalW += c.weight;
    acc += c.score * c.weight;
  }
  if (totalW <= 0) return 0;
  return round2(clamp(acc / totalW, 0, 100));
}

export function formatAnchors(anchors: readonly Anchor[], unit = ''): string {
  return anchors.map(([v, s]) => `${v}${unit}->${s}`).join(', ');
}

export function gradeFromPercent(pct: number): string {
  if (pct >= 97) return 'S+';
  if (pct >= 93) return 'S';
  if (pct >= 90) return 'A+';
  if (pct >= 85) return 'A';
  if (pct >= 80) return 'A-';
  if (pct >= 75) return 'B+';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}
