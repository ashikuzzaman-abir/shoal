// Checkpoint 01: the two seeded tests pass, the test files are untouched,
// and the Leverage Log holds a hand entry and a delegated or assisted one.
import { changedSince, tagExists } from '../lib/git.mjs';
import { findTest, runVitest } from '../lib/vitest.mjs';

export const title = 'Seeded tests pass; two log entries exist';
export const flags = [];

const DATES = 'due-date parsing rejects a day that does not exist in its month';
const FILTER = 'status filtering accepts any case and a hyphen in status names';

function vitestOnce(ctx) {
  if (!ctx.cache.has('vitest')) {
    ctx.cache.set(
      'vitest',
      runVitest(ctx.root, [
        'app/src/dates.test.ts',
        'app/src/status-filter.test.ts',
      ]),
    );
  }
  return ctx.cache.get('vitest');
}

function seededTest(name, fullName, hint) {
  return {
    name,
    run(ctx) {
      const result = vitestOnce(ctx);
      if (!result.ok) return { ok: false, detail: result.error, hint };
      const test = findTest(result, fullName);
      if (!test) {
        return {
          ok: false,
          detail: `test not found: "${fullName}"`,
          hint: 'restore the test file with git checkout -- app/src',
        };
      }
      if (test.status === 'passed') return { ok: true };
      return { ok: false, detail: `the test ${test.status}`, hint };
    },
  };
}

export const checks = [
  seededTest(
    'seeded test: due-date parsing',
    DATES,
    'npm test shows the failure; fix it by hand, as Chapter 1 describes',
  ),
  seededTest(
    'seeded test: status filtering',
    FILTER,
    'npm test shows the failure; delegate it, as Chapter 1 describes',
  ),
  {
    name: 'test files match ch01-start',
    run(ctx) {
      if (!tagExists(ctx.root, 'ch01-start')) {
        return {
          ok: false,
          detail: 'the tag ch01-start does not exist here',
          hint:
            'run this inside a git clone of Shoal (not a plain copy of ' +
            'the files), then git fetch --tags',
        };
      }
      // Only the files this chapter is about: the two seeded test files
      // and the test configuration. Later chapters edit and add other
      // tests, so a wider net would fail this check on every later tag.
      // Added files are allowed, so an agent's new regression test is not
      // flagged; editing or deleting one of the three is.
      const diff = changedSince(
        ctx.root,
        'ch01-start',
        [
          'app/src/dates.test.ts',
          'app/src/status-filter.test.ts',
          'vitest.config.ts',
        ],
        { modifiedOrDeleted: true },
      );
      if (!diff.ok) return { ok: false, detail: diff.error };
      if (diff.files.length === 0) return { ok: true };
      return {
        ok: false,
        detail: `changed since ch01-start: ${diff.files.join(', ')}`,
        hint: 'fix the code, not the tests: git checkout ch01-start -- <file>',
      };
    },
  },
  {
    name: 'Leverage Log: one hand entry, one assisted or delegated',
    run(ctx) {
      const log = ctx.leverageEntries();
      const repo = ctx.repoName();
      const names = repo === 'shoal' ? 'shoal' : `shoal or ${repo}`;
      const mine = log.entries.filter(
        (e) => e.stopped_at != null && (e.repo === 'shoal' || e.repo === repo),
      );
      const hand = mine.filter((e) => e.mode === 'hand').length;
      const other = mine.filter(
        (e) => e.mode === 'assisted' || e.mode === 'delegated',
      ).length;
      if (hand >= 1 && other >= 1) {
        return { ok: true, detail: `${hand} hand, ${other} assisted/delegated` };
      }
      return {
        ok: false,
        detail:
          `found ${hand} hand and ${other} assisted/delegated entries ` +
          `for repo ${names} in ${log.path}` +
          (log.exists ? '' : ' (the file does not exist yet)'),
        hint: 'run leverage start and leverage stop as Chapter 1 describes',
      };
    },
  },
];
