#!/usr/bin/env node
/**
 * Puts demo previews and PR screenshots on the long-lived `preview/media` branch.
 *
 * Why: every PR that changes the UI needs before/after screenshots (AGENTS.md, merge gate 5). Agents
 * often can't run a local browser, but they can open a page served from GitHub. One fixed branch holds
 * the page and the pictures, so nobody has to make (and later fail to delete) a temp branch per PR,
 * and main never carries PNGs. Links are pinned to a commit, so a later push never changes an old PR.
 *
 *   npm run build first (the previews import the built packages), then:
 *   node scripts/preview-media.mjs page <genui|chat|integrations>   # one self-contained HTML → previews/<name>.html
 *   node scripts/preview-media.mjs shots <pr-number> <file.png>...  # → shots/pr-<n>/<file>.png
 *
 * The branch holds only built demo pages and PNGs: no source, no .env, no secrets.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = 'AIKitLLC/Adaptive-Generative-UI-Library-AGUL';
const BRANCH = 'preview/media';
const PAGES = ['genui', 'chat', 'integrations'];
const root = path.resolve(import.meta.dirname, '..');
const git = (args, cwd = root) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const [command, ...rest] = process.argv.slice(2);
const work = mkdtempSync(path.join(tmpdir(), 'agul-preview-media-'));
let firstBranch;
try {
  firstBranch = openBranch(work);
  if (command === 'page') addPage(work, rest[0]);
  else if (command === 'shots') addShots(work, rest[0], rest.slice(1));
  else throw new Error('Usage: preview-media.mjs page <name> | shots <pr-number> <file.png>...');
  const sha = commitAndPush(work, `${command} ${rest.join(' ')}`.slice(0, 120));
  printLinks(command, rest, sha);
} finally {
  git(['worktree', 'remove', '--force', work]);
  rmSync(work, { recursive: true, force: true });
  if (firstBranch) git(['branch', '-D', firstBranch]);
}

/**
 * A worktree on the branch's latest commit, or an empty one when the branch doesn't exist yet.
 * Returns the name of the local branch it made for the first commit, to delete afterwards.
 */
function openBranch(dir) {
  const exists = git(['ls-remote', '--heads', 'origin', BRANCH]) !== '';
  if (exists) {
    git(['fetch', '--quiet', 'origin', BRANCH]);
    git(['worktree', 'add', '--quiet', '--detach', dir, 'FETCH_HEAD']);
    return undefined;
  }
  const local = `preview-media-${Date.now()}`;
  git(['worktree', 'add', '--quiet', '--detach', dir]);
  git(['checkout', '--quiet', '--orphan', local], dir);
  git(['rm', '-r', '--quiet', '--cached', '.'], dir);
  git(['clean', '-fdxq'], dir);
  return local;
}

function addPage(dir, name) {
  if (!PAGES.includes(name)) throw new Error(`Unknown page "${name}". Use one of: ${PAGES.join(', ')}`);
  const out = path.join(dir, 'previews', `${name}.html`);
  execFileSync(process.execPath, [path.join(root, 'scripts/build-genui-preview.mjs'), out, name], { stdio: 'inherit' });
}

function addShots(dir, pr, files) {
  if (!/^\d+$/.test(pr ?? '') || files.length === 0) throw new Error('Usage: preview-media.mjs shots <pr-number> <file.png>...');
  const target = path.join(dir, 'shots', `pr-${pr}`);
  mkdirSync(target, { recursive: true });
  for (const file of files) {
    const name = path.basename(file);
    // only pictures, with plain names, so the branch never picks up anything else by mistake
    if (!/^[\w.-]+\.png$/.test(name) || !existsSync(file)) throw new Error(`Not a PNG file: ${file}`);
    copyFileSync(file, path.join(target, name));
  }
}

function commitAndPush(dir, message) {
  git(['add', '--all'], dir);
  if (git(['status', '--porcelain'], dir) === '') return git(['rev-parse', 'HEAD'], dir);
  git(['commit', '--quiet', '-m', `preview: ${message}`], dir);
  git(['push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`], dir);
  return git(['rev-parse', 'HEAD'], dir);
}

function printLinks(cmd, args, sha) {
  if (cmd === 'page') {
    console.log(`Open: https://raw.githack.com/${REPO}/${sha}/previews/${args[0]}.html`);
    return;
  }
  for (const file of args.slice(1)) {
    const link = `https://github.com/${REPO}/blob/${sha}/shots/pr-${args[0]}/${path.basename(file)}?raw=true`;
    console.log(`![${path.basename(file, '.png')}](${link})`);
  }
}
