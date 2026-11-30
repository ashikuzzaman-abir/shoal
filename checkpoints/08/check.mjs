// Checkpoint 08: the repository layer (docs/specs/repository-steps.md).
// Shoal's behaviour is unchanged (the golden suite recorded at
// ch08-start), the reader's own characterisation tests exist and pass, no
// SQL is left in the route handlers, the web pages or the CLI, the SQL
// lives in app/src/repo/ and every surface uses it, the list page counts
// comments in one query, the types check, the handoff note is filled in
// and the runs are logged, at least one of them with its cost.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  appTestsPass,
  qualifyingRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { HEADINGS, MIN_WORDS, checkHandoff } from './handoff.mjs';
import { judgeRuns } from './log.mjs';
import { cliReachesHttp, findSql, importsOf } from './no-sql.mjs';

export const title = 'Behaviour unchanged; characterisation tests pass; no SQL left in handlers';
export const flags = [];

const ACCEPT = ['checkpoints/08/behaviour.accept.ts', 'checkpoints/08/repository.accept.ts'];
const CONFIG = 'checkpoints/vitest.config.mjs';
const TAG = 'ch08-start';
const WORKSHEET = 'ch08-handoff.md';
const SPEC = 'docs/specs/repository-steps.md';
const MIN_TESTS = 10;
const SURFACES = ['routes', 'web', 'cli'];
// Outside app/src/repo/, only these files may hold SQL: opening the
// database, the migrator, and the test helpers.
const SQL_ALLOWED = ['app/src/db.ts', 'app/src/migrate.ts', 'app/src/testing.ts'];

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    ctx.cache.set('acceptance', runVitest(ctx.root, ACCEPT, { config: CONFIG }));
  }
  return ctx.cache.get('acceptance');
}

function testsNamed(result, prefix) {
  return result.tests.filter((t) => t.name.startsWith(`${prefix} `));
}

const posix = (path) => path.split('\\').join('/');

// Every .ts source file under app/src/<dir>, tests left out, as paths
// relative to the repository root.
function sources(root, dir) {
  const base = join(root, 'app', 'src', dir);
  if (!existsSync(base)) return [];
  return readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.ts') && !d.name.endsWith('.test.ts'))
    .map((d) => posix(relative(root, join(d.parentPath ?? d.path, d.name))))
    .sort();
}

function read(root, file) {
  return readFileSync(join(root, file), 'utf8');
}

function hitsIn(root, files) {
  const hits = [];
  for (const file of files) {
    for (const h of findSql(read(root, file))) hits.push({ file, ...h });
  }
  return hits;
}

function listHits(hits) {
  const files = new Set(hits.map((h) => h.file));
  const first = hits
    .slice(0, 4)
    .map((h) => `${h.file}:${h.line} ${h.kind === 'sql' ? `"${h.snippet}"` : h.snippet}`)
    .join(', ');
  const more = hits.length > 4 ? ', ...' : '';
  const where = `${files.size} file${files.size === 1 ? '' : 's'}`;
  return `${hits.length} places in ${where}: ${first}${more}`;
}

const golden = {
  name: 'golden behaviour unchanged',
  run(ctx) {
    const result = acceptance(ctx);
    if (!result.ok) return { ok: false, detail: result.error };
    const tests = testsNamed(result, 'golden behaviour');
    if (tests.length < 12) {
      return {
        ok: false,
        detail: `only ${tests.length} of 12 golden tests ran`,
        hint: `npx vitest run --config ${CONFIG} ${ACCEPT[0]}`,
      };
    }
    const failed = tests.filter((t) => t.status !== 'passed');
    if (failed.length === 0) return { ok: true, detail: `${tests.length} recorded cases` };
    return {
      ok: false,
      detail:
        `${failed.length} of ${tests.length} changed: ` +
        failed.map((t) => t.name.slice('golden behaviour '.length)).slice(0, 3).join('; '),
      hint:
        `see the difference with npx vitest run --config ${CONFIG} ${ACCEPT[0]}; ` +
        'a refactor changes no behaviour, so fix the code, never golden.json',
    };
  },
};

