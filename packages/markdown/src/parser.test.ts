import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  FrameBatcher,
  IncrementalMarkdownParser,
  MAX_LINE_BYTES,
  MAX_NESTING_DEPTH,
  parseFull,
  parseInline,
  parseIncremental,
  sanitizeUrl,
} from './index.js';
import { AGUL_MARKDOWN_WASM_BASE64 } from './wasm-bytes.js';

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSplit(text: string, seed: number, maxChunk = 7): string[] {
  const rng = mulberry32(seed);
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    const step = 1 + Math.floor(rng() * maxChunk);
    chunks.push(text.slice(i, i + step));
    i += step;
  }
  return chunks;
}

const RICH_FIXTURE = [
  '# Heading 1',
  '',
  'A paragraph with **bold**, *italic*, `inline()`, ~~strike~~ and [AGUL](https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL).',
  '',
  '## Table',
  '',
  '| Col A | Col B | Col C |',
  '| :--- | :---: | ---: |',
  '| 1 | two | 3.0 |',
  '| 4 | five | 6.0 |',
  '',
  '### Code Fence',
  '',
  '```typescript',
  'export function add(a: number, b: number) {',
  '  return a + b;',
  '}',
  '```',
  '',
  '~~~python',
  'def hello():',
  '    return "world"',
  '~~~',
  '',
  '- item one',
  '  - nested item',
  '    - deep item',
  '',
  '1. first',
  '2. second',
  '',
  '> quote line 1',
  '> > nested quote',
  '',
  '---',
  '',
  '<thinking>Plan step 1\nPlan step 2</thinking>',
  '',
  '<artifact id="a1" type="code">const ok = true;</artifact>',
  '',
  '<evil-tag onclick="alert(1)">must stay text</evil-tag>',
].join('\n');

