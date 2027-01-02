import { describe, expect, it } from 'vite-plus/test';
import { normalizeLanguage, tokenizeCode, tokenizeCodeLines } from './index.js';

describe('@aikitstudio/agul-highlight', () => {
  const samples: Array<[string, string]> = [
    ['ts', 'export const add = (a: number, b: number): number => a + b; // sum\n/* multi\nline */'],
    ['py', 'def greet(name: str) -> str:\n    # say hi\n    return f"hello {name}"\n'],
    ['rs', 'pub fn main() -> Result<(), Error> {\n    let x: u64 = 0xff_01;\n    println!("ok");\n}\n'],
    ['go', 'package main\nfunc main() {\n  var n int = 42\n  println(`raw`)\n}\n'],
    ['aln', '; Alien scanner\n(def- add ((x i64) (y i64)) -> i64\n  (if (fx> x 0) (fx+ x y) 0))\n'],
    ['json', '{"name": "agul", "deps": 0, "ok": true, "meta": null}'],
    ['yaml', 'name: agul\n# comment\nenabled: true\ncount: 42\n'],
    ['bash', '#!/bin/sh\nexport PATH="$HOME/.local/bin:$PATH"\nif [ -f a ]; then echo "ok"; fi\n'],
    ['sql', '-- query\nSELECT id, name FROM pets WHERE active = TRUE LIMIT 10;'],
    ['diff', '@@ -1,2 +1,2 @@\n-old line\n+new line\n context\n'],
  ];

  it('tokenizes all 10 language families losslessly with zero HTML output', () => {
    for (const [lang, code] of samples) {
      const tokens = tokenizeCode(code, lang);
      expect(tokens.length).toBeGreaterThan(0);
      // Lossless text invariant
      expect(tokens.map((t) => t.text).join('')).toBe(code);
      // No HTML tags synthesized by tokenizer
      expect(tokens.every((t) => typeof t.type === 'string' && typeof t.text === 'string')).toBe(true);
    }

    expect(normalizeLanguage('TypeScript')).toBe('ts');
    expect(normalizeLanguage('alien')).toBe('aln');
    expect(normalizeLanguage('unknown-xyz')).toBe('plain');

    const tsTokens = tokenizeCode('export const x: number = 42;', 'ts');
    expect(tsTokens.some((t) => t.type === 'keyword' && t.text === 'export')).toBe(true);
    expect(tsTokens.some((t) => t.type === 'type' && t.text === 'number')).toBe(true);
    expect(tsTokens.some((t) => t.type === 'number' && t.text === '42')).toBe(true);

    const alnTokens = tokenizeCode('(def- f ((x i64)) -> i64 ; cmt\n  (let* ((y 1)) y))', 'aln');
    expect(alnTokens.some((t) => t.type === 'keyword' && t.text === 'def-')).toBe(true);
    expect(alnTokens.some((t) => t.type === 'type' && t.text === 'i64')).toBe(true);
    expect(alnTokens.some((t) => t.type === 'comment' && t.text === '; cmt')).toBe(true);

    const diffTokens = tokenizeCode('@@ -1 +1 @@\n-old\n+new\n', 'diff');
    expect(diffTokens.map((t) => t.type)).toEqual(['diff-hunk', 'diff-del', 'diff-add']);
  });

  it('preserves multi-line comment tokens cleanly across tokenizeCodeLines', () => {
    const code = '/* line 1\nline 2 */\nconst a = 1;';
    const lines = tokenizeCodeLines(code, 'ts');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual([{ type: 'comment', text: '/* line 1' }]);
    expect(lines[1]).toEqual([{ type: 'comment', text: 'line 2 */' }]);
    expect(lines[2]!.some((t) => t.type === 'keyword' && t.text === 'const')).toBe(true);
  });

  it('survives hostile 5 MB single-line and ReDoS inputs in bounded O(N) time', () => {
    const hostile5mb = 'const x = "' + 'a'.repeat(5 * 1024 * 1024) + '";';
    const t0 = performance.now();
    const tokens = tokenizeCode(hostile5mb, 'ts');
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(100);
    // Above maxChars falls back cleanly to a single lossless plain token
    expect(tokens).toEqual([{ type: 'plain', text: hostile5mb }]);

    // Adversarial nested punctuation within maxChars stays strictly O(N)
    const nested = '((((((((((/*unclosed'.repeat(5000);
    const t1 = performance.now();
    const tks = tokenizeCode(nested, 'ts');
    expect(performance.now() - t1).toBeLessThan(100);
    expect(tks.map((t) => t.text).join('')).toBe(nested);
  });

  it('charCode scanner (#183) keeps lossless token parity for aln, yaml, ts, sql and respects maxChars cap vs uncapped', () => {
    const cases: Array<{ lang: string; code: string; expected: Array<[string, string]> }> = [
      {
        lang: 'aln',
        code: '; header comment\n(module demo (export main)\n  (def- main ((n i64)) -> bool\n    (let* ((s "hi\\"\\\\x") (ok true))\n      (and ok (fx> n 0x10)))))\n',
        expected: [
          ['comment', '; header comment'],
          ['keyword', 'module'],
          ['type', 'i64'],
          ['type', 'bool'],
          ['string', '"hi\\"\\\\x"'],
          ['number', '0x10'],
        ],
      },
      {
        lang: 'yaml',
        code: 'service: agul\n# lf-comment\nreplicas: 3 # scale\r\nenabled: true\r\nnotes: "hello: world"\r\n',
        expected: [
          ['comment', '# lf-comment'],
          ['comment', '# scale\r'],
          ['string', '"hello: world"'],
          ['number', '3'],
        ],
      },
      {
        lang: 'ts',
        code: 'interface User { id: number; name: string }\n/* block */\nconst u: User = { id: 0xff_10, name: `ok\\`1` }; // tail\n',
        expected: [
          ['keyword', 'interface'],
          ['type', 'number'],
          ['type', 'string'],
          ['comment', '/* block */'],
          ['number', '0xff_10'],
          ['string', '`ok\\`1`'],
          ['comment', '// tail'],
        ],
      },
      {
        lang: 'sql',
        code: '-- top\nSELECT u.id, u.email FROM users u WHERE u.active = TRUE AND u.score >= 99.5;\n',
        expected: [
          ['comment', '-- top'],
          ['keyword', 'SELECT'],
          ['keyword', 'FROM'],
          ['keyword', 'WHERE'],
          ['number', '99.5'],
        ],
      },
    ];

    for (const { lang, code, expected } of cases) {
      const tokens = tokenizeCode(code, lang);
      expect(tokens.map((t) => t.text).join('')).toBe(code);
      for (const [type, text] of expected) {
        expect(tokens.some((t) => t.type === type && t.text === text), `${lang}: missing ${type}:${text}`).toBe(true);
      }
    }

    // Explicit maxChars cap vs uncapped option
    const medium = 'const n = 42;\n'.repeat(2000);
    const capped = tokenizeCode(medium, 'ts', { maxChars: 100 });
    expect(capped).toEqual([{ type: 'plain', text: medium }]);

    const uncapped = tokenizeCode(medium, 'ts', { maxChars: Number.POSITIVE_INFINITY });
    expect(uncapped.length).toBeGreaterThan(2000);
    expect(uncapped.map((t) => t.text).join('')).toBe(medium);
    expect(uncapped[0]).toEqual({ type: 'keyword', text: 'const' });
  });
});
