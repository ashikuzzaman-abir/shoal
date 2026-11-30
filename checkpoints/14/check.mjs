// Checkpoint 14: three features built in parallel (docs/specs/
// reminders.md, rate-limit.md, stale-report.md), each with a hidden
// acceptance suite (two Vitest, one standard-library unittest); the guards
// on how the work was done; the worker's own tests; the review drill's
// worksheet, filled in and scored against key.json; and the Leverage Log.
// Whether the agents ran in parallel is the reader's to log, not something
// a checkpoint can see.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appTestsPass,
  qualifyingRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { runUnittest } from '../lib/python.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { judgeParallelRuns } from './log.mjs';
import { checkFilled, parseKey, parseReview, score } from './review.mjs';

export const title = 'Three feature suites pass';
export const flags = [];

const TAG = 'ch14-start';
const CONFIG = 'checkpoints/vitest.config.mjs';
const WORKSHEET = 'ch14-review.md';
const KEY = 'checkpoints/14/key.json';

function vitestSuite(name, file, spec, min) {
  return {
    name,
    run(ctx) {
      const result = runVitest(ctx.root, [file], { config: CONFIG });
      if (!result.ok) return { ok: false, detail: result.error, hint: spec };
      const tests = result.tests;
      if (tests.length < min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${min} acceptance tests ran`,
          hint: `npx vitest run --config ${CONFIG} ${file}`,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          failed
            .slice(0, 3)
            .map((t) => t.name)
            .join(', '),
        hint: `${spec} states each rule; npx vitest run --config ${CONFIG} ${file}`,
      };
    },
  };
}

const PY_ACCEPT = 'checkpoints/14/accept_stale.py';
const PY_SPEC = 'docs/specs/stale-report.md';

const staleSuite = {
  name: 'suite: stale report (Python unittest)',
  run(ctx) {
    const result = runUnittest(ctx.root, PY_ACCEPT);
    const hint =
      `${PY_SPEC} states each rule; node scripts/py.mjs ` +
      `checkpoints/lib/run_unittest.py ${PY_ACCEPT}`;
    if (!result.ok) return { ok: false, detail: result.error, hint };
    const min = 12;
    if (result.tests.length < min) {
      return {
        ok: false,
        detail: `only ${result.tests.length} of ${min} tests ran`,
        hint,
      };
    }
    const failed = result.tests.filter((t) => t.status !== 'passed');
    if (failed.length === 0)
      return { ok: true, detail: `${result.tests.length} tests` };
    return {
      ok: false,
      detail:
        `${failed.length} of ${result.tests.length} failed: ` +
        failed
          .slice(0, 3)
          .map((t) => t.name.replace(/^\w+\./, ''))
          .join(', '),
      hint,
    };
  },
};

const workerTests = {
  name: 'worker tests pass',
  run(ctx) {
    const run = ctx.exec(process.execPath, [
      join('scripts', 'py.mjs'),
      '-m',
      'pytest',
      'worker/tests',
      '-q',
      '-p',
      'no:cacheprovider',
    ]);
    const text = `${run.stdout}\n${run.stderr}`;
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    const last = lines.at(-1) ?? '';
    if (run.status === 0) return { ok: true, detail: last.trim() };
    if (/No module named pytest/.test(text)) {
      return {
        ok: false,
        detail: 'pytest is not installed for the Python that scripts/py.mjs found',
        hint:
          'python -m pip install -r worker/requirements-dev.txt (or set ' +
          'SHOAL_PYTHON to a Python that has it)',
      };
    }
    if (run.status === 127) {
      return { ok: false, detail: 'Python 3.9 or newer was not found' };
    }
    return {
      ok: false,
      detail: last.trim() || `exit ${run.status}`,
      hint: 'npm run test:worker',
    };
  },
};

function reviewSheet(ctx) {
  if (!ctx.cache.has('review')) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    ctx.cache.set(
      'review',
      sheet ? { ...sheet, blocks: parseReview(sheet.text) } : null,
    );
  }
  return ctx.cache.get('review');
}

const missingSheet = {
  ok: false,
  detail: `there is no worksheets/${WORKSHEET}`,
  hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
};

const worksheetFilled = {
  name: 'review worksheet: tier, verdict, minutes and defects for each PR',
  run(ctx) {
    const sheet = reviewSheet(ctx);
    if (!sheet) return missingSheet;
    const result = checkFilled(sheet.blocks);
    if (result.ok) return { ok: true, detail: `${sheet.path}: four PRs filled in` };
    return {
      ok: false,
      detail:
        `${sheet.path}: ${result.problems.slice(0, 2).join('; ')}` +
        (result.problems.length > 2
          ? `; and ${result.problems.length - 2} more`
          : ''),
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/, review each patch in ` +
        'review-drill/ (its README says how) and fill in one block per PR',
    };
  },
};

const scored = {
  name: 'review drill scored against the key',
  run(ctx) {
    const sheet = reviewSheet(ctx);
    if (!sheet) return missingSheet;
    const filled = checkFilled(sheet.blocks);
    if (!filled.ok) {
      return {
        ok: false,
        detail: 'the worksheet is not complete yet, so it is not scored',
        hint: 'finish every block first; the check above names what is missing',
      };
    }
    let key;
    try {
      key = parseKey(JSON.parse(readFileSync(join(ctx.root, KEY), 'utf8')));
    } catch (err) {
      return {
        ok: false,
        detail: `${KEY}: ${err.message}`,
        hint: `git checkout ${TAG} -- ${KEY}`,
      };
    }
    const s = score(sheet.blocks, key);
    const missed = s.perPr
      .filter((p) => !p.verdictOk || p.located < p.planted)
      .map((p) => `PR ${p.pr}`);
    const detail =
      `verdicts right ${s.verdictsRight} of ${key.prs.length}, defects located ` +
      `${s.located} of ${s.total} (within ${key.tolerance} lines), tiers right ` +
      `${s.tiersRight} of ${key.prs.length}, false alarms ${s.falseAlarms}` +
      (missed.length > 0 ? `; look again at ${missed.join(', ')}` : '');
    if (s.ok) return { ok: true, detail };
    return {
      ok: false,
      detail,
      hint:
        `needs ${key.verdicts_needed} right verdicts and ` +
        `${Math.round(key.located_ratio * 100)} percent of the defects; ` +
        `${KEY} explains each one`,
    };
  },
};

function tagTime(ctx, tag) {
  if (!tagExists(ctx.root, tag)) return null;
  const run = ctx.exec('git', ['log', '-1', '--format=%cI', tag]);
  const time = Date.parse(run.stdout.trim());
  return run.status === 0 && !Number.isNaN(time) ? time : null;
}

const logged = {
  name: 'Leverage Log: three feature runs with review minutes, one review drill',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const runs = qualifyingRuns(log.entries, {
      repos: ['shoal', repo],
      task: '',
      modes: ['hand', 'assisted', 'delegated'],
      since,
    });
    const verdict = judgeParallelRuns(runs);
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    const counts = Object.entries(verdict.found)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
    if (verdict.ok) return { ok: true, detail: `${counts}${note}` };
    return {
      ok: false,
      detail:
        `missing: ${verdict.missing.join(', ')} (stopped entries for repo shoal ` +
        `or ${repo}${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        (log.exists ? '' : ', which does not exist yet') +
        `)${note}`,
      hint:
        'log each feature run with its word in the task name (reminder, rate, ' +
        'stale) and --review-min at stop, and the drill as "review drill"',
    };
  },
};

export const checks = [
  vitestSuite(
    'suite: reminders',
    'checkpoints/14/reminders.accept.ts',
    'docs/specs/reminders.md',
    18,
  ),
  vitestSuite(
    'suite: rate limiting',
    'checkpoints/14/rate-limit.accept.ts',
    'docs/specs/rate-limit.md',
    11,
  ),
  staleSuite,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  workerTests,
  worksheetFilled,
  scored,
  logged,
];
