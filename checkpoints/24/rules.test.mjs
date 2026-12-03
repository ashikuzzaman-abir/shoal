// Unit tests for the rules in rules.mjs. They use inline text and, for the
// contract with the Python tool, a throwaway log in a temporary folder, so
// they pass whether or not the reader has written a report.
// Run with: npm run test:checkpoints
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ACTIVITIES,
  BEGIN,
  END,
  annotatedShare,
  checkHygiene,
  compareFigures,
  extractBlock,
  parseHeader,
  parseTables,
} from './rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const BLOCK = `${BEGIN}
## Build report

Repo: shoal
Source: 4 stopped entries from the Leverage Log (1 running, left out).
Activity recorded on 1 of 4 stopped entries; outcome on 1; cost on 1.
Aggregates only. Groups are reported separately and never combined.

### By risk tier and mode

| Tier | Mode | n | Elapsed min | Measured speedup | Perceived speedup | Perception gap | Note |
|---|---|---|---|---|---|---|---|
| low | hand | 3 | 12 (11 to 13) | 1.67 (1.54 to 1.82) | 1.5 (1.5 to 1.5) | -0.17 (-0.32 to -0.04) | n < 10 |
| medium | delegated | 1 | 20 (20 to 20) | 1.5 (1.5 to 1.5) | 2 (2 to 2) | +0.5 (+0.5 to +0.5) | n < 10 |

### Review and quality

| Tier | Mode | n | Review min (median) | Interventions (median) | Explain-back | Defects found later | Note |
|---|---|---|---|---|---|---|---|
| low | hand | 3 | 2 | 0 | 3/3 (100%) | 0 | n < 10 |
| medium | delegated | 1 | 6 | 1 | 0/1 (0%) | 0 | n < 10 |

### By activity

| Activity | n | Elapsed min | Review min (median) | n with cost | Cost USD (median) | Cost USD (sum) | Note |
|---|---|---|---|---|---|---|---|
| bugfix | 1 | 20 (20 to 20) | 6 | 1 | 0.0105 | 0.0105 | n < 10 |
| unannotated | 3 | 12 (11 to 13) | 2 | 0 | no data | no data | n < 10 |

### Cost per merged change

| Mode | n with cost | Merged | Abandoned | No outcome | Spend USD | USD per merged change | Note |
|---|---|---|---|---|---|---|---|
| delegated | 1 | 1 | 0 | 0 | 0.0105 | 0.0105 | n < 10 |

Spend counts every entry that carries a cost.

n < 10: treat these as anecdotes, not results.
${END}
`;

const stat = (median, min, max) => ({ n: 3, median, min, max });

const FIGURES = {
  scope: { repo: 'shoal' },
  entries: { stopped: 4, running: 1, with_activity: 1, with_outcome: 1, with_cost: 1 },
  tiers_modes: [
    {
      tier: 'low',
      mode: 'hand',
      n: 3,
      elapsed_min: stat(12, 11, 13),
      measured_speedup: stat(1.67, 1.54, 1.82),
      perceived_speedup: stat(1.5, 1.5, 1.5),
      perception_gap: stat(-0.17, -0.32, -0.04),
      interventions: stat(0, 0, 0),
      review_min: stat(2, 2, 2),
      explain_back: { yes: 3, n: 3 },
      defects_total: 0,
    },
    {
      tier: 'medium',
      mode: 'delegated',
      n: 1,
      elapsed_min: stat(20, 20, 20),
      measured_speedup: stat(1.5, 1.5, 1.5),
      perceived_speedup: stat(2, 2, 2),
      perception_gap: stat(0.5, 0.5, 0.5),
      interventions: stat(1, 1, 1),
      review_min: stat(6, 6, 6),
      explain_back: { yes: 0, n: 1 },
      defects_total: 0,
    },
  ],
  by_activity: [
    {
      activity: 'bugfix',
      n: 1,
      elapsed_min: stat(20, 20, 20),
      review_min: stat(6, 6, 6),
      cost: { n: 1, median_usd: 0.0105, total_usd: 0.0105 },
    },
    {
      activity: 'unannotated',
      n: 3,
      elapsed_min: stat(12, 11, 13),
      review_min: stat(2, 2, 2),
      cost: { n: 0, median_usd: null, total_usd: null },
    },
  ],
  cost_per_merged: [
    {
      mode: 'delegated',
      n_costed: 1,
      merged: 1,
      abandoned: 0,
      no_outcome: 0,
      spend_usd: 0.0105,
      usd_per_merged: 0.0105,
    },
  ],
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const change = (from, to) => BLOCK.replace(from, to);

test('extractBlock returns the markers and what is between them', () => {
  const found = extractBlock(`# Title\n\nbefore\n${BLOCK}\nafter\n`);
  assert.equal(found.ok, true);
  assert.ok(found.block.startsWith(BEGIN));
  assert.ok(found.block.endsWith(END));
  assert.ok(!found.block.includes('before'));
});

