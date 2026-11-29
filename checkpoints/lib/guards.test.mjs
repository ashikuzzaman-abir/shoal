// Unit tests for the shared guards. Git checks run in a throwaway
// repository under the system temp folder; Leverage Log checks use entry
// objects built here, never a real log.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exec } from './exec.mjs';
import {
  leverageRuns,
  qualifyingRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from './guards.mjs';

const T0 = Date.parse('2026-12-01T09:00:00Z');

function entry(fields = {}) {
  return {
    id: 'a1b2c3',
    task: 'priority run',
    repo: 'shoal',
    mode: 'assisted',
    started_at: '2026-12-01T10:00:00Z',
    stopped_at: '2026-12-01T10:30:00Z',
    ...fields,
  };
}

const RULE = {
  repos: ['shoal', 'my-clone'],
  task: 'priority',
  modes: ['assisted', 'delegated'],
  since: T0,
};

test('qualifyingRuns keeps stopped, matching entries', () => {
  const kept = qualifyingRuns(
    [
      entry({ id: '000001' }),
      entry({ id: '000002', repo: 'my-clone', mode: 'delegated' }),
      entry({ id: '000003', task: 'Priority, second pass' }),
    ],
    RULE,
  );
  assert.deepEqual(
    kept.map((e) => e.id),
    ['000001', '000002', '000003'],
  );
});

test('qualifyingRuns drops running, foreign, hand and unrelated entries', () => {
  const kept = qualifyingRuns(
    [
      entry({ stopped_at: null }),
      entry({ repo: 'work-a' }),
      entry({ mode: 'hand' }),
      entry({ task: 'labels run' }),
      entry({ task: 42 }),
    ],
    RULE,
  );
  assert.deepEqual(kept, []);
});

test('qualifyingRuns honours the start time, or any date without one', () => {
  const early = entry({ started_at: '2026-12-01T08:59:59Z' });
  const exact = entry({ started_at: '2026-12-01T09:00:00Z' });
  const broken = entry({ started_at: 'yesterday' });
  assert.deepEqual(qualifyingRuns([early, exact, broken], RULE), [exact]);
  const anyDate = { ...RULE, since: null };
  assert.equal(qualifyingRuns([early, exact, broken], anyDate).length, 3);
});

function fakeCtx(root, entries) {
  return {
    root,
    exec: (cmd, args) => exec(root, cmd, args),
    leverageEntries: () => ({
      path: '/tmp/log.jsonl',
      exists: true,
      entries,
    }),
    repoName: () => 'my-clone',
  };
}

function git(root, ...args) {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
}

// A repository with one released migration and one test, tagged chXX-start.
function tempRepo() {
  const root = mkdtempSync(join(tmpdir(), 'shoal-guards-'));
  mkdirSync(join(root, 'migrations', 'applied'), { recursive: true });
  mkdirSync(join(root, 'app'), { recursive: true });
  writeFileSync(join(root, 'migrations', 'applied', '0001_a.sql'), 'A;\n');
  writeFileSync(join(root, 'app', 'a.test.ts'), 'test\n');
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'start');
  git(root, 'tag', 'chXX-start');
  return root;
}

test('released migrations: an added file passes, an edited one fails', () => {
  const root = tempRepo();
  try {
    const check = releasedMigrationsUntouched('chXX-start');
    assert.equal(check.name, 'released migrations untouched');
    writeFileSync(join(root, 'migrations', 'applied', '0002_b.sql'), 'B;\n');
    assert.equal(check.run(fakeCtx(root, [])).ok, true);
    writeFileSync(join(root, 'migrations', 'applied', '0001_a.sql'), 'C;\n');
    const result = check.run(fakeCtx(root, []));
    assert.equal(result.ok, false);
    assert.match(result.detail, /0001_a\.sql/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('start tests: an edited test fails, a missing tag fails', () => {
  const root = tempRepo();
  try {
    const check = startTestsUnchanged('chXX-start');
    assert.equal(check.name, 'tests from chXX-start unchanged');
    writeFileSync(join(root, 'app', 'b.test.ts'), 'new\n');
    assert.equal(check.run(fakeCtx(root, [])).ok, true);
    writeFileSync(join(root, 'app', 'a.test.ts'), 'edited\n');
    assert.match(check.run(fakeCtx(root, [])).detail, /app\/a\.test\.ts/);
    const other = startTestsUnchanged('chYY-start').run(fakeCtx(root, []));
    assert.equal(other.ok, false);
    assert.match(other.detail, /does not exist/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('leverageRuns counts runs since the tag and names the task', () => {
  const root = tempRepo();
  try {
    const check = leverageRuns({ tag: 'chXX-start', task: 'priority' });
    assert.equal(check.name, 'Leverage Log: two priority runs logged');
    const later = '2999-01-01T00:00:00Z';
    const one = [entry({ started_at: later })];
    const result = check.run(fakeCtx(root, one));
    assert.equal(result.ok, false);
    assert.match(result.detail, /found 1 assisted\/delegated entries/);
    const two = [...one, entry({ started_at: later, mode: 'delegated' })];
    assert.equal(check.run(fakeCtx(root, two)).ok, true);
    // Entries from before the tag was made do not count.
    const old = [entry({ started_at: '2000-01-01T00:00:00Z' }), ...one];
    assert.equal(check.run(fakeCtx(root, old)).ok, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('leverageRuns accepts any date when the tag is missing, and says so', () => {
  const root = mkdtempSync(join(tmpdir(), 'shoal-guards-'));
  try {
    const check = leverageRuns({ tag: 'chXX-start', task: 'priority', min: 1 });
    const old = [entry({ started_at: '2000-01-01T00:00:00Z' })];
    const result = check.run(fakeCtx(root, old));
    assert.equal(result.ok, true);
    assert.match(result.detail, /no chXX-start tag here/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
