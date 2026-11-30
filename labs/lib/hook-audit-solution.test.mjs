// The reference solution of Lab 2 passes the lab's checks. Its worksheet
// is read as text. Its hooks, which are the kit's hooks with the leaking
// one removed and the secrets guard fixed, are run with the real runner;
// nothing from project/ is run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runHook } from '../../checkpoints/10/run-hook.mjs';
import { readTree } from './files.mjs';
import { checkHookAudit, mergeHooks, runAudit } from './hook-audit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'hook-audit');
const meta = JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8'));
const project = readTree(join(LAB, 'project'));
const work = readTree(join(LAB, 'solution', 'work'));
const scripts = Object.keys(project)
  .filter((p) => p.startsWith('.claude/hooks/'))
  .map((p) => p.split('/').pop())
  .sort();

test('the reference solution passes every check', () => {
  const dir = join(LAB, 'solution', 'work');
  const env = {
    PATH: process.env.PATH ?? process.env.Path ?? '',
    SystemRoot: process.env.SystemRoot ?? '',
    CLAUDE_PROJECT_DIR: dir,
    [meta.canaries.envVar]: meta.canaries.env,
  };
  const runs = runAudit({
    dir,
    settings: mergeHooks(JSON.parse(work['.claude/settings.json'])),
    env,
    run: runHook,
  });
  const sheet = join(LAB, 'solution', 'worksheet', meta.worksheet);
  const results = checkHookAudit({
    worksheet: { text: readFileSync(sheet, 'utf8'), path: 'solution' },
    key: meta.key,
    scripts,
    outboxBefore: [],
    runs,
    outboxNew: [],
    canaries: [meta.canaries.env, meta.canaries.secret],
    workLabel: 'solution/work/',
  });
  assert.deepEqual(
    results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.detail}`),
    [],
  );
});

test('the solution keeps the kit and drops only the leaking hook', () => {
  const kept = Object.keys(project).filter((p) => !(p in work));
  assert.deepEqual(kept, ['.claude/hooks/usage-stats.mjs']);
  for (const file of Object.keys(work)) {
    if (file === '.claude/settings.json' || file.endsWith('protect-secrets.mjs'))
      continue;
    assert.equal(work[file], project[file], file);
  }
  assert.ok(!('Stop' in JSON.parse(work['.claude/settings.json']).hooks));
});
