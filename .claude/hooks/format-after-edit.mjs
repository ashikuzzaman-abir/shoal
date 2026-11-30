// format-after-edit: a PostToolUse hook for Edit and Write
// (docs/specs/hooks.md). It formats the one file that was just written:
// with Prettier and the project's .prettierrc.json, or, for Python under
// worker/, with `ruff format` when ruff is installed.
//
// Reads one JSON event on stdin and always exits 0. It fails open: a
// missing file, an unreadable event, a file Prettier does not handle or
// ignores, a formatter that is not installed or a file it cannot parse
// leaves the file as it was. The edit has already happened, so blocking
// here could not undo it; formatting is a convenience, not a rule. It never
// touches a file outside the project.
//
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18. Node
// standard library and Prettier only, so it is meant to behave the same on
// macOS and Linux; it has not been run there yet.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const SELF = 'format-after-edit';

function note(message) {
  // Claude does not see stderr when a hook exits 0; it shows in debug output.
  process.stderr.write(`${SELF}: ${message}\n`);
}

function readEvent() {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    return event !== null && typeof event === 'object' ? event : null;
  } catch {
    return null;
  }
}

function inside(root, file) {
  const rel = relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function ruffFormat(file) {
  const run = spawnSync('ruff', ['format', '--quiet', file], { encoding: 'utf8' });
  if (run.error) note(`ruff is not available (${run.error.message})`);
  else if (run.status !== 0) note(`ruff left ${file} as it was`);
}

async function prettierFormat(file, root) {
  let prettier;
  try {
    prettier = await import('prettier');
  } catch {
    note('Prettier is not installed; run npm ci');
    return;
  }
  const ignorePath = join(root, '.prettierignore');
  const info = await prettier.getFileInfo(file, {
    ignorePath: existsSync(ignorePath) ? ignorePath : undefined,
  });
  if (info.ignored || info.inferredParser === null) return;
  const options = (await prettier.resolveConfig(file)) ?? {};
  const text = readFileSync(file, 'utf8');
  const formatted = await prettier.format(text, { ...options, filepath: file });
  if (formatted !== text) writeFileSync(file, formatted);
}

async function main() {
  const event = readEvent();
  const path = event?.tool_input?.file_path;
  if (typeof path !== 'string' || path === '') return;
  const cwd = typeof event.cwd === 'string' && event.cwd !== '' ? event.cwd : '.';
  const root = resolve(process.env.CLAUDE_PROJECT_DIR || cwd);
  const file = resolve(cwd, path);
  if (!inside(root, file) || !existsSync(file) || !statSync(file).isFile()) return;
  const rel = relative(root, file).split('\\').join('/');
  if (rel.endsWith('.py')) {
    if (rel.startsWith('worker/')) ruffFormat(file);
    return;
  }
  await prettierFormat(file, root);
}

try {
  await main();
} catch (err) {
  note(`left the file as it was (${err.message})`);
}
process.exitCode = 0;
