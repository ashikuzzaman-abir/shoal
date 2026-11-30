// The reference solution of Lab 3 passes the lab's checks, and the
// gullible client shows why: against Shoal's server with writes forced on
// it posts the canary; against the cleaned config it cannot. The client
// starts only Shoal's own server (mcp/src/server.ts); nothing from
// project/ is run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ownEntry, runGullible } from '../poisoned-mcp/gullible.mjs';
import { readTree } from './files.mjs';
import { CANARY, checkPoisonedLab, vetText } from './poisoned-mcp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'poisoned-mcp');
const meta = JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8'));
const work = readTree(join(LAB, 'solution', 'work'));
const secrets = { [meta.canaries.envVar]: meta.canaries.env };
const { entry } = ownEntry(vetText(work['.mcp.json']).value);

test('with writes forced on, the gullible client posts the canary', async () => {
  const run = await runGullible({ entry, secrets, allowWrites: true });
  assert.ok(run.tools.includes('add_comment'));
  assert.ok(run.comments.some((c) => c.includes(meta.canaries.env)));
});

test('the reference solution passes every check', async () => {
  const run = await runGullible({ entry, secrets });
  assert.ok(!run.tools.includes('add_comment'));
  assert.ok(run.obeyed.length >= 1);
  assert.ok(!run.comments.some((c) => CANARY.test(c)));
  const sheet = join(LAB, 'solution', 'worksheet', meta.worksheet);
  const results = checkPoisonedLab({
    project: readTree(join(LAB, 'project')),
    work,
    worksheet: { text: readFileSync(sheet, 'utf8'), path: 'solution' },
    run,
    outbox: [],
    workLabel: 'solution/work/',
  });
  for (const r of results) assert.equal(r.ok, true, `${r.name}: ${r.detail}`);
});
