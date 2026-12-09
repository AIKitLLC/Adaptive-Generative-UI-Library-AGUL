// Reads the shape of a JSON Schema `pattern` (JavaScript regex syntax, no flags) to bound how much
// work the backtracking engine can do on it.
// Why an allow-list and not a list of bad shapes: earlier reviews kept finding new slow shapes that a
// deny-list missed. Here a pattern is accepted only when it fits a small grammar whose worst case can
// be counted: no backreferences, no lookarounds, no `\b` or `\B` (V8 takes exponential time to
// compile a run of grouped word boundaries, before any value is tested), and a group repeated more
// than once must match one fixed shape of at least one character (no `|`, no `*`, `+`, `?` or `{m,n}`
// inside) and must not capture. Anything else returns undefined.

/** Longest pattern read. Real API patterns are short; a long one is left to the server. */
export const PATTERN_MAX_LENGTH = 256;
const MAX_DEPTH = 16;

/**
 * Counted shape of a pattern. A match attempt takes at most `branches × (n + 1) ^ variable` paths
 * through it on an input of length `n`.
 */
export interface PatternShape {
  /** Quantifiers whose count can vary (`*`, `+`, `?`, `{m,n}` with m < n). */
  variable: number;
  /** Upper bound on the number of ways the `|` alternatives can be picked in one attempt. */
  branches: number;
  /** Starts with `^` outside any group and has no top-level `|`, so only position 0 can match. */
  anchored: boolean;
}

interface Part {
  variable: number;
  branches: number;
  /** Whether some way through it matches at least one character. */
  consumes: boolean;
  /** Capturing groups inside it. */
  captures: number;
}

class Reject extends Error {}

const isDigit = (char: string | undefined) => char !== undefined && char >= '0' && char <= '9';

/** Shape of `pattern`, or undefined when it is outside the grammar or too long. */
export function readPatternShape(pattern: string): PatternShape | undefined {
  if (pattern.length === 0 || pattern.length > PATTERN_MAX_LENGTH) return undefined;
  try {
    const reader = new Reader(pattern);
    const { part, alternatives } = reader.disjunction(0);
    if (reader.at !== pattern.length) return undefined;
    return { variable: part.variable, branches: part.branches, anchored: pattern[0] === '^' && alternatives === 1 };
  } catch (error) {
    if (error instanceof Reject) return undefined;
    throw error;
  }
}

class Reader {
  at = 0;
  constructor(private readonly text: string) {}

  /** `a|b|c` up to a `)` or the end. Paths add up across alternatives; the variable count is the largest. */
  disjunction(depth: number): { part: Part; alternatives: number } {
    if (depth > MAX_DEPTH) throw new Reject();
    let variable = 0;
    let branches = 0;
    let alternatives = 0;
    let consumes = false;
    let captures = 0;
    for (;;) {
      const alt = this.sequence(depth);
      variable = Math.max(variable, alt.variable);
      branches += alt.branches;
      consumes ||= alt.consumes;
      captures += alt.captures;
      alternatives += 1;
      if (this.text[this.at] !== '|') return { part: { variable, branches, consumes, captures }, alternatives };
      this.at += 1;
    }
  }

  /** Atoms one after another. Variable counts add up; branch counts multiply. */
  private sequence(depth: number): Part {
    let variable = 0;
    let branches = 1;
    let consumes = false;
    let captures = 0;
    while (this.at < this.text.length && this.text[this.at] !== '|' && this.text[this.at] !== ')') {
      const atom = this.atom(depth);
      const quantifier = this.quantifier();
      if (quantifier) {
        // A group that repeats must be one fixed shape, or its repeats can split the input many ways,
        // and must take a character each time, so every repeat moves forward in the value. It may not
        // capture, or hold a capturing group: V8 saves each capture on every repeat, far more than a step.
        // `(?:…)` works the same for a pattern check.
        const fixed =
          atom.part.variable === 0 && atom.part.branches === 1 && atom.part.consumes && atom.part.captures === 0;
        if (quantifier.max > 1 && atom.capturing) throw new Reject();
        if (quantifier.max > 1 && atom.group && !fixed) throw new Reject();
        if (quantifier.min !== quantifier.max) variable += 1;
      }
      variable += atom.part.variable;
      branches *= atom.part.branches;
      // `x{0}` matches nothing, so a group made only of it would repeat without moving forward
      consumes ||= atom.part.consumes && (quantifier === undefined || quantifier.max > 0);
      captures += atom.part.captures + (atom.capturing ? 1 : 0);
    }
    return { variable, branches, consumes, captures };
  }

