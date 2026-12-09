// A JSON Schema `pattern` from an API spec, made safe to test on every keystroke.
// Why: a spec is third-party input, and a pattern such as `^([a-z0-9]+-?)*$` (a common slug check)
// takes seconds on 30 characters in JavaScript's backtracking engine, which freezes the page while the
// user types. The server still validates the value, so skipping the check in the browser is safe.
import { readPatternShape, type PatternShape } from './pattern-shape.js';

/**
 * Counted steps a check may take in the worst case. The worst shapes found in review take a few ms in
 * Node on a desktop, first run included (V8 interprets a regex on values under 1000 characters), which
 * leaves room for slower phones.
 */
export const PATTERN_STEP_BUDGET = 10_000_000;
/** Longest value ever checked in the browser. */
export const PATTERN_MAX_VALUE = 10_000;

export interface SafePattern {
  regex: RegExp;
  /** Values longer than this are not checked here, because the worst case would pass the budget. */
  maxValueLength: number;
}

/**
 * Worst-case steps for one `test` on a value of length `n`: start positions × paths × path length.
 * A path reads at most `n` characters, and between two of them it can walk the pattern at most once,
 * because every repeated group takes a character each time (see pattern-shape.ts).
 */
function worstSteps(shape: PatternShape, patternLength: number, n: number): number {
  const paths = shape.branches * (n + 1) ** shape.variable;
  const starts = shape.anchored ? 1 : n + 1;
  return starts * paths * (n + 1) * (patternLength + 1);
}

/**
 * The compiled pattern and the longest value it may be run on, or undefined when the pattern is
 * outside the safe grammar, does not compile, or cannot check even a short value within the budget.
 */
export function compileSafePattern(pattern: string): SafePattern | undefined {
  // a form compiles its patterns on every render, so keep recent results
  const known = cache.get(pattern);
  if (known !== undefined) return known ?? undefined;
  if (cache.size >= CACHE_SIZE) cache.clear();
  const compiled = compile(pattern);
  const safe = compiled && Object.freeze(compiled);
  cache.set(pattern, safe ?? null);
  return safe;
}

const CACHE_SIZE = 256;
const cache = new Map<string, SafePattern | null>();

function compile(pattern: string): SafePattern | undefined {
  const shape = readPatternShape(pattern);
  if (!shape) return undefined;
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    return undefined;
  }
  let low = -1;
  let high = PATTERN_MAX_VALUE;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (worstSteps(shape, pattern.length, mid) <= PATTERN_STEP_BUDGET) low = mid;
    else high = mid - 1;
  }
  return low < 1 ? undefined : { regex, maxValueLength: low };
}

/** Whether `value` passes `safe`: true when it matches, and also when it is too long to check here. */
export function passesSafePattern(safe: SafePattern, value: string): boolean {
  return value.length > safe.maxValueLength || safe.regex.test(value);
}
