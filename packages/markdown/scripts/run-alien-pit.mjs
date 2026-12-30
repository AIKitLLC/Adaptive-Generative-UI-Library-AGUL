#!/usr/bin/env node
/**
 * Reproducible alien-pit v2 mutation testing runner for `alien/markdown_scanner.aln`.
 * Runs in alien-pit's isolated parallel staging directories so the repository working tree
 * is never mutated or dirtied. Fails closed on missing binary or threshold violations.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const repoRoot = resolve(pkgRoot, '../..');
const defaultBin = resolve(repoRoot, '..', 'alien-pit', 'build', 'alien-pit');
const pitBin = process.env.ALIEN_PIT_BIN || defaultBin;

if (!existsSync(pitBin)) {
  console.error(
    `[alien-pit] Binary not found at ${pitBin}. Set ALIEN_PIT_BIN=/path/to/alien-pit or build AIKitLLC/alien-pit.`,
  );
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = rawArgs.indexOf(flag);
  return idx !== -1 && idx + 1 < rawArgs.length ? rawArgs[idx + 1] : fallback;
}

const kinds = getArg('--kinds', 'fast');
const jobs = getArg('--jobs', 'auto');
const timeout = getArg('--timeout', '15');
const minScore = getArg('--min-score', '0');
const jsonOut = getArg('--json', '');
const mdOut = getArg('--md', '');

const vpBin = resolve(repoRoot, 'node_modules', '.bin', 'vp');
const nodeModules = resolve(repoRoot, 'node_modules');

const pitArgs = [
  'run',
  '--target',
  'alien/markdown_scanner.aln',
  '--stage-dir',
  '.',
  '--stage-exclude',
  'dist,node_modules',
  '--build-cmd',
  'node scripts/build-wasm.mjs',
  '--test-cmd',
  `ln -sfn '${nodeModules}' node_modules && '${vpBin}' test run`,
  '--kinds',
  kinds,
  '--jobs',
  jobs,
  '--timeout',
  timeout,
  '--kill-first',
  '--schema',
  'v3',
];

if (Number(minScore) > 0) {
  pitArgs.push('--min-score', minScore);
}
if (jsonOut) {
  pitArgs.push('--json', resolve(process.cwd(), jsonOut));
}
if (mdOut) {
  pitArgs.push('--md', resolve(process.cwd(), mdOut));
}

const res = spawnSync(pitBin, pitArgs, {
  cwd: pkgRoot,
  stdio: 'inherit',
  env: process.env,
});

if (res.error) {
  console.error(`[alien-pit] Execution failed: ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