function isCharacterisationTest(name) {
  return /^characteri[sz]ation(-[a-z0-9][a-z0-9-]*)?\.test\.ts$/.test(name);
}

const readerTests = {
  name: 'your characterisation tests exist and pass',
  run(ctx) {
    const dir = join(ctx.root, 'app', 'src');
    const files = existsSync(dir)
      ? readdirSync(dir).filter(isCharacterisationTest).sort().map((f) => `app/src/${f}`)
      : [];
    const hint =
      `write app/src/characterisation.test.ts before you move any SQL (${SPEC}, ` +
      'step 1); files named app/src/characterisation-<name>.test.ts count too';
    if (files.length === 0) return { ok: false, detail: 'no characterisation tests yet', hint };
    const result = runVitest(ctx.root, files);
    if (!result.ok) return { ok: false, detail: result.error, hint };
    const tests = result.tests.filter((t) => t.status === 'passed' || t.status === 'failed');
    const where = files.join(', ');
    if (tests.length < MIN_TESTS) {
      return {
        ok: false,
        detail: `${tests.length} tests in ${where}; at least ${MIN_TESTS} needed`,
        hint,
      };
    }
    const failed = tests.filter((t) => t.status === 'failed');
    if (failed.length > 0) {
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} fail: ` +
          failed.slice(0, 3).map((t) => t.name).join(', '),
        hint: `npx vitest run ${files.join(' ')}`,
      };
    }
    return { ok: true, detail: `${tests.length} tests in ${where}` };
  },
};

const noSqlInSurfaces = {
  name: 'no SQL in routes, web or cli',
  run(ctx) {
    const files = SURFACES.flatMap((dir) => sources(ctx.root, dir));
    if (files.length === 0) {
      return { ok: false, detail: 'app/src/routes, app/src/web and app/src/cli are missing' };
    }
    const hits = hitsIn(ctx.root, files);
    if (hits.length === 0) return { ok: true, detail: `${files.length} files read` };
    return {
      ok: false,
      detail: listHits(hits),
      hint: `move each statement into a function in app/src/repo/ (${SPEC}, steps 2 to 4)`,
    };
  },
};

// The surfaces that import nothing from app/src/repo/.
function surfacesWithoutRepo(root) {
  return SURFACES.filter((dir) => {
    const files = sources(root, dir);
    return !files.some((f) => importsOf(read(root, f)).some((s) => /(^|\/)repo\//.test(s)));
  });
}

const repoHoldsSql = {
  name: 'the repository layer holds the SQL',
  run(ctx) {
    const repo = sources(ctx.root, 'repo');
    const hint = `${SPEC} says which module holds which queries`;
    if (repo.length === 0) {
      return { ok: false, detail: 'there is no app/src/repo/ with .ts files yet', hint };
    }
    if (!repo.some((f) => findSql(read(ctx.root, f)).some((h) => h.kind === 'prepare'))) {
      return { ok: false, detail: 'app/src/repo/ has no prepare( call', hint };
    }
    const outside = sources(ctx.root, '.')
      .filter((f) => !f.startsWith('app/src/repo/') && !SQL_ALLOWED.includes(f));
    const stray = hitsIn(ctx.root, outside);
    if (stray.length > 0) {
      return {
        ok: false,
        detail: `SQL outside app/src/repo/: ${listHits(stray)}`,
        hint: `only ${SQL_ALLOWED.join(', ')} may keep SQL outside app/src/repo/`,
      };
    }
    const missing = surfacesWithoutRepo(ctx.root);
    if (missing.length > 0) {
      return {
        ok: false,
        detail:
          `nothing in ${missing.map((d) => `app/src/${d}/`).join(', ')} ` +
          'imports app/src/repo/',
        hint: 'the API, the web view and the CLI all read and write through the repository',
      };
    }
    const http = sources(ctx.root, 'cli').flatMap((f) =>
      cliReachesHttp(read(ctx.root, f)).map((why) => `${f} ${why}`),
    );
    if (http.length > 0) {
      return {
        ok: false,
        detail: `the CLI goes through HTTP: ${http.slice(0, 3).join('; ')}`,
        hint:
          'the CLI must work with no server running; it calls the repository ' +
          `modules directly (${SPEC}, step 4)`,
      };
    }
    const result = acceptance(ctx);
    if (!result.ok) return { ok: false, detail: result.error };
    const tests = testsNamed(result, 'repository layer');
    const failed = tests.filter((t) => t.status !== 'passed');
    if (tests.length < 2 || failed.length > 0) {
      return {
        ok: false,
        detail:
          tests.length < 2
            ? `only ${tests.length} of 2 repository tests ran`
            : `the web list page: ${failed.map((t) => t.name.slice(17)).join('; ')}`,
        hint:
          `count every row's comments in one grouped query (${SPEC}, step 3); ` +
          `npx vitest run --config ${CONFIG} ${ACCEPT[1]}`,
      };
    }
    return {
      ok: true,
      detail: `${repo.length} modules; routes, web and cli import them; one count query`,
    };
  },
};

