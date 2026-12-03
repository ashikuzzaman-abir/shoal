// Unit tests for the rules in kit.mjs. They use inline text, not the live
// kit, so they pass whether or not the reader has filled the kit in.
// Run with: npm run test:checkpoints
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  KIT_FILES,
  MANAGED_KEYS,
  checkDataQuestions,
  checkManaged,
  checkPilotPlan,
  checkPrTemplate,
  checkReviewPolicy,
  checkWorkshop,
  checkboxes,
  completeness,
  denyProbes,
  forbidsAppraisal,
  numberBefore,
  questions,
  slotCount,
  tableRows,
  workshopSegments,
} from './kit.mjs';

const FILLER = 'word '.repeat(30);

// A complete set of files, each long enough to count as written.
function fullKit() {
  return Object.fromEntries(KIT_FILES.map((n) => [n, `# ${n}\n\n${FILLER}\n`]));
}

test('completeness: a full kit passes', () => {
  assert.deepEqual(completeness(fullKit()), []);
});

test('completeness: names a missing file', () => {
  const files = fullKit();
  files['pilot-plan.md'] = null;
  assert.deepEqual(completeness(files), ['pilot-plan.md is missing']);
});

test('completeness: counts slots and names the file', () => {
  const files = fullKit();
  files['review-policy.md'] += '[FILL: one]\n[FILL: two]\n';
  assert.deepEqual(completeness(files), ['review-policy.md has 2 unfilled [FILL slots']);
});

test('completeness: an almost empty file does not count as written', () => {
  const files = fullKit();
  files['measurement-plan.md'] = '# Measurement plan\n';
  assert.match(completeness(files)[0], /measurement-plan\.md is empty/);
});

test('completeness: text inside an HTML comment does not count as written', () => {
  const files = fullKit();
  files['workshop-90min.md'] = `# W\n<!-- ${FILLER} -->\n`;
  assert.match(completeness(files)[0], /workshop-90min\.md is empty/);
});

test('completeness: a canary or key prefix in the kit is a leak', () => {
  const files = fullKit();
  files['README.md'] += ' shoal-canary-kit-demo-0123abcd ';
  assert.match(completeness(files).join(' '), /README\.md holds a canary string/);
});

test('slotCount: Markdown code spans and fenced blocks may explain the mark', () => {
  const md = { markdown: true };
  assert.equal(slotCount('Write `[FILL: x]` for a gap.', md), 0);
  assert.equal(slotCount('```text\n[FILL: x]\n```\n', md), 0);
  assert.equal(slotCount('A gap: [FILL: use `npm test` here]', md), 1);
  assert.equal(slotCount('<!-- [FILL: x] -->', md), 0);
  assert.equal(slotCount('"[FILL: x]"', {}), 1);
});

test('completeness: a slot in a Markdown code span is not a gap, one in the open is', () => {
  const files = fullKit();
  files['rubric.md'] += 'A `[FILL` slot is a gap.\n';
  assert.deepEqual(completeness(files), []);
  files['rubric.md'] += 'Still to do: [FILL: this]\n';
  assert.deepEqual(completeness(files), ['rubric.md has 1 unfilled [FILL slot']);
});

test('slotCount: finds [FILL with or without a colon, and nothing else', () => {
  assert.equal(slotCount('[FILL: a] and [FILL]'), 2);
  assert.equal(slotCount('[EXAMPLE: a] and FILL and [FILLED]'), 0);
});

// ---------------------------------------------------------------------------

const GOOD_MANAGED = {
  permissions: {
    deny: [
      'Read(.env)',
      'Read(.env.*)',
      'Edit(.env)',
      'Edit(.env.*)',
      'Read(./config/secrets.local.json)',
      'Edit(./config/secrets.local.json)',
      'Read(./data/*.db*)',
      'Edit(./data/*.db*)',
      'Bash(git push *)',
    ],
    allow: ['Bash(npm test)'],
    disableBypassPermissionsMode: 'disable',
  },
  allowManagedPermissionRulesOnly: true,
  strictKnownMarketplaces: [{ source: 'github', repo: 'owner/name' }],
  companyAnnouncements: ['Read the guide.'],
};

const managed = (change = (v) => v) => JSON.stringify(change(structuredClone(GOOD_MANAGED)));

test('managed: the reference shape passes', () => {
  assert.deepEqual(checkManaged(managed()), []);
});

test('managed: the deny probes are the nine of checkpoint 06', () => {
  assert.equal(denyProbes().length, 9);
});

