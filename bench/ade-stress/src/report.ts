import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { resolve } from 'node:path';
import type { BrowserScenarioResult } from './browser-runner.js';
import type { PackageBundleSize } from './bundle-size.js';
import type { NodeScenarioResult } from './node-runner.js';

export interface RunMetadata {
  date: string;
  isoTimestamp: string;
  commitSha: string;
  branch: string;
  tag: string;
  seed: number;
  rate: number;
  scale: number;
  machine: {
    platform: string;
    release: string;
    arch: string;
    cpuModel: string;
    cpuCores: number;
    totalMemGb: number;
  };
  nodeVersion: string;
  browserVersion: string;
  hermesNote: string;
}

export interface FullBenchReport {
  metadata: RunMetadata;
  bundleSizes: PackageBundleSize[];
  nodeResults: NodeScenarioResult[];
  browserResults: BrowserScenarioResult[];
}

export function collectMachineInfo(): RunMetadata['machine'] {
  const list = cpus();
  return {
    platform: platform(),
    release: release(),
    arch: process.arch,
    cpuModel: list[0]?.model ?? 'unknown',
    cpuCores: list.length,
    totalMemGb: Math.round((totalmem() / (1024 ** 3)) * 10) / 10,
  };
}

export function formatMarkdownReport(report: FullBenchReport): string {
  const m = report.metadata;
  const lines: string[] = [];
  lines.push(`# AGUL ADE Stress Benchmark Report (${m.tag})`);
  lines.push('');
  lines.push('## Environment');
  lines.push('');
  lines.push(`- **Date**: ${m.isoTimestamp}`);
  lines.push(`- **Commit**: \`${m.commitSha}\` (branch \`${m.branch}\`)`);
  lines.push(`- **Machine**: ${m.machine.cpuModel} (${m.machine.cpuCores} cores, ${m.machine.totalMemGb} GB RAM, ${m.machine.platform} ${m.machine.release} ${m.machine.arch})`);
  lines.push(`- **Node**: ${m.nodeVersion}`);
  lines.push(`- **Browser**: ${m.browserVersion}`);
  lines.push(`- **Hermes / RN JS path**: ${m.hermesNote}`);
  lines.push(`- **Seed**: \`${m.seed}\` | **Rate**: \`${m.rate === 0 ? 'max' : `${m.rate} tok/s`}\` | **Scale**: \`${m.scale}\``);
  lines.push('');

  lines.push('## Bundle Sizes (min + gzip, host externals excluded)');
  lines.push('');
  lines.push('| Package | Entry | Minified (KB) | Gzip (KB) |');
  lines.push('| --- | --- | ---: | ---: |');
  for (const b of report.bundleSizes) {
    lines.push(`| ${b.packageName} | \`${b.entry}\` | ${b.minKb.toFixed(2)} | ${b.gzipKb.toFixed(2)} |`);
  }
  lines.push('');

  if (report.nodeResults.length > 0) {
    lines.push('## Node / JS Core Path (Protocol Decode + Parse + Reducer + Heap)');
    lines.push('');
    lines.push(
      '| Scenario | Protocol | Tokens | Wall (ms) | Parse µs/tok (p50/p95/p99/max) | Total Parse (ms) | O(delta) late/early | Reducer µs/ev (p50/p95/p99/max) | Heap Peak (MB) | Retained Δ (MB) | Alloc KB/1k tok | Status |',
    );
    lines.push('| --- | --- | ---: | ---: | --- | ---: | --- | --- | ---: | ---: | ---: | --- |');
    for (const r of report.nodeResults) {
      const p = r.parseUsPerToken;
      const red = r.reducerUsPerEvent;
      const status = r.timedOut ? 'TIMEOUT' : r.utf8SplitCheckPassed === false ? 'UTF8_FAIL' : 'OK';
      lines.push(
        `| ${r.scenario} | ${r.protocol} | ${r.tokensProcessed.toLocaleString()} | ${r.wallMs.toFixed(1)} | ` +
          `${p.p50}/${p.p95}/${p.p99}/${p.max} | ${r.totalParseMs.toFixed(1)} | ` +
          `${r.complexity.lateToEarlyRatio}x (${r.complexity.isODelta ? 'O(delta)' : 'SUPERLINEAR'}) | ` +
          `${red.p50}/${red.p95}/${red.p99}/${red.max} | ${r.heapPeakMb.toFixed(1)} | ${r.heapRetainedDeltaMb.toFixed(2)} | ` +
          `${r.allocKbPer1kTokens.toFixed(1)} | ${status} |`,
      );
    }
    lines.push('');
  }

  if (report.browserResults.length > 0) {
    lines.push('## Browser / React ChatView Path (Real Chrome + CDP)');
    lines.push('');
    lines.push(
      '| Scenario | Protocol | CPU | Tokens | Wall (ms) | TTFR (ms) | Final Render (ms) | Frame ms (p50/p95/p99/max) | Dropped 60Hz / 120Hz | LT >50 / >100 (max ms) | Input Lat ms (p50/p95/p99/max) | Commits/s | Commits/tok | Heap Peak / RetΔ (MB) | XSS | Status |',
    );
    lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |');
    for (const r of report.browserResults) {
      const f = r.frameTimeMs;
      const inp = r.inputLatencyMs;
      const passTarget = !r.timedOut && !r.xssTriggered && (r.cpuThrottle > 1 || (f.p99 < 16.7 && r.longTasksOver100ms === 0));
      const status = r.timedOut ? 'TIMEOUT' : r.xssTriggered ? 'XSS_FAIL' : passTarget ? 'PASS' : 'FAIL';
      lines.push(
        `| ${r.scenario} | ${r.protocol} | ${r.cpuThrottle}x | ${r.tokensStreamed.toLocaleString()} | ${r.wallMs.toFixed(1)} | ` +
          `${r.timeToFirstRenderMs.toFixed(1)} | ${r.timeToFinalRenderMs.toFixed(1)} | ` +
          `${f.p50}/${f.p95}/${f.p99}/${f.max} | ${r.droppedFrames60Hz} / ${r.droppedFrames120Hz} | ` +
          `${r.longTasksOver50ms} / ${r.longTasksOver100ms} (${r.maxLongTaskMs}) | ` +
          `${inp.p50}/${inp.p95}/${inp.p99}/${inp.max} | ${r.reactCommitsPerSec.toFixed(1)} | ` +
          `${r.rerenderedComponentsPerToken.toFixed(4)} | ${r.heapPeakMb.toFixed(1)} / ${r.heapRetainedDeltaMb.toFixed(2)} | ` +
          `${r.xssTriggered ? 'FAIL' : 'SAFE'} | ${status} |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n') + '\n';
}

export function writeReportFiles(
  repoRoot: string,
  report: FullBenchReport,
  fileSuffix?: string,
): { jsonPath: string; mdPath: string } {
  const outDir = resolve(repoRoot, 'bench/results');
  mkdirSync(outDir, { recursive: true });
  const baseName = fileSuffix
    ? `${report.metadata.date}-${report.metadata.commitSha}-${fileSuffix}`
    : `${report.metadata.date}-${report.metadata.commitSha}`;
  const jsonPath = resolve(outDir, `${baseName}.json`);
  const mdPath = resolve(outDir, `${baseName}.md`);
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  writeFileSync(mdPath, formatMarkdownReport(report), 'utf8');
  return { jsonPath, mdPath };
}
