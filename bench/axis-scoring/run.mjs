#!/usr/bin/env node
/**
 * Entry point for AGUL 36-Axis Multi-Level Scoring Harness.
 * Compiles TypeScript harness via esbuild into a temporary ESM bundle and executes it with --expose-gc.
 *
 * Usage:
 *   node bench/axis-scoring/run.mjs [--input <ade-stress.json>] [--fresh] [--tag <tag>] [--suffix <suffix>] [--compare <before-scorecard.json>]
 */
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const outDir = resolve(here, '.cache');
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, 'cli.mjs');

await build({
  entryPoints: [resolve(here, 'src/cli.ts')],
  outfile: outFile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  packages: 'external',
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
  logLevel: 'silent',
});

const args = ['--expose-gc', '--max-old-space-size=8192', outFile, ...process.argv.slice(2)];
const res = spawnSync(process.execPath, args, {
  cwd: repoRoot,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production' },
});
process.exit(res.status ?? 1);
