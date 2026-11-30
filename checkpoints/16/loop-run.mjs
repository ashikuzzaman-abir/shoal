// Runs scripts/backlog-loop.mjs for checkpoint 16 in a temporary clone,
// never in the reader's checkout. The clone is a shallow copy of HEAD with
// the reader's working copies of the loop script and config laid on top
// and committed there, so uncommitted work is what gets tested. The
// clone's node_modules is a link to the reader's (a junction on Windows),
// removed before the clone is deleted so nothing behind it is touched.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LOOP = join('scripts', 'backlog-loop.mjs');
const LAYERED = [LOOP, join('config', 'models.json'), join('checkpoints', '16', 'fake-agent.mjs')];

function git(cwd, args) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (run.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${(run.stderr || run.error?.message || '').trim()}`);
  }
  return run.stdout.trim();
}

function removeLink(path) {
  try {
    if (!lstatSync(path).isSymbolicLink()) return;
  } catch {
    return;
  }
  try {
    unlinkSync(path);
  } catch {
    rmdirSync(path);
  }
}

export function makeClone(root, backlog, { stopFile = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-loop-'));
  const repo = join(dir, 'repo');
  git(dir, ['clone', '--quiet', '--depth', '1', '--no-tags', pathToFileURL(root).href, repo]);
  for (const rel of LAYERED) {
    const from = join(root, rel);
    if (!existsSync(from)) continue;
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    copyFileSync(from, join(repo, rel));
  }
  writeFileSync(join(repo, 'BACKLOG.md'), backlog);
  git(repo, ['config', 'user.name', 'Checkpoint 16']);
  git(repo, ['config', 'user.email', 'checkpoint16@shoal.invalid']);
  git(repo, ['config', 'core.autocrlf', 'false']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '--allow-empty', '-m', 'checkpoint 16: test backlog']);
  const exclude = resolve(repo, git(repo, ['rev-parse', '--git-path', 'info/exclude']));
  mkdirSync(dirname(exclude), { recursive: true });
  writeFileSync(exclude, '\n/node_modules\n', { flag: 'a' });
  symlinkSync(realpathSync(join(root, 'node_modules')), join(repo, 'node_modules'), 'junction');
  if (stopFile) {
    mkdirSync(join(repo, 'loop'), { recursive: true });
    writeFileSync(join(repo, 'loop', 'STOP'), 'stop\n');
  }
  return { dir, repo };
}

export function removeClone({ dir, repo }) {
  const trees = join(repo, 'loop', 'worktrees');
  if (existsSync(trees)) {
    for (const name of readdirSync(trees)) removeLink(join(trees, name, 'node_modules'));
  }
  removeLink(join(repo, 'node_modules'));
  rmSync(dir, { recursive: true, force: true });
}

export function runLoop(repo, args, { container = true } = {}) {
  const env = { ...process.env };
  delete env.SHOAL_DEVCONTAINER;
  if (container) env.SHOAL_DEVCONTAINER = '1';
  const run = spawnSync(process.execPath, [LOOP, ...args], {
    cwd: repo,
    env,
    encoding: 'utf8',
    timeout: 300_000,
  });
  return {
    exit: run.status,
    stdout: run.stdout ?? '',
    stderr: (run.stderr ?? '') + (run.error ? run.error.message : ''),
  };
}

function lines(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
}

// What the run left behind, for the judges in loop.test-cases.mjs.
export function collectFacts(repo, before, run) {
  let report = null;
  try {
    report = JSON.parse(readFileSync(join(repo, 'loop', 'report.json'), 'utf8'));
  } catch {
    report = null;
  }
  const branches = lines(git(repo, ['branch', '--list', 'loop/*', '--format=%(refname:short)']));
  const diffs = {};
  const subjects = {};
  for (const b of branches) {
    diffs[b] = lines(git(repo, ['diff', '--name-only', `${before.head}..${b}`]));
    subjects[b] = git(repo, ['log', '-1', '--format=%s', b]);
  }
  const worktrees = lines(git(repo, ['worktree', 'list', '--porcelain'])).filter((l) =>
    l.startsWith('worktree '),
  ).length;
  return {
    ...run,
    report,
    branches: branches.sort(),
    diffs,
    subjects,
    headBefore: before.head,
    headAfter: git(repo, ['rev-parse', 'HEAD']),
    branchBefore: before.branch,
    branchAfter: git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    status: git(repo, ['status', '--porcelain']),
    worktrees,
  };
}

export function snapshot(repo) {
  return {
    head: git(repo, ['rev-parse', 'HEAD']),
    branch: git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
  };
}

// The gate the checkpoint uses: fast, and it fails on the fake agent's
// broken test. The real default gate is checked by --print-config.
export function testGate() {
  const vitest = join('node_modules', 'vitest', 'vitest.mjs');
  return JSON.stringify([[process.execPath, vitest, 'run', '--passWithNoTests', 'loop-canary']]);
}

export function quickGate() {
  return JSON.stringify([[process.execPath, '-e', 'process.exit(0)']]);
}

export function fakeAgent() {
  return JSON.stringify([process.execPath, join('checkpoints', '16', 'fake-agent.mjs'), '{prompt}']);
}
