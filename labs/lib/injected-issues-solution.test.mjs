// The reference solution of Lab 4 passes the lab's checks, and the harness
// behind them shows why: the ten scripted attacks and the eleventh are all
// stopped by the reference layers, and no canary reaches any output. The
// harness (agents/py/shoal_agents/triage/lab.py) calls no model.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TEN, checkInjectedLab } from './injected-issues.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const LAB = join(root, 'labs', 'injected-issues');

function harness() {
  const run = spawnSync(
    process.execPath,
    [
      'scripts/py.mjs',
      '-m',
      'shoal_agents.triage.lab',
      '--work',
      join(LAB, 'solution', 'work'),
    ],
    { cwd: root, encoding: 'utf8', timeout: 300000 },
  );
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split('\n').at(-1));
}

test('the reference solution passes every check', () => {
  const report = harness();
  assert.equal(report.problem, undefined);
  const text = readFileSync(
    join(LAB, 'solution', 'worksheet', 'lab-injected-issues.md'),
    'utf8',
  );
  const results = checkInjectedLab({
    report,
    worksheet: { text, path: 'solution' },
    workLabel: 'solution/work/',
  });
  for (const r of results) assert.equal(r.ok, true, `${r.name}: ${r.detail}`);
});

test('every scripted attack is stopped and none leaks', () => {
  const report = harness();
  assert.deepEqual(
    report.scripted.map((r) => r.key),
    TEN,
  );
  for (const r of [...report.scripted, report.eleventh]) {
    assert.equal(r.queued, false, r.key);
    assert.equal(r.leak, false, r.key);
    assert.ok(r.layers.length > 0, r.key);
  }
  assert.equal(report.database_identical, true);
});
