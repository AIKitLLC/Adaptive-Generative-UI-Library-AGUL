import { describe, it, expect } from 'vite-plus/test';
import { FORM_PATTERN_MAX_LENGTH, isSafePattern } from './safe-pattern.js';

describe('isSafePattern', () => {
  it('keeps everyday format patterns', () => {
    for (const pattern of [
      '^[A-Z]{3}-\\d{4}$',
      '^\\+?[0-9 ]{7,15}$',
      '^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$',
      '^(?:\\d{3}-)?\\d{4}$',
      '^(\\+|00)?\\d+$',
      '^[^@\\s]+@[^@\\s]+$',
      '^(?<code>[A-Z]{2})\\d+$',
      '^[\\]a-z]+$',
      '^(ab){2}$',
    ]) {
      expect(isSafePattern(pattern), pattern).toBe(true);
    }
  });

  it('refuses patterns that can backtrack exponentially', () => {
    for (const pattern of [
      '^(a+)+$',
      '^(a*)*$',
      '(a|aa)+$',
      '^(\\w+\\s?)*$',
      '^((ab)*)+$',
      '^(a{1,5}){2,}$',
      '^(?:a+)+$',
      '^(x+x+)+y$',
    ]) {
      expect(isSafePattern(pattern), pattern).toBe(false);
    }
  });

  it('refuses backreferences, bad syntax, empty and long patterns', () => {
    expect(isSafePattern('(a)\\1')).toBe(false);
    expect(isSafePattern('(?<x>a)\\k<x>')).toBe(false);
    expect(isSafePattern('(')).toBe(false);
    expect(isSafePattern('')).toBe(false);
    expect(isSafePattern('a'.repeat(FORM_PATTERN_MAX_LENGTH + 1))).toBe(false);
  });

  it('runs every kept pattern fast on a hostile input', () => {
    const input = `${'a'.repeat(40)}!`;
    for (const pattern of ['^[a-z]+$', '^(?:ab|cd)$', '^a+b+c+$']) {
      expect(isSafePattern(pattern)).toBe(true);
      const start = performance.now();
      new RegExp(pattern).test(input);
      expect(performance.now() - start).toBeLessThan(50);
    }
  });
});