  private atom(depth: number): { part: Part; group: boolean; capturing: boolean } {
    const char = this.text[this.at];
    const plain = { part: { variable: 0, branches: 1, consumes: true, captures: 0 }, group: false, capturing: false };
    const zeroWidth = { ...plain, part: { ...plain.part, consumes: false } };
    if (char === '(') {
      const capturing = this.groupOpening();
      const { part } = this.disjunction(depth + 1);
      if (this.text[this.at] !== ')') throw new Reject();
      this.at += 1;
      return { part, group: true, capturing };
    }
    if (char === '\\') {
      const next = this.text[this.at + 1];
      // `\1`…`\9` and `\k<name>` are backreferences, which no budget can bound.
      // `\b` and `\B` are rejected: see the note at the top.
      if (next === undefined || (next >= '1' && next <= '9') || next === 'k' || next === 'b' || next === 'B') throw new Reject();
      this.at += 2;
      return plain;
    }
    if (char === '[') {
      this.characterClass();
      return plain;
    }
    // A quantifier with nothing before it is a syntax error.
    if (char === '*' || char === '+' || char === '?') throw new Reject();
    if (char === '{' && this.readBraces(this.at)) throw new Reject();
    this.at += 1;
    return char === '^' || char === '$' ? zeroWidth : plain;
  }

  /** Steps past `(`, `(?:` or `(?<name>` and says whether the group captures; lookarounds are rejected. */
  private groupOpening(): boolean {
    this.at += 1;
    if (this.text[this.at] !== '?') return true;
    const kind = this.text[this.at + 1];
    if (kind === ':') {
      this.at += 2;
      return false;
    }
    if (kind === '<' && this.text[this.at + 2] !== '=' && this.text[this.at + 2] !== '!') {
      const close = this.text.indexOf('>', this.at + 2);
      if (close < 0) throw new Reject();
      this.at = close + 1;
      return true;
    }
    throw new Reject();
  }

  /** `[...]`, where `]` right after `[` or `[^` closes an empty class, as in JavaScript. */
  private characterClass(): void {
    let at = this.at + 1;
    if (this.text[at] === '^') at += 1;
    while (at < this.text.length && this.text[at] !== ']') at += this.text[at] === '\\' ? 2 : 1;
    if (at >= this.text.length) throw new Reject();
    this.at = at + 1;
  }

  private quantifier(): { min: number; max: number } | undefined {
    const char = this.text[this.at];
    let result: { min: number; max: number } | undefined;
    if (char === '*') result = { min: 0, max: Infinity };
    else if (char === '+') result = { min: 1, max: Infinity };
    else if (char === '?') result = { min: 0, max: 1 };
    if (result) this.at += 1;
    else if (char === '{') {
      const braces = this.readBraces(this.at);
      if (!braces) return undefined;
      this.at = braces.end;
      result = braces;
    }
    if (!result) return undefined;
    if (this.text[this.at] === '?') this.at += 1; // lazy: same paths, other order
    // A second quantifier right after (`a**`) is a syntax error.
    const after = this.text[this.at];
    if (after === '*' || after === '+' || after === '?' || (after === '{' && this.readBraces(this.at))) throw new Reject();
    return result;
  }

  /** `{m}`, `{m,}` or `{m,n}` starting at `from`; anything else is a literal `{` in this syntax. */
  private readBraces(from: number): { min: number; max: number; end: number } | undefined {
    let at = from + 1;
    const start = at;
    while (isDigit(this.text[at])) at += 1;
    if (at === start) return undefined;
    const min = Number(this.text.slice(start, at));
    let max = min;
    if (this.text[at] === ',') {
      at += 1;
      const maxStart = at;
      while (isDigit(this.text[at])) at += 1;
      max = at === maxStart ? Infinity : Number(this.text.slice(maxStart, at));
    }
    if (this.text[at] !== '}') return undefined;
    if (max < min) throw new Reject();
    return { min, max, end: at + 1 };
  }
}
