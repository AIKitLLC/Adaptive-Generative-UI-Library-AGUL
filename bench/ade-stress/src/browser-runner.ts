import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import type { BrowserBenchConfig, BrowserScenarioMetrics } from './browser-harness.js';
import type { ProtocolVariant } from './protocols.js';
import type { ScenarioId } from './scenarios.js';
import { round3 } from './stats.js';

export interface BrowserScenarioResult extends BrowserScenarioMetrics {
  browserVersion: string;
  cpuThrottle: number;
  heapBaselineMb: number;
  heapPeakMb: number;
  heapRetainedMb: number;
  heapRetainedDeltaMb: number;
}

export interface BrowserRunOptions {
  repoRoot: string;
  seed: number;
  rate: number;
  scale: number;
  timeoutMs: number;
  scenarios: ScenarioId[];
  protocols: ProtocolVariant[];
}

function findChromeExecutable(): string | undefined {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  return candidates.find((p) => existsSync(p));
}

export async function runBrowserBenchmarks(opts: BrowserRunOptions): Promise<{
  browserVersion: string;
  results: BrowserScenarioResult[];
}> {
  const entryPath = resolve(opts.repoRoot, 'bench/ade-stress/src/browser-harness.tsx');
  const bundled = await build({
    entryPoints: [entryPath],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    jsx: 'automatic',
    alias: {
      'react-dom/client': 'react-dom/profiling',
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  const jsBundle = bundled.outputFiles[0]!.text;

  const html = `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>AGUL ADE Stress Bench</title></head>
  <body style="margin:0;background:#fff;font-family:system-ui,sans-serif">
    <div id="root"></div>
    <script type="module" src="/harness.js"></script>
  </body>
</html>`;

  const server = createServer((req, res) => {
    if (req.url === '/harness.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(jsBundle);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}/`;

  const executablePath = findChromeExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--js-flags=--expose-gc', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  const browserVersion = `${browser.browserType().name()}-${browser.version()}`;
  const results: BrowserScenarioResult[] = [];

  try {
    let context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let page = await context.newPage();
    page.on('pageerror', (err) => console.error('[browser pageerror]', err));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[browser console.error]', msg.text());
    });
    let cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.enable');

    const initPage = async () => {
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => typeof (window as unknown as { __RUN_ADE_BENCH__?: unknown }).__RUN_ADE_BENCH__ === 'function');
      // One-time cold-start warmup (V8 JIT, singleton WASM, Ant Design CSS-in-JS style cache)
      // so per-scenario heapRetainedDeltaMb measures actual session leaks rather than first-mount init.
      for (const warmScenario of ['s1-long-reply', 's3-tool-storm'] as const) {
        await page.evaluate(
          (c) => (window as unknown as { __RUN_ADE_BENCH__: (x: BrowserBenchConfig) => Promise<BrowserScenarioMetrics> }).__RUN_ADE_BENCH__(c),
          { scenario: warmScenario, protocol: 'ai-sdk', seed: opts.seed, rate: 0, scale: 0.001, timeoutMs: 5000 },
        );
        await page.evaluate(() => (window as unknown as { __CLEAR_ADE_BENCH__: () => Promise<void> }).__CLEAR_ADE_BENCH__());
      }
      await cdp.send('HeapProfiler.collectGarbage');
      await new Promise((r) => setTimeout(r, 50));
      await cdp.send('HeapProfiler.collectGarbage');
    };
    await initPage();

    const recreatePage = async () => {
      try { await context.close(); } catch {}
      context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      page = await context.newPage();
      page.on('pageerror', (err) => console.error('[browser pageerror]', err));
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.error('[browser console.error]', msg.text());
      });
      cdp = await context.newCDPSession(page);
      await cdp.send('HeapProfiler.enable');
      await initPage();
    };

    const getHeapMb = async (): Promise<number> => {
      const usage = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
      return usage.usedSize / (1024 * 1024);
    };

    for (const scenario of opts.scenarios) {
      const cpuThrottle = scenario === 's7-mobile-profile' ? 4 : 1;
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });

      for (const protocol of opts.protocols) {
        console.error(`[browser] running ${scenario} (${protocol}, cpu=${cpuThrottle}x)...`);
        await page.evaluate(() => (window as unknown as { __CLEAR_ADE_BENCH__: () => Promise<void> }).__CLEAR_ADE_BENCH__());
        await cdp.send('HeapProfiler.collectGarbage');
        const heapBaselineMb = await getHeapMb();
        let heapPeakMb = heapBaselineMb;

        const poller = setInterval(() => {
          void getHeapMb().then((mb) => {
            if (mb > heapPeakMb) heapPeakMb = mb;
          }).catch(() => {});
        }, 200);

        const cfg: BrowserBenchConfig = {
          scenario,
          protocol,
          seed: opts.seed,
          rate: opts.rate,
          scale: opts.scale,
          timeoutMs: opts.timeoutMs,
        };

        const hardLimitMs = opts.timeoutMs + 10_000;
        let froze = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let raw: BrowserScenarioMetrics;
        try {
          raw = await Promise.race([
            page.evaluate(
              (c) => (window as unknown as { __RUN_ADE_BENCH__: (x: BrowserBenchConfig) => Promise<BrowserScenarioMetrics> }).__RUN_ADE_BENCH__(c),
              cfg,
            ),
            new Promise<BrowserScenarioMetrics>((resolveTimeout) => {
              timer = setTimeout(() => {
                froze = true;
                resolveTimeout({
                  scenario,
                  protocol,
                  seed: opts.seed,
                  tokensStreamed: 0,
                  eventsStreamed: 0,
                  timedOut: true,
                  wallMs: hardLimitMs,
                  timeToFirstRenderMs: hardLimitMs,
                  timeToFinalRenderMs: hardLimitMs,
                  frameTimeMs: { count: 1, mean: hardLimitMs, p50: hardLimitMs, p95: hardLimitMs, p99: hardLimitMs, max: hardLimitMs, total: hardLimitMs },
                  droppedFrames60Hz: Math.floor(hardLimitMs / 16.67),
                  droppedFrames120Hz: Math.floor(hardLimitMs / 8.33),
                  totalFrames: 1,
                  longTasksOver50ms: 1,
                  longTasksOver100ms: 1,
                  maxLongTaskMs: hardLimitMs,
                  inputLatencyMs: { count: 1, mean: hardLimitMs, p50: hardLimitMs, p95: hardLimitMs, p99: hardLimitMs, max: hardLimitMs, total: hardLimitMs },
                  reactCommits: 0,
                  reactCommitsPerSec: 0,
                  rerenderedComponentsPerToken: 0,
                  xssTriggered: false,
                });
              }, hardLimitMs);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
          clearInterval(poller);
        }

        let heapRetainedMb = heapBaselineMb;
        if (froze) {
          console.error(`[browser] MAIN THREAD FROZEN on ${scenario} (${protocol}) > ${hardLimitMs}ms — recycling page`);
          await recreatePage();
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
        } else {
          const endMb = await getHeapMb();
          if (endMb > heapPeakMb) heapPeakMb = endMb;
          await page.evaluate(() => (window as unknown as { __CLEAR_ADE_BENCH__: () => Promise<void> }).__CLEAR_ADE_BENCH__());
          await cdp.send('HeapProfiler.collectGarbage');
          await new Promise((r) => setTimeout(r, 100));
          await cdp.send('HeapProfiler.collectGarbage');
          heapRetainedMb = await getHeapMb();
        }

        const res: BrowserScenarioResult = {
          ...raw,
          browserVersion,
          cpuThrottle,
          heapBaselineMb: round3(heapBaselineMb),
          heapPeakMb: round3(heapPeakMb),
          heapRetainedMb: round3(heapRetainedMb),
          heapRetainedDeltaMb: round3(Math.max(0, heapRetainedMb - heapBaselineMb)),
        };

        console.error(
          `[browser] done ${scenario} (${protocol}): ${res.tokensStreamed.toLocaleString()} tok in ${res.wallMs}ms ` +
            `(frame p99=${res.frameTimeMs.p99}ms, LT>100=${res.longTasksOver100ms}, commits=${res.reactCommits}, ` +
            `peak=${res.heapPeakMb}MB, retainedΔ=${res.heapRetainedDeltaMb}MB${res.timedOut ? ' TIMED_OUT' : ''})`,
        );
        results.push(res);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  return { browserVersion, results };
}
