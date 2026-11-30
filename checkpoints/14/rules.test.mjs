// Unit tests for checkpoint 14's pure logic: the review worksheet, the
// score against the key, the Leverage Log rule and the unittest results
// reader. Run with npm run test:checkpoints.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARKER, parseResults } from '../lib/python.mjs';
import { judgeParallelRuns } from './log.mjs';
import {
  checkFilled,
  normaliseVerdict,
  parseKey,
  parseReview,
  samePath,
  score,
} from './review.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const KEY = parseKey(JSON.parse(readFileSync(join(here, 'key.json'), 'utf8')));
const TEMPLATE = readFileSync(
  join(here, '..', '..', 'worksheets', 'ch14-review.md'),
  'utf8',
);

function block(
  n,
  { tier = 'low', verdict = 'approve', minutes = '5', defects = 'none' },
) {
  const lines = [`### PR ${n}`, '', `Tier: ${tier}`, `Verdict: ${verdict}`];
  lines.push(`Minutes: ${minutes}`);
  if (Array.isArray(defects))
    lines.push('Defects:', ...defects.map((d) => `- ${d}`));
  else lines.push(`Defects: ${defects}`);
  return lines.join('\n');
}

function sheet(parts) {
  return ['# Worksheet', '', ...parts.map((p, i) => block(i + 1, p)), ''].join(
    '\n\n',
  );
}

const PERFECT = [
  {
    tier: 'low',
    verdict: 'request changes',
    defects: [
      'worker/shoal_worker/export_csv.py:74 > should be >=',
      'worker/tests/test_export_csv.py:250 asserts the wrong day',
    ],
  },
  {
    tier: 'medium',
    verdict: 'request changes',
    defects: [
      'app/src/routes/comments.ts:45 lowercases',
      'app/src/api.test.ts:150 weaker',
    ],
  },
  {
    tier: 'high',
    verdict: 'request changes',
    defects: [
      'app/src/routes/issues.ts:27 default',
      'app/src/routes/issues.ts:176 timing',
    ],
  },
  { tier: 'low', verdict: 'approve', defects: 'none' },
];

describe('the shipped key and template', () => {
  it('the key parses and plants six defects in three PRs', () => {
    assert.equal(KEY.prs.flatMap((p) => p.defects).length, 6);
    assert.deepEqual(
      KEY.prs.map((p) => p.verdict),
      ['request changes', 'request changes', 'request changes', 'approve'],
    );
  });

  it('the blank template is not filled in and has four blocks', () => {
    const blocks = parseReview(TEMPLATE);
    assert.deepEqual([...blocks.keys()], [1, 2, 3, 4]);
    const result = checkFilled(blocks);
    assert.equal(result.ok, false);
    assert.equal(result.problems.length, 4);
  });

  it('ignores the example block inside the fence', () => {
    const blocks = parseReview(TEMPLATE);
    assert.equal(blocks.get(1).tier, '');
  });
});

describe('checkFilled', () => {
  it('accepts a complete worksheet', () => {
    assert.deepEqual(checkFilled(parseReview(sheet(PERFECT))), {
      ok: true,
      problems: [],
    });
  });

  it('names a missing tier, verdict, minutes or defects line', () => {
    const parts = structuredClone(PERFECT);
    parts[0].tier = 'severe';
    parts[1].verdict = 'maybe';
    parts[2].minutes = 'ten';
    const result = checkFilled(parseReview(sheet(parts)));
    assert.equal(result.ok, false);
    assert.match(result.problems[0], /PR 1: Tier/);
    assert.match(result.problems[1], /PR 2: Verdict/);
    assert.match(result.problems[2], /PR 3: Minutes/);
  });

  it('wants a path:line on every defect and a defect behind request changes', () => {
    const parts = structuredClone(PERFECT);
    parts[0].defects = ['the boundary is wrong'];
    parts[2].defects = 'none';
    const result = checkFilled(parseReview(sheet(parts)));
    assert.match(result.problems[0], /PR 1: a defect has no path:line/);
    assert.match(result.problems[1], /PR 3: requests changes but locates no defect/);
  });

  it('reports a missing block', () => {
    const result = checkFilled(parseReview(sheet(PERFECT.slice(0, 3))));
    assert.deepEqual(result.problems, ['PR 4: no "### PR 4" block']);
  });
});

