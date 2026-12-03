#!/usr/bin/env node
// Lists the commits since the previous tag, oldest first, each with its
// date, subject and the files it touched, then the files changed but not
// committed yet. The release-notes skill writes CHANGELOG.md from it.
//
//   node changes-since.mjs            from the newest chNN-end tag before HEAD
//   node changes-since.mjs ch08-end   from that tag
//
// Git is started without a shell, so it runs the same in PowerShell, Git
// Bash and a POSIX shell. Node's standard library only.
import { spawnSync } from 'node:child_process';

function git(args) {
  const run = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.error) {
    process.stderr.write(`changes-since: cannot run git: ${run.error.message}\n`);
    process.exit(1);
  }
  return { ok: run.status === 0, out: run.stdout ?? '', err: run.stderr ?? '' };
}

function lines(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

// The newest tag before HEAD: a chNN-end tag if there is one, else any
// tag, never one that names HEAD itself. Null when there is none.
function previousTag() {
  const atHead = new Set(lines(git(['tag', '--points-at', 'HEAD']).out));
  const merged = (pattern) =>
    lines(
      git(['tag', '--merged', 'HEAD', '--sort=-v:refname', '--list', pattern]).out,
    ).filter((t) => !atHead.has(t));
  return merged('ch*-end')[0] ?? merged('*')[0] ?? null;
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write('usage: node changes-since.mjs [tag]\n');
  process.exit(0);
}
if (args.length > 1) {
  process.stderr.write('usage: node changes-since.mjs [tag]\n');
  process.exit(2);
}
if (!git(['rev-parse', '--is-inside-work-tree']).ok) {
  process.stderr.write('changes-since: run this inside the Shoal repository\n');
  process.exit(1);
}

const from = args[0] ?? previousTag();
if (
  from !== null &&
  !git(['rev-parse', '--verify', '--quiet', `${from}^{commit}`]).ok
) {
  process.stderr.write(`changes-since: no tag or commit named ${from}\n`);
  process.exit(1);
}

const range = from === null ? ['HEAD'] : [`${from}..HEAD`];
const log = git([
  'log',
  '--no-merges',
  '--reverse',
  '--format=%x1e%h%x09%cs%x09%s',
  '--name-only',
  ...range,
]);
if (!log.ok) {
  process.stderr.write(`changes-since: git log failed: ${log.err.trim()}\n`);
  process.exit(1);
}

const commits = log.out
  .split('\x1e')
  .map((block) => lines(block))
  .filter((block) => block.length > 0)
  .map(([head, ...files]) => {
    const [hash, date, subject] = head.split('\t');
    return { hash, date, subject, files };
  });

const out = [];
const since = from === null ? 'the first commit' : from;
out.push(`Commits since ${since} (${commits.length}):`);
for (const c of commits) {
  out.push(`${c.hash} ${c.date} ${c.subject}`);
  for (const f of c.files) out.push(`    ${f}`);
}
if (commits.length === 0) out.push('  (none)');

const status = lines(git(['status', '--porcelain', '--untracked-files=all']).out);
out.push('', `Not committed yet (${status.length}):`);
for (const s of status) out.push(`    ${s}`);
if (status.length === 0) out.push('  (nothing)');

process.stdout.write(`${out.join('\n')}\n`);
