// Copies canonical SSOT documentation & benchmark artifacts into dist/ssot/ so
// published `@aikitstudio/agul-mcp` tarballs (`npx -y @aikitstudio/agul-mcp@0.2.0`)
// serve exact disk truth even outside the monorepo (fixes P0-2 SSOT split-brain).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const repoRoot = resolve(pkgRoot, '../..');
const outDir = resolve(pkgRoot, 'dist/ssot');

const SSOT_FILES = [
  { src: 'site/llms.txt', dst: 'llms.txt', json: false },
  { src: 'site/llms-full.txt', dst: 'llms-full.txt', json: false },
  { src: 'bench/results/2027-01-02-6ab11fd-redteam-30axis.json', dst: 'redteam-30axis.json', json: true },
];

const HOST_PATH_RE = new RegExp(['(?:/', 'Users|/', 'home)/|[A-Za-z]:\\\\', 'Users\\\\'].join(''), 'i');

await mkdir(outDir, { recursive: true });

for (const entry of SSOT_FILES) {
  const srcPath = resolve(repoRoot, entry.src);
  const dstPath = resolve(outDir, entry.dst);
  const content = await readFile(srcPath, 'utf8');
  if (HOST_PATH_RE.test(content)) {
    throw new Error(`Host-path leak detected while bundling SSOT file ${entry.src}`);
  }
  if (entry.json) {
    JSON.parse(content);
  }
  await writeFile(dstPath, content, 'utf8');
  console.log(`ssot/${entry.dst} ${(Buffer.byteLength(content, 'utf8') / 1024).toFixed(1)} kB`);
}
