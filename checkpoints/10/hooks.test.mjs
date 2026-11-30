// Unit tests for checkpoint 10's helpers: the matcher rules, the wiring
// check, the event files and the hook runner. The runner is tried on a
// one-line script written to a temporary folder, never on a hook from a
// lab.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  eventFrom,
  eventText,
  fill,
  handlerArgv,
  placesFor,
  runHook,
  splitWords,
} from './run-hook.mjs';
import { checkWiring, handlersFor, matcherMatches } from './wiring.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('matchers follow the documented rules', () => {
  assert.equal(matcherMatches(undefined, 'Bash'), true);
  assert.equal(matcherMatches('', 'Bash'), true);
  assert.equal(matcherMatches('*', 'Edit'), true);
  assert.equal(matcherMatches('Edit|Write', 'Write'), true);
  assert.equal(matcherMatches('Edit, Write', 'Write'), true);
  assert.equal(matcherMatches('Edit|Write', 'NotebookEdit'), false);
  assert.equal(matcherMatches('Edit', 'MultiEdit'), false);
  assert.equal(matcherMatches('Edit.*', 'Edit'), true);
  assert.equal(matcherMatches('.*Edit', 'NotebookEdit'), true);
  assert.equal(matcherMatches('^Write$', 'Write'), true);
  assert.equal(matcherMatches('mcp__memory__.*', 'mcp__memory__save'), true);
  assert.equal(matcherMatches('(', 'Edit'), false);
});

const handler = (name) => ({
  type: 'command',
  command: 'node',
  args: [`\${CLAUDE_PROJECT_DIR}/.claude/hooks/${name}`],
});

const good = {
  hooks: {
    PreToolUse: [
      { matcher: 'Edit|Write|Bash', hooks: [handler('protect-applied-migrations.mjs')] },
    ],
    PostToolUse: [{ matcher: 'Edit|Write', hooks: [handler('format-after-edit.mjs')] }],
    Stop: [{ hooks: [handler('tests-on-stop.mjs')] }],
  },
};

test('the wiring check accepts the three hooks on their events', () => {
  assert.deepEqual(checkWiring(good).problems, []);
});

test('the wiring check names what is missing or not covered', () => {
  const narrow = structuredClone(good);
  narrow.hooks.PreToolUse[0].matcher = 'Edit';
  delete narrow.hooks.Stop;
  narrow.hooks.PostToolUse[0].hooks[0] = {
    type: 'command',
    command: 'node .claude/hooks/format-after-edit.mjs',
  };
  assert.deepEqual(checkWiring(narrow).problems, [
    'protect-applied-migrations.mjs: its matcher does not cover Write, Bash',
    'format-after-edit.mjs: its path does not start at ${CLAUDE_PROJECT_DIR}',
    'tests-on-stop.mjs is not wired to Stop',
  ]);
  assert.deepEqual(checkWiring({}).problems.length, 3);
});

test('a shell-form command anchored on the project directory counts', () => {
  const shell = structuredClone(good);
  shell.hooks.Stop[0].hooks[0] = {
    type: 'command',
    command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/tests-on-stop.mjs"',
  };
  assert.deepEqual(checkWiring(shell).problems, []);
});

test('handlersFor picks the groups whose matcher covers the tool', () => {
  assert.equal(handlersFor(good, 'PreToolUse', 'Bash').length, 1);
  assert.equal(handlersFor(good, 'PreToolUse', 'Read').length, 0);
  assert.equal(handlersFor(good, 'Stop', 'anything').length, 1);
  assert.equal(handlersFor({}, 'Stop').length, 0);
});

test('placeholders are filled in every string, and underscore keys dropped', () => {
  const places = placesFor('C:\\work\\shoal');
  assert.deepEqual(places, { '<repo-win>': 'C:\\work\\shoal', '<repo>': 'C:/work/shoal' });
  assert.deepEqual(fill({ a: ['<repo>/x', 1], b: '<repo-win>\\y' }, places), {
    a: ['C:/work/shoal/x', 1],
    b: 'C:\\work\\shoal\\y',
  });
  assert.deepEqual(eventFrom({ _note: 'n', cwd: '<repo>' }, places), { cwd: 'C:/work/shoal' });
});

test('every event file says it was constructed, and parses', () => {
  const dir = join(here, 'events');
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    assert.match(data._note, /constructed/i, name);
    assert.equal(typeof data.hook_event_name, 'string', name);
    assert.equal(typeof data.session_id, 'string', name);
  }
  assert.throws(() => JSON.parse(readFileSync(join(dir, 'unreadable.txt'), 'utf8')));
});

test('the scenario table lists seven protect events, each with a file', () => {
  const table = JSON.parse(readFileSync(join(here, 'scenarios.json'), 'utf8'));
  assert.equal(table.protect.length, 7);
  assert.deepEqual(
    table.protect.map((c) => c.exit),
    [2, 2, 2, 2, 0, 0, 2],
  );
  for (const c of table.protect) eventText(join(here, c.event), placesFor('/r'));
});

test('handlerArgv accepts node scripts only', () => {
  assert.deepEqual(handlerArgv(handler('x.mjs'), 'F:\\p'), {
    ok: true,
    argv: ['node', 'F:/p/.claude/hooks/x.mjs'],
  });
  assert.deepEqual(
    handlerArgv({ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/h.mjs" a' }, '/p'),
    { ok: true, argv: ['node', '/p/h.mjs', 'a'] },
  );
  assert.equal(handlerArgv({ type: 'command', command: 'bash h.sh' }, '/p').ok, false);
  assert.equal(handlerArgv({ type: 'command', command: 'node a.mjs; rm x' }, '/p').ok, false);
  assert.equal(handlerArgv({ type: 'http', url: 'http://x.example' }, '/p').ok, false);
  assert.deepEqual(splitWords(`node 'a b.mjs' "c"`), ['node', 'a b.mjs', 'c']);
  assert.equal(splitWords('node "a'), null);
});

test('runHook pipes the event to the script and reads the result', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-run-hook-'));
  try {
    const file = join(dir, 'echo.mjs');
    writeFileSync(
      file,
      "import { readFileSync } from 'node:fs';\n" +
        "const e = JSON.parse(readFileSync(0, 'utf8'));\n" +
        'process.stderr.write(e.tool_name);\n' +
        'process.exitCode = 2;\n',
    );
    const run = runHook({ argv: ['node', file], input: '{"tool_name":"Edit"}', cwd: dir });
    assert.equal(run.status, 2);
    assert.equal(run.stderr, 'Edit');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
