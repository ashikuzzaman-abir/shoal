// Checkpoint 20: shoal-evals, a harness that says with numbers whether a
// change made the triage agent better (docs/specs/evals.md). Python only
// (agents/py/shoal_agents/evals). The graders, the report, the comparison
// and the gate are checked against a reference in accept_evals.py, on the
// recorded runs and on reports built for the purpose. No check starts Claude
// Code, calls a model or opens a network connection.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leverageRuns } from '../lib/guards.mjs';
import { runUnittest } from '../lib/python.mjs';
import { evalsShape } from './rules.mjs';

export const title = 'Harness runs; baseline report produced';
export const flags = [];

const TAG = 'ch20-start';
const SPEC = 'docs/specs/evals.md';
const PY_FILE = 'checkpoints/20/accept_evals.py';
const WORKFLOW = '.github/workflows/evals.yml';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

// Each group is one or more classes in accept_evals.py.
const GROUPS = [
  {
    classes: ['EvalsData'],
    min: 7,
    label: 'dataset valid: forty cases, labels in the vocabulary, recordings whole',
    hint: `${SPEC}, "The dataset"`,
  },
  {
    classes: ['EvalsGraders'],
    min: 18,
    label: 'graders agree with the reference on hidden cases',
    hint: `${SPEC}, "The graders"`,
  },
  {
    classes: ['EvalsRun', 'EvalsVariants'],
    min: 10,
    label: 'baseline replay writes a schema-valid report, n of 40, metrics match',
    hint: `${SPEC}, "The report"`,
  },
  {
    classes: ['EvalsCostRange'],
    min: 6,
    label: 'report states the cost of the run and the range over the repeats',
    hint: `${SPEC}, "The report" (repeats and cost)`,
  },
  {
    classes: ['EvalsCompare'],
    min: 9,
    label: 'compare lists the flips in both directions and gives no verdict',
    hint: `${SPEC}, "The comparison"`,
  },
  {
    classes: ['EvalsGate'],
    min: 13,
    label: 'gate exits 1 on a regression or a cost over the cap, 0 otherwise',
    hint: `${SPEC}, "The gate"`,
  },
  {
    classes: ['EvalsCalibration'],
    min: 5,
    label: 'judge calibration reported with its n',
    hint: `${SPEC}, "The rubric" and "The report" (judge)`,
  },
];

// The last line of a failed test's traceback: the reason.
function why(test) {
  const lines = (test.detail ?? '').trim().split(/\r?\n/).filter((l) => l.trim() !== '');
  const last = lines.at(-1) ?? '';
  return last.length > 140 ? `${last.slice(0, 137)}...` : last;
}

function groupCheck(g) {
  const of = (t) => g.classes.some((c) => t.name.startsWith(`${c}.`));
  const short = (t) => t.name.slice(t.name.indexOf('.') + 1);
  return {
    name: g.label,
    run(ctx) {
      if (!ctx.cache.has('py')) ctx.cache.set('py', runUnittest(ctx.root, PY_FILE));
      const result = ctx.cache.get('py');
      if (!result.ok) return { ok: false, detail: result.error, hint: g.hint };
      const tests = result.tests.filter(of);
      if (tests.length < g.min) {
        return { ok: false, detail: `only ${tests.length} of ${g.min} tests ran`, hint: g.hint };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          `${first(failed.map(short))} (first: ${why(failed[0])})`,
        hint: g.hint,
      };
    },
  };
}

const workflow = {
  name: 'workflow: lints, replays by default, live only on dispatch with a cost cap',
  run(ctx) {
    const file = join(ctx.root, WORKFLOW);
    if (!existsSync(file)) {
      return { ok: false, detail: `${WORKFLOW} does not exist`, hint: `${SPEC}, "Done when"` };
    }
    const problems = evalsShape(readFileSync(file, 'utf8'));
    if (problems.length === 0) return { ok: true, detail: WORKFLOW };
    return { ok: false, detail: first(problems), hint: 'npm run checkpoint 15 shows the linter' };
  },
};

export const checks = [
  ...GROUPS.map(groupCheck),
  workflow,
  {
    ...leverageRuns({
      tag: TAG,
      task: 'eval',
      min: 2,
      hint:
        'log each run with leverage start and stop, with the word eval in the ' +
        'task name (one for the graders and one for the comparison is enough)',
    }),
    name: 'Leverage Log: two eval runs logged',
  },
];
