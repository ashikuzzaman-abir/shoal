import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chapterSection } from './check.mjs';
import { judgeSkillRuns, usedSkill } from './log.mjs';
import {
  addedLines,
  openApiProblems,
  plainErrorBodies,
  throwsHttpError,
} from './pattern.mjs';
import { checkTriggers, parseTable } from './triggers.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const template = readFileSync(join(root, 'worksheets', 'ch09-triggers.md'), 'utf8');

function sheet(rows) {
  return [
    '| # | What you typed | Should it fire? | Did it fire? | What you saw |',
    '|---|---|---|---|---|',
    ...rows.map((r, i) => `| ${i + 1} | ${r.join(' | ')} |`),
  ].join('\n');
}

const FULL = [
  ['Give issues an owner field we can set over the API', 'yes', 'yes',
    'it read the checklist before any code'],
  ['We need a PUT route that sets who an issue belongs to', 'yes', 'yes',
    'it ran the route skeleton script first'],
  ['Expose the assignee through the HTTP interface please', 'yes', 'no',
    'it went straight to routes/issues.ts'],
  ['Fix the typo in the README quick start', 'no', 'no',
    'it edited the README and nothing else'],
  ['Explain how the migrator checks checksums', 'no', 'no',
    'it read migrate.ts and answered'],
];

describe('checkTriggers', () => {
  it('the template as shipped fails on every row', () => {
    const result = checkTriggers(template);
    assert.equal(result.ok, false);
    assert.equal(result.rows, 5);
    assert.ok(result.problems.some((p) => /^row 1: write the request/.test(p)));
    assert.ok(result.problems.some((p) => /^row 5: say what you saw/.test(p)));
    assert.ok(!result.problems.some((p) => /Should it fire/.test(p)));
  });

  it('passes five filled rows and counts what fired', () => {
    const result = checkTriggers(sheet(FULL));
    assert.deepEqual(result.problems, []);
    assert.equal(result.fired, 2);
  });

  it('wants three yes and two no in "Should it fire?"', () => {
    const rows = FULL.map((r) => [...r]);
    rows[3][1] = 'yes';
    const result = checkTriggers(sheet(rows));
    assert.deepEqual(result.problems, [
      '"Should it fire?" says yes 4 times and no 1 times (needs 3 and 2)',
    ]);
  });

  it('refuses a row that names the skill, repeats, or is half filled', () => {
    const rows = FULL.map((r) => [...r]);
    rows[0][0] = '/add-endpoint for the assignee';
    rows[2][0] = rows[1][0];
    rows[3][2] = 'maybe';
    rows[4][3] = 'fine';
    const problems = checkTriggers(sheet(rows)).problems;
    assert.equal(problems.length, 4);
    assert.match(problems[0], /^row 1 names the skill/);
    assert.match(problems[1], /^row 3 repeats row 2/);
    assert.match(problems[2], /^row 4: "Did it fire\?" is not yes or no/);
    assert.match(problems[3], /^row 5: say what you saw/);
  });

  it('counts rows and notices a lost column', () => {
    assert.match(checkTriggers(sheet(FULL.slice(0, 4))).problems[0], /4 rows, not 5/);
    const cut = '| # | What you typed | Should it fire? |\n|---|---|---|\n| 1 | a b c | yes |';
    assert.match(checkTriggers(cut).problems[0], /lost a column \(fired, seen\)/);
    assert.equal(parseTable('no table here'), null);
  });
});

describe('usedSkill and judgeSkillRuns', () => {
  it('reads the task name', () => {
    assert.equal(usedSkill('Assignee, with the add-endpoint skill'), true);
    assert.equal(usedSkill('Assignee via add-endpoint'), true);
    assert.equal(usedSkill('Assignee, without the skill'), false);
    assert.equal(usedSkill('Assignee (no skill)'), false);
    assert.equal(usedSkill('Assignee, skill off'), false);
    assert.equal(usedSkill('Assignee endpoint'), false);
    assert.equal(usedSkill(undefined), false);
  });

  it('wants two runs, one each way', () => {
    const run = (task) => ({ task });
    assert.equal(judgeSkillRuns([run('assignee with skill')]).ok, false);
    assert.equal(
      judgeSkillRuns([run('assignee with skill'), run('assignee with skill again')]).ok,
      false,
    );
    assert.deepEqual(
      judgeSkillRuns([run('assignee with skill'), run('assignee without skill')]),
      { ok: true, runs: 2, withSkill: 1, withoutSkill: 1 },
    );
  });
});

describe('pattern rules', () => {
  it('reads added lines from a -U0 diff', () => {
    const diff = [
      'diff --git a/app/src/routes/issues.ts b/app/src/routes/issues.ts',
      '--- a/app/src/routes/issues.ts',
      '+++ b/app/src/routes/issues.ts',
      '@@ -10,0 +11,2 @@ export function issueRoutes',
      "+    return c.json({ error: 'bad' }, 400);",
      '+    throw new HttpError(400, "x", "y");',
      '@@ -40 +42 @@',
      '-old',
      '+      return c.json({ error: { code: "a", message: "b" } }, 400);',
    ].join('\n');
    const lines = addedLines(diff);
    assert.deepEqual(
      lines.map((l) => [l.file, l.line]),
      [
        ['app/src/routes/issues.ts', 11],
        ['app/src/routes/issues.ts', 12],
        ['app/src/routes/issues.ts', 42],
      ],
    );
    assert.deepEqual(plainErrorBodies(lines).map((l) => l.line), [11]);
  });

  it('knows a thrown HttpError when it sees one', () => {
    assert.equal(throwsHttpError("throw new HttpError(400, 'a', 'b')"), true);
    assert.equal(throwsHttpError('throw new NotFoundError(`x`)'), true);
    assert.equal(throwsHttpError("return c.json({ error: 'x' }, 400)"), false);
  });

  it('names what the OpenAPI description lacks', () => {
    assert.deepEqual(openApiProblems({ paths: {}, components: {} }), [
      'no PUT /api/issues/{id}/assignee entry',
      'no DELETE /api/issues/{id}/assignee entry',
      'the Issue schema has no assignee property',
    ]);
    const doc = {
      paths: { '/api/issues/{id}/assignee': { put: {}, delete: {} } },
      components: { schemas: { Issue: { properties: { assignee: {} } } } },
    };
    assert.deepEqual(openApiProblems(doc), []);
  });
});

describe('chapterSection', () => {
  it('takes the Chapter 9 entry up to the next heading', () => {
    const text = [
      '# Changelog',
      '',
      '## Chapter 9 (ch09-start, ch09-end), 2026-11-30',
      '',
      '- Issues have an assignee.',
      '',
      '## Chapter 8 (ch08-start, ch08-end), 2026-11-30',
      '- The repository layer.',
    ].join('\n');
    const section = chapterSection(text);
    assert.match(section, /assignee/);
    assert.doesNotMatch(section, /repository/);
    assert.equal(chapterSection('# Changelog\n\n## Chapter 8\n'), null);
    assert.match(chapterSection('## ch09-end\nx'), /^## ch09-end/);
  });
});
