import { describe, it, expect } from 'vite-plus/test';
import { FORM_PATTERN_MAX_INPUT, FORM_PATTERN_MAX_LENGTH, isSafePattern } from './safe-pattern.js';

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
      '^[^](a+)+]',
      '[]?(a+)+]',
      '^[^](a|a)*]',
      `^${'\\d*'.repeat(6)}$`,
      `^${'\\w{0,9}'.repeat(4)}!`,
      '^\\d+\\d+\\d+\\d+x',
      '.*.*.*.*x',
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

  it('never throws, even when the scan loses track of a class', () => {
    for (const pattern of ['^[^](x[a])?]', '[]?(x[a])|b]', ')(', '[', '\\']) {
      expect(() => isSafePattern(pattern)).not.toThrow();
    }
    expect(isSafePattern(5 as unknown as string)).toBe(false);
  });

  it('keeps the worst allowed shapes fast at the input cap', () => {
    const input = `${'1'.repeat(FORM_PATTERN_MAX_INPUT)}`;
    for (const pattern of ['\\d+\\d+\\d+x', '^\\d*\\d*\\d*$', '\\S+@\\S+\\.\\S+$']) {
      expect(isSafePattern(pattern), pattern).toBe(true);
      const start = performance.now();
      new RegExp(pattern).test(input);
      expect(performance.now() - start, pattern).toBeLessThan(500);
    }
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
