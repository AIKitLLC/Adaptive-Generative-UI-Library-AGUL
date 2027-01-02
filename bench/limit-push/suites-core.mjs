import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { benchAsync, benchSync, gcNow, heapMB, summarizeMs } from './stats.mjs';

export async function runCoreSuites(repoRoot) {
  const flMod = await import(pathToFileURL(path.join(repoRoot, 'packages/frame-loop/dist/index.js')).href);
  const mdMod = await import(pathToFileURL(path.join(repoRoot, 'packages/markdown/dist/index.js')).href);
  const codecMod = await import(pathToFileURL(path.join(repoRoot, 'packages/codec/dist/index.js')).href);
  const patchMod = await import(pathToFileURL(path.join(repoRoot, 'packages/patch/dist/index.js')).href);
  const hlMod = await import(pathToFileURL(path.join(repoRoot, 'packages/highlight/dist/index.js')).href);
  const chatMod = await import(pathToFileURL(path.join(repoRoot, 'packages/chat/dist/index.js')).href);
  const treeMod = await import(pathToFileURL(path.join(repoRoot, 'packages/chat/dist/tree.js')).href);
  const compMod = await import(pathToFileURL(path.join(repoRoot, 'packages/chat/dist/compress.js')).href);

  // =========================================================================
  // 1. @aikitstudio/agul-frame-loop
  // =========================================================================
  const frameLoop100k = benchSync(() => {
    let rafCb = null;
    const loop = flMod.createFrameLoop({
      schedule: (cb) => { rafCb = cb; return 1; },
      cancel: () => { rafCb = null; },
    });
    let executed = 0;
    const fn = () => { executed += 1; };
    for (let i = 0; i < 100_000; i += 1) {
      loop.enqueue(fn);
      loop.dequeue(fn);
    }
    loop.enqueue(fn);
    if (rafCb) rafCb(performance.now());
    return executed;
  }, { warmup: 1, iterations: 7, opsPerIter: 200_000 });

  const frameLoop1M = benchSync(() => {
    const loop = flMod.createFrameLoop({
      schedule: () => 1,
      cancel: () => {},
    });
    const fn = () => {};
    for (let i = 0; i < 1_000_000; i += 1) {
      loop.enqueue(fn);
      loop.dequeue(fn);
    }
    loop.clear();
  }, { warmup: 1, iterations: 5, opsPerIter: 2_000_000 });

  const frameLoop1kStreams = benchSync(() => {
    let rafCb = null;
    const loop = flMod.createFrameLoop({
      schedule: (cb) => { rafCb = cb; return 1; },
      cancel: () => { rafCb = null; },
    });
    let sum = 0;
    const tasks = Array.from({ length: 1000 }, (_, i) => () => {
      sum += i;
      if (i === 0) loop.enqueue(reentrant); // re-entrant enqueue during tick
    });
    const reentrant = () => { sum += 1; };
    for (let i = 0; i < tasks.length; i += 1) loop.enqueue(tasks[i]);
    if (rafCb) rafCb(performance.now());
    if (rafCb) rafCb(performance.now());
    return sum;
  }, { warmup: 2, iterations: 15, opsPerIter: 1001 });

  const frameLoop = {
    queueDequeue100kPairs: frameLoop100k,
    queueDequeue1MPairs: frameLoop1M,
    concurrent1kStreamsSingleTickReentrant: frameLoop1kStreams,
  };

  // =========================================================================
  // 2. @aikitstudio/agul-markdown (WASM vs Hermes JS + Ceilings + RT-2 APIs)
  // =========================================================================
  const wasmPath = path.join(repoRoot, 'packages/markdown/wasm/agul_markdown.wasm');
  const shaPath = path.join(repoRoot, 'packages/markdown/wasm/agul_markdown.wasm.sha256');
  const wasmBytes = readFileSync(wasmPath);
  const wasmShaActual = createHash('sha256').update(wasmBytes).digest('hex');
  const wasmShaExpected = readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
  const wasmCompiled = new WebAssembly.Module(wasmBytes);
  const wasmImports = WebAssembly.Module.imports(wasmCompiled);

  const wasmColdStart = benchSync(() => {
    const mod = new WebAssembly.Module(wasmBytes);
    const inst = new WebAssembly.Instance(mod);
    const mem = inst.exports.memory;
    return mem.buffer.byteLength;
  }, { warmup: 1, iterations: 15, opsPerIter: 1 });

  const wasmInstCheck = new WebAssembly.Instance(wasmCompiled);
  const wasmInitialMemBytes = wasmInstCheck.exports.memory.buffer.byteLength;

  function makeMarkdownChunks(numTokens, chunkTokens = 50) {
    const unit = 'The **quick** `brown` fox [jumps](https://example.com) over 42 lazy dogs.\n';
    const chunks = [];
    let tok = 0;
    let idx = 0;
    while (tok < numTokens) {
      let s = '';
      for (let i = 0; i < 4; i += 1) {
        if (idx % 12 === 0) s += `\n## Heading ${idx}\n\n`;
        else if (idx % 12 === 6) s += `\n\`\`\`ts\nconst v${idx} = ${idx} * 2;\n\`\`\`\n\n`;
        else s += unit;
        idx += 1;
      }
      chunks.push(s);
      tok += chunkTokens;
    }
    return chunks;
  }

  function runStreamTier(chunks, { backend, iterations = 3, repeatCount = 1, tokensTotal, resetBetweenRepeats = false }) {
    // Warmup
    {
      const p = new mdMod.IncrementalMarkdownParser({ backend });
      for (let i = 0; i < Math.min(200, chunks.length); i += 1) p.push(chunks[i]);
      p.end();
    }
    gcNow();
    const baseHeap = heapMB();
    let peakHeap = baseHeap;
    const wallTimes = [];
    const ratios = [];
    let finalBlocks = 0;

    for (let it = 0; it < iterations; it += 1) {
      gcNow();
      const t0 = performance.now();
      const p = new mdMod.IncrementalMarkdownParser({ backend });
      const win = 50;
      const numWins = Math.min(20, Math.floor(chunks.length / (win * 2)));
      const earlyEnd = win * numWins;
      const lateStart = chunks.length - win * numWins;
      const earlyS = [];
      const lateS = [];
      let w0 = 0;

      for (let rep = 0; rep < repeatCount; rep += 1) {
        for (let i = 0; i < chunks.length; i += 1) {
          const trackEarly = rep === 0 && numWins > 0 && i < earlyEnd;
          const trackLate = rep === repeatCount - 1 && numWins > 0 && i >= lateStart;
          if ((trackEarly && i % win === 0) || (trackLate && (i - lateStart) % win === 0)) {
            w0 = performance.now();
          }
          p.push(chunks[i]);
          if (trackEarly && (i + 1) % win === 0) earlyS.push(performance.now() - w0);
          else if (trackLate && (i - lateStart + 1) % win === 0) lateS.push(performance.now() - w0);
          if ((i & 1023) === 0) {
            const h = heapMB();
            if (h > peakHeap) peakHeap = h;
          }
        }
        if (resetBetweenRepeats && rep < repeatCount - 1) {
          p.end();
          p.reset();
        }
      }
      p.end();
      wallTimes.push(performance.now() - t0);
      finalBlocks = p.getBlocks().length;
      const hEnd = heapMB();
      if (hEnd > peakHeap) peakHeap = hEnd;
      if (earlyS.length > 0 && lateS.length > 0) {
        const eP50 = summarizeMs(earlyS).p50Ms;
        const lP50 = summarizeMs(lateS).p50Ms;
        ratios.push(lP50 / Math.max(0.001, eP50));
      }
    }

    gcNow();
    const retainedDeltaMB = Number((heapMB() - baseHeap).toFixed(2));
    const stats = summarizeMs(wallTimes);
    const tokPerSec = stats.p50Ms > 0 ? Math.round((tokensTotal / stats.p50Ms) * 1000) : 0;
    const usPerTok = Number(((stats.p50Ms * 1000) / tokensTotal).toFixed(4));
    const lateEarlyRatio = ratios.length > 0 ? Number(summarizeMs(ratios).p50Ms.toFixed(2)) : 1.0;

    return {
      backend,
      tokensTotal,
      ...stats,
      tokPerSec,
      usPerTok,
      lateEarlyRatio,
      peakHeapMB: Number(peakHeap.toFixed(2)),
      retainedDeltaMB,
      finalBlocks,
    };
  }

  const chunks100k = makeMarkdownChunks(100_000, 50);
  const chunks1M = makeMarkdownChunks(1_000_000, 50);

  const md100kWasm = runStreamTier(chunks100k, { backend: 'wasm', iterations: 5, tokensTotal: 100_000 });
  const md100kJs = runStreamTier(chunks100k, { backend: 'js', iterations: 5, tokensTotal: 100_000 });
  const md1MWasm = runStreamTier(chunks1M, { backend: 'wasm', iterations: 3, tokensTotal: 1_000_000 });
  const md1MJs = runStreamTier(chunks1M, { backend: 'js', iterations: 3, tokensTotal: 1_000_000 });
  // 10M single-doc continuous stream (WASM vs JS, >= 3 sequential samples for honest quantiles)
  const md10MWasm = runStreamTier(chunks1M, { backend: 'wasm', iterations: 3, repeatCount: 10, tokensTotal: 10_000_000 });
  const md10MJs = runStreamTier(chunks1M, { backend: 'js', iterations: 3, repeatCount: 10, tokensTotal: 10_000_000 });
  // 25M and 50M multi-turn marathon streaming (reset per 1M turn, >= 3 sequential samples for honest quantiles)
  const md25MWasm = runStreamTier(chunks1M, { backend: 'wasm', iterations: 3, repeatCount: 25, tokensTotal: 25_000_000, resetBetweenRepeats: true });
  const md50MWasm = runStreamTier(chunks1M, { backend: 'wasm', iterations: 3, repeatCount: 50, tokensTotal: 50_000_000, resetBetweenRepeats: true });

  // Verify shared singleton WASM linear memory NEVER grew past 192 KiB after 50M tokens!
  const singletonWasm = mdMod.tryCreateWasmScanner();
  const wasmPeakLinearMemBytes = singletonWasm?.memory?.buffer?.byteLength ?? wasmInitialMemBytes;

  // Hostile ceilings
  const deep10k = '> '.repeat(10_000) + '- item\n' + '*'.repeat(10_000) + 'x\n';
  const deep50k = '> '.repeat(50_000) + '- item\n' + '*'.repeat(50_000) + 'x\n';
  const line5MB = 'a'.repeat(5 * 1024 * 1024);
  const line20MB = 'a'.repeat(20 * 1024 * 1024);
  const auto8KBParen = 'https://a.com/' + ')'.repeat(8100);
  const auto64KBParen = 'https://a.com/' + ')'.repeat(65_500);
  const auto64KBBrack = 'https://a.com/' + ']'.repeat(65_500);
  const auto64KBCjk = 'https://a.com/docs' + '。日本語'.repeat(16_000);
  const footnotes10k = Array.from({ length: 10_000 }, (_, i) => `[^f${i}]: body ${i}\n`).join('');

  let footnoteCapActual = 0;
  const hostileCeilings = {
    deepNest10k: benchSync(() => {
      const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
      p.push(deep10k);
      p.end();
      return p.getBlocks().length;
    }, { warmup: 1, iterations: 5 }),
    deepNest50k: benchSync(() => {
      const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
      p.push(deep50k);
      p.end();
      return p.getBlocks().length;
    }, { warmup: 1, iterations: 5 }),
    singleLine5MB: benchSync(() => {
      const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
      p.push(line5MB);
      p.end();
      return p.getBlocks().length;
    }, { warmup: 1, iterations: 5 }),
    singleLine20MB: benchSync(() => {
      const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
      p.push(line20MB);
      p.end();
      return p.getBlocks().length;
    }, { warmup: 1, iterations: 3 }),
    autolink8KBParens: benchSync(() => { for (let i = 0; i < 20; i += 1) mdMod.parseInline(auto8KBParen); }, { warmup: 1, iterations: 7, opsPerIter: 20 }),
    autolink64KBParens: benchSync(() => { for (let i = 0; i < 20; i += 1) mdMod.parseInline(auto64KBParen); }, { warmup: 1, iterations: 7, opsPerIter: 20 }),
    autolink64KBBrackets: benchSync(() => { for (let i = 0; i < 20; i += 1) mdMod.parseInline(auto64KBBrack); }, { warmup: 1, iterations: 7, opsPerIter: 20 }),
    autolink64KBCjk: benchSync(() => { for (let i = 0; i < 20; i += 1) mdMod.parseInline(auto64KBCjk); }, { warmup: 1, iterations: 7, opsPerIter: 20 }),
    footnotes10kCap: {
      ...benchSync(() => {
        const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
        p.push(footnotes10k);
        p.end();
        footnoteCapActual = p.getBlocks().filter((b) => b.kind === 'footnote-def').length;
        return footnoteCapActual;
      }, { warmup: 1, iterations: 3 }),
      emittedFootnoteDefs: footnoteCapActual,
      maxFootnoteDefsCap: mdMod.DEFAULT_MAX_FOOTNOTE_DEFS,
    },
  };

  // RT-2 APIs
  const baseDocText = Array.from({ length: 200 }, (_, i) => `## Section ${i}\n\nParagraph ${i} with **bold** and [link](https://example.com/${i}).\n`).join('\n');
  const editedDocText = baseDocText + '\nTail edit chunk appended cleanly.';
  const updatePrefixReuse = benchSync(() => {
    const p = new mdMod.IncrementalMarkdownParser({ backend: 'wasm' });
    p.update(baseDocText);
    for (let i = 0; i < 20; i += 1) p.update(editedDocText + i);
    return p.getStats();
  }, { warmup: 1, iterations: 7, opsPerIter: 20 });

  const fullResetBaseline = benchSync(() => {
    for (let i = 0; i < 20; i += 1) {
      mdMod.parseFull(editedDocText + i);
    }
  }, { warmup: 1, iterations: 7, opsPerIter: 20 });

  const table100 = {
    id: 1,
    kind: 'table',
    headers: ['ID', 'Name', 'Formula', 'Notes'],
    alignments: ['left', 'left', 'left', 'left'],
    rows: Array.from({ length: 100 }, (_, i) => [`${i}`, `Item ${i}`, i % 5 === 0 ? `=CMD(${i})` : `ok-${i}`, `val, "q" ${i}`]),
    closed: true,
  };
  const table1000 = {
    ...table100,
    rows: Array.from({ length: 1000 }, (_, i) => [`${i}`, `Item ${i}`, i % 5 === 0 ? `=CMD(${i})` : `ok-${i}`, `val, "q" ${i}`]),
  };

  const rt2Apis = {
    updatePrefixReuse20Edits: updatePrefixReuse,
    parseFull20Edits: fullResetBaseline,
    updateSpeedupVsFull: Number((fullResetBaseline.p50Ms / Math.max(0.001, updatePrefixReuse.p50Ms)).toFixed(2)),
    remend10kCalls: benchSync(() => {
      for (let i = 0; i < 10_000; i += 1) mdMod.remendStreamingMarkdown('Hello **bold and `code [lbl](https://ex');
    }, { warmup: 1, iterations: 7, opsPerIter: 10_000 }),
    maskIncompleteCustomTag50kCalls: benchSync(() => {
      for (let i = 0; i < 50_000; i += 1) mdMod.maskIncompleteCustomTag('Hello world <artifact id="1" title="x');
    }, { warmup: 1, iterations: 7, opsPerIter: 50_000 }),
    detectTextDirection50kCalls: benchSync(() => {
      for (let i = 0; i < 50_000; i += 1) mdMod.detectTextDirection('مرحبا بالعالم `const a = 1;` hello');
    }, { warmup: 1, iterations: 7, opsPerIter: 50_000 }),
    table100RowsCsvTsvMd: benchSync(() => {
      mdMod.tableToCSV(table100);
      mdMod.tableToTSV(table100);
      mdMod.tableToMarkdown(table100);
    }, { warmup: 1, iterations: 15, opsPerIter: 3 }),
    table1000RowsCsvTsvMd: benchSync(() => {
      mdMod.tableToCSV(table1000);
      mdMod.tableToTSV(table1000);
      mdMod.tableToMarkdown(table1000);
    }, { warmup: 1, iterations: 11, opsPerIter: 3 }),
    parseInlinePlain50k: benchSync(() => {
      const s = 'The quick brown fox jumps over the lazy dog without any markdown tokens at all.';
      for (let i = 0; i < 50_000; i += 1) mdMod.parseInline(s);
    }, { warmup: 1, iterations: 7, opsPerIter: 50_000 }),
    parseInlineRich50k: benchSync(() => {
      const s = 'Check **bold**, `code`, ~~del~~, ![img](https://a.com/x.png), \\(a^2+b^2\\), [^1], and https://aikit.dev.';
      for (let i = 0; i < 50_000; i += 1) mdMod.parseInline(s);
    }, { warmup: 1, iterations: 7, opsPerIter: 50_000 }),
    sanitizeUrlClean100k: benchSync(() => {
      for (let i = 0; i < 100_000; i += 1) mdMod.sanitizeUrl('https://aikit.dev/docs/agul?v=2#top');
    }, { warmup: 1, iterations: 7, opsPerIter: 100_000 }),
    sanitizeUrlMalicious100k: benchSync(() => {
      for (let i = 0; i < 100_000; i += 1) mdMod.sanitizeUrl('  \x00java\tscript:alert(1)');
    }, { warmup: 1, iterations: 7, opsPerIter: 100_000 }),
  };

  const markdown = {
    wasmArtifact: {
      rawBytes: wasmBytes.length,
      gzBytes: gzipSync(wasmBytes, { level: 9 }).length,
      importsCount: wasmImports.length,
      sha256Match: wasmShaActual === wasmShaExpected,
      sha256Prefix: wasmShaActual.slice(0, 16),
      initialLinearMemoryBytes: wasmInitialMemBytes,
      peakLinearMemoryBytesAfter50M: wasmPeakLinearMemBytes,
      under192KiBPermanentCap: wasmPeakLinearMemBytes <= 192 * 1024,
      coldCompileInstantiate: wasmColdStart,
    },
    streamingTiers: {
      wasm100k: md100kWasm,
      js100k: md100kJs,
      wasm1M: md1MWasm,
      js1M: md1MJs,
      wasm10M: md10MWasm,
      js10M: md10MJs,
      wasm25MMarathon: md25MWasm,
      wasm50MMarathon: md50MWasm,
    },
    hostileCeilings,
    rt2Apis,
  };

  // =========================================================================
  // 3. @aikitstudio/agul-codec
  // =========================================================================
  const buf512K = new Uint8Array(512 * 1024);
  const buf1M = new Uint8Array(1024 * 1024);
  const buf5M = new Uint8Array(5 * 1024 * 1024);
  const buf10M = new Uint8Array(10 * 1024 * 1024);
  const patternStr = '{"id":1042,"role":"assistant","text":"AGUL columnar codec benchmark payload with realistic JSON repetition.","ok":true}\n';
  const patBytes = new TextEncoder().encode(patternStr);
  for (const b of [buf512K, buf1M, buf5M, buf10M]) {
    for (let off = 0; off < b.length; off += patBytes.length) {
      b.set(patBytes.subarray(0, Math.min(patBytes.length, b.length - off)), off);
    }
  }

  function mbPerSec(bytes, p50Ms) {
    return p50Ms > 0 ? Number(((bytes / (1024 * 1024)) / (p50Ms / 1000)).toFixed(2)) : 0;
  }

  const crc1M = benchSync(() => codecMod.crc32c(buf1M), { warmup: 1, iterations: 9 });
  const crc10M = benchSync(() => codecMod.crc32c(buf10M), { warmup: 1, iterations: 5 });

  let lz4_512c;
  const lz4Enc512K = benchSync(() => { lz4_512c = codecMod.lz4CompressBytes(buf512K); return lz4_512c.length; }, { warmup: 1, iterations: 9 });
  const lz4Dec512K = benchSync(() => codecMod.lz4DecompressBytes(lz4_512c, buf512K.length).length, { warmup: 1, iterations: 9 });

  let lz4_5Mc;
  const lz4Enc5M = benchSync(() => { lz4_5Mc = codecMod.lz4CompressBytes(buf5M); return lz4_5Mc.length; }, { warmup: 1, iterations: 5 });
  const lz4Dec5M = benchSync(() => codecMod.lz4DecompressBytes(lz4_5Mc, buf5M.length).length, { warmup: 1, iterations: 5 });

  let rulzSection = { available: false };
  try {
    const zstdBackend = await codecMod.loadNodeZstdBackend();
    const rulzCfg = {
      ...codecMod.compressionConfigForProfile('balanced'),
      parallelChunkBytes: codecMod.DEFAULT_PARALLEL_CHUNK_BYTES,
    };
    if (zstdBackend) {
      const tCold0 = performance.now();
      codecMod.encodeRulz(buf512K, rulzCfg, zstdBackend);
      const coldEncMs = Number((performance.now() - tCold0).toFixed(3));
      let r512;
      const rEnc512 = benchSync(() => { r512 = codecMod.encodeRulz(buf512K, rulzCfg, zstdBackend); return r512.length; }, { warmup: 1, iterations: 7 });
      const rDec512 = benchSync(() => codecMod.decodeRulz(r512, zstdBackend).length, { warmup: 1, iterations: 7 });
      let r5M;
      const rEnc5M = benchSync(() => { r5M = codecMod.encodeRulz(buf5M, rulzCfg, zstdBackend); return r5M.length; }, { warmup: 1, iterations: 5 });
      const rDec5M = benchSync(() => codecMod.decodeRulz(r5M, zstdBackend).length, { warmup: 1, iterations: 5 });
      rulzSection = {
        available: true,
        coldEnc512KMs: coldEncMs,
        size512K: {
          ratio: Number((buf512K.length / r512.length).toFixed(2)),
          enc: { ...rEnc512, throughputMBs: mbPerSec(buf512K.length, rEnc512.p50Ms) },
          dec: { ...rDec512, throughputMBs: mbPerSec(buf512K.length, rDec512.p50Ms) },
        },
        size5M: {
          ratio: Number((buf5M.length / r5M.length).toFixed(2)),
          enc: { ...rEnc5M, throughputMBs: mbPerSec(buf5M.length, rEnc5M.p50Ms) },
          dec: { ...rDec5M, throughputMBs: mbPerSec(buf5M.length, rDec5M.p50Ms) },
        },
      };
    }
  } catch (err) {
    rulzSection = { available: false, error: String(err?.message ?? err) };
  }

  let b64_512;
  const b64Enc512K = benchSync(() => { b64_512 = codecMod.bytesToBase64(buf512K); return b64_512.length; }, { warmup: 1, iterations: 7 });
  const b64Dec512K = benchSync(() => codecMod.base64ToBytes(b64_512).length, { warmup: 1, iterations: 7 });
  let b64_5M;
  const b64Enc5M = benchSync(() => { b64_5M = codecMod.bytesToBase64(buf5M); return b64_5M.length; }, { warmup: 1, iterations: 3 });
  const b64Dec5M = benchSync(() => codecMod.base64ToBytes(b64_5M).length, { warmup: 1, iterations: 3 });

  // F1 Columnar Tiles (Raw, Delta, DoubleDelta, Gorilla, Lz4) on 100k & 1M rows
  function benchColumnar(rows) {
    const rawBytes = rows * 8;
    const monoTs = new Float64Array(rows);
    const floats = new Float64Array(rows);
    for (let i = 0; i < rows; i += 1) {
      monoTs[i] = 1_700_000_000_000 + i * 1000 + (i % 7);
      floats[i] = 42.5 + Math.sin(i * 0.01) * 0.25;
    }
    const specs = [
      { name: 'Raw', id: codecMod.CodecId.Raw, data: floats },
      { name: 'Delta', id: codecMod.CodecId.Delta, data: monoTs },
      { name: 'DoubleDelta', id: codecMod.CodecId.DoubleDelta, data: monoTs },
      { name: 'Gorilla', id: codecMod.CodecId.Gorilla, data: floats },
      { name: 'Lz4', id: codecMod.CodecId.Lz4, data: floats },
    ];
    const results = {};
    for (const sp of specs) {
      let col;
      const enc = benchSync(() => {
        col = codecMod.compressColumn(sp.data, { forceCodec: sp.id });
        return col.tiles.length;
      }, { warmup: 1, iterations: rows >= 1_000_000 ? 3 : 5 });
      const dec = benchSync(() => codecMod.decodeColumn(col).length, { warmup: 1, iterations: rows >= 1_000_000 ? 3 : 5 });
      let compBytes = 0;
      let slabBytes = 0;
      for (const t of col.tiles) {
        compBytes += t.data.byteLength;
        slabBytes += t.data.buffer.byteLength;
      }
      results[sp.name] = {
        ratio: Number((rawBytes / Math.max(1, compBytes)).toFixed(2)),
        backingSlabRatio: Number((slabBytes / Math.max(1, compBytes)).toFixed(2)),
        enc: { ...enc, throughputMBs: mbPerSec(rawBytes, enc.p50Ms) },
        dec: { ...dec, throughputMBs: mbPerSec(rawBytes, dec.p50Ms) },
      };
    }
    return results;
  }

  const f1_100k = benchColumnar(100_000);
  const f1_1M = benchColumnar(1_000_000);

  // RULB1 snapshot pack/unpack + CRC32C tamper & zip-bomb reject latency
  const snapDataset = {
    names: ['ts', 'latency', 'tokens'],
    columns: [
      Float64Array.from({ length: 100_000 }, (_, i) => 1_700_000_000_000 + i * 16),
      Float64Array.from({ length: 100_000 }, (_, i) => 16.6 + (i % 5) * 0.05),
      Float64Array.from({ length: 100_000 }, (_, i) => (i % 64) + 1),
    ],
    dictionaries: {},
    rowCount: 100_000,
  };
  let packedRulb1;
  const rulb1Pack = benchSync(() => { packedRulb1 = codecMod.packColumnarSnapshot(snapDataset); return packedRulb1.byteLength; }, { warmup: 1, iterations: 5 });
  const rulb1Unpack = benchSync(() => codecMod.unpackColumnarSnapshot(packedRulb1).rowCount, { warmup: 1, iterations: 5 });

  const tamperedRulb1 = new Uint8Array(packedRulb1);
  tamperedRulb1[Math.floor(tamperedRulb1.length / 2)] ^= 0xff;
  let tamperRejected = false;
  const tamperReject = benchSync(() => {
    try { codecMod.unpackColumnarSnapshot(tamperedRulb1); } catch { tamperRejected = true; }
  }, { warmup: 1, iterations: 15 });

  const envFrame = codecMod.compressEnvelope(buf512K, { mode: 'always' });
  let zipBombRejected = false;
  const zipBombReject = benchSync(() => {
    try { codecMod.decompressEnvelope(envFrame, { maxDecompressedBytes: 1024 }); } catch { zipBombRejected = true; }
  }, { warmup: 1, iterations: 15 });

  const codec = {
    crc32c: {
      size1M: { ...crc1M, throughputMBs: mbPerSec(buf1M.length, crc1M.p50Ms) },
      size10M: { ...crc10M, throughputMBs: mbPerSec(buf10M.length, crc10M.p50Ms) },
    },
    lz4: {
      size512K: {
        ratio: Number((buf512K.length / lz4_512c.length).toFixed(2)),
        enc: { ...lz4Enc512K, throughputMBs: mbPerSec(buf512K.length, lz4Enc512K.p50Ms) },
        dec: { ...lz4Dec512K, throughputMBs: mbPerSec(buf512K.length, lz4Dec512K.p50Ms) },
      },
      size5M: {
        ratio: Number((buf5M.length / lz4_5Mc.length).toFixed(2)),
        enc: { ...lz4Enc5M, throughputMBs: mbPerSec(buf5M.length, lz4Enc5M.p50Ms) },
        dec: { ...lz4Dec5M, throughputMBs: mbPerSec(buf5M.length, lz4Dec5M.p50Ms) },
      },
    },
    rulz: rulzSection,
    base64: {
      size512K: {
        enc: { ...b64Enc512K, throughputMBs: mbPerSec(buf512K.length, b64Enc512K.p50Ms) },
        dec: { ...b64Dec512K, throughputMBs: mbPerSec(buf512K.length, b64Dec512K.p50Ms) },
      },
      size5M: {
        enc: { ...b64Enc5M, throughputMBs: mbPerSec(buf5M.length, b64Enc5M.p50Ms) },
        dec: { ...b64Dec5M, throughputMBs: mbPerSec(buf5M.length, b64Dec5M.p50Ms) },
      },
    },
    f1Tiles100k: f1_100k,
    f1Tiles1M: f1_1M,
    rulb1Snapshot100k3Col: {
      rawBytes: 100_000 * 3 * 8,
      packedBytes: packedRulb1.byteLength,
      ratio: Number(((100_000 * 3 * 8) / packedRulb1.byteLength).toFixed(2)),
      pack: rulb1Pack,
      unpack: rulb1Unpack,
      tamperReject: { ...tamperReject, rejected: tamperRejected },
      zipBombReject: { ...zipBombReject, rejected: zipBombRejected },
    },
  };

  // =========================================================================
  // 4. @aikitstudio/agul-patch
  // =========================================================================
  const patchBase100 = { items: Array.from({ length: 100 }, (_, i) => ({ id: i, v: i })), untouched: { keep: true } };
  const patchOps100 = Array.from({ length: 100 }, (_, i) => ({ op: 'replace', path: `/items/${i}/v`, value: i + 1 }));

  const patch10kOps = benchSync(() => {
    let d = patchBase100;
    for (let b = 0; b < 100; b += 1) d = patchMod.applyJsonPatch(d, patchOps100);
    return d.untouched === patchBase100.untouched;
  }, { warmup: 1, iterations: 7, opsPerIter: 10_000 });

  const patch100kOps = benchSync(() => {
    let d = patchBase100;
    for (let b = 0; b < 1000; b += 1) d = patchMod.applyJsonPatch(d, patchOps100);
    return d.untouched === patchBase100.untouched;
  }, { warmup: 1, iterations: 5, opsPerIter: 100_000 });

  // Deep 31-level nesting (within maxDepth 32)
  let deepObj = { leaf: 0 };
  for (let i = 0; i < 30; i += 1) deepObj = { n: deepObj };
  const deepPtr = '/n'.repeat(30) + '/leaf';
  const patchDeep31 = benchSync(() => {
    let d = deepObj;
    for (let i = 0; i < 1000; i += 1) d = patchMod.applyJsonPatch(d, [{ op: 'replace', path: deepPtr, value: i }]);
    return patchMod.getByPointer(d, deepPtr);
  }, { warmup: 1, iterations: 7, opsPerIter: 1000 });

  // 10k-key flat object single-key structural sharing update
  const obj10k = {};
  for (let i = 0; i < 10_000; i += 1) obj10k[`k${i}`] = i;
  const patch10kKeys = benchSync(() => {
    let d = obj10k;
    for (let i = 0; i < 100; i += 1) d = patchMod.applyJsonPatch(d, [{ op: 'replace', path: `/k${i}`, value: i + 1 }]);
    return d.k0;
  }, { warmup: 1, iterations: 7, opsPerIter: 100 });

  let patchProtoBlocked = false;
  const patchProtoReject = benchSync(() => {
    for (let i = 0; i < 10_000; i += 1) {
      try { patchMod.applyJsonPatch({}, [{ op: 'add', path: '/__proto__/p', value: 1 }]); } catch { patchProtoBlocked = true; }
    }
  }, { warmup: 1, iterations: 7, opsPerIter: 10_000 });

  const over1024Ops = Array.from({ length: 1025 }, (_, i) => ({ op: 'add', path: `/x${i}`, value: i }));
  let patchMaxOpsBlocked = false;
  const patchMaxOpsReject = benchSync(() => {
    for (let i = 0; i < 1000; i += 1) {
      try { patchMod.applyJsonPatch({}, over1024Ops); } catch { patchMaxOpsBlocked = true; }
    }
  }, { warmup: 1, iterations: 7, opsPerIter: 1000 });

  let atomicRollbackOk = false;
  const patchAtomicRollback = benchSync(() => {
    const src = { a: 1, b: 2 };
    for (let i = 0; i < 1000; i += 1) {
      try {
        patchMod.applyJsonPatch(src, [
          { op: 'replace', path: '/a', value: 99 },
          { op: 'test', path: '/b', value: 999 },
        ]);
      } catch {
        atomicRollbackOk = src.a === 1 && src.b === 2;
      }
    }
  }, { warmup: 1, iterations: 7, opsPerIter: 1000 });

  const pointerParse100k = benchSync(() => {
    for (let i = 0; i < 100_000; i += 1) patchMod.parseJsonPointer('/a~1b/c~0d/items/42/value');
  }, { warmup: 1, iterations: 7, opsPerIter: 100_000 });

  const patch = {
    apply10kOps: patch10kOps,
    apply100kOps: patch100kOps,
    deep31Nesting1kOps: patchDeep31,
    wide10kKeyObj100Ops: patch10kKeys,
    pointerParse100k,
    protoReject10k: { ...patchProtoReject, blocked: patchProtoBlocked },
    maxOps1024Reject1k: { ...patchMaxOpsReject, blocked: patchMaxOpsBlocked },
    atomicRollback1k: { ...patchAtomicRollback, ok: atomicRollbackOk },
  };

  // =========================================================================
  // 5. @aikitstudio/agul-highlight (all 10 languages: 100 KB, 1 MB, 5 MB hostile)
  // =========================================================================
  const hlSamples = {
    ts: 'export async function run(x: number): Promise<string> { const s = `v=${x}`; // comment\n return x > 0 ? s : "none"; }\n',
    js: 'function calc(a, b) { const out = a * b + 42; /* block */ return out > 10 ? "hi" : "lo"; }\n',
    py: 'def fib(n: int) -> int:\n    """doc"""\n    return n if n < 2 else fib(n-1) + fib(n-2)\n',
    rs: 'pub fn add(a: i32, b: i32) -> i32 { let mut x = a + b; // sum\n x }\n',
    go: 'package main\nfunc main() { ch := make(chan int, 1); ch <- 42 }\n',
    aln: '(defn scan-line (ptr i end) (if (< i end) (fx+ i 1) end))\n',
    json: '{"ok": true, "count": 42, "items": ["a", "b"], "nil": null}\n',
    yaml: 'service:\n  name: agul\n  replicas: 3\n  enabled: true\n',
    bash: '#!/usr/bin/env bash\nexport PATH="$HOME/.local/bin:$PATH"\necho "hello $USER"\n',
    sql: 'SELECT id, name FROM users WHERE active = TRUE ORDER BY id DESC LIMIT 10;\n',
    diff: '--- a/file.ts\n+++ b/file.ts\n@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;\n',
  };

  const hlByLang100KB = {};
  for (const [lang, sample] of Object.entries(hlSamples)) {
    const src100K = sample.repeat(Math.ceil(102_400 / sample.length)).slice(0, 102_400);
    const res = benchSync(() => hlMod.tokenizeCode(src100K, lang).length, { warmup: 1, iterations: 5 });
    hlByLang100KB[lang] = { ...res, throughputMBs: mbPerSec(102_400, res.p50Ms) };
  }

  const ts1MB = hlSamples.ts.repeat(Math.ceil(1_048_576 / hlSamples.ts.length)).slice(0, 1_048_576);
  const hlTs1MB = benchSync(() => hlMod.tokenizeCode(ts1MB, 'ts', { maxChars: 2_000_000 }).length, { warmup: 1, iterations: 3 });

  const hostile5MBCode = '/* '.repeat(1_666_667).slice(0, 5 * 1024 * 1024);
  const hlHostile5MBCapped = benchSync(() => {
    let n = 0;
    for (let i = 0; i < 1000; i += 1) n += hlMod.tokenizeCode(hostile5MBCode, 'ts').length;
    return n;
  }, { warmup: 1, iterations: 7, opsPerIter: 1000 });
  const hlHostile5MBUncapped = benchSync(() => hlMod.tokenizeCode(hostile5MBCode, 'ts', { maxChars: 6_000_000 }).length, { warmup: 1, iterations: 3 });

  const highlight = {
    languages100KB: hlByLang100KB,
    ts1MBUncapped: { ...hlTs1MB, throughputMBs: mbPerSec(1_048_576, hlTs1MB.p50Ms) },
    hostile5MBSingleLineDefaultCap: hlHostile5MBCapped,
    hostile5MBSingleLineUncappedON: { ...hlHostile5MBUncapped, throughputMBs: mbPerSec(5 * 1024 * 1024, hlHostile5MBUncapped.p50Ms) },
  };

  // =========================================================================
  // 6. @aikitstudio/agul-chat
  // =========================================================================
  function makeToolEvs(n) {
    const ev = [];
    for (let i = 0; i < n; i += 1) {
      ev.push({ type: 'tool-start', id: `t${i}`, name: 'search', input: { q: `k${i}` } });
      ev.push({ type: 'tool-output', id: `t${i}`, output: { ok: true, i } });
    }
    return ev;
  }
  const ev10k = makeToolEvs(10_000);
  const ev50k = makeToolEvs(50_000);
  const ev100k = makeToolEvs(100_000);

  const chatBatch10k = benchSync(() => chatMod.reduceChatBatch(chatMod.initialChatState, ev10k).messages.length, { warmup: 1, iterations: 5, opsPerIter: 20_000 });
  const chatBatch50k = benchSync(() => chatMod.reduceChatBatch(chatMod.initialChatState, ev50k).messages.length, { warmup: 1, iterations: 3, opsPerIter: 100_000 });
  const chatBatch100k = benchSync(() => chatMod.reduceChatBatch(chatMod.initialChatState, ev100k).messages.length, { warmup: 1, iterations: 3, opsPerIter: 200_000 });

  // readStream 20k & 100k SSE & NDJSON + DoS reject
  const enc = new TextEncoder();
  const sse20kBytes = enc.encode(Array.from({ length: 20_000 }, (_, i) => `id: ${i}\ndata: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"t${i} "}\n\n`).join(''));
  const sse100kBytes = enc.encode(Array.from({ length: 100_000 }, (_, i) => `id: ${i}\ndata: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"t${i} "}\n\n`).join(''));
  const ndjson100kBytes = enc.encode(Array.from({ length: 100_000 }, (_, i) => `{"type":"text-delta","delta":"t${i} "}\n`).join(''));

  async function runStreamRead(bytes, format) {
    const resp = new Response(new ReadableStream({
      start(ctrl) {
        const step = 32768;
        for (let off = 0; off < bytes.length; off += step) {
          ctrl.enqueue(bytes.subarray(off, Math.min(off + step, bytes.length)));
        }
        ctrl.close();
      },
    }));
    let cnt = 0;
    await chatMod.readStream(resp, format, { onChunk: () => { cnt += 1; } });
    return cnt;
  }

  const sse20k = await benchAsync(() => runStreamRead(sse20kBytes, 'sse'), { warmup: 1, iterations: 5, opsPerIter: 20_000 });
  const sse100k = await benchAsync(() => runStreamRead(sse100kBytes, 'sse'), { warmup: 1, iterations: 3, opsPerIter: 100_000 });
  const ndjson100k = await benchAsync(() => runStreamRead(ndjson100kBytes, 'ndjson'), { warmup: 1, iterations: 3, opsPerIter: 100_000 });

  const hugeSseLine = enc.encode('data: ' + 'x'.repeat(chatMod.DEFAULT_MAX_LINE_BYTES + 128) + '\n\n');
  let sseDosRejected = false;
  const sseMaxLineReject = await benchAsync(async () => {
    const resp = new Response(hugeSseLine);
    try { await chatMod.readStream(resp, 'sse', { onChunk: () => {} }); } catch { sseDosRejected = true; }
  }, { warmup: 1, iterations: 5 });

  // AG-UI STATE_SNAPSHOT + 20k & 50k STATE_DELTA + ACTIVITY_DELTA
  function benchAgUiDeltas(n) {
    return benchSync(() => {
      const dec = chatMod.createAgUiDecoder();
      let c = dec({ type: 'STATE_SNAPSHOT', snapshot: { step: 0, ok: true } }).length;
      for (let i = 1; i <= n; i += 1) {
        c += dec({ type: 'STATE_DELTA', delta: [{ op: 'replace', path: '/step', value: i }] }).length;
      }
      c += dec({ type: 'ACTIVITY_SNAPSHOT', messageId: 'a1', activityType: 'PLAN', content: { p: 1 } }).length;
      c += dec({ type: 'ACTIVITY_DELTA', messageId: 'a1', activityType: 'PLAN', patch: [{ op: 'replace', path: '/p', value: 2 }] }).length;
      return c;
    }, { warmup: 1, iterations: 3, opsPerIter: n + 3 });
  }
  const agUi20k = benchAgUiDeltas(20_000);
  const agUi50k = benchAgUiDeltas(50_000);

  // parsePartialJson 50k
  const pjSamples = [
    '{"query":"autonomous UI","filters":["fast","safe"],"active":tr',
    '{"a":1,"b":fa',
    '{"a":1,"b":nu',
    '{"a":1,"n":1e-',
    '{"text":"partial string without closing quote',
  ];
  const partialJson50k = benchSync(() => {
    let ok = 0;
    for (let i = 0; i < 50_000; i += 1) {
      if (chatMod.parsePartialJson(pjSamples[i % pjSamples.length]) !== undefined) ok += 1;
    }
    return ok;
  }, { warmup: 1, iterations: 5, opsPerIter: 50_000 });

  // ChatMiddleware 100k events with 4,096 FIFO cap
  const middleware100k = benchSync(() => {
    const mw = chatMod.createFilterToolCallsMiddleware((name) => name !== 'blocked');
    let kept = 0;
    for (let i = 0; i < 50_000; i += 1) {
      const a = chatMod.runChatMiddleware([mw], { type: 'tool-start', id: `b${i}`, name: 'blocked', input: {} }, chatMod.initialChatState);
      const b = chatMod.runChatMiddleware([mw], { type: 'tool-output', id: `b${i}`, output: {} }, chatMod.initialChatState);
      if (a) kept += 1;
      if (b) kept += 1;
    }
    return kept;
  }, { warmup: 1, iterations: 5, opsPerIter: 100_000 });

  // compactEvents 50k events
  const rawEv50k = Array.from({ length: 50_000 }, (_, i) => ({
    type: 'text-delta',
    messageId: 'm1',
    delta: `w${i % 100} `,
  }));
  const compactEvents50k = benchSync(() => chatMod.compactEvents(rawEv50k).length, { warmup: 1, iterations: 5, opsPerIter: 50_000 });

  // createMessageTree 2k, 10k, 25k
  function makeMsgs(n) {
    return Array.from({ length: n }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', text: `Turn ${i} payload text` }],
    }));
  }
  const msgs2k = makeMsgs(2_000);
  const msgs10k = makeMsgs(10_000);
  const msgs25k = makeMsgs(25_000);
  const tree2k = benchSync(() => treeMod.createMessageTree(msgs2k), { warmup: 1, iterations: 7, opsPerIter: 2_000 });
  const tree10k = benchSync(() => treeMod.createMessageTree(msgs10k), { warmup: 1, iterations: 5, opsPerIter: 10_000 });
  const tree25k = benchSync(() => treeMod.createMessageTree(msgs25k), { warmup: 1, iterations: 3, opsPerIter: 25_000 });

  // createColdTurnArchive (LZ4 500 turns, hydrate p50/p99)
  const coldTurns500 = Array.from({ length: 500 }, (_, i) => ({
    id: `turn-${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `Turn ${i}: ` + 'Detailed markdown response with code and metrics. '.repeat(20) }],
  }));
  const coldArch = compMod.createColdTurnArchive({ pageSize: 10, maxArchiveBytes: 32 * 1024 * 1024 });
  const coldArchPack = benchSync(() => {
    coldArch.clear();
    return coldArch.archive(coldTurns500);
  }, { warmup: 1, iterations: 7, opsPerIter: 500 });
  const coldStats = coldArch.stats();
  const coldHydratePage = benchSync(() => coldArch.hydratePage(0).length, { warmup: 2, iterations: 50, opsPerIter: 10 });

  // 5 MiB localStorage max turns (plain vs compressedLocalStorageHistory)
  const FIVE_MIB = 5 * 1024 * 1024;
  function makeMockStorage(capBytes) {
    const map = new Map();
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        if (v.length * 2 > capBytes) throw new Error('QuotaExceededError');
        map.set(k, v);
      },
      removeItem: (k) => map.delete(k),
    };
  }
  const sampleTurn = (i) => ({
    id: `t${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `Turn #${i}: ` + 'Structured AI assistant output with repeated schema keys and diagnostics. '.repeat(12) }],
  });
  let plainMaxTurns = 0;
  {
    const st = makeMockStorage(FIVE_MIB);
    const msgs = [];
    for (let step = 100; step <= 10_000; step += 100) {
      while (msgs.length < step) msgs.push(sampleTurn(msgs.length));
      try { st.setItem('plain', JSON.stringify(msgs)); plainMaxTurns = step; } catch { break; }
    }
  }
  let compMaxTurns = 0;
  {
    // Exponential probe + binary search to find exact 5 MiB compressedLocalStorageHistory ceiling
    const fits = async (count) => {
      const st = makeMockStorage(FIVE_MIB);
      const hist = compMod.compressedLocalStorageHistory('comp', { storage: st, profile: 'balanced' });
      const msgs = Array.from({ length: count }, (_, i) => sampleTurn(i));
      try {
        await hist.save(msgs);
        return true;
      } catch {
        return false;
      }
    };
    let lo = 1000;
    let hi = 2000;
    while (hi <= 250_000 && await fits(hi)) {
      lo = hi;
      hi *= 2;
    }
    while (hi - lo > 500) {
      const mid = Math.floor((lo + hi) / 2);
      if (await fits(mid)) lo = mid;
      else hi = mid;
    }
    compMaxTurns = lo;
  }

  // 100 concurrent createChatClient instances leak check
  gcNow();
  const hClientsBefore = heapMB();
  {
    const clients = Array.from({ length: 100 }, (_, i) => chatMod.createChatClient({ url: `/api/chat/${i}` }));
    for (const c of clients) c.stop();
  }
  gcNow();
  const concurrent100ClientsRetainedMB = Number((heapMB() - hClientsBefore).toFixed(2));

  const chat = {
    reduceChatBatch10kInterleaved: chatBatch10k,
    reduceChatBatch50kInterleaved: chatBatch50k,
    reduceChatBatch100kInterleaved: chatBatch100k,
    readStreamSse20k: sse20k,
    readStreamSse100k: sse100k,
    readStreamNdjson100k: ndjson100k,
    readStreamMaxLineDosReject: { ...sseMaxLineReject, rejected: sseDosRejected },
    agUiStateDelta20k: agUi20k,
    agUiStateDelta50k: agUi50k,
    parsePartialJson50k: partialJson50k,
    middleware100kFifo4096Cap: middleware100k,
    compactEvents50k,
    createMessageTree2k: tree2k,
    createMessageTree10k: tree10k,
    createMessageTree25k: tree25k,
    coldTurnArchive500: {
      archive: coldArchPack,
      hydrateSinglePage10Turns: coldHydratePage,
      stats: coldStats,
    },
    localStorage5MiBQuota: {
      plainMaxTurns,
      compressedMaxTurns: compMaxTurns,
      capacityMultiplier: Number((compMaxTurns / Math.max(1, plainMaxTurns)).toFixed(2)),
    },
    concurrent100ClientsRetainedDeltaMB: concurrent100ClientsRetainedMB,
  };

  return { frameLoop, markdown, codec, patch, highlight, chat };
}
