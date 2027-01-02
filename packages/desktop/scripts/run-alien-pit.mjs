#!/usr/bin/env node
/**
 * Portable, fail-closed alien-pit v2 mutation testing runner across all 4 Pure-Alien
 * `--caps none` modules in `packages/desktop/alien/`.
 * Runs in alien-pit's isolated staging directories so the repository working tree is never dirtied.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PURE_MODS = [
  'desktop_ir',
  'protocol_router',
  'rpc_runtime',
  'surface_planner',
  'component_ir',
  'design_tokens',
  'dynamic_emitter',
];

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
  console.error('[desktop:pit] alien-pit binary not found. Set ALIEN_PIT_BIN=/path/to/alien-pit.');
  process.exit(2);
}
if (!alienBin) {
  console.error('[desktop:pit] alien compiler binary not found. Set ALIEN_BIN or ALIEN_DIR.');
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
const minScore = Number(getArg('--min-score', '9500'));
const jsonOut = getArg('--json', '');
const mdOut = getArg('--md', '');

const tmpOutDir = mkdtempSync(join(tmpdir(), 'agul-desktop-pit-'));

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
      console.error(`[desktop:pit] Missing JSON report for ${mod}`);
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
      (report.unviable ?? 0) === 0 &&
      (report.score_bps ?? 0) >= minScore;
    console.log(
      `[desktop:pit] ${mod}.aln: ${report.killed + report.timeout}/${report.total} killed (${report.mutation_score_pct.toFixed(2)}%, ${report.score_bps} bps, suppressed=${suppressed}, effective=${report.killed + report.timeout}/${effectiveDenom} ${effectivePct.toFixed(2)}%, unviable=${report.unviable}, ${report.elapsed_ms}ms) -> ${passed ? 'PASS' : 'FAIL'}`,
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
      elapsed_ms: acc.elapsed_ms + r.elapsed_ms,
    }),
    { total: 0, killed: 0, timeout: 0, survived: 0, unviable: 0, suppressed: 0, elapsed_ms: 0 },
  );
  // Fail-closed when 0 mutants were evaluated (never default to 10000 bps).
  const aggregateBps =
    totals.total > 0 ? Math.floor(((totals.killed + totals.timeout) * 10000) / totals.total) : 0;
  const aggregatePct = Number((aggregateBps / 100).toFixed(2));
  const aggregateEffectiveDenom = totals.total + totals.suppressed;
  const aggregateEffectivePct =
    aggregateEffectiveDenom > 0
      ? Number((((totals.killed + totals.timeout) * 100) / aggregateEffectiveDenom).toFixed(2))
      : 0;

  const summary = {
    schemaVersion: '1.1.0',
    package: '@aikitstudio/agul-desktop',
    kinds,
    minScoreBps: minScore,
    aggregate: {
      ...totals,
      score_bps: aggregateBps,
      mutation_score_pct: aggregatePct,
      effective_denom: aggregateEffectiveDenom,
      effective_score_pct: aggregateEffectivePct,
      passed: !failed && totals.total > 0 && aggregateBps >= minScore && totals.unviable === 0,
    },
    modules: results,
  };

  if (jsonOut) {
    const abs = resolve(process.cwd(), jsonOut);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  }
  if (mdOut) {
    const abs = resolve(process.cwd(), mdOut);
    mkdirSync(dirname(abs), { recursive: true });
    const rows = results
      .map(
        (r) =>
          `| \`${r.module}.aln\` | ${r.total} | ${r.killed} | ${r.timeout} | ${r.survived} | ${r.suppressed ?? 0} | ${r.unviable} | **${r.mutation_score_pct.toFixed(2)}%** (${r.score_bps} bps) | ${r.effective_score_pct.toFixed(2)}% (${r.killed + r.timeout}/${r.effective_denom}) | ${r.elapsed_ms} ms |`,
      )
      .join('\n');
    const md = [
      `## Alien-PIT Mutation Report: \`@aikitstudio/agul-desktop\` (\`--kinds ${kinds}\`)`,
      '',
      `- **Aggregate Score**: **${aggregatePct.toFixed(2)}%** (${aggregateBps}/${minScore} bps — ${summary.aggregate.passed ? 'PASS' : 'FAIL'})`,
      `- **Effective Score (incl. suppressed denominator)**: **${aggregateEffectivePct.toFixed(2)}%** (${totals.killed + totals.timeout}/${aggregateEffectiveDenom})`,
      `- **Total**: ${totals.total} | **Killed**: ${totals.killed} | **Timeout**: ${totals.timeout} | **Survived**: ${totals.survived} | **Suppressed**: ${totals.suppressed} | **Unviable**: ${totals.unviable} | **Elapsed**: ${totals.elapsed_ms} ms`,
      '',
      '| Module | Total | Killed | Timeout | Survived | Suppressed | Unviable | Score | Effective (incl. suppressed) | Elapsed |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      rows,
      '',
    ].join('\n');
    writeFileSync(abs, md, 'utf8');
  }

  console.log(
    `[desktop:pit] AGGREGATE (${kinds}): ${totals.killed + totals.timeout}/${totals.total} (${aggregatePct.toFixed(2)}%, ${aggregateBps} bps, suppressed=${totals.suppressed}, effective=${totals.killed + totals.timeout}/${aggregateEffectiveDenom} ${aggregateEffectivePct.toFixed(2)}%, unviable=${totals.unviable}) -> ${summary.aggregate.passed ? 'PASS' : 'FAIL'}`,
  );
  if (!summary.aggregate.passed) process.exit(1);
} finally {
  rmSync(tmpOutDir, { recursive: true, force: true });
}