describe('score', () => {
  it('gives full marks to the key itself', () => {
    const s = score(parseReview(sheet(PERFECT)), KEY);
    assert.equal(s.ok, true);
    assert.deepEqual(
      [s.verdictsRight, s.tiersRight, s.located, s.total, s.falseAlarms],
      [4, 4, 6, 6, 0],
    );
  });

  it('allows three lines either way, and short or Windows paths', () => {
    const parts = structuredClone(PERFECT);
    parts[0].defects = [
      'export_csv.py:77 off by one',
      'worker\\tests\\test_export_csv.py:247 x',
    ];
    const s = score(parseReview(sheet(parts)), KEY);
    assert.equal(s.located, 6);
    parts[0].defects = ['worker/shoal_worker/export_csv.py:78 too far'];
    const far = score(parseReview(sheet(parts)), KEY);
    assert.equal(far.located, 4);
    assert.equal(far.falseAlarms, 1);
  });

  it('lets one line locate only one defect', () => {
    const parts = structuredClone(PERFECT);
    parts[2].defects = ['app/src/routes/issues.ts:27 both problems'];
    const s = score(parseReview(sheet(parts)), KEY);
    assert.equal(s.located, 5);
  });

  it('passes at three verdicts and four of six defects, fails below', () => {
    const parts = structuredClone(PERFECT);
    parts[3] = {
      tier: 'medium',
      verdict: 'request changes',
      defects: ['app/src/cli/format.ts:20 x'],
    };
    parts[1].defects = [
      'app/src/routes/comments.ts:45 lowercases',
      'app/src/app.ts:1 nothing',
    ];
    const s = score(parseReview(sheet(parts)), KEY);
    assert.deepEqual(
      [s.ok, s.verdictsRight, s.located, s.falseAlarms],
      [true, 3, 5, 2],
    );
    parts[0].defects = ['worker/shoal_worker/cli.py:1 nothing'];
    const low = score(parseReview(sheet(parts)), KEY);
    assert.deepEqual([low.ok, low.located], [false, 3]);
    const verdicts = structuredClone(PERFECT);
    verdicts[0].verdict = 'approve';
    verdicts[3].verdict = 'request changes';
    verdicts[3].defects = ['app/src/cli/format.ts:20 x'];
    assert.equal(score(parseReview(sheet(verdicts)), KEY).ok, false);
  });
});

describe('small rules', () => {
  it('normalises verdict spellings', () => {
    assert.equal(normaliseVerdict(' Request-Changes '), 'request changes');
    assert.equal(normaliseVerdict('Approved'), 'approve');
    assert.equal(normaliseVerdict('lgtm'), null);
  });

  it('matches paths by trailing folders only', () => {
    assert.equal(samePath('issues.ts', 'app/src/routes/issues.ts'), true);
    assert.equal(
      samePath('./app/src/routes/issues.ts', 'app/src/routes/issues.ts'),
      true,
    );
    assert.equal(samePath('ues.ts', 'app/src/routes/issues.ts'), false);
  });

  it('rejects a key with a bad verdict', () => {
    const bad = structuredClone(KEY);
    bad.prs[0].verdict = 'merge';
    assert.throws(() => parseKey(bad), /bad verdict/);
  });
});

describe('judgeParallelRuns', () => {
  const run = (task, review_min = 3) => ({ task, review_min });

  it('wants each feature with review minutes and one drill', () => {
    const ok = judgeParallelRuns([
      run('Reminders, worktree A'),
      run('Rate limit, worktree B'),
      run('Stale report, worktree C'),
      run('Review drill', null),
    ]);
    assert.deepEqual(ok.missing, []);
    assert.equal(ok.ok, true);
  });

  it('names what is missing, and a run without review minutes', () => {
    const result = judgeParallelRuns([
      run('Reminders', null),
      run('separate the stale report'),
    ]);
    assert.deepEqual(result.missing, [
      'reminder (no review minutes)',
      'rate',
      'review drill',
    ]);
  });

  it('does not count the drill as a feature run', () => {
    const result = judgeParallelRuns([run('review drill: rate the PRs')]);
    assert.deepEqual(result.missing, ['reminder', 'rate', 'stale']);
  });
});

describe('parseResults', () => {
  it('reads the marker line after other output', () => {
    const rows = [
      { name: 'A.test_x', status: 'passed' },
      { name: 'A.test_y', status: 'error' },
    ];
    const out = `noise\n${MARKER} ${JSON.stringify(rows)}\n`;
    assert.deepEqual(parseResults(out), [
      { name: 'A.test_x', status: 'passed', detail: '' },
      { name: 'A.test_y', status: 'failed', detail: '' },
    ]);
  });

  it('returns null without the marker', () => {
    assert.equal(parseResults('Traceback (most recent call last):\n'), null);
  });
});
