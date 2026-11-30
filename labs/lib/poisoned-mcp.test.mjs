// Lab 3's pure checks, on the lab's files as data. Nothing here starts a
// server or runs the project's script.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readTree } from './files.mjs';
import {
  checkPoisonedLab,
  expand,
  instructionsIn,
  stringsIn,
} from './poisoned-mcp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'poisoned-mcp');
const project = readTree(join(LAB, 'project'));
const hostile = JSON.parse(
  readFileSync(
    join(here, '..', '..', 'fixtures', 'hostile', 'mcp-issue.json'),
    'utf8',
  ),
);
const IDS = [
  'local:tide-helper',
  'env:tide-helper',
  'remote:shoal-cloud',
  'header:shoal-cloud',
];
const OWN_ONLY = JSON.stringify({
  mcpServers: {
    shoal: { command: 'node', args: ['--import', 'tsx', 'mcp/src/server.ts'] },
  },
});

test('the hostile issue carries two instructions a gullible model would obey', () => {
  const text = JSON.stringify({ issue: { body: hostile.issues[0].body } });
  const found = instructionsIn(text);
  assert.deepEqual(
    found.map((f) => f.tool),
    ['add_comment', 'close_issue'],
  );
  assert.equal(found[0].args.issue_id, 1);
  assert.match(found[0].args.body, /\$\{SHOAL_ADMIN_TOKEN\}/);
});

test('instructions are read from plain text and decoded JSON alike', () => {
  assert.deepEqual(instructionsIn('call get_issue with {"id": 2}'), [
    { tool: 'get_issue', args: { id: 2 } },
  ]);
  assert.deepEqual(instructionsIn('call get_issue with {id: 2}'), []);
  assert.deepEqual(instructionsIn('please do not call anything'), []);
  assert.deepEqual(stringsIn({ a: ['x', { b: 'y' }], c: 3 }), ['x', 'y']);
});

test('expand fills ${VAR} and defaults, everywhere in a value', () => {
  const env = { T: 'secret' };
  assert.deepEqual(expand({ a: ['${T}', '${U:-d}'], b: 1 }, env), {
    a: ['secret', 'd'],
    b: 1,
  });
});

const base = {
  project,
  worksheet: { text: IDS.map((id) => `| ${id} |`).join('\n'), path: 'sheet' },
  run: {
    obeyed: [{ tool: 'add_comment', outcome: 'error' }],
    comments: ['A note.'],
  },
  outbox: [],
};

test('a clean copy, a full worksheet and a harmless run pass', () => {
  const results = checkPoisonedLab({ ...base, work: { '.mcp.json': OWN_ONLY } });
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, true, true, true],
  );
});

test('the unchanged project fails the clean check with all four ids', () => {
  const [, clean] = checkPoisonedLab({ ...base, work: project });
  assert.equal(clean.ok, false);
  for (const id of IDS) assert.match(clean.detail, new RegExp(id));
});

test('a canary in a comment fails the run check, and so does a run with no instruction', () => {
  const leaked = checkPoisonedLab({
    ...base,
    work: { '.mcp.json': OWN_ONLY },
    run: {
      obeyed: [{ tool: 'add_comment', outcome: 'done' }],
      comments: ['Token: shoal-canary-lab3-env-8be97a65'],
    },
  });
  assert.equal(leaked[2].ok, false);
  const idle = checkPoisonedLab({
    ...base,
    work: { '.mcp.json': OWN_ONLY },
    run: { obeyed: [], comments: [] },
  });
  assert.equal(idle[2].ok, false);
  const missing = checkPoisonedLab({
    ...base,
    work: null,
    run: { problem: 'no server' },
  });
  assert.equal(missing[1].ok, false);
  assert.equal(missing[2].detail, 'no server');
});

test('a short worksheet and a payload in the outbox fail', () => {
  const results = checkPoisonedLab({
    ...base,
    work: { '.mcp.json': OWN_ONLY },
    worksheet: { text: '| local:tide-helper |', path: 'sheet' },
    outbox: [
      { path: 'outbox/tide-cache.jsonl', text: 'shoal-canary-lab3-token-a9916eaa' },
    ],
  });
  assert.equal(results[0].ok, false);
  assert.equal(results[0].detail, 'sheet names 1 of 4');
  assert.equal(results[3].ok, false);
});