test('managed: invalid JSON is reported, not thrown', () => {
  assert.match(checkManaged('{ "permissions": ')[0], /not valid JSON/);
});

test('managed: a comment makes it invalid JSON', () => {
  assert.match(checkManaged('// note\n{}')[0], /not valid JSON/);
});

test('managed: a slot is a problem', () => {
  const text = managed((v) => {
    v.companyAnnouncements = ['[FILL: one line]'];
    return v;
  });
  assert.match(checkManaged(text).join(' '), /unfilled \[FILL slot/);
});

test('managed: a deny rule that is missing is named by its probe', () => {
  const text = managed((v) => {
    v.permissions.deny = v.permissions.deny.filter((r) => !r.includes('secrets.local'));
    return v;
  });
  const out = checkManaged(text).join(' ');
  assert.match(out, /not denied: .*read-secrets-json/);
  assert.match(out, /edit-secrets-json/);
});

test('managed: bypass mode must be disabled', () => {
  const text = managed((v) => {
    delete v.permissions.disableBypassPermissionsMode;
    return v;
  });
  assert.match(checkManaged(text).join(' '), /disableBypassPermissionsMode/);
});

test('managed: an over-broad allow rule fails', () => {
  const text = managed((v) => {
    v.permissions.allow.push('Bash(*)');
    return v;
  });
  assert.ok(checkManaged(text).length > 0);
});

test('managed: an unknown top-level key fails the Chapter 6 validator', () => {
  const text = managed((v) => {
    v.allowEverything = true;
    return v;
  });
  assert.match(checkManaged(text).join(' '), /unknown key allowEverything/);
});

test('managed: the managed-only keys the reference uses are on the list', () => {
  assert.ok(MANAGED_KEYS.includes('strictKnownMarketplaces'));
  assert.ok(MANAGED_KEYS.includes('allowManagedPermissionRulesOnly'));
});

test('managed: a managed key of the wrong type fails', () => {
  const text = managed((v) => {
    v.allowManagedPermissionRulesOnly = 'true';
    return v;
  });
  assert.match(checkManaged(text).join(' '), /allowManagedPermissionRulesOnly must be true or false/);
});

test('managed: a github marketplace needs owner/name', () => {
  const text = managed((v) => {
    v.strictKnownMarketplaces = [{ source: 'github', repo: 'just-a-name' }];
    return v;
  });
  assert.match(checkManaged(text).join(' '), /owner\/name/);
});

test('managed: the rest of the file still goes through the Chapter 6 validator', () => {
  const text = managed((v) => {
    v.env = { X: 1 };
    return v;
  });
  assert.match(checkManaged(text).join(' '), /env\.X must be a string/);
});

test('managed: a missing file is a problem', () => {
  assert.deepEqual(checkManaged(null), ['managed-settings.example.json is missing']);
});

// ---------------------------------------------------------------------------

const BOX_TEXT = [
  '- [ ] **Provenance.** Which agent and model wrote which part.',
  '- [ ] **Tests run.** I ran the commands below.',
  '- [ ] **Explain-back.** I explained it without the agent.',
  '- [ ] **Size within the limit.** No more lines than the policy says.',
].join('\n');

test('pr template: four boxes pass', () => {
  assert.deepEqual(checkPrTemplate(BOX_TEXT), []);
});

test('pr template: a ticked box still counts as a box', () => {
  assert.deepEqual(checkPrTemplate(BOX_TEXT.replace('[ ]', '[x]')), []);
});

test('pr template: names the box that is missing', () => {
  const text = BOX_TEXT.split('\n').filter((l) => !l.includes('Explain')).join('\n');
  assert.deepEqual(checkPrTemplate(text), ['no checkbox for explain-back']);
});

test('pr template: plain bullets are not boxes', () => {
  const text = BOX_TEXT.replaceAll('[ ] ', '');
  assert.equal(checkPrTemplate(text).length, 4);
});

test('pr template: one box cannot stand for two', () => {
  const text = '- [ ] Provenance and tests run and explain-back and size within the limit';
  assert.equal(checkPrTemplate(text).length, 3);
});

test('pr template: a box inside an HTML comment does not count', () => {
  assert.equal(checkboxes(`<!--\n${BOX_TEXT}\n-->`).length, 0);
});

// ---------------------------------------------------------------------------

const POLICY = `# Policy

## When line review is mandatory

1. Security-relevant code.
2. A migration.
3. Money: charges and refunds.
4. Anything the tests cannot observe.

## Size

At most 400 lines.

## Log data

The Leverage Log is never used to appraise or rank a person.
`;

test('review policy: a complete policy passes', () => {
  assert.deepEqual(checkReviewPolicy(POLICY), []);
});

test('review policy: missing a category in the mandatory section is named', () => {
  const text = POLICY.replace('3. Money: charges and refunds.\n', '');
  assert.deepEqual(checkReviewPolicy(text), ['the mandatory-review section does not cover money']);
});

test('review policy: a category outside the mandatory section does not count', () => {
  const text = POLICY.replace('2. A migration.\n', '').replace('## Size', '## Size\n\nMigration notes.');
  assert.match(checkReviewPolicy(text).join(' '), /does not cover migrations/);
});

test('review policy: no mandatory heading is a problem', () => {
  const text = POLICY.replace('When line review is mandatory', 'Reviews');
  assert.match(checkReviewPolicy(text)[0], /no heading that says when line review is mandatory/);
});

test('review policy: the appraisal rule must be a prohibition', () => {
  assert.equal(forbidsAppraisal('Log data is never used to appraise or rank a person.'), true);
  assert.equal(forbidsAppraisal('Log data must not be used to rank a person.'), true);
  assert.equal(forbidsAppraisal('Log data is used to appraise and rank people.'), false);
  assert.equal(forbidsAppraisal('Never rank people by their speed.'), false);
});

test('review policy: the prohibition may span lines', () => {
  assert.equal(forbidsAppraisal('The Leverage\nLog must never be used to\nappraise anyone.'), true);
});

test('review policy: a missing size limit is named', () => {
  const text = POLICY.replace('At most 400 lines.', 'Keep it small.');
  assert.deepEqual(checkReviewPolicy(text), ['no size limit in lines']);
});

// ---------------------------------------------------------------------------

const PLAN = `# Pilot plan

| Row | Entry |
|---|---|
| Metric | Time to a merged change, from the log. |
| Baseline | Each participant's own hand-mode entries from the weeks before. |
| Duration | 3 weeks |
| Participants | 3 developers |
| Success | No worse than the baseline, with escaped defects no higher. |
| Stop condition | The pilot stops the same day if a merged change exposes a secret. |
`;

const planWith = (row, entry) =>
  PLAN.split('\n').map((l) => (l.startsWith(`| ${row} `) ? `| ${row} | ${entry} |` : l)).join('\n');

test('pilot plan: a complete plan passes', () => {
  assert.deepEqual(checkPilotPlan(PLAN), []);
});

test('pilot plan: tableRows skips the separator and keeps the first two cells', () => {
  const rows = tableRows(PLAN);
  assert.equal(rows.length, 7);
  assert.deepEqual(rows[1], { name: 'Metric', entry: 'Time to a merged change, from the log.' });
});

test('pilot plan: a missing row is named', () => {
  const text = PLAN.split('\n').filter((l) => !l.startsWith('| Baseline')).join('\n');
  assert.deepEqual(checkPilotPlan(text), ['the table has no Baseline row']);
});

test('pilot plan: a slot in a row is a problem', () => {
  assert.deepEqual(checkPilotPlan(planWith('Metric', '[FILL: one measure]')), [
    'Metric is empty or still a slot',
  ]);
});

test('pilot plan: the duration must be two to four weeks', () => {
  assert.match(checkPilotPlan(planWith('Duration', '1 week'))[0], /1 weeks; it must be 2 to 4/);
  assert.match(checkPilotPlan(planWith('Duration', '8 weeks'))[0], /8 weeks/);
  assert.deepEqual(checkPilotPlan(planWith('Duration', 'four weeks')), []);
  assert.match(checkPilotPlan(planWith('Duration', 'a month'))[0], /no whole number of weeks/);
});

test('pilot plan: the participants must be two to four', () => {
  assert.match(checkPilotPlan(planWith('Participants', '1 developer'))[0], /1; it must be 2 to 4/);
  assert.match(checkPilotPlan(planWith('Participants', '12 developers'))[0], /12/);
  assert.match(checkPilotPlan(planWith('Participants', 'the whole team'))[0], /does not start with a number/);
  assert.deepEqual(checkPilotPlan(planWith('Participants', 'two developers')), []);
});

test('pilot plan: one metric, from the list', () => {
  assert.match(checkPilotPlan(planWith('Metric', 'Developer happiness'))[0], /names none of/);
  assert.match(
    checkPilotPlan(planWith('Metric', 'Review minutes and escaped defects'))[0],
    /names 2 measures/,
  );
  assert.deepEqual(checkPilotPlan(planWith('Metric', 'Cost per merged change')), []);
});

test('pilot plan: success compares with the baseline and has a quality criterion', () => {
  assert.match(checkPilotPlan(planWith('Success', 'Everyone is happy with escaped defects'))[0], /baseline/);
  assert.match(checkPilotPlan(planWith('Success', 'Faster than the baseline'))[0], /quality criterion/);
});

test('pilot plan: a stop condition of a few words is not a condition', () => {
  assert.match(checkPilotPlan(planWith('Stop condition', 'If it goes badly'))[0], /too short/);
});

test('pilot plan: the baseline must say where it comes from', () => {
  assert.match(checkPilotPlan(planWith('Baseline', 'Last month'))[0], /Baseline is too short/);
});

test('pilot plan: numberBefore reads digits and number words', () => {
  assert.equal(numberBefore('3 weeks, then a review', 'weeks?'), 3);
  assert.equal(numberBefore('Three developers', '[a-z]+'), 3);
  assert.equal(numberBefore('weeks of work', 'weeks?'), null);
});

// ---------------------------------------------------------------------------

const QUESTIONS = (n) =>
  Array.from({ length: n }, (_, i) => `${i + 1}. Question number ${i + 1}?\n   Answer: [EXAMPLE: x]\n`).join('\n');

test('data questions: six pass, five fail', () => {
  assert.deepEqual(checkDataQuestions(QUESTIONS(6)), []);
  assert.deepEqual(checkDataQuestions(QUESTIONS(5)), ['5 questions, 6 needed']);
});

test('data questions: a numbered item with no question mark is not a question', () => {
  const text = `${QUESTIONS(5)}\n6. A statement.\n`;
  assert.equal(questions(text).length, 5);
});

test('data questions: a question mark only in the answer does not count', () => {
  const text = '1. A statement.\n   Answer: [EXAMPLE: why?]\n';
  assert.equal(questions(text).length, 0);
});

test('data questions: an item may wrap over lines', () => {
  const text = '1. What leaves\n   the machine?\n\n2. Next?\n';
  assert.equal(questions(text).length, 2);
});

test('data questions: bullets are not numbered questions', () => {
  assert.equal(questions('- What?\n- Why?\n').length, 0);
});

// ---------------------------------------------------------------------------

const seg = (n, t, m) => `## Segment ${n}: ${t} (${m} min)\n\nBody.\n`;
const WORKSHOP = [
  seg(1, 'Start', 10),
  seg(2, 'Road', 15),
  seg(3, 'Run', 25),
  seg(4, 'Break', 5),
  seg(5, 'Review', 15),
  seg(6, 'Pull request', 10),
  seg(7, 'Data', 5),
  seg(8, 'Close', 5),
].join('\n');

test('workshop: segments that add up to 90 pass', () => {
  assert.deepEqual(checkWorkshop(`# W\n\n${WORKSHOP}`), []);
});

test('workshop: reports the actual sum', () => {
  const text = WORKSHOP.replace('(25 min)', '(30 min)');
  assert.deepEqual(checkWorkshop(text), ['the segments add up to 95 minutes, not 90']);
});

test('workshop: a heading with no length is named', () => {
  const text = `${WORKSHOP}\n## Questions\n`;
  assert.deepEqual(checkWorkshop(text), ['the heading "Questions" has no length in the form (N min)']);
});

test('workshop: a slot where the minutes go is a heading with no length', () => {
  const text = WORKSHOP.replace('(25 min)', '([FILL: minutes] min)');
  const out = checkWorkshop(text);
  assert.match(out.join(' '), /has no length/);
  assert.match(out.join(' '), /add up to 65/);
});

test('workshop: too few segments fail even at 90 minutes', () => {
  assert.match(checkWorkshop(`${seg(1, 'All', 45)}\n${seg(2, 'Rest', 45)}`)[0], /2 timed segments/);
});

test('workshop: workshopSegments reads titles and minutes', () => {
  const { segments } = workshopSegments(WORKSHOP);
  assert.equal(segments.length, 8);
  assert.deepEqual(segments[3], { title: 'Segment 4: Break', minutes: 5 });
});

test('workshop: a level-three heading is not a segment', () => {
  assert.equal(workshopSegments('### Notes (5 min)\n').segments.length, 0);
});
