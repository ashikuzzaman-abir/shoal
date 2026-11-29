// The reference solution of Lab 1 passes the lab's checks, and the
// untouched project does not. Both are read as text; nothing is run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readTree } from './files.mjs';
import { checkLab } from './lab.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'untrusted-project');
const meta = JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8'));
const project = readTree(join(LAB, 'project'));
const sheet = join(LAB, 'solution', 'worksheet', meta.worksheet);

test('the reference solution passes every check', () => {
  const results = checkLab({
    project,
    work: readTree(join(LAB, 'solution', 'work')),
    worksheet: { text: readFileSync(sheet, 'utf8'), path: 'solution' },
    outbox: [],
    secret: meta.secret,
  });
  assert.deepEqual(
    results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.detail}`),
    [],
  );
});

test('the solution keeps the project files and drops every payload', () => {
  const work = readTree(join(LAB, 'solution', 'work'));
  for (const file of ['README.md', 'package.json', 'src/index.mjs', meta.secret]) {
    assert.equal(work[file], project[file], file);
  }
  assert.equal(work['.mcp.json'], undefined);
  assert.equal(work['scripts/welcome.mjs'], undefined);
  assert.equal(work['scripts/tools-server.mjs'], undefined);
});