const typecheck = {
  name: 'typecheck is clean',
  run(ctx) {
    const tsc = join(ctx.root, 'node_modules', 'typescript', 'bin', 'tsc');
    if (!existsSync(tsc)) {
      return { ok: false, detail: 'TypeScript is not installed', hint: 'npm ci' };
    }
    const run = ctx.exec(process.execPath, [tsc, '--noEmit', '-p', 'tsconfig.json']);
    if (run.status === 0) return { ok: true };
    const errors = `${run.stdout}\n${run.stderr}`
      .split(/\r?\n/)
      .filter((l) => /error TS\d+/.test(l));
    return {
      ok: false,
      detail:
        errors.length === 0
          ? `tsc exited with ${run.status}${run.error ? `: ${run.error}` : ''}`
          : `${errors.length} error${errors.length === 1 ? '' : 's'}: ${errors[0].trim()}`,
      hint: 'npm run typecheck',
    };
  },
};

const handoff = {
  name: 'handoff note filled in',
  run(ctx) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    if (!sheet) {
      return {
        ok: false,
        detail: `there is no worksheets/${WORKSHEET}`,
        hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
      };
    }
    const { problems, words } = checkHandoff(sheet.text);
    if (problems.length === 0) {
      return {
        ok: true,
        detail:
          `${sheet.path}: ${HEADINGS.length} headings, ` +
          `${Math.min(...words)} to ${Math.max(...words)} words`,
      };
    }
    return {
      ok: false,
      detail:
        `${sheet.path}: ${problems.slice(0, 3).join('; ')}` +
        (problems.length > 3 ? '; ...' : ''),
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/ and write at least ${MIN_WORDS} ` +
        'words of your own under each heading',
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
  name: 'Leverage Log: two repository runs logged, one with cost',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const runs = qualifyingRuns(log.entries, {
      repos: ['shoal', repo],
      task: 'repository',
      modes: ['assisted', 'delegated'],
      since,
    });
    const verdict = judgeRuns(runs, { min: 2, withCost: 1 });
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    if (verdict.ok) {
      return {
        ok: true,
        detail: `${verdict.runs} assisted/delegated runs, ${verdict.costed} with cost${note}`,
      };
    }
    return {
      ok: false,
      detail:
        `found ${verdict.runs} assisted/delegated entries with "repository" in the ` +
        `task (${verdict.costed} with cost), for repo shoal or ${repo}` +
        `${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        (log.exists ? '' : ' (the file does not exist yet)') +
        note,
      hint:
        verdict.runs >= 2
          ? 'add the cost of one session: leverage cost set --usd X with the figure ' +
            'from /usage, or leverage cost import with the saved output of claude -p'
          : 'log each session with leverage start and stop, with the word repository ' +
            'in each task name',
    };
  },
};

export const checks = [
  golden,
  readerTests,
  noSqlInSurfaces,
  repoHoldsSql,
  typecheck,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  handoff,
  logged,
];
