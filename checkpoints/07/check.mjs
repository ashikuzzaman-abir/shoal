// Checkpoint 07: full-text search behaves as docs/specs/search.md says, the
// reader's own search tests exist and pass, the explain-back worksheet is
// answered and the run is logged. With --mutate it also runs the mutation
// drill: the reader's search tests once per mutant (mutants/m1.ts to
// m3.ts), each wrapped round the reader's searchIssues by
// mutate.config.mjs. A mutant is caught when at least one test fails.
//
// The three mutant checks are in the list only with --mutate. Without it
// they are left out, not skipped, and one note line says how to run them.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  appTestsPass,
  leverageRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { MIN_WORDS, checkExplainBack } from './explain-back.mjs';

export const title =
  'Search behaviour; the mutation drill catches three of three';
export const flags = ['mutate'];

const ACCEPT = 'checkpoints/07/search.accept.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';
const MUTATE_CONFIG = 'checkpoints/07/mutate.config.mjs';
const TAG = 'ch07-start';
const WORKSHEET = 'ch07-explain-back.md';
const MIN_TESTS = 8;
const SPEC_HINT =
  'docs/specs/search.md states each rule; run npm run checkpoint 07 ' +
  'again after each fix';
const TESTS_HINT =
  'write app/src/search.test.ts first (docs/specs/search.md, "How this ' +
  'work is checked"); files named app/src/search-<name>.test.ts count too';

export const MUTANTS = [
  { id: 'm1', name: 'M1', what: 'the body is ignored' },
  { id: 'm2', name: 'M2', what: 'the status filter is ignored' },
  { id: 'm3', name: 'M3', what: 'only the first word of the query is used' },
];

// The reader's search test files, as mutate.config.mjs includes them.
export function isSearchTest(name) {
  return /^search(-[a-z0-9][a-z0-9-]*)?\.test\.ts$/.test(name);
}

function searchTestFiles(root) {
  const dir = join(root, 'app', 'src');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(isSearchTest).sort();
}

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    ctx.cache.set('acceptance', runVitest(ctx.root, [ACCEPT], { config: CONFIG }));
  }
  return ctx.cache.get('acceptance');
}

// One run of the reader's search tests, under a mutant or (null) none.
// The choice travels in SHOAL_MUTANT, which the Vitest process inherits;
// a value left in the reader's own shell is never used for the baseline.
function searchRun(ctx, mutant) {
  const key = `search:${mutant ?? 'none'}`;
  if (!ctx.cache.has(key)) {
    const before = process.env.SHOAL_MUTANT;
    if (mutant) process.env.SHOAL_MUTANT = mutant;
    else delete process.env.SHOAL_MUTANT;
    try {
      ctx.cache.set(key, runVitest(ctx.root, [], { config: MUTATE_CONFIG }));
    } finally {
      if (before === undefined) delete process.env.SHOAL_MUTANT;
      else process.env.SHOAL_MUTANT = before;
    }
  }
  return ctx.cache.get(key);
}

function counted(result) {
  return result.tests.filter((t) => t.status === 'passed' || t.status === 'failed');
}

function shortName(test) {
  return test.name.length > 60 ? `${test.name.slice(0, 57)}...` : test.name;
}

