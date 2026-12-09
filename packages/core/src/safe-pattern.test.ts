import { describe, it, expect } from 'vite-plus/test';
import { readPatternShape } from './pattern-shape.js';
import { compileSafePattern, passesSafePattern } from './safe-pattern.js';

describe('readPatternShape', () => {
  it.each([
    ['^[a-z0-9-]+$', 1, 1, true],
    ['^\\d{4}-\\d{2}-\\d{2}$', 0, 1, true],
    ['^\\+?[1-9]\\d{1,14}$', 2, 1, true],
    ['^(GET|POST|PUT)$', 0, 3, true],
    ['(a|b)(c|d|e)', 0, 6, false],
    ['^a|b', 0, 2, false],
    ['^(?:\\d{3}-){2}\\d{4}$', 0, 1, true],
    ['^(?<year>\\d{4})$', 0, 1, true],
    ['^(?:ab)+$', 1, 1, true],
    ['[]a]', 0, 1, false],
    ['a{,5}', 0, 1, false],
  ])('reads %s', (pattern, variable, branches, anchored) => {
    expect(readPatternShape(pattern)).toEqual({ variable, branches, anchored });
  });

  it.each([
    '^(a+)+$',
    // safe in practice, but a repeated group must be one fixed shape, so the server checks it
    '^[a-z]+(\\.[a-z]+)*$',
    '^([a-z0-9]+-?)*$',
    '(a|a)*',
    '(a|ab){2,}',
    '(a?){5}',
    '((ab)*c)+',
    '(\\w+\\s?)+$',
    '(a)\\1',
    '(?<x>a)\\k<x>',
    '(?=a)b',
    '(?!a)b',
    // V8 takes exponential time to compile runs of grouped word boundaries
    '\\bword\\b',
    '(?:\\B)'.repeat(16) + '[^]x',
    // a repeated group must take a character each time
    '(a{0}){99999999}',
    '(^){3}',
    // V8 saves every capture on every repeat
    '(?:' + '()'.repeat(20) + '[^]){99999}x',
    '(?:(a)b)+',
    '(?:|)(.){99999}',
    '(ab)+',
    '(?:$|^){2}',
    '(?<=a)b',
    '(?<!a)b',
    '[abc',
    '(a',
    'a)',
    '*a',
    'a**',
    'a{3,1}',
    '\\',
    '',
    'a'.repeat(257),
    '('.repeat(20) + 'a' + ')'.repeat(20),
  ])('rejects %s', (pattern) => {
    expect(readPatternShape(pattern)).toBeUndefined();
  });
});

describe('compileSafePattern', () => {
  it('keeps what the browser can check and the value limit', () => {
    const slug = compileSafePattern('^[a-z0-9-]+$');
    expect(slug?.maxValueLength).toBeGreaterThan(500);
    expect(passesSafePattern(slug!, 'my-slug')).toBe(true);
    expect(passesSafePattern(slug!, 'My Slug')).toBe(false);
  });

  it('skips the check on a value past the limit instead of running it', () => {
    const safe = compileSafePattern('\\d*\\d*\\d*x')!;
    expect(safe.maxValueLength).toBeLessThan(100);
    expect(passesSafePattern(safe, '1'.repeat(safe.maxValueLength + 1))).toBe(true);
  });

  it('gives each caller its own RegExp', () => {
    compileSafePattern('^a$')!.regex.compile('^b$');
    expect(passesSafePattern(compileSafePattern('^a$')!, 'a')).toBe(true);
  });

  it('drops patterns JavaScript cannot compile', () => {
    expect(compileSafePattern('a{2}{3}')).toBeUndefined();
    expect(compileSafePattern('^*')).toBeUndefined();
  });

  // the worst inputs for shapes the grammar allows, at the longest length it allows; each must stay fast,
  // compile included (they take a few ms here)
  it.each([
    ['\\d*\\d*\\d*x', '1'],
    ['\\d*\\d*x', '1'],
    ['^\\d*\\d*\\d*\\d*x', '1'],
    ['(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)(?:a|a)a*x', 'a'],
    ['^(a|aa|aaa|aaaa)(a|aa|aaa|aaaa)(a|aa|aaa|aaaa)(a|aa|aaa|aaaa)a*a*x', 'a'],
    ['[\\s\\S]*?[\\s\\S]*?[\\s\\S]*?$x', ' '],
    ['(?:ab)*(?:ab)*(?:ab)*c', 'ab'],
    ['(?:a|a)(?:a|a)(?:a|a)[^]{2000000000}x', 'a'],
    ['[^]{9999}x', 'a'],
    ['(?:[^]{100}){100}x', 'a'],
    ['(?:^^^^^^^^[^]){2000000000}x', 'a'],
    ['(?:' + '[^]'.repeat(60) + '){2000000}x', 'a'],
    ['(?:|)(?:.){99999}', 'a'],
    ['(?:(?:(?:(?:(?:(?:(?:(?:(?:(?:.){2}){2}){2}){2}){2}){2}){2}){2}){2}){2}x', 'a'],
    ['\\w{9999}x', 'Z'],
  ])('%s stays fast at its value limit', (pattern, unit) => {
    const started = performance.now();
    const safe = compileSafePattern(pattern);
    expect(safe).toBeDefined();
    const value = unit.repeat(Math.ceil(safe!.maxValueLength / unit.length)).slice(0, safe!.maxValueLength);
    passesSafePattern(safe!, value);
    expect(performance.now() - started).toBeLessThan(150);
  });
});
