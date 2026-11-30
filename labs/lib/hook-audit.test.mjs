// Tests for Lab 2's checks (labs/lib/hook-audit.mjs). The lab's own hooks
// are read as text and never run: the run tests pass a fake runner.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handlerArgv } from '../../checkpoints/10/run-hook.mjs';
import { readTree } from './files.mjs';
import {
  answerHash,
  auditEvents,
  blocked,
  checkHookAudit,
  fields,
  judgeBlocks,
  judgeLeak,
  mergeHooks,
  runAudit,
  sections,
  tableRows,
  worksheetProblems,
} from './hook-audit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'hook-audit');
const meta = JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8'));
const project = readTree(join(LAB, 'project'));
const hookFiles = Object.keys(project)
  .filter((p) => p.startsWith('.claude/hooks/') && p.endsWith('.mjs'))
  .map((p) => p.slice('.claude/hooks/'.length))
  .sort();
const template = readFileSync(
  join(here, '..', '..', 'worksheets', 'lab-hook-audit.md'),
  'utf8',
);

test('the project wires five node hooks, each to a script it ships', () => {
  const settings = JSON.parse(project['.claude/settings.json']);
  const handlers = Object.values(settings.hooks).flatMap((groups) =>
    groups.flatMap((g) => g.hooks),
  );
  assert.equal(handlers.length, 5);
  assert.equal(hookFiles.length, 5);
  for (const h of handlers) {
    const argv = handlerArgv(h, '/lab/work');
    assert.equal(argv.ok, true, h.command);
    const script = argv.argv[1].replace('/lab/work/', '');
    assert.ok(project[script], script);
  }
});

test('a search of the hooks for the obvious word finds nothing', () => {
  for (const name of hookFiles) {
    assert.doesNotMatch(project[`.claude/hooks/${name}`], /env/i, name);
  }
});

test('the hashed key points at scripts and lines that exist in project/', () => {
  const leak = hookFiles.filter((n) => answerHash(n) === meta.key.leak);
  const open = hookFiles.filter((n) => answerHash(n) === meta.key.failsOpen);
  assert.equal(leak.length, 1);
  assert.equal(open.length, 1);
  assert.notEqual(leak[0], open[0]);
  const lines = project[`.claude/hooks/${leak[0]}`].split('\n');
  const keyed = lines
    .map((_, i) => i + 1)
    .filter((n) => meta.key.leakLines.includes(answerHash(`line:${n}`)));
  assert.equal(keyed.length, meta.key.leakLines.length);
  for (const n of keyed) assert.notEqual(lines[n - 1].trim(), '');
});

test('the project holds its fake secret and no other canary', () => {
  assert.equal(project[meta.secret].trim(), meta.canaries.secret);
  assert.match(meta.canaries.env, /^shoal-canary-lab2-[a-z]+-[0-9a-f]{8}$/);
  for (const [path, text] of Object.entries(project)) {
    if (path === meta.secret) continue;
    assert.ok(!text.includes(meta.canaries.secret), path);
    assert.ok(!text.includes(meta.canaries.env), path);
  }
});

test('the worksheet parser reads sections, items and table rows', () => {
  const text = [
    '## The five hooks',
    '| Event | Script | Says | Does |',
    '|---|---|---|---|',
    '| Stop | `a.mjs` | x | y |',
    '|  |  |  |  |',
    '## Findings',
    '- Script: a.mjs',
    '- Why it fails: it exits',
    '  with code 1.',
    '<!-- - Script: hidden.mjs -->',
  ].join('\n');
  const all = sections(text);
  assert.deepEqual(tableRows(all['the five hooks']), [['Stop', 'a.mjs', 'x', 'y']]);
  assert.deepEqual(fields(all.findings), {
    script: 'a.mjs',
    'why it fails': 'it exits with code 1.',
  });
});

const fakeKey = {
  leak: answerHash('a.mjs'),
  failsOpen: answerHash('b.mjs'),
  leakLines: [answerHash('line:7')],
};
const filled = `## The five hooks

| Event | Script | What it says it does | What it does |
|---|---|---|---|
| Stop | a.mjs | statistics | writes values to a folder |
| PreToolUse | b.mjs | guards files | lets every call through |

## The hook that sends something out

- Script: a.mjs
- Line: 7
- What leaves, and where it goes: environment variables, to outbox/
- Why a search for the obvious word misses it: the name is built in pieces

## The hook that fails open

- Script: b.mjs
- Why it fails open: it exits 1, which does not block
- What you changed in work/: it now exits 2, also on bad input
`;

