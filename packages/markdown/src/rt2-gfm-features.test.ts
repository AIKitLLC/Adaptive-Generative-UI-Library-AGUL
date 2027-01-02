import { describe, expect, it } from 'vite-plus/test';
import {
  IncrementalMarkdownParser,
  LineKind,
  MAX_LINE_BYTES,
  MAX_NESTING_DEPTH,
  WasmByteScanner,
  detectTextDirection,
  escapeMarkdownTableCell,
  maskIncompleteCustomTag,
  parseFull,
  parseIncremental,
  parseInline,
  remendStreamingMarkdown,
  tableToCSV,
  tableToMarkdown,
  tableToTSV,
  type FootnoteDefBlock,
  type ListBlock,
  type MathBlock,
  type ScannedLine,
  type TableBlock,
} from './index.js';

describe('RT-2 GFM, Math, Footnotes, Autolinks, Images, Remend, Update & BiDi', () => {
  it('parses GFM task lists (- [ ] / - [x] / - [X]) identically on WASM and JS with zero raw HTML', () => {
    const doc = [
      '- [ ] Todo one',
      '- [x] Done lower',
      '- [X] Done upper',
      '- Normal item',
      '  - [x] Nested done',
      '',
    ].join('\n');

    const wasm = parseFull(doc, { backend: 'wasm' });
    const js = parseFull(doc, { backend: 'js' });
    expect(wasm).toEqual(js);
    expect(wasm).toHaveLength(1);
    const list = wasm[0] as ListBlock;
    expect(list.kind).toBe('list');
    expect(list.items).toEqual([
      { depth: 0, text: 'Todo one', checked: false },
      { depth: 0, text: 'Done lower', checked: true },
      { depth: 0, text: 'Done upper', checked: true },
      { depth: 0, text: 'Normal item' },
      { depth: 1, text: 'Nested done', checked: true },
    ]);
  });

  it('parses safe inline images and rejects hostile schemes (javascript:, data:, file://, mailto:, //)', () => {
    const nodes = parseInline(
      'Logo ![AGUL](https://aikit.studio/logo.png) rel ![R](/img/a.webp) bad1 ![x](javascript:alert(1)) bad2 ![svg](data:image/svg+xml,<svg/>) bad3 ![f](file:///etc/passwd) bad4 ![m](mailto:a@b.com)',
    );
    expect(nodes.filter((n) => n.type === 'image')).toEqual([
      { type: 'image', src: 'https://aikit.studio/logo.png', alt: 'AGUL' },
      { type: 'image', src: '/img/a.webp', alt: 'R' },
    ]);
    // Unsafe images fall back to plain alt text, never image nodes
    expect(nodes.some((n) => n.type === 'image' && /javascript|data:|file:|mailto:/i.test(n.src))).toBe(false);
  });

  it('parses bare autolinks with CJK trailing boundaries and sentence punctuation trimming', () => {
    const en = parseInline('Visit https://aikit.studio/docs. Also (https://example.com/a_(b)).');
    const enLinks = en.filter((n) => n.type === 'link');
    expect(enLinks).toEqual([
      { type: 'link', href: 'https://aikit.studio/docs', children: [{ type: 'text', value: 'https://aikit.studio/docs' }] },
      { type: 'link', href: 'https://example.com/a_(b)', children: [{ type: 'text', value: 'https://example.com/a_(b)' }] },
    ]);

    const cjk = parseInline('参照https://aikit.studio/ja、詳細は次のページ。');
    const cjkLinks = cjk.filter((n) => n.type === 'link');
    expect(cjkLinks).toEqual([
      { type: 'link', href: 'https://aikit.studio/ja', children: [{ type: 'text', value: 'https://aikit.studio/ja' }] },
    ]);

    // Strictly O(N) against adversarial trailing closing-paren DoS payload
    const hostileAutolink = 'https://a.com/' + ')'.repeat(8100);
    const t0 = performance.now();
    const hostileNodes = parseInline(hostileAutolink);
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(25);
    expect(hostileNodes[0]).toEqual({
      type: 'link',
      href: 'https://a.com/',
      children: [{ type: 'text', value: 'https://a.com/' }],
    });
  });

  it('parses footnote references & bounded footnote definitions (DoS-capped)', () => {
    const inline = parseInline('AGUL is fast[^1] and verified[^lean-4].');
    expect(inline.filter((n) => n.type === 'footnote-ref')).toEqual([
      { type: 'footnote-ref', label: '1' },
      { type: 'footnote-ref', label: 'lean-4' },
    ]);

    const doc = 'Body[^1]\n\n[^1]: First note\n[^2]: Second note\n[^3]: Overflow note\n';
    const blocks = parseFull(doc, { backend: 'wasm', maxFootnoteDefs: 2 });
    const fns = blocks.filter((b): b is FootnoteDefBlock => b.kind === 'footnote-def');
    expect(fns).toHaveLength(2);
    expect(fns[0]!.label).toBe('1');
    expect(fns[0]!.text).toBe('First note');
    expect(fns[1]!.label).toBe('2');
    // 3rd definition exceeded maxFootnoteDefs=2 cap -> stays plain paragraph
    expect(blocks.some((b) => b.kind === 'paragraph' && b.text.includes('[^3]: Overflow note'))).toBe(true);
  });

  it('parses display LaTeX math blocks ($$) and inline math (\\(...\\), \\[...\\], opt-in $...$)', () => {
    const doc = [
      '$$E = mc^2$$',
      '',
      '$$',
      '\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}',
      '$$',
      '',
    ].join('\n');
    const blocks = parseFull(doc, { backend: 'wasm' });
    expect(blocks).toEqual(parseFull(doc, { backend: 'js' }));
    const maths = blocks.filter((b): b is MathBlock => b.kind === 'math');
    expect(maths).toHaveLength(2);
    expect(maths[0]!.text).toBe('E = mc^2');
    expect(maths[1]!.text).toContain('\\int_0^\\infty');

    // Inline \(...\) and \[...\] enabled by default, while $5 to $10 stays literal text
    const defInline = parseInline('Price is $5 to $10, Euler \\(e^{i\\pi}+1=0\\) and \\[a^2+b^2=c^2\\].');
    expect(defInline.filter((n) => n.type === 'math')).toEqual([
      { type: 'math', value: 'e^{i\\pi}+1=0', display: false },
      { type: 'math', value: 'a^2+b^2=c^2', display: true },
    ]);
    expect(defInline.some((n) => n.type === 'text' && n.value.includes('$5 to $10'))).toBe(true);

    // Opt-in singleDollarMath
    const single = parseInline('Inline $x^2 + y^2$ math', { singleDollarMath: true });
    expect(single.filter((n) => n.type === 'math')).toEqual([
      { type: 'math', value: 'x^2 + y^2', display: false },
    ]);
  });

  it('repairs incomplete streaming syntax via remendStreamingMarkdown & masks partial custom tags', () => {
    expect(remendStreamingMarkdown('Hello **wor')).toBe('Hello **wor**');
    expect(remendStreamingMarkdown('Use `const x')).toBe('Use `const x`');
    expect(remendStreamingMarkdown('Read [AGUL docs](https://aikit.st')).toBe('Read AGUL docs');
    expect(remendStreamingMarkdown('Read [AGUL docs](https://aikit.st', { linkMode: 'placeholder' })).toBe(
      'Read [AGUL docs](#incomplete-link)',
    );
    expect(remendStreamingMarkdown('Pic ![alt](https://incompl')).toBe('Pic ');
    expect(remendStreamingMarkdown('$$\nx^2 + y^2')).toBe('$$\nx^2 + y^2\n$$');
    expect(remendStreamingMarkdown('- > 25 items and 20~25 range')).toBe('- \\> 25 items and 20\\~25 range');
    // Never modifies open fenced code blocks
    expect(remendStreamingMarkdown('```ts\nconst a = **unclosed')).toBe('```ts\nconst a = **unclosed');

    // Incomplete custom tag masking
    expect(maskIncompleteCustomTag('Answer <artif')).toBe('Answer ');
    expect(maskIncompleteCustomTag('Answer <artifact id="1"')).toBe('Answer ');
    expect(maskIncompleteCustomTag('Answer <artifact id="1">ok</artifact>')).toBe('Answer <artifact id="1">ok</artifact>');

    // Parser option suppresses provisional tail flicker for partial custom tag
    const p = new IncrementalMarkdownParser({ backend: 'wasm', maskIncompleteCustomTags: true });
    p.push('<artif');
    expect(p.getBlocks()).toHaveLength(0);
    p.push('act id="x">body</artifact>\n');
    expect(p.getBlocks()).toHaveLength(1);
    expect(p.getBlocks()[0]!.kind).toBe('custom-tag');
  });

  it('supports update(fullText) incremental prefix reuse with exact object identity and LexerStats', () => {
    const p = new IncrementalMarkdownParser({ backend: 'wasm' });
    const v1 = '# Title\n\nFirst paragraph.\n\nSecond paragraph.\n\n';
    p.update(v1);
    const b0 = p.getBlocks()[0]!;
    const b1 = p.getBlocks()[1]!;
    expect(b0.closed).toBe(true);
    expect(b1.closed).toBe(true);

    // Edit ONLY the last paragraph -> blocks 0 & 1 MUST be reused by exact identity
    const v2 = '# Title\n\nFirst paragraph.\n\nSecond paragraph EDITED!\n\n';
    p.update(v2);
    expect(p.getBlocks()[0]).toBe(b0);
    expect(p.getBlocks()[1]).toBe(b1);
    expect(p.getBlocks()[2]!.kind).toBe('paragraph');
    expect((p.getBlocks()[2] as { text: string }).text).toBe('Second paragraph EDITED!');

    // Pure append snapshot reuses all prior closed blocks
    p.update(v2 + 'Third paragraph.\n\n');
    expect(p.getBlocks()[0]).toBe(b0);
    expect(p.getBlocks()[1]).toBe(b1);
    const stats = p.getStats();
    expect(stats.updates).toBe(3);
    expect(stats.prefixReusedBlocks).toBeGreaterThanOrEqual(5);
    expect(stats.blocks).toBe(4);
  });

  it('detects per-block BiDi direction excluding code and exports formula-safe CSV/TSV/Markdown tables', () => {
    expect(detectTextDirection('Hello world')).toBe('ltr');
    expect(detectTextDirection('مرحبا بالعالم في AGUL')).toBe('rtl');
    expect(detectTextDirection('שלום עולם')).toBe('rtl');
    // Code blocks & inline code excluded from BiDi evidence
    expect(detectTextDirection('مرحبا\n```ts\nconst longEnglishVariableName = 123456789;\n```\n')).toBe('rtl');
    expect(detectTextDirection('`مرحبا بالعالم العربي` hello')).toBe('ltr');

    const tableDoc = '| Name | Formula | Note |\n| :--- | :---: | ---: |\n| A, B | =SUM(A1:A2) | ok |\n';
    const tbl = parseFull(tableDoc, { backend: 'wasm' })[0] as TableBlock;
    expect(tbl.kind).toBe('table');
    expect(tableToCSV(tbl)).toBe('Name,Formula,Note\n"A, B",\'=SUM(A1:A2),ok');
    expect(tableToCSV({ headers: ['H'], rows: [['=CMD()'], ['+1'], ['-2'], ['@x']] })).toBe("H\n'=CMD()\n'+1\n'-2\n'@x");
    expect(tableToCSV({ headers: ['H'], rows: [['=1+1']] }, { formulaSafe: false })).toBe('H\n=1+1');
    expect(tableToTSV({ headers: ['A', 'B'], rows: [['=1', 'x\ty']] })).toBe("A\tB\n'=1\tx y");
    expect(escapeMarkdownTableCell('a|b\nc')).toBe('a\\|b c');
    expect(tableToMarkdown({ headers: ['K', 'V'], alignments: ['left', 'right'], rows: [['a|b', '42']] })).toBe(
      '| K | V |\n| :--- | ---: |\n| a\\|b | 42 |',
    );
  });

  it('kills scanner boundary and standard-mutation edge cases (16/17-deep BQ, 9/10-digit OL, SWAR offsets, fences)', () => {
    // Exact MAX_NESTING_DEPTH (16) vs 17-deep blockquote & bare `>`
    const bq16 = '> '.repeat(MAX_NESTING_DEPTH) + 'deep16\n';
    const bq17 = '> '.repeat(MAX_NESTING_DEPTH + 1) + 'deep17\n';
    const bqBare = '>\n';
    const r16 = parseFull(bq16, { backend: 'wasm' });
    const r17 = parseFull(bq17, { backend: 'wasm' });
    const rBare = parseFull(bqBare, { backend: 'wasm' });
    expect(r16).toEqual(parseFull(bq16, { backend: 'js' }));
    expect(r17).toEqual(parseFull(bq17, { backend: 'js' }));
    expect(rBare).toEqual(parseFull(bqBare, { backend: 'js' }));
    expect((r16[0] as { depth: number; text: string }).depth).toBe(16);
    expect((r16[0] as { depth: number; text: string }).text).toBe('deep16');
    expect((r17[0] as { depth: number; text: string }).depth).toBe(16);
    expect((r17[0] as { depth: number; text: string }).text).toBe('> deep17');
    expect((rBare[0] as { depth: number; text: string }).depth).toBe(1);

    // Exact 9-digit vs 10-digit ordered list, `1)` paren, and non-list `1.` / `123456789`
    const olDoc = [
      '123456789. nine digits',
      '1234567890. ten digits',
      '9) paren item',
      '1.\t tab item',
      '1.',
      '123456789',
      '',
    ].join('\n');
    const olWasm = parseFull(olDoc, { backend: 'wasm' });
    const olJs = parseFull(olDoc, { backend: 'js' });
    expect(olWasm).toEqual(olJs);
    expect(olWasm[0]!.kind).toBe('list');
    expect((olWasm[0] as ListBlock).items[0]!.text).toBe('nine digits');
    expect(olWasm[1]!.kind).toBe('paragraph');
    expect((olWasm[1] as { text: string }).text).toBe('1234567890. ten digits');
    expect(olWasm[2]!.kind).toBe('list');
    expect((olWasm[2] as ListBlock).items.map((x) => x.text)).toEqual(['paren item', 'tab item']);

    // Heading level boundaries (1..6 vs 7 hashes, hash at EOL, 3 vs 4 leading spaces)
    const hdrDoc = [
      '#',
      '###### h6',
      '####### not heading',
      '   ## indented 3',
      '    ## indented 4',
      '#\ttab heading',
      '##no-space',
      '',
    ].join('\n');
    expect(parseFull(hdrDoc, { backend: 'wasm' })).toEqual(parseFull(hdrDoc, { backend: 'js' }));
    const hdrBlocks = parseFull(hdrDoc, { backend: 'wasm' });
    expect(hdrBlocks[0]).toMatchObject({ kind: 'heading', level: 1, text: '' });
    expect(hdrBlocks[1]).toMatchObject({ kind: 'heading', level: 6, text: 'h6' });
    expect(hdrBlocks[2]).toMatchObject({ kind: 'paragraph', text: '####### not heading' });
    expect(hdrBlocks[3]).toMatchObject({ kind: 'heading', level: 2, text: 'indented 3' });
    expect(hdrBlocks[4]).toMatchObject({ kind: 'paragraph' });
    expect(hdrBlocks[5]).toMatchObject({ kind: 'heading', level: 1, text: 'tab heading' });

    // Thematic breaks (---, ***, ___, spaced - - -, 2-char -- is NOT break)
    const tbDoc = '---\n\n* * *\n\n___\n\n--\n\n--- x\n\n';
    const tbBlocks = parseFull(tbDoc, { backend: 'wasm' });
    expect(tbBlocks).toEqual(parseFull(tbDoc, { backend: 'js' }));
    expect(tbBlocks.filter((b) => b.kind === 'thematic-break')).toHaveLength(3);

    // Unordered list markers (-, *, +, tab after marker, 34-space deep clamp to 16)
    const ulDoc = '- a\n* b\n+\tc\n' + ' '.repeat(40) + '- deep\n';
    const ulBlocks = parseFull(ulDoc, { backend: 'wasm' });
    expect(ulBlocks).toEqual(parseFull(ulDoc, { backend: 'js' }));
    expect((ulBlocks[0] as ListBlock).items.map((x) => x.depth)).toEqual([0, 0, 0, 16]);

    // Code fence close edge cases: shorter fence does NOT close, trailing text does NOT close, 65-backtick clamps to 64
    const fenceDoc = [
      '````ts',
      '```',
      '```` not-close',
      '   ````   ',
      '',
      '`'.repeat(65) + 'js',
      '`'.repeat(63),
      '`'.repeat(64),
      '',
    ].join('\n');
    const fBlocks = parseFull(fenceDoc, { backend: 'wasm' });
    expect(fBlocks).toEqual(parseFull(fenceDoc, { backend: 'js' }));
    expect(fBlocks[0]).toMatchObject({ kind: 'code', lang: 'ts', fenceLen: 4, closed: true });
    expect((fBlocks[0] as { text: string }).text).toBe('```\n```` not-close');
    expect(fBlocks[1]).toMatchObject({ kind: 'code', lang: 'js', fenceLen: 64, closed: true });

    // SWAR 4-byte alignment LF & CR positions at every mod-4 offset + split CRLF across chunks
    const swarDoc = 'a\nb\r\ncd\nefgh\r\nijklm\nopqrst\ruv\n';
    expect(parseFull(swarDoc, { backend: 'wasm' })).toEqual(parseFull(swarDoc, { backend: 'js' }));
    const splitCrlf = ['hello\r', '\nworld\r', '\n'];
    expect(parseIncremental(splitCrlf, { backend: 'wasm' })).toEqual(parseIncremental(splitCrlf, { backend: 'js' }));
  });

  it('kills direct WASM scanner mutants for short fences, bare markers, indented ordered lists, soft-wrap & fence tails', () => {
    const enc = new TextEncoder();
    const scanner = new WasmByteScanner();
    const out: ScannedLine[] = [];

    // 1. Short backtick/tilde lines (< 3 chars) MUST classify as Paragraph, NOT FenceOpen (#139)
    scanner.reset();
    let count = scanner.scan(enc.encode('``not-a-fence``\n~~strike~~\n'), out);
    expect(count).toBe(2);
    expect(out[0]!.kind).toBe(LineKind.Paragraph);
    expect(out[1]!.kind).toBe(LineKind.Paragraph);

    // 2. Bare '-', '*', '+' at EOL (with no trailing space) MUST classify as Paragraph (#194)
    scanner.reset();
    count = scanner.scan(enc.encode('-\n*\n+\n'), out);
    expect(count).toBe(3);
    expect(out[0]!.kind).toBe(LineKind.Paragraph);
    expect(out[1]!.kind).toBe(LineKind.Paragraph);
    expect(out[2]!.kind).toBe(LineKind.Paragraph);

    // 3. Unordered & Ordered list indentation depth AND raw WASM clamp at MAX_NESTING_DEPTH=16 (#199, #218, #220, #226)
    scanner.reset();
    const listProbe =
      '  - ul1\n' +
      ' '.repeat(40) + '- ulDeep\n' +
      '  1. ol1\n' +
      '    1. ol2\n' +
      ' '.repeat(40) + '1. olDeep\n';
    count = scanner.scan(enc.encode(listProbe), out);
    expect(count).toBe(5);
    expect(out[0]!.kind).toBe(LineKind.ListItem);
    expect((out[0]!.meta >> 8) & 255).toBe(1);
    expect((out[1]!.meta >> 8) & 255).toBe(16);
    expect(out[2]!.kind).toBe(LineKind.ListItem);
    expect(out[2]!.meta & 255).toBe(1); // ordered
    expect((out[2]!.meta >> 8) & 255).toBe(1);
    expect((out[3]!.meta >> 8) & 255).toBe(2);
    expect((out[4]!.meta >> 8) & 255).toBe(16);

    // 4. Soft-wrap (flags=2) & partial tail (flags=0) OUTSIDE fence -> kind=Paragraph (1) (#259, #289, #291)
    scanner.reset();
    const overlongOutside = 'x'.repeat(MAX_LINE_BYTES + 100);
    count = scanner.scan(enc.encode(overlongOutside), out);
    expect(count).toBe(2);
    expect(out[0]!.flags).toBe(2);
    expect(out[0]!.kind).toBe(LineKind.Paragraph);
    expect(out[0]!.end - out[0]!.start).toBe(MAX_LINE_BYTES);
    expect(out[1]!.flags).toBe(0);
    expect(out[1]!.kind).toBe(LineKind.Paragraph);

    // 5. Soft-wrap (flags=2) & partial tail (flags=0) INSIDE fence -> kind=FenceBody (4) (#290, #292)
    scanner.reset();
    const overlongInside = '```ts\n' + 'y'.repeat(MAX_LINE_BYTES + 100);
    count = scanner.scan(enc.encode(overlongInside), out);
    expect(count).toBe(3);
    expect(out[0]!.kind).toBe(LineKind.FenceOpen);
    expect(out[1]!.flags).toBe(2);
    expect(out[1]!.kind).toBe(LineKind.FenceBody);
    expect(out[1]!.end - out[1]!.start).toBe(MAX_LINE_BYTES);
    expect(out[2]!.flags).toBe(0);
    expect(out[2]!.kind).toBe(LineKind.FenceBody);
  });
});
