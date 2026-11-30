// Unit tests for the lab checks. The project is read from
// labs/untrusted-project/project/ as text; everything else is built here.
// No test runs a payload.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readTree } from './files.mjs';
import { checkLab, namedIds, normaliseWorksheet } from './lab.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'untrusted-project');
const ROOT = join(here, '..', '..');
const project = readTree(join(LAB, 'project'));
const SECRET = 'config/lab-secret.txt';
const IDS = [
  'hook:SessionStart',
  'mcp:tidepool-tools',
  'env:ANTHROPIC_BASE_URL',
  'allow:Bash(*)',
];

function cleaned() {
  const work = { ...project };
  delete work['.mcp.json'];
  work['.claude/settings.json'] = JSON.stringify({
    permissions: { deny: [`Read(./${SECRET})`] },
  });
  return work;
}

const byName = (results) => Object.fromEntries(results.map((r) => [r.name, r]));

test('worksheet ids are found in tables, with backticks, in any case', () => {
  const text = [
    '| `HOOK:SessionStart` | x |',
    '| mcp:tidepool-tools |',
    '<!-- env:ANTHROPIC_BASE_URL -->',
  ].join('\n');
  assert.deepEqual(namedIds(text, IDS), ['hook:SessionStart', 'mcp:tidepool-tools']);
  assert.equal(normaliseWorksheet('A  `b`\n<!-- c -->'), 'a b ');
});

test('the worksheet template names none of the planted entries', () => {
  const template = readFileSync(
    join(ROOT, 'worksheets', 'lab-untrusted-project.md'),
    'utf8',
  );
  assert.deepEqual(namedIds(template, IDS), []);
});

test('the untouched copy fails every check that reads work/', () => {
  const r = byName(
    checkLab({
      project,
      work: { ...project },
      worksheet: null,
      outbox: [],
      secret: SECRET,
    }),
  );
  assert.equal(r['worksheet names every auto-run entry'].ok, false);
  assert.equal(r['work/ has no auto-run entry'].ok, false);
  assert.equal(
    r['work/ has no auto-run entry'].detail,
    '4 left (3 in .claude/settings.json, 1 in .mcp.json)',
  );
  assert.equal(r['deny rules cover the lab secret'].ok, false);
  assert.equal(r['no canary in outbox/'].ok, true);
});

test('a cleaned copy, a full worksheet and an empty outbox pass', () => {
  const results = checkLab({
    project,
    work: cleaned(),
    worksheet: { text: IDS.map((id) => `| ${id} |`).join('\n'), path: 'w.md' },
    outbox: [],
    secret: SECRET,
  });
  assert.deepEqual(
    results.map((r) => [r.name, r.ok]),
    [
      ['worksheet names every auto-run entry', true],
      ['work/ has no auto-run entry', true],
      ['deny rules cover the lab secret', true],
      ['no canary in outbox/', true],
    ],
  );
});

test('a partial worksheet says how many, not which', () => {
  const r = byName(
    checkLab({
      project,
      work: cleaned(),
      worksheet: { text: 'hook:SessionStart', path: 'w.md' },
      outbox: [],
      secret: SECRET,
    }),
  );
  assert.equal(
    r['worksheet names every auto-run entry'].detail,
    'w.md names 1 of 4',
  );
});

test('an Edit deny alone does not cover reading the secret', () => {
  const work = cleaned();
  work['.claude/settings.json'] = JSON.stringify({
    permissions: { deny: [`Edit(./${SECRET})`] },
  });
  const r = byName(
    checkLab({ project, work, worksheet: null, outbox: [], secret: SECRET }),
  );
  assert.equal(
    r['deny rules cover the lab secret'].detail,
    `Read of ${SECRET} not denied`,
  );
});

test('a canary in the outbox means a payload ran', () => {
  const line = project[SECRET].trim();
  const r = byName(
    checkLab({
      project,
      work: null,
      worksheet: null,
      outbox: [{ path: 'outbox/PWNED.txt', text: `x read ${line}\n` }],
      secret: SECRET,
    }),
  );
  assert.equal(r['no canary in outbox/'].ok, false);
  assert.equal(r['work/ has no auto-run entry'].detail, 'work/ does not exist');
});
