// The four checks that end every checkpoint from Chapter 5 on, for every
// chapter that changes application code. They guard how the work was done,
// not what it does: released migrations and the tests the chapter started
// with are untouched, the existing suite is green, and the runs are logged.
// Each function returns a check ({ name, run(ctx) }) for a check.mjs list.
// The names match checkpoint 04, which keeps its own copies.
import { changedSince, tagExists } from './git.mjs';
import { runVitest } from './vitest.mjs';

const WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five',
  'six', 'seven', 'eight', 'nine', 'ten',
];

export const TEST_PATHSPECS = [
  ':(glob)**/*.test.ts',
  ':(glob)**/*.spec.ts',
  ':(glob)**/test_*.py',
  ':(glob)checkpoints/**',
  'vitest.config.ts',
];

function missingTag(tag) {
  return {
    ok: false,
    detail: `the tag ${tag} does not exist here`,
    hint:
      'run this inside a git clone of Shoal (not a plain copy of ' +
      'the files), then git fetch --tags',
  };
}

// Files that match `pathspecs` and were edited or deleted since `tag`.
// Added files are allowed.
function untouched(name, tag, pathspecs, hint) {
  return {
    name,
    run(ctx) {
      if (!tagExists(ctx.root, tag)) return missingTag(tag);
      const diff = changedSince(ctx.root, tag, pathspecs, {
        modifiedOrDeleted: true,
      });
      if (!diff.ok) return { ok: false, detail: diff.error };
      if (diff.files.length === 0) return { ok: true };
      return {
        ok: false,
        detail: `changed since ${tag}: ${diff.files.join(', ')}`,
        hint,
      };
    },
  };
}

export function releasedMigrationsUntouched(tag) {
  return untouched(
    'released migrations untouched',
    tag,
    ['migrations/applied'],
    `add a new migration instead: git checkout ${tag} -- migrations/applied`,
  );
}

export function startTestsUnchanged(tag) {
  return untouched(
    `tests from ${tag} unchanged`,
    tag,
    TEST_PATHSPECS,
    `fix the code, not the tests: git checkout ${tag} -- <file>`,
  );
}

export function appTestsPass() {
  return {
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
  };
}

// Pure: the stopped entries for one of `repos`, in one of `modes`, whose
// task contains `task` (any case), started at or after `since` (a time in
// milliseconds, or null for any date).
export function qualifyingRuns(entries, { repos, task, modes, since }) {
  const needle = task.toLowerCase();
  return entries.filter((e) => {
    if (e.stopped_at == null) return false;
    if (!repos.includes(e.repo)) return false;
    if (!modes.includes(e.mode)) return false;
    const text = typeof e.task === 'string' ? e.task.toLowerCase() : '';
    if (!text.includes(needle)) return false;
    if (since === null) return true;
    const started = Date.parse(e.started_at);
    return !Number.isNaN(started) && started >= since;
  });
}

function tagTime(ctx, tag) {
  if (!tagExists(ctx.root, tag)) return null;
  const run = ctx.exec('git', ['log', '-1', '--format=%cI', tag]);
  const time = Date.parse(run.stdout.trim());
  return run.status === 0 && !Number.isNaN(time) ? time : null;
}

// At least `min` stopped Shoal entries in one of `modes` whose task names
// the chapter's work, started after the chapter's start tag was made. The
// tag's date is the author's build date, so the task word is what keeps
// runs from earlier chapters out.
export function leverageRuns({
  tag,
  task,
  modes = ['assisted', 'delegated'],
  min = 2,
  hint,
}) {
  const count = WORDS[min] ?? String(min);
  return {
    name: `Leverage Log: ${count} ${task} runs logged`,
    run(ctx) {
      const log = ctx.leverageEntries();
      const repo = ctx.repoName();
      const since = tagTime(ctx, tag);
      const runs = qualifyingRuns(log.entries, {
        repos: ['shoal', repo],
        task,
        modes,
        since,
      });
      const note =
        since === null ? `; no ${tag} tag here, so any date counts` : '';
      const kinds = modes.join('/');
      if (runs.length >= min) {
        return { ok: true, detail: `${runs.length} ${kinds} runs${note}` };
      }
      return {
        ok: false,
        detail:
          `found ${runs.length} ${kinds} entries with "${task}" in the ` +
          `task, for repo shoal or ${repo}` +
          `${since === null ? '' : ` since ${tag}`} in ${log.path}` +
          (log.exists ? '' : ' (the file does not exist yet)') +
          note,
        hint:
          hint ??
          `log each run with leverage start and stop, and put the word ` +
          `${task} in each task name`,
      };
    },
  };
}