describe('@aikitstudio/agul-markdown', () => {
  it('ships a zero-import WebAssembly binary pinned by SHA-256 and matching wasm/agul_markdown.wasm', () => {
    const wasmDir = join(import.meta.dirname, '..', 'wasm');
    const wasmFile = readFileSync(join(wasmDir, 'agul_markdown.wasm'));
    const shaManifest = readFileSync(join(wasmDir, 'agul_markdown.wasm.sha256'), 'utf8').trim();
    const shaMatch = shaManifest.match(/^([0-9a-f]{64})\s+\*?agul_markdown\.wasm$/);
    expect(shaMatch).not.toBeNull();
    const expectedSha = shaMatch![1]!;
    const bytes = Buffer.from(AGUL_MARKDOWN_WASM_BASE64, 'base64');
    expect(createHash('sha256').update(wasmFile).digest('hex')).toBe(expectedSha);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(expectedSha);
    expect(bytes.equals(wasmFile)).toBe(true);

    const mod = new WebAssembly.Module(bytes);
    expect(WebAssembly.Module.imports(mod)).toEqual([]);
    const names = WebAssembly.Module.exports(mod).map((e) => e.name);
    expect(names).toContain('memory');
    expect(names).toContain('md_state_init');
    expect(names).toContain('md_scan_chunk');
  });

  it('produces bit-for-bit identical blocks across Alien WASM and JS Hermes fallback', () => {
    const wasmBlocks = parseFull(RICH_FIXTURE, { backend: 'wasm' });
    const jsBlocks = parseFull(RICH_FIXTURE, { backend: 'js' });
    expect(wasmBlocks).toEqual(jsBlocks);
    expect(wasmBlocks.some((b) => b.kind === 'heading' && b.level === 1)).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'table' && b.rows.length === 2)).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'code' && b.lang === 'typescript')).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'code' && b.lang === 'python' && b.fenceChar === '~')).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'list' && !b.ordered && b.items.length === 3)).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'list' && b.ordered && b.items.length === 2)).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'blockquote' && b.depth === 2)).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'thematic-break')).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'custom-tag' && b.tag === 'thinking')).toBe(true);
    expect(wasmBlocks.some((b) => b.kind === 'custom-tag' && b.tag === 'artifact' && b.attrs.id === 'a1')).toBe(true);
    // Disallowed custom tag MUST stay a plain paragraph (never custom-tag)
    expect(wasmBlocks.some((b) => b.kind === 'custom-tag' && b.tag === 'evil-tag')).toBe(false);
    expect(wasmBlocks.some((b) => b.kind === 'paragraph' && b.text.includes('<evil-tag'))).toBe(true);
  });

  it('satisfies parseIncremental === parseFull under 50 arbitrary random chunk splits (WASM + JS)', () => {
    const fullWasm = parseFull(RICH_FIXTURE, { backend: 'wasm' });
    const fullJs = parseFull(RICH_FIXTURE, { backend: 'js' });
    expect(fullWasm).toEqual(fullJs);

    // 1-char splits (worst case: splits every fence, heading, CRLF, tag)
    const crlfFixture = RICH_FIXTURE.replace(/\n/g, '\r\n');
    expect(parseIncremental(randomSplit(crlfFixture, 1, 1), { backend: 'wasm' })).toEqual(
      parseFull(crlfFixture, { backend: 'wasm' }),
    );

    for (let seed = 1; seed <= 50; seed += 1) {
      const chunks = randomSplit(RICH_FIXTURE, seed * 31, (seed % 11) + 1);
      const incWasm = parseIncremental(chunks, { backend: 'wasm' });
      const incJs = parseIncremental(chunks, { backend: 'js' });
      expect(incWasm).toEqual(fullWasm);
      expect(incJs).toEqual(fullJs);
    }
  });

  it('keeps completed blocks strictly immutable once close-block is emitted', () => {
    const parser = new IncrementalMarkdownParser({ backend: 'wasm' });
    const ops1 = parser.push('# Title\n\nFirst paragraph.\n\n');
    expect(ops1.some((op) => op.type === 'close-block')).toBe(true);
    const snapshot0 = parser.getBlocks()[0];
    const snapshot1 = parser.getBlocks()[1];
    expect(snapshot0?.closed).toBe(true);
    expect(snapshot1?.closed).toBe(true);

    for (let i = 0; i < 200; i += 1) {
      parser.push(`Line ${i} streaming\n\n`);
    }
    parser.end();

    // Object identity preserved: completed blocks are never re-allocated or re-parsed
    expect(parser.getBlocks()[0]).toBe(snapshot0);
    expect(parser.getBlocks()[1]).toBe(snapshot1);
  });

  it('batches multiple token deltas via FrameBatcher before crossing the WASM boundary', () => {
    const parser = new IncrementalMarkdownParser({ backend: 'wasm' });
    let callbackCount = 0;
    const batcher = new FrameBatcher(parser, () => {
      callbackCount += 1;
    });
    for (let i = 0; i < 500; i += 1) {
      batcher.enqueue(`tok${i} `);
    }
    batcher.enqueue('\n\n# Done\n');
    const ops = batcher.end();
    expect(ops.length).toBeGreaterThan(0);
    expect(callbackCount).toBeLessThanOrEqual(2);
    expect(parser.getBlocks().some((b) => b.kind === 'heading' && b.text === 'Done')).toBe(true);
  });

  it('shares one animation frame across 20 FrameBatchers and handles re-entrant enqueue and sibling dispose', () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    const scheduled = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    let rafCalls = 0;
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafCalls += 1;
      const id = nextId++;
      scheduled.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      scheduled.delete(id);
    };
    const runNextFrame = () => {
      const entries = [...scheduled.entries()];
      scheduled.clear();
      for (const [, cb] of entries) cb(0);
    };

    try {
      const batchers: FrameBatcher[] = [];
      const flushes = Array.from({ length: 20 }, () => 0);
      for (let i = 0; i < 20; i += 1) {
        const parser = new IncrementalMarkdownParser({ backend: 'wasm' });
        const batcher = new FrameBatcher(parser, () => {
          flushes[i]! += 1;
          if (i === 0 && flushes[0] === 1) {
            batcher.enqueue('second frame\n\n');
            batchers[1]!.dispose();
          }
        });
        batchers.push(batcher);
        batcher.enqueue(`stream ${i}\n\n`);
      }
      // All 20 batchers coalesce onto ONE shared rAF registration.
      expect(rafCalls).toBe(1);
      expect(scheduled.size).toBe(1);

      runNextFrame();
      // Batcher 0 flushed once (re-entrant enqueue deferred); batcher 1 skipped after sibling dispose.
      expect(flushes[0]).toBe(1);
      expect(flushes[1]).toBe(0);
      expect(flushes.slice(2).every((count) => count === 1)).toBe(true);
      // Re-entrant enqueue scheduled exactly one follow-up frame.
      expect(rafCalls).toBe(2);
      expect(scheduled.size).toBe(1);

      runNextFrame();
      expect(flushes[0]).toBe(2);
      expect(scheduled.size).toBe(0);

      for (const b of batchers) b.dispose();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });

  it('sanitizes dangerous URLs and never parses raw HTML in inline nodes', () => {
    expect(sanitizeUrl('https://example.com/path?a=1')).toBe('https://example.com/path?a=1');
    expect(sanitizeUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    expect(sanitizeUrl('/relative/path')).toBe('/relative/path');
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('JAVASCRIPT:alert(1)')).toBeNull();
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeUrl('//evil.com/phish')).toBeNull();

    const nodes = parseInline('[click](javascript:alert(1)) <script>alert(1)</script> [safe](https://ok.test)');
    const links = nodes.filter((n) => n.type === 'link');
    expect(links).toHaveLength(1);
    expect(links[0]!.href).toBe('https://ok.test');
    expect(nodes.some((n) => n.type === 'text' && n.value.includes('<script>'))).toBe(true);
  });

  it('survives Scenario 5 hostile fuzz payloads in bounded time and bounded depth', () => {
    // 1. 10,000-deep nesting
    const deepBq = '> '.repeat(10_000) + 'leaf\n\n';
    const deepList = '  '.repeat(5_000) + '- leaf\n\n';
    // 2. 5 MB single line
    const fiveMbLine = 'x'.repeat(5 * 1024 * 1024) + '\n\n';
    // 3. Unclosed fences + XSS payloads
    const xssAndUnclosed =
      '<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n```ts\nconst open = true;\n~~~py\nstill_open = 1';

    const t0 = performance.now();
    for (const backend of ['wasm', 'js'] as const) {
      const parser = new IncrementalMarkdownParser({ backend });
      parser.push(deepBq);
      parser.push(deepList);
      // Stream 5 MB line in 4 KB chunks
      for (let off = 0; off < fiveMbLine.length; off += 4096) {
        parser.push(fiveMbLine.slice(off, off + 4096));
      }
      parser.push(xssAndUnclosed);
      parser.end();

      const blocks = parser.getBlocks();
      const bq = blocks.find((b) => b.kind === 'blockquote');
      expect(bq?.kind === 'blockquote' && bq.depth).toBeLessThanOrEqual(MAX_NESTING_DEPTH);

      // No single paragraph block exceeds MAX_LINE_BYTES due to soft-wrapping
      for (const b of blocks) {
        if (b.kind === 'paragraph') {
          expect(b.text.length).toBeLessThanOrEqual(MAX_LINE_BYTES);
        }
      }

      // Unclosed fence safely closed on end()
      const last = blocks.at(-1);
      expect(last?.kind).toBe('code');
      expect(last?.closed).toBe(true);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(2000);
  });

  it('blocks entity-, control-, unicode-, and backslash-obfuscated URLs and strips hostile custom-tag attributes', () => {
    const blockedUrls = [
      'javascript&#58;alert(1)',
      'javascript&#x3a;alert(1)',
      'javascript&colon;alert(1)',
      '&#106;avascript:alert(1)',
      '&#x6A;avascript:alert(1)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'java\u200bscript:alert(1)',
      '\u202ejavascript:alert(1)',
      '/\\evil.com/phish',
      '\\\\evil.com/phish',
      'file:///etc/passwd',
      'blob:https://evil.test/1',
    ];
    for (const u of blockedUrls) {
      expect(sanitizeUrl(u), `expected blocked: ${u}`).toBeNull();
    }
    expect(sanitizeUrl('https://ok.test/a?x=1&y=2#top')).toBe('https://ok.test/a?x=1&y=2#top');
    expect(sanitizeUrl('./docs/guide.md')).toBe('./docs/guide.md');
    expect(sanitizeUrl('../up.md')).toBe('../up.md');
    expect(sanitizeUrl('#section-1')).toBe('#section-1');

    // Custom tag attribute hygiene
    const blocks = parseFull(
      '<artifact id="a1" onclick="alert(1)" onerror="alert(2)" onload="alert(3)" style="color:red" __proto__="x" constructor="y" prototype="z" href="javascript:alert(1)">ok</artifact>',
      { backend: 'wasm' },
    );
    const art = blocks.find((b) => b.kind === 'custom-tag');
    expect(art?.kind).toBe('custom-tag');
    if (art?.kind === 'custom-tag') {
      expect(art.attrs).toEqual({ id: 'a1' });
      expect(Object.hasOwn(art.attrs, 'onclick')).toBe(false);
      expect(Object.hasOwn(art.attrs, 'onerror')).toBe(false);
      expect(Object.hasOwn(art.attrs, 'onload')).toBe(false);
      expect(Object.hasOwn(art.attrs, 'constructor')).toBe(false);
      expect(Object.hasOwn(art.attrs, 'prototype')).toBe(false);
      expect(Object.hasOwn(art.attrs, 'href')).toBe(false);
    }
  });

  it('keeps parseInline strictly O(N) on unclosed delimiters and preserves table/list snapshot immutability', () => {
    const t0 = performance.now();
    const nodes = parseInline('['.repeat(6000) + '`'.repeat(1000));
    expect(nodes.length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(100);

    // Multi-push snapshot immutability for streaming tables & lists
    const parser = new IncrementalMarkdownParser({ backend: 'wasm' });
    parser.push('| A | B |\n|---|---|\n| 1 | 2 |\n');
    const midTable = parser.getBlocks()[0];
    expect(midTable?.kind).toBe('table');
    const midRows = midTable?.kind === 'table' ? midTable.rows : [];
    expect(midRows).toHaveLength(1);

    parser.push('| 3 | 4 |\n| 5 | 6 |\n\n');
    const finalTable = parser.getBlocks()[0];
    expect(midRows).toHaveLength(1);
    expect(finalTable?.kind === 'table' && finalTable.rows).toHaveLength(3);
  });

  it('preserves multi-byte UTF-8 incremental equivalence across WASM and JS', () => {
    const utf8Doc = '# Tiêu đề 🚀\n\nNội dung **đậm** và [liên kết](https://example.com) — 日本語テスト\n\n- mục 1 ✨\n- mục 2 ệ\n';
    const fullWasm = parseFull(utf8Doc, { backend: 'wasm' });
    const fullJs = parseFull(utf8Doc, { backend: 'js' });
    expect(fullWasm).toEqual(fullJs);
    expect(parseIncremental(randomSplit(utf8Doc, 77, 3), { backend: 'wasm' })).toEqual(fullWasm);
    expect(parseIncremental(randomSplit(utf8Doc, 77, 3), { backend: 'js' })).toEqual(fullJs);
  });

  it('enforces a strict O(1) bounded WASM linear memory cap (<= 192 KiB) across 5 MB hostile and 65k blank-line inputs', () => {
    const fiveMb = 'x'.repeat(5 * 1024 * 1024) + '\n';
    const blanks65k = '\n'.repeat(65_536);
    const multiUtf8 = '🚀 Tiêu đề 日本語\n'.repeat(6_000);

    const wasmFull = parseFull(fiveMb, { backend: 'wasm' });
    const jsFull = parseFull(fiveMb, { backend: 'js' });
    expect(wasmFull).toEqual(jsFull);
    expect(wasmFull).toHaveLength(320);

    expect(parseFull(blanks65k, { backend: 'wasm' })).toEqual([]);
    expect(parseFull(multiUtf8, { backend: 'wasm' })).toEqual(parseFull(multiUtf8, { backend: 'js' }));

    // Inspect shared singleton WASM linear memory: must NEVER grow past 3 pages (192 KiB)
    const p = new IncrementalMarkdownParser({ backend: 'wasm' });
    const memBytes = (
      p as unknown as { scanner: { rt: { exports: { memory: WebAssembly.Memory } } } }
    ).scanner.rt.exports.memory.buffer.byteLength;
    expect(memBytes).toBeLessThanOrEqual(3 * 65_536);
  });
});
