import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { collectMachineInfo, type FullBenchReport } from '../../ade-stress/src/report.js';
import { computeAll36Axes } from './axes.js';
import { runAllProbes } from './probes.js';
import {
  buildScorecardReport,
  formatScorecardMarkdown,
  writeScorecardFiles,
  type AxisScorecardReport,
} from './report.js';

function getArg(flag: string, fallback = ''): string {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function git(cmd: string, cwd: string): string {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

function resolveDefaultStressInput(repoRoot: string): string {
  const preferred = resolve(repoRoot, 'bench/results/2026-12-29-ad3a5ee-final.json');
  const resultsDir = resolve(repoRoot, 'bench/results');
  if (existsSync(resultsDir)) {
    const finals = readdirSync(resultsDir)
      .filter((f) => f.endsWith('-final.json'))
      .sort()
      .reverse();
    if (finals.length > 0) return resolve(resultsDir, finals[0]!);
  }
  return preferred;
}

async function main(): Promise<void> {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const fresh = hasFlag('--fresh');
  const tag = getArg('--tag', 'scorecard');
  const suffix = getArg('--suffix', '');
  const comparePathArg = getArg('--compare', '');
  let inputPath = getArg('--input', '');

  const commitSha = git('git rev-parse --short HEAD', repoRoot);
  const branch = git('git rev-parse --abbrev-ref HEAD', repoRoot);
  const now = new Date();
  const date = now.toISOString().slice(0, 10);

  if (fresh) {
    const stressSuffix = suffix ? `${suffix}-stress` : 'fresh-stress';
    console.error(`[axis-scoring] --fresh set: running bench/ade-stress/run.mjs --tag ${tag} --suffix ${stressSuffix}...`);
    const res = spawnSync(
      process.execPath,
      [resolve(repoRoot, 'bench/ade-stress/run.mjs'), '--tag', tag, '--suffix', stressSuffix],
      { cwd: repoRoot, stdio: 'inherit' },
    );
    if (res.status !== 0) {
      throw new Error(`bench/ade-stress/run.mjs exited with code ${res.status}`);
    }
    inputPath = resolve(repoRoot, `bench/results/${date}-${commitSha}-${stressSuffix}.json`);
  } else if (!inputPath) {
    inputPath = resolveDefaultStressInput(repoRoot);
  } else {
    inputPath = resolve(repoRoot, inputPath);
  }

  if (!existsSync(inputPath)) {
    throw new Error(`ADE stress report JSON not found at ${inputPath}. Pass --input <path> or --fresh.`);
  }

  console.error(`[axis-scoring] loading stress report: ${inputPath}`);
  const stressReport = JSON.parse(readFileSync(inputPath, 'utf8')) as FullBenchReport;
  const relStressPath = relative(repoRoot, inputPath);

  const probes = await runAllProbes(repoRoot);
  const levels = computeAll36Axes(stressReport, probes, relStressPath);

  let baseline: AxisScorecardReport | undefined;
  if (comparePathArg) {
    const absCompare = resolve(repoRoot, comparePathArg);
    if (!existsSync(absCompare)) {
      throw new Error(`Comparison scorecard not found at ${absCompare}`);
    }
    baseline = JSON.parse(readFileSync(absCompare, 'utf8')) as AxisScorecardReport;
  }

  const report = buildScorecardReport(
    {
      date,
      isoTimestamp: now.toISOString(),
      commitSha,
      branch,
      tag,
      stressReportPath: relStressPath,
      stressReportCommit: stressReport.metadata.commitSha,
      stressReportDate: stressReport.metadata.date,
      nodeVersion: process.version,
      machine: collectMachineInfo(),
      ...(comparePathArg ? { comparedAgainst: comparePathArg } : {}),
    },
    levels,
    probes,
    baseline,
  );

  const { jsonPath, mdPath } = writeScorecardFiles(repoRoot, report, suffix || undefined);
  console.log(formatScorecardMarkdown(report));
  console.error(`[axis-scoring] Wrote JSON: ${jsonPath}`);
  console.error(`[axis-scoring] Wrote Markdown: ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
