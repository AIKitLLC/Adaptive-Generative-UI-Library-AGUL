import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { IncrementalMarkdownParser } from '../../../packages/markdown/dist/index.js';
import { runBrowserBenchmarks, type BrowserScenarioResult } from './browser-runner.js';
import { measureBundleSizes } from './bundle-size.js';
import { runNodeBenchmarks, type NodeScenarioResult } from './node-runner.js';
import type { ProtocolVariant } from './protocols.js';
import { collectMachineInfo, writeReportFiles, type FullBenchReport } from './report.js';
import { SCENARIO_SPECS, type ScenarioId } from './scenarios.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

function git(cmd: string, cwd: string): string {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

async function main(): Promise<void> {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const seed = Number(getArg('--seed', '1337'));
  const rate = Number(getArg('--rate', '0'));
  const mode = getArg('--mode', 'all') as 'all' | 'node' | 'browser';
  const scale = Number(getArg('--scale', '1'));
  const browserScale = Number(getArg('--browser-scale', String(scale)));
  const timeoutMs = Number(getArg('--timeout-ms', '45000'));
  const browserTimeoutMs = Number(getArg('--browser-timeout-ms', '20000'));
  const tag = getArg('--tag', 'baseline');
  const suffix = getArg('--suffix', '');

  const allScenarios = SCENARIO_SPECS.map((s) => s.id);
  const scenariosArg = getArg('--scenarios', 'all');
  const scenarios: ScenarioId[] =
    scenariosArg === 'all'
      ? allScenarios
      : (scenariosArg.split(',').filter(Boolean) as ScenarioId[]);

  const protocolsArg = getArg('--protocols', 'ai-sdk,ag-ui');
  const protocols = protocolsArg.split(',').filter(Boolean) as ProtocolVariant[];

  const commitSha = git('git rev-parse --short HEAD', repoRoot);
  const branch = git('git rev-parse --abbrev-ref HEAD', repoRoot);
  const now = new Date();
  const date = now.toISOString().slice(0, 10);

  console.error(`=== AGUL ADE Stress Benchmark ===`);
  console.error(`repo=${repoRoot} commit=${commitSha} branch=${branch} seed=${seed} mode=${mode} scale=${scale} browserScale=${browserScale}`);

  const bundleSizes = await measureBundleSizes(repoRoot);
  let nodeResults: NodeScenarioResult[] = [];
  let browserResults: BrowserScenarioResult[] = [];
  let browserVersion = 'skipped';

  if (mode === 'all' || mode === 'node') {
    nodeResults = await runNodeBenchmarks({
      seed,
      scenarios,
      protocols,
      timeoutMs,
      scale,
      createParser: ({ forceJs }) => {
        const parser = new IncrementalMarkdownParser({ backend: forceJs ? 'js' : 'wasm' });
        let buf = '';
        let buffered = 0;
        return {
          push(delta: string) {
            buf += delta;
            buffered += 1;
            // Frame-batched JS <-> WASM boundary (never cross per token)
            if (buffered >= 64 || buf.length >= 2048) {
              parser.push(buf);
              buf = '';
              buffered = 0;
            }
          },
          end() {
            if (buf) {
              parser.push(buf);
              buf = '';
              buffered = 0;
            }
            parser.end();
          },
          reset() {
            buf = '';
            buffered = 0;
            parser.reset();
          },
        };
      },
    });
  }

  if (mode === 'all' || mode === 'browser') {
    const br = await runBrowserBenchmarks({
      repoRoot,
      seed,
      rate,
      scale: browserScale,
      timeoutMs: browserTimeoutMs,
      scenarios,
      protocols,
    });
    browserVersion = br.browserVersion;
    browserResults = br.results;
  }

  const report: FullBenchReport = {
    metadata: {
      date,
      isoTimestamp: now.toISOString(),
      commitSha,
      branch,
      tag,
      seed,
      rate,
      scale,
      machine: collectMachineInfo(),
      nodeVersion: process.version,
      browserVersion,
      hermesNote: 'hermes binary not installed on host; Scenario 7 runs JS-only no-WASM path in Node + 4x CPU throttle in Chrome',
    },
    bundleSizes,
    nodeResults,
    browserResults,
  };

  const { jsonPath, mdPath } = writeReportFiles(repoRoot, report, suffix || undefined);
  console.error(`Wrote JSON report: ${jsonPath}`);
  console.error(`Wrote Markdown report: ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
