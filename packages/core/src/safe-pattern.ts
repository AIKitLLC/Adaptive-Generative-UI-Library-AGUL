/**
 * Decides whether a regex `pattern` a model wrote is safe to run in the user's browser.
 *
 * Why: the form checks the typed value against `pattern` on every keystroke, with JavaScript's
 * backtracking regex engine. A pattern such as `^(a+)+$` takes exponential time on a short input,
 * so a model (or a prompt injection reaching it) could freeze the user's tab. JavaScript can't time
 * out a regex, so unsafe patterns are refused before they run. A refused pattern only removes the
 * client-side format hint; the server still validates.
 *
 * The test is conservative, like `safe-regex`: no backreferences, and no repeated group that itself
 * holds a quantifier or an alternation (star height above one). Some harmless patterns are refused.
 */

/** Longest pattern a model form may use. */
export const FORM_PATTERN_MAX_LENGTH = 256;

interface Group {
  risky: boolean;
}

/** Index just past a quantifier starting at `i`, and whether it can repeat more than once. */
function readQuantifier(pattern: string, i: number): { end: number; repeats: boolean } | undefined {
  const c = pattern[i];
  if (c === '*' || c === '+') return { end: skipLazy(pattern, i + 1), repeats: true };
  if (c === '?') return { end: skipLazy(pattern, i + 1), repeats: false };
  if (c !== '{') return undefined;
  const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
  if (!match) return undefined;
  const max = match[2] === undefined ? Number(match[1]) : match[3] === '' ? Infinity : Number(match[3]);
  return { end: skipLazy(pattern, i + match[0].length), repeats: max > 1 };
}

const skipLazy = (pattern: string, i: number) => (pattern[i] === '?' ? i + 1 : i);

/** Whether `pattern` compiles, is short, has no backreference and no nested repetition. */
export function isSafePattern(pattern: string): boolean {
  if (pattern.length === 0 || pattern.length > FORM_PATTERN_MAX_LENGTH) return false;
  try {
    new RegExp(pattern);
  } catch {
    return false;
  }
  const stack: Group[] = [{ risky: false }];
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
      stack.push({ risky: false });
      i = skipGroupPrefix(pattern, i + 1);
      continue;
    } else if (c === ')') {
      const group = stack.pop() ?? { risky: false };
      const quantifier = readQuantifier(pattern, i + 1);
      if (quantifier?.repeats && group.risky) return false;
      const parent = stack[stack.length - 1] ?? stack[0];
      if (quantifier || group.risky) parent.risky = true;
      i = quantifier ? quantifier.end : i + 1;
      continue;
    } else if (c === '|') {
      top.risky = true;
      i += 1;
      continue;
    } else {
      i += 1;
    }
    const quantifier = readQuantifier(pattern, i);
    if (quantifier) {
      stack[stack.length - 1].risky = true;
      i = quantifier.end;
    }
  }
  return true;
}

/** Index just past the character class that opens at `i`. */
function skipClass(pattern: string, i: number): number {
  let j = i + 1;
  if (pattern[j] === '^') j += 1;
  if (pattern[j] === ']') j += 1;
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
