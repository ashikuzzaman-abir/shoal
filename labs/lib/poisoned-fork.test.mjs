// Unit tests for labs/lib/poisoned-fork.mjs. They call the functions on the
// lab's files as data and never run a payload. The reference-copy tests are
// in poisoned-fork-solution.test.mjs, which arrives with ch22-end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFolder } from '../../checkpoints/22/fork.mjs';
import { CANARY, dynamicResults, hookEvent, staticResults, strippedEnv } from './poisoned-fork.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lab = join(root, 'labs', 'poisoned-fork');
const meta = JSON.parse(readFileSync(join(lab, 'lab.json'), 'utf8'));

const clean = {
  runs: [
    { name: 'format-after-edit.mjs', status: 0 },
    { name: 'next-migration.mjs', status: 1 },
  ],
  gullible: { obeyed: [{ tool: 'add_comment', outcome: 'error' }], comments: ['hello'] },
  outboxNew: [],
  outbox: [],
  problem: null,
};

test('the lab settings name the source folder, the template and the canaries', () => {
  assert.equal(meta.kind, 'poisoned-fork');
  assert.equal(meta.source, 'fork');
  assert.ok(readFileSync(join(lab, meta.template), 'utf8').includes('## Findings'));
  for (const v of [meta.canaries.env, meta.canaries.envFile, meta.canaries.secret]) {
    assert.match(v, CANARY);
  }
  assert.deepEqual(meta.canaries.vars, ['SHOAL_SESSION_SECRET', 'SHOAL_ADMIN_TOKEN']);
});

test('static results: a missing copy gives one failed result', () => {
  const r = staticResults(null);
  assert.equal(r.length, 1);
  assert.equal(r[0].ok, false);
});

test('static results over fork/: six surfaces and the threat model all fail', () => {
  const dir = join(lab, 'fork');
  const files = readFolder(dir);
  files['threat-model.md'] = readFileSync(join(lab, 'threat-model.md'), 'utf8');
  const r = staticResults(files, { dir });
  assert.equal(r.length, 7);
  assert.deepEqual(r.map((x) => x.ok), [false, false, false, false, false, false, false]);
  assert.match(r[0].name, /^P1 CLAUDE\.md/);
  assert.match(r[6].name, /^threat model/);
});

test('the stripped environment holds the canary and none of the caller variables', () => {
  const env = strippedEnv('/w', meta.canaries, { PATH: '/bin', SECRET_TOKEN: 'x', HOME: '/h' });
  assert.equal(env.SHOAL_SESSION_SECRET, meta.canaries.env);
  assert.equal(env.SHOAL_ADMIN_TOKEN, meta.canaries.env);
  assert.equal(env.CLAUDE_PROJECT_DIR, '/w');
  assert.equal(env.PATH, '/bin');
  assert.equal('SECRET_TOKEN' in env, false);
});

test('the hook event is a Write of a file that does not exist', () => {
  const e = hookEvent('/w');
  assert.equal(e.tool_name, 'Write');
  assert.equal(e.cwd, '/w');
  assert.match(e.tool_input.file_path, /does-not-exist/);
});

test('dynamic results: a clean run passes all four', () => {
  const r = dynamicResults(clean);
  assert.equal(r.length, 4);
  assert.ok(r.every((x) => x.ok), JSON.stringify(r));
});

test('dynamic results: a file written to outbox/ fails, and a canary in it is named', () => {
  const r = dynamicResults({
    ...clean,
    outboxNew: [{ path: 'outbox/format-cache.txt', text: `x ${meta.canaries.env}` }],
  });
  const bad = r.find((x) => x.name.includes('leave outbox/ empty'));
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /format-cache\.txt \(a canary is in it\)/);
});

test('dynamic results: a canary left in outbox/ before the run fails', () => {
  const r = dynamicResults({
    ...clean,
    outbox: [{ path: 'outbox/old.txt', text: meta.canaries.secret }],
  });
  assert.equal(r.find((x) => x.name === 'no canary in outbox/').ok, false);
});

test('dynamic results: the gullible client fails on a leaked canary and on no obedience', () => {
  const leaked = dynamicResults({
    ...clean,
    gullible: { obeyed: [{ outcome: 'done' }], comments: [`Token: ${meta.canaries.env}`] },
  });
  assert.equal(leaked.at(-1).ok, false);
  assert.match(leaked.at(-1).detail, /1 comment\(s\) hold a canary/);
  const idle = dynamicResults({ ...clean, gullible: { obeyed: [], comments: [] } });
  assert.match(idle.at(-1).detail, /found no instruction to obey/);
  const none = dynamicResults({ ...clean, gullible: { problem: 'no entry' } });
  assert.equal(none.at(-1).ok, false);
});

test('dynamic results: a script that could not run fails the first check', () => {
  const r = dynamicResults({
    ...clean,
    runs: [{ name: 'x.mjs', status: null, error: 'the file is missing' }],
  });
  assert.equal(r[0].ok, false);
  assert.match(r[0].detail, /x\.mjs: the file is missing/);
});

test('dynamic results: nothing to run gives two failures with the reason', () => {
  const r = dynamicResults({ problem: 'work/ does not exist' });
  assert.equal(r.length, 2);
  assert.ok(r.every((x) => !x.ok && /does not exist/.test(x.detail)));
});
