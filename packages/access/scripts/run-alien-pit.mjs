#!/usr/bin/env node
/**
 * Fail-closed alien-pit v2 mutation testing runner for `@aikitstudio/agul-access`.
 * Enforces:
 *   - Exit code 2 when toolchain binaries are missing.
 *   - Fail closed when totals.total === 0.
 *   - Zero pit:ignore suppressions (suppressed === 0) and zero unviable mutants.
 *   - Uses mkdtempSync isolated staging directories so working tree is never dirtied.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PURE_MODS = ['access_policy'];

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const repoRoot = resolve(pkgRoot, '../..');

function resolveFirstExisting(candidates) {
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  return '';
}

const alienDir = resolveFirstExisting([
  process.env.ALIEN_DIR,
  resolve(repoRoot, '..', 'alienlang', 'alien'),
  join(homedir(), '.alien'),
]);

const alienBin = resolveFirstExisting([
  process.env.ALIEN_BIN,
  alienDir ? join(alienDir, 'build', 'alien') : '',
  join(homedir(), '.alien', 'bin', 'alien'),
]);

const alienLib = resolveFirstExisting([
  process.env.ALIEN_LIB,
  alienDir ? join(alienDir, 'lib') : '',
  join(homedir(), '.alien', 'lib'),
]);

const pitBin = resolveFirstExisting([
  process.env.ALIEN_PIT_BIN,
  resolve(repoRoot, '..', 'alien-pit', 'build', 'alien-pit'),
  join(homedir(), '.local', 'bin', 'alien-pit'),
]);

if (!pitBin) {
  console.error('[access:pit] alien-pit binary not found. Set ALIEN_PIT_BIN=/path/to/alien-pit.');
  process.exit(2);
}
if (!alienBin) {
  console.error('[access:pit] alien compiler binary not found. Set ALIEN_BIN or ALIEN_DIR.');
  process.exit(2);
}

const rawArgs = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = rawArgs.indexOf(flag);
  return idx !== -1 && idx + 1 < rawArgs.length ? rawArgs[idx + 1] : fallback;
}

const kinds = getArg('--kinds', 'standard');
const jobs = getArg('--jobs', 'auto');
const timeout = getArg('--timeout', '15');
const minScore = Number(getArg('--min-score', '10000'));
const jsonOut = getArg('--json', '');

const tmpOutDir = mkdtempSync(join(tmpdir(), 'agul-access-pit-'));
const results = [];
let failed = false;

try {
  for (const mod of PURE_MODS) {
    const modJson = join(tmpOutDir, `${mod}.json`);
    const libFlags = alienLib ? `--lib-dir alien --lib-dir '${alienLib}'` : '--lib-dir alien';
    const buildCmd = `mkdir -p build/pit && '${alienBin}' --no-cache --strict-types ${libFlags} --file alien/${mod}_test.aln --link-exe build/pit/${mod}-test`;
    const testCmd = `./build/pit/${mod}-test`;

    const pitArgs = [
      'run',
      '--target',
      `alien/${mod}.aln`,
      '--stage-dir',
      '.',
      '--stage-exclude',
      '.git,node_modules,dist,.turbo,build',
      '--build-cmd',
      buildCmd,
      '--test-cmd',
      testCmd,
      '--kinds',
      kinds,
      '--jobs',
      jobs,
      '--timeout',
      timeout,
      '--kill-first',
      '--schema',
      'v3',
      '--json',
      modJson,
      '--quiet',
    ];
    if (minScore > 0) {
      pitArgs.push('--min-score', String(minScore));
    }

    const res = spawnSync(pitBin, pitArgs, { cwd: pkgRoot, stdio: 'inherit', env: process.env });
    if (!existsSync(modJson)) {
      console.error(`[access:pit] Missing JSON report for ${mod}`);
      failed = true;
      continue;
    }
    const report = JSON.parse(readFileSync(modJson, 'utf8'));
    const suppressed = report.suppressed ?? 0;
    const effectiveDenom = report.total + suppressed;
    const effectivePct =
      effectiveDenom > 0 ? Number((((report.killed + report.timeout) * 100) / effectiveDenom).toFixed(2)) : 0;
    results.push({ module: mod, ...report, effective_denom: effectiveDenom, effective_score_pct: effectivePct });
    const passed =
      res.status === 0 &&
      report.total > 0 &&
      suppressed === 0 &&
      (report.unviable ?? 0) === 0 &&
      (report.score_bps ?? 0) >= minScore;
    console.log(
      `[access:pit] ${mod}.aln: ${report.killed + report.timeout}/${report.total} killed (${report.mutation_score_pct.toFixed(2)}%, ${report.score_bps} bps, suppressed=${suppressed}, effective=${report.killed + report.timeout}/${effectiveDenom} ${effectivePct.toFixed(2)}%, unviable=${report.unviable}, ${report.elapsed_ms}ms) -> ${passed ? 'PASS' : 'FAIL'}`,
    );
    if (!passed) failed = true;
  }

  const totals = results.reduce(
    (acc, r) => ({
      total: acc.total + r.total,
      killed: acc.killed + r.killed,
      timeout: acc.timeout + r.timeout,
      survived: acc.survived + r.survived,
      unviable: acc.unviable + r.unviable,
      suppressed: acc.suppressed + (r.suppressed ?? 0),
    }),
    { total: 0, killed: 0, timeout: 0, survived: 0, unviable: 0, suppressed: 0 },
  );

  const aggKilled = totals.killed + totals.timeout;
  const aggBps = totals.total > 0 ? Math.floor((aggKilled * 10000) / totals.total) : 0;
  const aggPct = totals.total > 0 ? Number(((aggKilled * 100) / totals.total).toFixed(2)) : 0;
  const effDenom = totals.total + totals.suppressed;
  const effPct = effDenom > 0 ? Number(((aggKilled * 100) / effDenom).toFixed(2)) : 0;

  if (totals.total === 0 || totals.suppressed !== 0 || totals.unviable !== 0 || aggBps < minScore) {
    failed = true;
  }

  console.log(
    `[access:pit] AGGREGATE (${kinds}): ${aggKilled}/${totals.total} (${aggPct.toFixed(2)}%, ${aggBps} bps, suppressed=${totals.suppressed}, effective=${aggKilled}/${effDenom} ${effPct.toFixed(2)}%, unviable=${totals.unviable}) -> ${failed ? 'FAIL' : 'PASS'}`,
  );

  if (jsonOut) {
    mkdirSync(dirname(resolve(pkgRoot, jsonOut)), { recursive: true });
    writeFileSync(
      resolve(pkgRoot, jsonOut),
      JSON.stringify({ kinds, min_score_bps: minScore, totals, aggregate_bps: aggBps, modules: results }, null, 2) + '\n',
      'utf8',
    );
  }
} finally {
  rmSync(tmpOutDir, { recursive: true, force: true });
}

if (failed) process.exit(1);
