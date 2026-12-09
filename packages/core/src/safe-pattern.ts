/**
 * Decides whether a regex `pattern` a model wrote is safe to run in the user's browser.
 *
 * Why: the form checks the typed value against `pattern` on every keystroke, with JavaScript's
 * backtracking regex engine. A pattern such as `^(a+)+$` takes exponential time on a short input,
 * so a model (or a prompt injection reaching it) could freeze the user's tab. JavaScript can't time
 * out a regex, so unsafe patterns are refused before they run. A refused pattern only removes the
 * client-side format hint; the server still validates.
 *
 * The test is conservative, like `safe-regex`: no backreferences, no repeated group that itself holds
 * a quantifier or an alternation (star height above one), and at most two variable quantifiers. Some
 * harmless patterns are refused.
 */

/** Longest pattern a model form may use. */
export const FORM_PATTERN_MAX_LENGTH = 256;
/**
 * Most variable-length quantifiers (`?`, `*`, `+`, `{n,}`, `{n,m}` with m > n) a pattern may hold.
 * Why: adjacent ones over the same characters, such as `\d*\d*\d*`, backtrack polynomially (three
 * `\d{0,100}` take about 350 ms on 128 characters), and enough of them act exponentially even without
 * nesting. With two, the worst case is quadratic and stays in the low milliseconds; `^\+?\d+$` and
 * `^\S+@\S+$` still fit.
 */
export const FORM_PATTERN_MAX_QUANTIFIERS = 2;
/**
 * Most paths the alternations of a pattern may open together: the product of the branch counts of
 * every group. Why: `(a|a)(a|a)(a|a)...` has no quantifier at all, yet each group doubles the work
 * when the match fails (22 groups take 150 ms). A single choice list such as `(jpg|png|gif|webp)` fits.
 */
export const FORM_PATTERN_MAX_PATHS = 16;
/**
 * Longest value a model form checks against its pattern. `cleanFormSchema` caps the field's
 * `maxLength` at this when it keeps a pattern, so the worst allowed pattern stays fast per keystroke.
 */
export const FORM_PATTERN_MAX_INPUT = 128;

interface Group {
  risky: boolean;
  /** How many `|`-separated branches the group has at its own level. */
  branches: number;
}

interface Quantifier {
  /** Index just past the quantifier. */
  end: number;
  /** Whether it can repeat its atom more than once. */
  repeats: boolean;
  /** Whether the repeat count varies (`?`, `*`, `+`, `{n,}`, `{n,m}` with m > n). */
  variable: boolean;
}

/** The quantifier starting at `i`, if any. */
function readQuantifier(pattern: string, i: number): Quantifier | undefined {
  const c = pattern[i];
  if (c === '*' || c === '+') return { end: skipLazy(pattern, i + 1), repeats: true, variable: true };
  // `?` repeats nothing but still varies: 28 stacked `\d?` backtrack as badly as `\d*`
  if (c === '?') return { end: skipLazy(pattern, i + 1), repeats: false, variable: true };
  if (c !== '{') return undefined;
  const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
  if (!match) return undefined;
  const min = Number(match[1]);
  const max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
  return { end: skipLazy(pattern, i + match[0].length), repeats: max > 1, variable: max > min };
}

const skipLazy = (pattern: string, i: number) => (pattern[i] === '?' ? i + 1 : i);

/**
 * Whether `pattern` compiles, is short, has no backreference, no nested repetition and at most
 * `FORM_PATTERN_MAX_QUANTIFIERS` variable quantifiers. Never throws.
 */
export function isSafePattern(pattern: string): boolean {
  if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > FORM_PATTERN_MAX_LENGTH) return false;
  try {
    new RegExp(pattern);
    return scan(pattern);
  } catch {
    return false;
  }
}

function scan(pattern: string): boolean {
  let variable = 0;
  const count = (quantifier: Quantifier) => {
    if (quantifier.variable) variable += 1;
    return variable <= FORM_PATTERN_MAX_QUANTIFIERS;
  };
  const stack: Group[] = [{ risky: false, branches: 1 }];
  let paths = 1;
  const branch = (group: Group) => {
    paths *= group.branches;
    return paths <= FORM_PATTERN_MAX_PATHS;
  };
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    const top = stack[stack.length - 1];
    if (c === '\\') {
      const next = pattern[i + 1] ?? '';
      if (/[1-9]/.test(next) || next === 'k') return false;
      i += 2;
    } else if (c === '[') {
      i = skipClass(pattern, i);
    } else if (c === '(') {
      stack.push({ risky: false, branches: 1 });
      i = skipGroupPrefix(pattern, i + 1);
      continue;
    } else if (c === ')') {
      // a `)` with no open group means the scan lost track of the syntax: refuse rather than guess
      if (stack.length === 1) return false;
      const group = stack.pop() as Group;
      if (!branch(group)) return false;
      const quantifier = readQuantifier(pattern, i + 1);
      if (quantifier && !count(quantifier)) return false;
      if (quantifier?.repeats && group.risky) return false;
      const parent = stack[stack.length - 1];
      if (quantifier || group.risky) parent.risky = true;
      i = quantifier ? quantifier.end : i + 1;
      continue;
    } else if (c === '|') {
      top.risky = true;
      top.branches += 1;
      i += 1;
      continue;
    } else {
      i += 1;
    }
    const quantifier = readQuantifier(pattern, i);
    if (quantifier) {
      if (!count(quantifier)) return false;
      stack[stack.length - 1].risky = true;
      i = quantifier.end;
    }
  }
  return stack.length === 1 && branch(stack[0]);
}

/**
 * Index just past the character class that opens at `i`. Without the `u` flag JavaScript reads `[]`
 * as an empty class and `[^]` as any character, so a `]` right after `[` or `[^` closes the class.
 */
function skipClass(pattern: string, i: number): number {
  let j = i + 1;
  if (pattern[j] === '^') j += 1;
  while (j < pattern.length && pattern[j] !== ']') j += pattern[j] === '\\' ? 2 : 1;
  return j + 1;
}

/** Index past `?:`, `?=`, `?!`, `?<=`, `?<!` or `?<name>` at the start of a group. */
function skipGroupPrefix(pattern: string, i: number): number {
  if (pattern[i] !== '?') return i;
  if (pattern[i + 1] === '<' && pattern[i + 2] !== '=' && pattern[i + 2] !== '!') {
    const close = pattern.indexOf('>', i);
    return close === -1 ? i + 2 : close + 1;
  }
  return pattern[i + 1] === '<' ? i + 3 : i + 2;
}
