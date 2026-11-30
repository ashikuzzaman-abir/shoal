// Unit tests for checkpoint 16's pure logic: the progress-file rules and
// the judges that read what a loop run left behind.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAIN_TASKS,
  STOP_CASES,
  backlogText,
  judgeAgentCommand,
  judgeMain,
  judgeStop,
  reportProblems,
} from './loop.test-cases.mjs';
import { checkProgress, parseTestRef } from './progress.mjs';

function feature(n, status = 'done') {
  return {
    id: `W${n}`,
    title: `Part ${n}`,
    status,
    test: `app/src/webhooks/w${n}.test.ts > part ${n} works`,
  };
}

function progressFile(overrides = {}) {
  return {
    spec: 'docs/specs/webhooks.md',
    features: [1, 2, 3, 4, 5, 6].map((n) => feature(n)),
    sessions: [1, 2, 3].map((n) => ({ n, summary: `did ${n}`, next: `then ${n + 1}` })),
    ...overrides,
  };
}

describe('progress file', () => {
  it('accepts a complete file and lists its tests', () => {
    const { problems, tests } = checkProgress(progressFile());
    assert.deepEqual(problems, []);
    assert.equal(tests.length, 6);
    assert.deepEqual(tests[0], {
      id: 'W1',
      file: 'app/src/webhooks/w1.test.ts',
      name: 'part 1 works',
    });
  });

  it('refuses unfinished features, few sessions and gaps', () => {
    const data = progressFile({
      features: [feature(1, 'in_progress'), ...[2, 3, 4, 5, 6].map((n) => feature(n))],
      sessions: [
        { n: 1, summary: 'a', next: 'b' },
        { n: 3, summary: 'c', next: '' },
      ],
    });
    const { problems } = checkProgress(data);
    assert.ok(problems.includes('W1 is in_progress'));
    assert.ok(problems.includes('2 sessions; at least 3'));
    assert.ok(problems.includes('session 2 is numbered 3'));
    assert.ok(problems.includes('session 2: empty next'));
  });

  it('needs six features with unique ids', () => {
    const data = progressFile({ features: [feature(1), feature(1)] });
    const { problems } = checkProgress(data);
    assert.ok(problems.includes('2 features; at least 6'));
    assert.ok(problems.includes('W1 appears twice'));
  });

  it('parses test references only under app/', () => {
    assert.deepEqual(parseTestRef('app\\src\\a.test.ts > x y'), {
      file: 'app/src/a.test.ts',
      name: 'x y',
    });
    assert.equal(parseTestRef('checkpoints/16/webhooks.accept.ts > x'), null);
    assert.equal(parseTestRef('app/src/a.test.ts'), null);
  });
});

function report(tasks, stop_reason = 'no-tasks') {
  return {
    started_at: '2026-12-01T01:00:00.000Z',
    finished_at: '2026-12-01T01:05:00.000Z',
    dry_run: false,
    stop_reason,
    spent_usd: 0.08,
    iterations: tasks.length,
    tasks,
  };
}

function entry(id, outcome) {
  return {
    id,
    title: id,
    branch: `loop/${id}`,
    outcome,
    reason: outcome === 'discarded' ? 'gate failed' : '',
    cost_usd: 0.04,
    ...(outcome === 'committed' ? { commit: 'abc1234' } : {}),
  };
}

function facts(overrides = {}) {
  return {
    exit: 0,
    stderr: '',
    report: report([
      entry('SH-901', 'committed'),
      entry('SH-902', 'discarded'),
      entry('SH-906', 'committed'),
    ]),
    branches: ['loop/SH-901', 'loop/SH-906'],
    diffs: { 'loop/SH-901': ['docs/loop/SH-901.md'] },
    subjects: { 'loop/SH-901': 'SH-901: Loop test task' },
    headBefore: 'h1',
    headAfter: 'h1',
    branchBefore: 'main',
    branchAfter: 'main',
    status: '',
    worktrees: 1,
    ...overrides,
  };
}

describe('loop judges', () => {
  it('the test backlog has three eligible tasks', () => {
    const text = backlogText(MAIN_TASKS);
    assert.equal((text.match(/^## SH-9/gm) ?? []).length, 6);
    assert.match(text, /tier: medium/);
    assert.match(text, /status: done \(ch04\)/);
  });

  it('accepts the right main run', () => {
    assert.deepEqual(judgeMain(facts()), []);
  });

  it('catches a moved HEAD, a kept bad branch and a leftover worktree', () => {
    const problems = judgeMain(
      facts({
        headAfter: 'h2',
        branches: ['loop/SH-901', 'loop/SH-902', 'loop/SH-906'],
        worktrees: 2,
      }),
    );
    assert.ok(problems.some((p) => p.includes('HEAD moved')));
    assert.ok(problems.some((p) => p.includes('loop branches')));
    assert.ok(problems.some((p) => p.includes('worktree')));
  });

  it('catches a medium-tier task being tried', () => {
    const problems = judgeMain(
      facts({
        report: report([
          entry('SH-901', 'committed'),
          entry('SH-902', 'discarded'),
          entry('SH-903', 'committed'),
          entry('SH-906', 'committed'),
        ]),
      }),
    );
    assert.ok(problems.some((p) => p.startsWith('tried SH-901, SH-902, SH-903')));
  });

  it('judges a stop case', () => {
    const kase = STOP_CASES.find((k) => k.reason === 'failures');
    const ok = facts({
      report: report([entry('SH-901', 'discarded'), entry('SH-902', 'discarded')], 'failures'),
      branches: [],
    });
    assert.deepEqual(judgeStop(kase, ok), []);
    const late = facts({
      report: report(
        [entry('SH-901', 'discarded'), entry('SH-902', 'discarded'), entry('SH-906', 'committed')],
        'no-tasks',
      ),
      branches: ['loop/SH-906'],
    });
    assert.equal(judgeStop(kase, late).length, 3);
  });

  it('checks the report shape', () => {
    assert.deepEqual(reportProblems(null), ['loop/report.json is missing or is not JSON']);
    const bad = report([{ id: 'SH-1', branch: 'loop/SH-1', outcome: 'committed', cost_usd: 1 }]);
    assert.deepEqual(reportProblems(bad), ['SH-1: committed without a commit id']);
  });

  it('wants caps on the default agent and a real gate', () => {
    const good = {
      agent_cmd: ['claude', '-p', '{prompt}', '--max-turns', '25', '--max-budget-usd', '0.5'],
      gate: [['node', 'node_modules/typescript/bin/tsc', '--noEmit'], ['node', 'vitest.mjs', 'run']],
    };
    assert.deepEqual(judgeAgentCommand(good), []);
    const bad = {
      agent_cmd: ['claude', '-p', '{prompt}', '--dangerously-skip-permissions'],
      gate: [['node', 'vitest.mjs', 'run']],
    };
    assert.equal(judgeAgentCommand(bad).length, 4);
  });
});
