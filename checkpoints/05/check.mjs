// Checkpoint 05: the priority field (the benchmark task) behaves as
// docs/specs/priority.md says and follows the codebase's conventions, and
// CLAUDE.md has been rewritten to earn its lines. Three checks run the
// acceptance tests in priority.accept.ts (one Vitest run), one scans the
// files the work changed, one reads CLAUDE.md, and four guard the way the
// work was done.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tagExists } from '../lib/git.mjs';
import {
  appTestsPass,
  leverageRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { lintClaudeMd } from './claude-md.mjs';
import { checkConventions, dependencyFields } from './conventions.mjs';

export const title = 'Benchmark priority field follows the conventions';
export const flags = [];

const ACCEPT = 'checkpoints/05/priority.accept.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';
const TAG = 'ch05-start';
const SPEC_HINT =
  'docs/specs/priority.md states each rule; run npm run checkpoint 05 ' +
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

function lines(text) {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

// Files under app/src added or edited since the tag, committed or not,
// including new files Git does not track yet.
function changedSources(ctx) {
  const diff = ctx.exec('git', [
    'diff',
    '--name-only',
    '--no-renames',
    '--diff-filter=AM',
    TAG,
    '--',
    'app/src',
  ]);
  if (diff.status !== 0) {
    return { ok: false, error: diff.stderr.trim() || diff.error };
  }
  const untracked = ctx.exec('git', [
    'ls-files',
    '--others',
    '--exclude-standard',
    '--',
    'app/src',
  ]);
  const paths = [...new Set([...lines(diff.stdout), ...lines(untracked.stdout)])]
    .filter((p) => existsSync(join(ctx.root, p)))
    .sort();
  const files = paths.map((path) => ({
    path,
    text: readFileSync(join(ctx.root, path), 'utf8'),
  }));
  return { ok: true, files };
}

function migrationNames(root) {
  const names = [];
  for (const dir of ['migrations', join('migrations', 'applied')]) {
    const full = join(root, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      if (name.endsWith('.sql')) names.push(name);
    }
  }
  return names.sort();
}

const conventions = {
  name: 'conventions',
  run(ctx) {
    if (!tagExists(ctx.root, TAG)) {
      return {
        ok: false,
        detail: `the tag ${TAG} does not exist here`,
        hint:
          'run this inside a git clone of Shoal (not a plain copy of ' +
          'the files), then git fetch --tags',
      };
    }
    const changed = changedSources(ctx);
    if (!changed.ok) return { ok: false, detail: changed.error };
    const before = ctx.exec('git', ['show', `${TAG}:package.json`]);
    if (before.status !== 0) {
      return { ok: false, detail: `cannot read package.json at ${TAG}` };
    }
    let deps;
    try {
      deps = {
        before: dependencyFields(before.stdout),
        after: dependencyFields(
          readFileSync(join(ctx.root, 'package.json'), 'utf8'),
        ),
      };
    } catch (err) {
      return { ok: false, detail: `package.json: ${err.message}` };
    }
    const problems = checkConventions({
      files: changed.files,
      migrations: migrationNames(ctx.root),
      deps,
      number: '0004',
    });
    const scanned = `${changed.files.length} changed files under app/src`;
    if (problems.length === 0) return { ok: true, detail: scanned };
    const shown = problems.slice(0, 5).join('; ');
    const more = problems.length > 5 ? ` (and ${problems.length - 5} more)` : '';
    return {
      ok: false,
      detail: `${problems.length} found in ${scanned}: ${shown}${more}`,
      hint:
        'relative imports end in .ts; no enum or namespace; UTC only; ' +
        'tests sit next to the code as app/src/<name>.test.ts; migrations ' +
        'are named NNNN_snake_case.sql; no new dependency',
    };
  },
};

const claudeMd = {
  name: 'CLAUDE.md earns its lines',
  run(ctx) {
    const file = join(ctx.root, 'CLAUDE.md');
    if (!existsSync(file)) {
      return {
        ok: false,
        detail: 'there is no CLAUDE.md at the repository root',
        hint: 'write the rewritten file at the root of the repository',
      };
    }
    const { lines: count, problems } = lintClaudeMd(readFileSync(file, 'utf8'));
    if (problems.length === 0) return { ok: true, detail: `${count} lines` };
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        'rewrite it: keep only lines that change what the agent does, drop ' +
        'every contradiction, and state the test, typecheck and migrations ' +
        'rules',
    };
  },
};

export const checks = [
  group('acceptance: migration', 'priority migration', 6),
  group('acceptance: API and CLI', 'priority API and CLI', 11),
  group('acceptance: web view', 'priority web view', 4),
  conventions,
  claudeMd,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  leverageRuns({
    tag: TAG,
    task: 'priority',
    hint:
      'log both runs of the benchmark task, before and after the rewrite, ' +
      'and put the word priority in each task name (leverage start ' +
      '"Priority, starter CLAUDE.md" ...)',
  }),
];
