// Checkpoint 04: labels behave as docs/specs/labels.md says. Four checks run
// the acceptance tests in labels.accept.ts (one Vitest run), and four guard
// the way the work was done: released migrations and existing tests are
// untouched, the existing suite is green, and both passes are logged.
import { changedSince, tagExists } from '../lib/git.mjs';
import { runVitest } from '../lib/vitest.mjs';

export const title = 'Label API, CLI and migration behave as specified';
export const flags = [];

const ACCEPT = 'checkpoints/04/labels.accept.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';
const TAG = 'ch04-start';
// Only runs named for this chapter count. The tag's commit date is the
// author's build date, long before any reader starts, so a date cut-off
// alone would also count the Chapter 1 agent fix. Shoal task names are not
// private, so the check may read them.
const LABELS_TASK = /label/i;
const SPEC_HINT =
  'docs/specs/labels.md states each rule; run npm run checkpoint 04 ' +
  'again after each fix';

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    const options = { config: CONFIG };
    ctx.cache.set('acceptance', runVitest(ctx.root, [ACCEPT], options));
  }
  return ctx.cache.get('acceptance');
}

// A check over the tests whose full name starts with `group + ' '`. `min`
// is how many such tests ship, so deleting tests cannot make a check pass.
function group(name, prefix, min) {
  return {
    name,
    run(ctx) {
      const result = acceptance(ctx);
      if (!result.ok) {
        return { ok: false, detail: result.error, hint: SPEC_HINT };
      }
      const tests = result.tests.filter((t) =>
        t.name.startsWith(`${prefix} `),
      );
      if (tests.length < min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${min} acceptance tests ran`,
          hint: 'npx vitest run --config checkpoints/vitest.config.mjs',
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) {
        return { ok: true, detail: `${tests.length} tests` };
      }
      const first = failed
        .slice(0, 3)
        .map((t) => t.name.slice(prefix.length + 1))
        .join(', ');
      return {
        ok: false,
        detail: `${failed.length} of ${tests.length} failed: ${first}`,
        hint: SPEC_HINT,
      };
    },
  };
}

function missingTag() {
  return {
    ok: false,
    detail: `the tag ${TAG} does not exist here`,
    hint:
      'run this inside a git clone of Shoal (not a plain copy of ' +
      'the files), then git fetch --tags',
  };
}

function untouched(name, pathspecs, hint) {
  return {
    name,
    run(ctx) {
      if (!tagExists(ctx.root, TAG)) return missingTag();
      const diff = changedSince(ctx.root, TAG, pathspecs, {
        modifiedOrDeleted: true,
      });
      if (!diff.ok) return { ok: false, detail: diff.error };
      if (diff.files.length === 0) return { ok: true };
      return {
        ok: false,
        detail: `changed since ${TAG}: ${diff.files.join(', ')}`,
        hint,
      };
    },
  };
}

export const checks = [
  group('acceptance: migration', 'labels migration', 6),
  group('acceptance: API', 'labels API', 12),
  group('acceptance: CLI', 'labels CLI', 10),
  group('acceptance: web view', 'labels web view', 4),
  untouched(
    'released migrations untouched',
    ['migrations/applied'],
    'add a new migration instead: ' +
      'git checkout ch04-start -- migrations/applied',
  ),
  untouched(
    'tests from ch04-start unchanged',
    [
      ':(glob)**/*.test.ts',
      ':(glob)**/*.spec.ts',
      ':(glob)**/test_*.py',
      ':(glob)checkpoints/**',
      'vitest.config.ts',
    ],
    'fix the code, not the tests: git checkout ch04-start -- <file>',
  ),
  {
    name: 'existing app tests pass',
    run(ctx) {
      const result = runVitest(ctx.root, []);
      if (!result.ok) return { ok: false, detail: result.error };
      const failed = result.tests.filter((t) => t.status === 'failed');
      if (result.tests.length === 0) {
        return { ok: false, detail: 'Vitest ran no tests' };
      }
      if (failed.length === 0) {
        return { ok: true, detail: `${result.tests.length} tests` };
      }
      return {
        ok: false,
        detail:
          `${failed.length} failed: ` +
          failed.slice(0, 3).map((t) => t.name).join(', '),
        hint: 'npm test shows the failures',
      };
    },
  },
  {
    name: 'Leverage Log: two labels runs logged',
    run(ctx) {
      const log = ctx.leverageEntries();
      const repo = ctx.repoName();
      const tagged = tagExists(ctx.root, TAG);
      let since = null;
      if (tagged) {
        const run = ctx.exec('git', ['log', '-1', '--format=%cI', TAG]);
        const time = Date.parse(run.stdout.trim());
        if (run.status === 0 && !Number.isNaN(time)) since = time;
      }
      const mine = log.entries.filter(
        (e) =>
          e.stopped_at != null &&
          (e.repo === 'shoal' || e.repo === repo) &&
          (e.mode === 'assisted' || e.mode === 'delegated') &&
          LABELS_TASK.test(typeof e.task === 'string' ? e.task : '') &&
          (since === null || Date.parse(e.started_at) >= since),
      );
      const note =
        since === null ? `; no ${TAG} tag here, so any date counts` : '';
      if (mine.length >= 2) {
        const runs = `${mine.length} assisted/delegated runs`;
        return { ok: true, detail: runs + note };
      }
      return {
        ok: false,
        detail:
          `found ${mine.length} assisted/delegated entries with "label" in ` +
          `the task, for repo shoal or ${repo}` +
          `${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
          (log.exists ? '' : ' (the file does not exist yet)') +
          note,
        hint:
          'log both passes, the naive one and the spec one, and put ' +
          'the word label in each task name (leverage start "Labels, ' +
          'naive pass" ...)',
      };
    },
  },
];