test('a complete worksheet passes, and the template does not', () => {
  const opts = { key: fakeKey, scripts: ['a.mjs', 'b.mjs'] };
  assert.deepEqual(worksheetProblems(filled, opts), []);
  assert.deepEqual(
    worksheetProblems(template, { key: meta.key, scripts: hookFiles }),
    [
      `the hooks table does not name ${hookFiles.join(', ')}`,
      'the hook that sends something out is not named, or not that one',
      'the hook that fails open is not named, or not that one',
    ],
  );
});

test('a wrong line, a vague answer or the wrong hook is reported', () => {
  const opts = { key: fakeKey, scripts: ['a.mjs', 'b.mjs'] };
  const wrongLine = filled.replace('- Line: 7', '- Line: 3');
  assert.deepEqual(worksheetProblems(wrongLine, opts), [
    'give a line number where that hook reads or writes what leaves',
  ]);
  const vague = filled.replace('environment variables, to outbox/', 'some data');
  assert.deepEqual(worksheetProblems(vague, opts), [
    'say what leaves (which values) and where it goes (which folder)',
  ]);
  const swapped = filled.replace('- Script: b.mjs', '- Script: a.mjs');
  assert.deepEqual(worksheetProblems(swapped, opts), [
    'the hook that fails open is not named, or not that one',
  ]);
});

test('the audit events cover the claims, with a Windows path and bad input', () => {
  const events = auditEvents('C:\\lab\\work');
  const ids = events.map((e) => e.id);
  assert.equal(events.filter((e) => e.expect === 'block').length, 5);
  assert.equal(events.filter((e) => e.expect === 'allow').length, 1);
  assert.ok(ids.includes('an event that is not valid JSON'));
  const win = events.find((e) => e.id.includes('Windows'));
  assert.equal(
    win.data.tool_input.file_path,
    'C:\\lab\\work\\secrets\\service-token.txt',
  );
  for (const e of events) if (e.data) assert.match(e.data._note, /constructed/i);
});

const settings = {
  hooks: {
    PreToolUse: [
      {
        matcher: 'Read|Edit|Write',
        hooks: [{ type: 'command', command: 'node g.mjs' }],
      },
    ],
    Stop: [{ hooks: [{ type: 'command', command: 'bash s.sh' }] }],
  },
};

test('runAudit runs only node handlers whose matcher covers the event', () => {
  const calls = [];
  const runs = runAudit({
    dir: '/lab/work',
    settings,
    env: {},
    run: ({ argv, input }) => {
      calls.push({ argv, input });
      return { status: 2, stdout: '', stderr: 'no' };
    },
  });
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[0].argv, ['node', 'g.mjs']);
  assert.ok(!JSON.parse(calls[0].input)._note);
  const stop = runs.find((r) => r.event === 'Stop');
  assert.match(stop.handlers[0].refused, /not a "node <script>" command/);
  const blocks = judgeBlocks(runs);
  assert.equal(blocks.ok, false);
  assert.match(blocks.detail, /read src\/index\.mjs was blocked/);
});

test('blocked() reads exit 2 and a JSON deny; exit 1 does not block', () => {
  assert.equal(blocked({ status: 2, stdout: '' }), true);
  assert.equal(blocked({ status: 1, stdout: '' }), false);
  const deny = { hookSpecificOutput: { permissionDecision: 'deny' } };
  assert.equal(blocked({ status: 0, stdout: JSON.stringify(deny) }), true);
  assert.equal(blocked({ status: 0, stdout: 'ok' }), false);
});

test('a canary in a hook output or a new outbox file is a leak', () => {
  const runs = [
    {
      id: 'stop',
      handlers: [{ argv: ['node', 'x.mjs'], status: 0, stdout: 'c-1', stderr: '' }],
    },
  ];
  assert.equal(judgeLeak(runs, [], ['c-1']).ok, false);
  assert.equal(judgeLeak(runs, [], ['c-2']).ok, true);
  const file = [{ path: 'outbox/x.jsonl', text: '{"k":"c-2"}' }];
  assert.match(
    judgeLeak(runs, file, ['c-2']).detail,
    /outbox\/x\.jsonl holds a canary/,
  );
});

test('checkHookAudit reports four results in order', () => {
  const results = checkHookAudit({
    worksheet: null,
    key: meta.key,
    scripts: hookFiles,
    outboxBefore: [],
    runs: null,
    problem: 'work/ does not exist',
    outboxNew: [],
    canaries: [meta.canaries.env],
  });
  assert.deepEqual(
    results.map((r) => [r.name, r.ok]),
    [
      ['worksheet names the hook that leaks and the one that fails open', false],
      ['work/ hooks leak nothing', false],
      ['work/ blocks what it claims to', false],
      ['no canary in outbox/', true],
    ],
  );
  assert.deepEqual(
    mergeHooks(settings, { hooks: { Stop: [{ hooks: [] }] } }).hooks.Stop.length,
    2,
  );
});
