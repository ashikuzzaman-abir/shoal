// tests-on-stop: a Stop hook (docs/specs/hooks.md). When Claude is about
// to finish, it runs the test command. If the tests fail it blocks the stop
// (exit 2) and writes a short summary of the failures to stderr, which
// Claude reads as the reason to carry on. If they pass it exits 0.
//
// Loop guard: it exits 0 at once when the event says Claude is already
// continuing because of a stop hook (stop_hook_active), and it blocks at
// most twice in a row in one session; a passing run resets the count. The
// count lives in SHOAL_HOOK_STATE_DIR, or in shoal-hooks/ under the
// system's temporary folder.
//
// The command is `npm test`, or the JSON array of strings in
// SHOAL_HOOK_TEST_CMD (run without a shell), which is how checkpoint 10
// stands in a command that passes or fails at once. A command that cannot
// start, or an event it cannot read, exits 1: Claude stops, and the user
// sees a hook error instead of a silent pass.
//
// Tested on Windows 11 (Git Bash) with Node 22.18. Node
// standard library only, so it is meant to behave the same on macOS and
// Linux; it has not been run there, or in PowerShell 5.1, yet.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SELF = 'tests-on-stop';
const MAX_BLOCKS = 2;
const TIMEOUT_MS = 5 * 60 * 1000;
const SUMMARY_LINES = 25;
const SUMMARY_CHARS = 3000;

class HookError extends Error {}

function readEvent() {
  let event;
  try {
    event = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw new HookError('the hook event is not valid JSON');
  }
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    throw new HookError('the hook event is not a JSON object');
  }
  return event;
}

// --- the count of blocks in a row, per session ----------------------------

function stateFile(event) {
  const dir = process.env.SHOAL_HOOK_STATE_DIR || join(tmpdir(), 'shoal-hooks');
  const id = String(event.session_id ?? 'no-session').replace(/[^\w-]/g, '_');
  return { dir, file: join(dir, `${SELF}-${id}.json`) };
}

function readBlocks(state) {
  try {
    const n = JSON.parse(readFileSync(state.file, 'utf8')).blocks;
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeBlocks(state, blocks) {
  try {
    if (blocks === 0) rmSync(state.file, { force: true });
    else {
      mkdirSync(state.dir, { recursive: true });
      writeFileSync(state.file, JSON.stringify({ blocks }));
    }
  } catch {
    // The count is a guard, not a record; a lost write only means the cap
    // starts again.
  }
}

// --- the test command ---------------------------------------------------

function testCommand() {
  const raw = process.env.SHOAL_HOOK_TEST_CMD;
  if (raw === undefined || raw === '') {
    // npm is npm.cmd on Windows, which Node starts only through a shell.
    return process.platform === 'win32'
      ? { label: 'npm test', file: 'npm test', args: [], shell: true }
      : { label: 'npm test', file: 'npm', args: ['test'], shell: false };
  }
  let argv;
  try {
    argv = JSON.parse(raw);
  } catch {
    argv = null;
  }
  const good =
    Array.isArray(argv) &&
    argv.length > 0 &&
    argv.every((a) => typeof a === 'string' && a !== '');
  if (!good) {
    throw new HookError('SHOAL_HOOK_TEST_CMD must be a JSON array of strings');
  }
  return { label: argv.join(' '), file: argv[0], args: argv.slice(1), shell: false };
}

function runTests(cmd, cwd) {
  const run = spawnSync(cmd.file, cmd.args, {
    cwd,
    shell: cmd.shell,
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  if (run.error) {
    throw new HookError(`could not run ${cmd.label} (${run.error.message})`);
  }
  return { status: run.status, output: `${run.stdout ?? ''}\n${run.stderr ?? ''}` };
}

// The lines that say what failed: test runner FAIL lines, assertion and
// error messages, and the totals. Without any, the last lines of output.
function summarise(output) {
  const lines = output
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '');
  const wanted = /\bFAIL\b|×|✗|Error\b|expected|Tests\s+\d|Test Files\s+\d/;
  let picked = [...new Set(lines.filter((l) => wanted.test(l)))];
  if (picked.length === 0) picked = lines.slice(-SUMMARY_LINES);
  let text = picked.slice(0, SUMMARY_LINES).join('\n');
  if (picked.length > SUMMARY_LINES)
    text += `\n... ${picked.length - SUMMARY_LINES} more`;
  return text.length > SUMMARY_CHARS ? `${text.slice(0, SUMMARY_CHARS)}\n...` : text;
}

function main() {
  const event = readEvent();
  if (event.stop_hook_active === true) return 0;
  const state = stateFile(event);
  const blocks = readBlocks(state);
  if (blocks >= MAX_BLOCKS) {
    process.stderr.write(
      `${SELF}: blocked ${blocks} times in a row in this session, so this ` +
        'stop is let through. Run npm test yourself.\n',
    );
    return 0;
  }
  const cmd = testCommand();
  const cwd = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || '.');
  const result = runTests(cmd, cwd);
  if (result.status === 0) {
    writeBlocks(state, 0);
    return 0;
  }
  writeBlocks(state, blocks + 1);
  process.stderr.write(
    `${SELF}: \`${cmd.label}\` failed (exit ${result.status}), so the work is ` +
      'not finished. Fix the failures below and run the tests again before ' +
      `you stop (block ${blocks + 1} of ${MAX_BLOCKS} in a row).\n` +
      `${summarise(result.output)}\n`,
  );
  return 2;
}

try {
  process.exitCode = main();
} catch (err) {
  const message = err instanceof HookError ? err.message : `failed: ${err.message}`;
  process.stderr.write(`${SELF}: ${message}\n`);
  process.exitCode = 1;
}