test('extractBlock refuses missing, doubled and reversed markers', () => {
  assert.match(extractBlock('[AUTHOR: generate this from your real log]').problem, /no <!--/);
  assert.equal(extractBlock(`${BEGIN}\nno end\n`).ok, false);
  assert.equal(extractBlock(`${END}\n${BEGIN}\n`).ok, false);
  assert.equal(extractBlock(BLOCK + BLOCK).ok, false);
});

test('parseHeader reads the repo and the counts', () => {
  assert.deepEqual(parseHeader(BLOCK), {
    repo: 'shoal',
    stopped: 4,
    running: 1,
    withActivity: 1,
    withOutcome: 1,
    withCost: 1,
  });
  assert.equal(parseHeader('nothing').repo, null);
});

test('parseTables keys each row by its header and each table by its heading', () => {
  const tables = parseTables(BLOCK);
  assert.deepEqual(Object.keys(tables), [
    'By risk tier and mode',
    'Review and quality',
    'By activity',
    'Cost per merged change',
  ]);
  assert.equal(tables['By risk tier and mode'].rows.length, 2);
  assert.equal(tables['By activity'].rows[1].Activity, 'unannotated');
  assert.equal(tables['Review and quality'].rows[0]['Explain-back'], '3/3 (100%)');
});

test('compareFigures accepts a block that matches the figures', () => {
  assert.deepEqual(compareFigures(BLOCK, FIGURES), []);
});

test('compareFigures names a changed count, median, range and repo', () => {
  assert.match(
    compareFigures(change('Source: 4 stopped', 'Source: 5 stopped'), FIGURES).join(),
    /stopped entries: the block says 5, the log gives 4/,
  );
  assert.match(
    compareFigures(change('| 12 (11 to 13) | 1.67', '| 14 (11 to 13) | 1.67'), FIGURES).join(),
    /low hand elapsed/,
  );
  assert.match(
    compareFigures(change('1.67 (1.54 to 1.82)', '1.67 (1.54 to 1.9)'), FIGURES).join(),
    /low hand measured speedup/,
  );
  assert.match(
    compareFigures(change('Repo: shoal', 'Repo: other'), FIGURES).join(),
    /repo other/,
  );
});

test('compareFigures catches a changed review, explain-back and cost figure', () => {
  assert.match(
    compareFigures(change('| 3 | 2 | 0 | 3/3 (100%)', '| 3 | 3 | 0 | 3/3 (100%)'), FIGURES).join(),
    /low hand review minutes/,
  );
  assert.match(
    compareFigures(change('3/3 (100%)', '2/3 (67%)'), FIGURES).join(),
    /low hand explain-back/,
  );
  assert.match(
    compareFigures(change('| 0.0105 | 0.0105 | n < 10 |\n\nSpend', '| 0.0105 | 0.02 | n < 10 |\n\nSpend'), FIGURES).join(),
    /delegated per merged change/,
  );
});

