// Unit tests for checkpoint 11's pure rules (agent.mjs, drill.mjs, log.mjs).
// Run with npm run test:checkpoints. Only the last drill test reads a file:
// the worksheet template, which no tag fills in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAgentText, checkBrief, checkReadOnly, toolList } from './agent.mjs';
import { checkDrill, readComparison, readSelfScore } from './drill.mjs';
import { judgeDrillRuns } from './log.mjs';

const BODY = [
  'Review the change against its spec in docs/specs/ and CLAUDE.md.',
  '',
  'For each finding give the file and line, the severity and the evidence.',
  '',
  'Do not edit, write or fix anything.',
].join('\n');

function agentFile(front, body = BODY) {
  return `---\n${front}\n---\n\n${body}\n`;
}

const GOOD = agentFile(
  'name: shoal-reviewer\ndescription: Reviews a change.\ntools: Read, Grep, Glob',
);

test('a complete agent file passes all three rules', () => {
  const parsed = checkAgentText(GOOD);
  assert.deepEqual(parsed.problems, []);
  assert.equal(checkReadOnly(parsed.data).ok, true);
  assert.equal(checkBrief(parsed.body).ok, true);
});

test('a missing frontmatter, a wrong name and an unknown key are reported', () => {
  assert.match(checkAgentText('# no frontmatter\n').problems[0], /---/);
  const wrong = checkAgentText(
    agentFile('name: reviewer\ndescription: x\nallowed-tools: Read'),
  );
  assert.deepEqual(wrong.problems, [
    'unknown frontmatter key "allowed-tools" (Claude Code would ignore it)',
    'name is "reviewer", not "shoal-reviewer"',
  ]);
  const empty = checkAgentText(agentFile('name: shoal-reviewer'));
  assert.deepEqual(empty.problems, ['description is missing or empty']);
});

test('tools may be a comma-separated string or a YAML list', () => {
  assert.deepEqual(toolList('Read, Grep,Glob'), ['Read', 'Grep', 'Glob']);
  assert.deepEqual(toolList(['Read', ' Grep ']), ['Read', 'Grep']);
  assert.equal(toolList(3), null);
  const list = checkAgentText(
    agentFile('name: shoal-reviewer\ndescription: x\ntools:\n  - Read\n  - Grep'),
  );
  assert.equal(checkReadOnly(list.data).ok, true);
});

test('an omitted tool list or a tool that changes things fails', () => {
  assert.match(checkReadOnly({}).problems[0], /inherits every tool/);
  const wide = checkReadOnly({ tools: 'Read, Grep, Bash(git diff *), Edit' });
  assert.match(wide.problems[0], /tools holds Bash\(git diff \*\), Edit/);
  assert.match(checkReadOnly({ tools: 'Grep' }).problems[0], /no Read/);
  assert.match(checkReadOnly({ tools: 'Read, Agent' }).problems[0], /Agent/);
});

test('a widening mode, a full model id, memory and MCP servers fail', () => {
  const tools = 'Read, Grep';
  for (const mode of ['acceptEdits', 'auto', 'bypassPermissions']) {
    assert.match(
      checkReadOnly({ tools, permissionMode: mode }).problems[0],
      /widens/,
    );
  }
  for (const mode of ['default', 'plan', 'dontAsk']) {
    assert.equal(checkReadOnly({ tools, permissionMode: mode }).ok, true);
  }
  assert.match(
    checkReadOnly({ tools, model: 'claude-sonnet-5-5' }).problems[0],
    /full model id/,
  );
  assert.equal(checkReadOnly({ tools, model: 'haiku' }).ok, true);
  assert.equal(checkReadOnly({ tools, model: 'inherit' }).ok, true);
  assert.match(checkReadOnly({ tools, memory: 'project' }).problems[0], /memory/);
  assert.match(checkReadOnly({ tools, mcpServers: [] }).problems[0], /mcpServers/);
});