// A check over the acceptance tests whose full name starts with `prefix`.
// `min` is how many such tests ship, so deleting tests cannot make it pass.
function group(name, prefix, min) {
  return {
    name,
    run(ctx) {
      const result = acceptance(ctx);
      if (!result.ok) return { ok: false, detail: result.error, hint: SPEC_HINT };
      const tests = result.tests.filter((t) => t.name.startsWith(`${prefix} `));
      if (tests.length < min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${min} acceptance tests ran`,
          hint: `npx vitest run --config ${CONFIG} ${ACCEPT}`,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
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

// Whether the reader's tests can be used at all: they exist, there are
// enough of them, and they pass against the reader's own code.
function baseline(ctx) {
  const files = searchTestFiles(ctx.root);
  if (files.length === 0) {
    return { ok: false, detail: 'no search tests yet', hint: TESTS_HINT };
  }
  const where = files.map((f) => `app/src/${f}`).join(', ');
  const result = searchRun(ctx, null);
  if (!result.ok) return { ok: false, detail: result.error, hint: TESTS_HINT };
  const tests = counted(result);
  if (tests.length < MIN_TESTS) {
    return {
      ok: false,
      detail: `${tests.length} tests in ${where}; at least ${MIN_TESTS} needed`,
      hint: TESTS_HINT,
    };
  }
  const failed = tests.filter((t) => t.status === 'failed');
  if (failed.length > 0) {
    return {
      ok: false,
      detail:
        `${failed.length} of ${tests.length} fail against your code: ` +
        failed.slice(0, 3).map(shortName).join(', '),
      hint: `npx vitest run ${files.map((f) => `app/src/${f}`).join(' ')}`,
    };
  }
  const detail = `${tests.length} tests in ${where}`;
  return { ok: true, detail, count: tests.length };
}

const readerTests = {
  name: 'your search tests exist and pass',
  run(ctx) {
    const { count: _, ...result } = baseline(ctx);
    return result;
  },
};

function mutantCheck(mutant) {
  return {
    name: `mutant ${mutant.name} is caught`,
    run(ctx) {
      const base = baseline(ctx);
      if (!base.ok) {
        const detail =
          base.detail === 'no search tests yet'
            ? base.detail
            : `your search tests are not ready (${base.detail})`;
        return { ok: false, detail, hint: base.hint };
      }
      const result = searchRun(ctx, mutant.id);
      if (!result.ok) return { ok: false, detail: result.error };
      const tests = counted(result);
      if (tests.length === 0) {
        return {
          ok: false,
          detail: `with ${mutant.what}, Vitest ran no test`,
          hint: `npx vitest run --config ${MUTATE_CONFIG} --mode ${mutant.id}`,
        };
      }
      const failed = tests.filter((t) => t.status === 'failed');
      if (failed.length > 0) {
        return {
          ok: true,
          detail: `${mutant.what}: ${failed.length} of ${tests.length} tests failed`,
        };
      }
      return {
        ok: false,
        detail: `${mutant.what}, and all ${tests.length} of your search tests pass`,
        hint:
          `add a test that fails when ${mutant.what}; see it fail with ` +
          `npx vitest run --config ${MUTATE_CONFIG} --mode ${mutant.id}`,
      };
    },
  };
}

const explainBack = {
  name: 'explain-back worksheet answered',
  run(ctx) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    if (!sheet) {
      return {
        ok: false,
        detail: `there is no worksheets/${WORKSHEET}`,
        hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
      };
    }
    const { answers, problems } = checkExplainBack(sheet.text);
    if (problems.length === 0) {
      const words = answers.map((a) => a.words);
      return {
        ok: true,
        detail:
          `${sheet.path}: ${Math.min(...words)} to ` +
          `${Math.max(...words)} words`,
      };
    }
    return {
      ok: false,
      detail: `${sheet.path}: ${problems.join('; ')}`,
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/ and answer each ` +
        `question after its Answer: line, in at least ${MIN_WORDS} words`,
    };
  },
};

const logged = {
  ...leverageRuns({
    tag: TAG,
    task: 'search',
    min: 1,
    hint:
      'log the run that builds search, with the word search in the task ' +
      'name (leverage start "Full-text search for Shoal" ...)',
  }),
  name: 'Leverage Log: one search run logged',
};

// The runner passes its flags to each check, but the list itself is read
// once, so it is built from the command line here.
const argv = process.argv.slice(2);
const mutate = argv.includes('--mutate');
const byRunner = /checkpoints[\\/]run\.mjs$/.test(process.argv[1] ?? '');
if (!mutate && byRunner && !argv.includes('--json')) {
  process.once('exit', () => {
    console.log(
      'note: the mutation drill (checks 10 to 12) runs with ' +
        'npm run checkpoint 07 -- --mutate',
    );
  });
}

export const checks = [
  group('acceptance: search migration', 'search migration', 6),
  group('acceptance: search API and CLI', 'search API and CLI', 13),
  group(
    'acceptance: search web view and hostile input',
    'search web view and hostile input',
    6,
  ),
  readerTests,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  explainBack,
  logged,
  ...(mutate ? MUTANTS.map(mutantCheck) : []),
];
