#!/usr/bin/env node
/**
 * Builds the GitHub Pages site into pages-dist/: the landing page (site/) at the root and the demo at demo/,
 * with a service worker that mocks the sample APIs (no server on Pages). Run `npm run build` first.
 *
 *   PAGES_BASE=/<repo>/ node scripts/build-pages.mjs
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'pages-dist');
// The repo moved to AIKitLLC/Adaptive-Generative-UI-Library-AGUL; the Pages workflow passes the current name.
const base = (process.env.PAGES_BASE ?? '/Adaptive-Generative-UI-Library-AGUL/').replace(/\/?$/, '/');
const demoBase = `${base}demo/`;
// site/index.html links to sample specs by absolute path under the repo's first name. Rewrite that prefix to the
// real base, so the cards keep working after a rename without editing the landing page by hand.
const SITE_SPEC_BASE = '/Adaptive-Generative-UI-Library/';
// Link previews (Slack, X, iMessage) only show a picture for an absolute og:image, and visitors should land on the
// repo that serves the page, not on the old personal path that only works while GitHub keeps the redirect.
const repo = process.env.GITHUB_REPOSITORY ?? 'AIKitLLC/Adaptive-Generative-UI-Library-AGUL';
const siteUrl = `https://${repo.split('/')[0].toLowerCase()}.github.io${base}`;
const OLD_REPO_URL = /https:\/\/github\.com\/tuannx\/Adaptive-Generative-UI-Library(?=[/#"])/g;
const demoDir = path.join(root, 'apps/demo');
const vite = path.join(root, 'node_modules/.bin/vp');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const run = (args, env = {}) => execFileSync(vite, args, { cwd: demoDir, stdio: 'inherit', env: { ...process.env, ...env } });
run(['build', '--mode', 'pages', '--base', demoBase, '--outDir', path.join(out, 'demo'), '--emptyOutDir']);
run(['build', '-c', 'vite.sw.config.ts'], { AGUL_SW_OUT_DIR: path.join(out, 'demo') });

cpSync(path.join(root, 'site'), out, { recursive: true });
const landing = path.join(out, 'index.html');
let html = readFileSync(landing, 'utf8')
  .replaceAll(encodeURIComponent(SITE_SPEC_BASE), encodeURIComponent(base))
  .replace(OLD_REPO_URL, `https://github.com/${repo}`)
  .replace(/(<meta property="og:image" content=")(?!https?:)/, `$1${siteUrl}`);
if (!html.includes('property="og:url"')) {
  html = html.replace(
    /(<meta property="og:image"[^>]*>)/,
    `$1\n  <meta property="og:url" content="${siteUrl}" />\n  <meta name="twitter:card" content="summary_large_image" />`,
  );
}
writeFileSync(landing, html);
// GitHub Pages serves 404.html for unknown paths: hand deep links like /demo/tickets/T-1001 to the demo app
copyFileSync(path.join(out, 'demo/index.html'), path.join(out, '404.html'));
// Expose the interactive 10M-token stress demo at <base>stress-10m/ (assets stay rooted at <base>demo/assets/*)
mkdirSync(path.join(out, 'stress-10m'), { recursive: true });
copyFileSync(path.join(out, 'demo/stress-10m.html'), path.join(out, 'stress-10m/index.html'));
writeFileSync(path.join(out, '.nojekyll'), '');

if (!existsSync(path.join(out, 'demo/mock-sw.js'))) throw new Error('mock-sw.js missing');
if (!existsSync(path.join(out, 'studio/index.html'))) throw new Error('studio/index.html missing');
if (!existsSync(path.join(out, 'stress-10m/index.html'))) throw new Error('stress-10m/index.html missing');
if (base !== SITE_SPEC_BASE && readFileSync(landing, 'utf8').includes(encodeURIComponent(SITE_SPEC_BASE))) {
  throw new Error(`index.html still links specs under ${SITE_SPEC_BASE}`);
}
if (html.includes('github.com/tuannx/')) throw new Error('index.html still links to the old repo');
if (!/property="og:image" content="https:/.test(html)) throw new Error('og:image is not an absolute URL');
console.log(
  `\nPages site ready in ${path.relative(root, out)}/ (demo at ${demoBase}, 10M stress at ${base}stress-10m/, live Studio at ${base}studio/)`,
);