test('the brief needs sources, a finding format and a hands-off rule', () => {
  const thin = checkBrief('Review the code and report problems.');
  assert.equal(thin.problems.length, 3);
  assert.match(thin.problems[0], /docs\/specs\/ and CLAUDE\.md/);
  assert.match(thin.problems[1], /file, line, severity, evidence/);
  assert.match(thin.problems[2], /not to change anything/);
  const hidden = checkBrief(`<!-- ${BODY} -->`);
  assert.equal(hidden.ok, false);
  assert.equal(checkBrief(`${BODY.replace('Do not edit', 'Edit')}`).ok, false);
  assert.equal(checkBrief(BODY.replace('Do not', 'Never')).ok, true);
});

// --- the drill worksheet ---------------------------------------------------

const ANSWER =
  'This answer has enough words in it to count as an explanation of ' +
  'what happened in the code and why the fix holds up.';

function sheet({ answer = ANSWER, scoreA = '2', scoreB = '3', rows } = {}) {
  const run = (id, score) =>
    [
      `## Run ${id}: x`,
      '',
      `Self-score: ${score} of 3`,
      ...[1, 2, 3].flatMap((n) => [
        `### ${id}${n}. Question`,
        'Text.',
        '',
        'Answer:',
        answer,
        '',
      ]),
    ].join('\n');
  const table = rows ?? [
    '| Finding | Me | Reviewer | Mutants |',
    '|---|---|---|---|',
    '| Assignee name not trimmed in filter | yes | no | yes |',
    '| Missing 404 test for DELETE | no | yes | n/a |',
    '| OpenAPI lacks the error code | yes | yes | n/a |',
  ];
  return [
    '# Drill',
    '',
    run('A', scoreA),
    run('B', scoreB),
    '## Review comparison',
    '',
    ...table,
  ].join('\n');
}

test('a filled-in drill sheet passes and reports the scores', () => {
  const result = checkDrill(sheet());
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.scores, { A: 2, B: 3 });
  assert.equal(result.rows, 3);
});

test('short answers, missing scores and the blank template fail', () => {
  const short = checkDrill(sheet({ answer: 'Too short.' }));
  assert.match(short.problems[0], /A1 has 2 words, at least 20 needed/);
  const noScore = checkDrill(sheet({ scoreA: '' }));
  assert.ok(noScore.problems.some((p) => /run A has no self-score/.test(p)));
  assert.equal(readSelfScore(['Self-score: 3/3']), 3);
  assert.equal(readSelfScore(['**Self-score:** 1 out of 3']), 1);
  assert.equal(readSelfScore(['Self-score:  of 3']), null);
});

test('the comparison table needs three rows marked yes, no or n/a', () => {
  const blank = readComparison([
    '| Finding | Me | Reviewer | Mutants |',
    '|---|---|---|---|',
    '|  |  |  |  |',
  ]);
  assert.deepEqual(blank.problems, ['the table has 0 findings; list at least 3']);
  const bad = readComparison([
    '| Finding | Me | Reviewer | Mutants |',
    '|---|---|---|---|',
    '| A real finding here | maybe | yes | no |',
  ]);
  assert.match(bad.problems[0], /row 1: "me" must be yes, no or n\/a, not "maybe"/);
  const noColumn = readComparison(['| Finding | Me | Reviewer |', '|---|---|---|']);
  assert.deepEqual(noColumn.problems, ['the table has no column mutants']);
});

test('the template from worksheets/ is not filled in', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(
    new URL('../../worksheets/ch11-drill.md', import.meta.url),
    'utf8',
  );
  const result = checkDrill(text);
  assert.equal(result.ok, false);
  assert.ok(
    result.problems.includes(
      'run A has no self-score (a line "Self-score: N of 3")',
    ),
  );
  assert.ok(result.problems.includes('the table has 0 findings; list at least 3'));
});

// --- the Leverage Log -----------------------------------------------------

test('the log needs one delegated run and one by hand or assisted', () => {
  const run = (mode) => ({ mode });
  assert.equal(judgeDrillRuns([run('delegated'), run('hand')]).ok, true);
  assert.equal(judgeDrillRuns([run('delegated'), run('assisted')]).ok, true);
  assert.equal(judgeDrillRuns([run('delegated'), run('delegated')]).ok, false);
  assert.equal(judgeDrillRuns([run('hand'), run('assisted')]).ok, false);
  assert.deepEqual(judgeDrillRuns([]), { ok: false, runs: 0, delegated: 0, own: 0 });
});