test('compareFigures catches a group the log no longer has, or a new one', () => {
  const fewer = clone(FIGURES);
  fewer.tiers_modes.pop();
  assert.match(compareFigures(BLOCK, fewer).join(), /has 2 rows, the log gives 1/);
  const swapped = clone(FIGURES);
  swapped.tiers_modes[0].mode = 'assisted';
  assert.match(compareFigures(BLOCK, swapped).join(), /row 1: low hand, the log gives low assisted/);
});

test('compareFigures expects "no data" exactly where the log has none', () => {
  const none = clone(FIGURES);
  none.tiers_modes[0].elapsed_min = null;
  assert.match(compareFigures(BLOCK, none).join(), /low hand elapsed: .* but the log gives no data/);
});

test('compareFigures wants the no-cost line when the log has no cost', () => {
  const nocost = clone(FIGURES);
  nocost.cost_per_merged = [];
  assert.match(compareFigures(BLOCK, nocost).join(), /No entry carries a cost yet/);
  const stripped = BLOCK.replace(/### Cost per merged change[\s\S]*?\n\nSpend counts[^\n]*\n/, '### Cost per merged change\n\nNo entry carries a cost yet.\n');
  assert.deepEqual(compareFigures(stripped, nocost).filter((p) => /cost|merged/i.test(p) && !/entries with a cost/.test(p)), []);
});

test('compareFigures reads an empty log as just the header counts', () => {
  const empty = { ...clone(FIGURES), entries: { stopped: 0, running: 0, with_activity: 0, with_outcome: 0, with_cost: 0 } };
  const block = `${BEGIN}\n## Build report\n\nRepo: shoal\nSource: 0 stopped entries from the Leverage Log (0 running, left out).\nActivity recorded on 0 of 0 stopped entries; outcome on 0; cost on 0.\n\nNo stopped entries yet.\n${END}\n`;
  assert.deepEqual(compareFigures(block, empty), []);
});

test('checkHygiene accepts the sample block', () => {
  assert.deepEqual(checkHygiene(BLOCK, ['Fix due-date parsing (hand)', 'x']), []);
});

test('checkHygiene finds task text, whatever its case or spacing', () => {
  const leaked = BLOCK.replace('Aggregates only.', 'Aggregates only. fix  DUE-date parsing (hand) took long.');
  const problems = checkHygiene(leaked, ['Fix due-date parsing (hand)']);
  assert.match(problems.join(), /task text from the log is in the block/);
});

test('checkHygiene ignores short tasks that a label could match by chance', () => {
  assert.deepEqual(checkHygiene(BLOCK, ['review', 'bugfix', 'low']), []);
});

test('checkHygiene finds a headline word and a multiplier', () => {
  assert.match(
    checkHygiene(BLOCK.replace('Aggregates only.', 'Overall, you were faster.'), []).join(),
    /headline word: "Overall"/,
  );
  assert.match(
    checkHygiene(BLOCK.replace('Aggregates only.', 'Average gain was good.'), []).join(),
    /headline word: "Average"/,
  );
  assert.match(
    checkHygiene(BLOCK.replace('Aggregates only.', 'You are 3x faster.'), []).join(),
    /multiplier written as a number and an x/,
  );
  assert.deepEqual(checkHygiene(BLOCK.replace('Aggregates only.', 'Aggregates only, 2 x 3 table.').replace('2 x 3', 'two by three'), []), []);
});

test('checkHygiene wants a row for each tier and mode, never an "all" row', () => {
  const all = BLOCK.replace('| low | hand | 3 | 12', '| all | all | 3 | 12');
  assert.match(checkHygiene(all, []).join(), /groups are one tier and one mode/);
});

test('checkHygiene wants "n < 10" on every small row and the warning line', () => {
  const unmarked = BLOCK.replace('| 0 | n < 10 |', '| 0 |  |');
  assert.match(checkHygiene(unmarked, []).join(), /n = 3 has no "n < 10" in its Note cell/);
  const noWarning = BLOCK.replace('n < 10: treat these as anecdotes, not results.\n', '');
  assert.match(checkHygiene(noWarning, []).join(), /lacks the line/);
});

test('checkHygiene wants nothing marked when every n is 10 or more', () => {
  const big = BLOCK.replace(/\| n < 10 \|/g, '|  |')
    .replace(/\| (low|medium) \| (hand|delegated) \| (\d) \|/g, '| $1 | $2 | 12 |')
    .replace(/\| (bugfix|unannotated) \| (\d) \|/g, '| $1 | 12 |')
    .replace('| delegated | 1 | 1 |', '| delegated | 12 | 1 |')
    .replace('n < 10: treat these as anecdotes, not results.\n', '');
  assert.deepEqual(checkHygiene(big, []), []);
});

test('annotatedShare counts stopped entries of the repos with a known activity', () => {
  const entries = [
    { id: 'a', repo: 'shoal', stopped_at: 'x', activity: 'bugfix' },
    { id: 'b', repo: 'shoal', stopped_at: 'x', activity: 'made-up' },
    { id: 'c', repo: 'shoal', stopped_at: 'x' },
    { id: 'd', repo: 'shoal', stopped_at: null },
    { id: 'e', repo: 'work', stopped_at: 'x' },
    { id: 'f', repo: 'shoal-fork', stopped_at: 'x', activity: 'review' },
  ];
  const share = annotatedShare(entries, ['shoal', 'shoal-fork']);
  assert.deepEqual(share, { total: 4, annotated: 2, share: 0.5, missing: ['b', 'c'] });
  assert.equal(annotatedShare([], ['shoal']).share, 0);
  assert.ok(ACTIVITIES.includes('agent-build'));
});

// The contract with the Python tool: what it writes, this checker reads.
function stopped(id, extra) {
  return {
    schema: 1,
    id,
    task: `Secret task ${id}`,
    repo: 'demo',
    tier: 'low',
    mode: 'hand',
    estimate_min: 20,
    started_at: '2026-11-20T09:00:00Z',
    stopped_at: '2026-11-20T09:15:00Z',
    elapsed_min: 15,
    perceived_speedup: 1.5,
    measured_speedup: 1.33,
    interventions: 0,
    review_min: 2,
    verification: ['tests'],
    explain_without_looking: true,
    defects: [],
    cost: null,
    tool_version: '0.3.0',
    ...extra,
  };
}

function leverage(dir, args) {
  const run = spawnSync(
    process.execPath,
    [join('scripts', 'py.mjs'), join('tools', 'leverage-log', 'leverage.py'), ...args],
    { cwd: root, encoding: 'utf8', env: { ...process.env, LEVERAGE_DIR: dir } },
  );
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test('the checker reads exactly what leverage build-report writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-rules24-'));
  try {
    const cost = { tokens_in: null, tokens_out: null, usd: 0.0105, source: 'manual', imported_at: 'x' };
    const records = [
      stopped('a00001', { activity: 'bugfix', outcome: 'merged', mode: 'delegated', tier: 'medium', cost }),
      stopped('a00002', { activity: 'feature', outcome: 'abandoned', mode: 'assisted', cost: { ...cost, usd: 0.3 } }),
      stopped('a00003', { elapsed_min: 40, measured_speedup: 0.5, perceived_speedup: 2, defects: [{ found_at: 'x', note: 'n', severity: 'low' }] }),
      stopped('a00004', { explain_without_looking: false, mode: 'delegated', tier: 'medium' }),
      stopped('a00005', { repo: 'other' }),
    ];
    writeFileSync(join(dir, 'log.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const block = leverage(dir, ['build-report', '--repo', 'demo']);
    const figures = JSON.parse(leverage(dir, ['build-report', '--repo', 'demo', '--json']));
    assert.equal(extractBlock(block).ok, true);
    assert.deepEqual(compareFigures(block, figures), []);
    assert.deepEqual(checkHygiene(block, records.map((r) => r.task)), []);
    const edited = block.replace('| low | hand | 1 |', '| low | hand | 3 |');
    assert.notEqual(edited, block);
    assert.notDeepEqual(compareFigures(edited, figures), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
