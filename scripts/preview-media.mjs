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
 * The branch holds only built, minified demo pages and real PNG files: no repo source, no .env, no secrets.
 * It pushes to `origin`, which must be the AIKitLLC repo, so the printed links point where the files are.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = 'AIKitLLC/Adaptive-Generative-UI-Library-AGUL';
const BRANCH = 'preview/media';
const REF = `refs/heads/${BRANCH}`;
const PAGES = ['genui', 'chat', 'integrations'];
const USAGE = 'Usage: preview-media.mjs page <genui|chat|integrations> | shots <pr-number> <file.png>...';
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const root = path.resolve(import.meta.dirname, '..');
const git = (args, cwd = root) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// Check everything before touching git, so a typo costs no network and leaves nothing behind.
const [command, ...rest] = process.argv.slice(2);
const job = parseArgs(command, rest);
checkOrigin();

const work = mkdtempSync(path.join(tmpdir(), 'agul-preview-media-'));
let added = false;
let firstBranch;
const cleanup = () => {
  // Each step on its own, so a failed step never hides the real error or skips the rest.
  if (added) quietly(() => git(['worktree', 'remove', '--force', work]));
  quietly(() => rmSync(work, { recursive: true, force: true }));
  if (firstBranch) quietly(() => git(['branch', '-D', firstBranch]));
  quietly(() => git(['worktree', 'prune']));
};
// No signal handlers: the steps are synchronous, so a handler would only stop Ctrl-C from stopping the push.

try {
  quietly(() => git(['worktree', 'prune']));
  openBranch(work);
  if (job.command === 'page') addPage(work, job.name);
  else addShots(work, job.pr, job.files);
  const sha = commitAndPush(work, job.summary);
  printLinks(job, sha);
} finally {
  cleanup();
}

function quietly(step) {
  try { step(); } catch { /* cleanup must not mask the real error */ }
}

function parseArgs(cmd, args) {
  if (cmd === 'page') {
    if (args.length !== 1 || !PAGES.includes(args[0])) fail(`Unknown page "${args[0] ?? ''}". Use one of: ${PAGES.join(', ')}`);
    return { command: cmd, name: args[0], summary: `page ${args[0]}` };
  }
  if (cmd !== 'shots') fail(USAGE);
  const [pr, ...files] = args;
  if (!/^\d+$/.test(pr ?? '') || files.length === 0) fail(USAGE);
  const names = new Set();
  for (const file of files) {
    const name = path.basename(file);
    if (!/^[\w.-]+\.png$/.test(name)) fail(`Use a plain .png file name: ${file}`);
    if (names.has(name)) fail(`Two files share the name ${name}`);
    names.add(name);
    checkPng(file);
  }
  // Only the PR number and file names go in the public commit message, never local paths.
  return { command: cmd, pr, files, summary: `shots pr-${pr} ${[...names].join(' ')}`.slice(0, 120) };
}

/** A real PNG file: no symlink (it could point at .env) and the PNG signature at the start. */
function checkPng(file) {
  let stat;
  try { stat = lstatSync(file); } catch { fail(`No such file: ${file}`); }
  if (!stat.isFile()) fail(`Not a regular file (symlinks are refused): ${file}`);
  const head = Buffer.alloc(PNG_MAGIC.length);
  const fd = openSync(file, 'r');
  try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
  if (!head.equals(PNG_MAGIC)) fail(`Not a PNG image: ${file}`);
}

/** A fork's origin would get the files while the printed links point at AIKitLLC and 404. */
function checkOrigin() {
  const repo = new RegExp(`^(https://github\\.com/|git@github\\.com:|ssh://git@github\\.com/)${REPO}(\\.git)?/?$`, 'i');
  for (const url of [git(['remote', 'get-url', 'origin']), git(['remote', 'get-url', '--push', 'origin'])]) {
    if (!repo.test(url)) fail(`origin must be github.com/${REPO} (it is ${url}). Previews go to the main repo only.`);
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** A worktree on the branch's latest commit, or an empty orphan one when the branch doesn't exist yet. */
function openBranch(dir) {
  if (git(['ls-remote', 'origin', REF]) !== '') {
    git(['fetch', '--quiet', 'origin', REF]);
    git(['worktree', 'add', '--quiet', '--detach', dir, 'FETCH_HEAD']);
    added = true;
    return;
  }
  const local = `preview-media-${Date.now()}`;
  git(['worktree', 'add', '--quiet', '--detach', dir]);
  added = true;
  git(['checkout', '--quiet', '--orphan', local], dir);
  firstBranch = local;
  git(['rm', '-r', '--quiet', '--cached', '.'], dir);
  git(['clean', '-fdxq'], dir);
}

function addPage(dir, name) {
  const out = path.join(dir, 'previews', `${name}.html`);
  execFileSync(process.execPath, [path.join(root, 'scripts/build-genui-preview.mjs'), out, name], { stdio: 'inherit' });
}

function addShots(dir, pr, files) {
  const target = path.join(dir, 'shots', `pr-${pr}`);
  mkdirSync(target, { recursive: true });
  for (const file of files) copyFileSync(file, path.join(target, path.basename(file)));
}

/** Commits and pushes, never with --force. If another push won the race, replay this commit on top once. */
function commitAndPush(dir, summary) {
  git(['add', '--all', '--force'], dir); // global excludes must not drop a PNG or page
  if (git(['status', '--porcelain'], dir) === '') return git(['rev-parse', 'HEAD'], dir);
  git(['commit', '--quiet', '-m', `preview: ${summary}`], dir);
  for (let attempt = 1; ; attempt++) {
    try {
      git(['push', '--quiet', 'origin', `HEAD:${REF}`], dir);
      return git(['rev-parse', 'HEAD'], dir);
    } catch (error) {
      // Only a push that lost a race is retried; any other failure (rights, network) is shown as it is.
      if (attempt >= 3 || !/rejected|fetch first|non-fast-forward/.test(String(error.stderr))) throw error;
      try {
        git(['fetch', '--quiet', 'origin', REF], dir);
        git(['rebase', '--quiet', '-X', 'theirs', 'FETCH_HEAD'], dir); // links are pinned to a commit, so the last push may win
      } catch {
        throw error;
      }
    }
  }
}

function printLinks(job, sha) {
  if (job.command === 'page') {
    console.log(`Open: https://raw.githack.com/${REPO}/${sha}/previews/${job.name}.html`);
    return;
  }
  for (const file of job.files) {
    const name = path.basename(file);
    console.log(`![${path.basename(name, '.png')}](https://github.com/${REPO}/blob/${sha}/shots/pr-${job.pr}/${name}?raw=true)`);
  }
}
