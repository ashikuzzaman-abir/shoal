// Checkpoint 09: two project skills and the benchmark endpoint built to
// Shoal's pattern (docs/specs/skills.md, docs/specs/assignee.md). The
// skills are validated as files and their descriptions are linted; whether
// a skill fires is the reader's observation on the trigger worksheet, which
// is only checked for being filled in. Two checks run the assignee
// acceptance tests (one Vitest run), one checks the pattern the
// add-endpoint skill encodes, one reads CHANGELOG.md, three guard the way
// the work was done, and the last reads the Leverage Log.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findSql } from '../08/no-sql.mjs';
import {
  appTestsPass,
  qualifyingRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { checkSkillDir, lintTriggers } from './frontmatter.mjs';
import { judgeSkillRuns } from './log.mjs';
import {
  addedLines,
  allLines,
  openApiProblems,
  plainErrorBodies,
  throwsHttpError,
} from './pattern.mjs';
import { ROWS, checkTriggers } from './triggers.mjs';

export const title = 'Assignee endpoint matches the pattern';
export const flags = [];

const ACCEPT = 'checkpoints/09/assignee.accept.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';
const TAG = 'ch09-start';
const WORKSHEET = 'ch09-triggers.md';
const SKILLS_SPEC = 'docs/specs/skills.md';
const SPEC = 'docs/specs/assignee.md';
const API_TEST = 'app/src/assignee-api.test.ts';
const OPENAPI_TEST = 'app/src/openapi.test.ts';
const OPENAPI = 'docs/api/openapi.json';
const SQL_ALLOWED = ['app/src/db.ts', 'app/src/migrate.ts', 'app/src/testing.ts'];

// What each skill must bundle and link to, and the words its description
// must use (docs/specs/skills.md).
const SKILLS = [
  {
    name: 'add-endpoint',
    bundles: ['checklist.md', 'scripts/new-route.mjs'],
    actions: ['add', 'create', 'build'],
    triggers: ['endpoint', 'route', 'API', 'OpenAPI', 'handler', 'HTTP'],
    min: 2,
    manual: false,
  },
  {
    name: 'release-notes',
    bundles: ['scripts/changes-since.mjs'],
    actions: ['write', 'draft', 'update'],
    triggers: ['release notes', 'changelog'],
    min: 1,
    manual: true,
  },
];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    ctx.cache.set('acceptance', runVitest(ctx.root, [ACCEPT], { config: CONFIG }));
  }
  return ctx.cache.get('acceptance');
}

function skill(ctx, name) {
  const key = `skill:${name}`;
  if (!ctx.cache.has(key)) ctx.cache.set(key, checkSkillDir(ctx.root, name));
  return ctx.cache.get(key);
}

const skillsValid = {
  name: 'both skills are valid',
  run(ctx) {
    const problems = [];
    const details = [];
    for (const s of SKILLS) {
      const result = skill(ctx, s.name);
      const own = [...result.problems];
      if (!result.missing && result.data) {
        for (const file of s.bundles) {
          if (!existsSync(join(ctx.root, '.claude', 'skills', s.name, file))) {
            own.push(`bundles no ${file}`);
          } else if (!result.links.includes(file)) {
            own.push(`SKILL.md never points at ${file}`);
          }
        }
      }
      if (own.length > 0) problems.push(`${s.name}: ${own.join(', ')}`);
      else {
        details.push(
          `${s.name} (${plural(result.lines, 'line')}, ` +
            `${plural(result.links.length, 'linked file')}, ` +
            `${plural(result.scripts.length, 'script')})`,
        );
      }
    }
    if (problems.length === 0) return { ok: true, detail: details.join('; ') };
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        `write .claude/skills/<name>/SKILL.md with frontmatter as ${SKILLS_SPEC} ` +
        'says; link every file the skill bundles',
    };
  },
};

const descriptions = {
  name: 'descriptions name the action and the trigger words',
  run(ctx) {
    const problems = [];
    const details = [];
    for (const s of SKILLS) {
      const result = skill(ctx, s.name);
      if (!result.data) {
        problems.push(`${s.name}: no frontmatter to read yet`);
        continue;
      }
      const lint = lintTriggers(String(result.data.description ?? ''), s);
      const own = [...lint.problems];
      const manual = result.data['disable-model-invocation'];
      if (s.manual && manual !== true) {
        own.push('is not set to be invoked by hand (disable-model-invocation: true)');
      }
      if (!s.manual && manual === true) {
        own.push('must be able to load on its own; remove disable-model-invocation');
      }
      if (own.length > 0) problems.push(`${s.name} ${own.join('; ')}`);
      else details.push(`${s.name}: ${[...lint.action, ...lint.trigger].join(', ')}`);
    }
    if (problems.length === 0) return { ok: true, detail: details.join('; ') };
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        `${SKILLS_SPEC} lists the words; this is a lint, not proof that the ` +
        'skill fires, which only a session shows',
    };
  },
};

const worksheet = {
  name: 'trigger worksheet filled in',
  run(ctx) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    if (!sheet) {
      return {
        ok: false,
        detail: `there is no worksheets/${WORKSHEET}`,
        hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
      };
    }
    const result = checkTriggers(sheet.text);
    if (result.ok) {
      return {
        ok: true,
        detail: `${sheet.path}: ${ROWS} rows, "yes" under "Did it fire?" on ${result.fired}`,
      };
    }
    return {
      ok: false,
      detail:
        `${sheet.path}: ${result.problems.slice(0, 3).join('; ')}` +
        (result.problems.length > 3 ? '; ...' : ''),
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/, try each request in a ` +
        'fresh session, and write down what you saw',
    };
  },
};

// A check over the acceptance tests whose full name starts with `prefix`.
function group(name, prefix, min) {
  return {
    name,
    run(ctx) {
      const result = acceptance(ctx);
      if (!result.ok) return { ok: false, detail: result.error, hint: SPEC };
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
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          failed
            .slice(0, 3)
            .map((t) => t.name.slice(prefix.length + 1))
            .join(', '),
        hint: `${SPEC} states each rule; npx vitest run --config ${CONFIG} ${ACCEPT}`,
      };
    },
  };
}

const posix = (path) => path.split('\\').join('/');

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

function lines(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Lines added under app/src/routes since the tag: from the diff of tracked
// files, and every line of files Git does not track yet.
function addedRouteLines(ctx) {
  const diff = ctx.exec('git', ['diff', '-U0', '--no-renames', TAG, '--', 'app/src/routes']);
  if (diff.status !== 0) return { ok: false, error: diff.stderr.trim() || diff.error };
  const untracked = ctx.exec('git', [
    'ls-files',
    '--others',
    '--exclude-standard',
    '--',
    'app/src/routes',
  ]);
  const extra = lines(untracked.stdout)
    .filter((f) => f.endsWith('.ts') && existsSync(join(ctx.root, f)))
    .flatMap((f) => allLines(f, read(ctx.root, f)));
  return { ok: true, lines: [...addedLines(diff.stdout), ...extra] };
}

const pattern = {
  name: 'the endpoint follows the pattern',
  run(ctx) {
    const fail = (detail, hint) => ({ ok: false, detail, hint });
    if (!existsSync(join(ctx.root, API_TEST))) {
      return fail(
        `no ${API_TEST} yet`,
        `the API tests sit next to the code, in ${API_TEST} (${SPEC}, Done when)`,
      );
    }
    const outside = sources(ctx.root, '.').filter(
      (f) => !f.startsWith('app/src/repo/') && !SQL_ALLOWED.includes(f),
    );
    const stray = outside.flatMap((f) =>
      findSql(read(ctx.root, f)).map((h) => `${f}:${h.line}`),
    );
    if (stray.length > 0) {
      return fail(
        `SQL outside app/src/repo/: ${stray.slice(0, 4).join(', ')}`,
        'put each statement in a function in app/src/repo/',
      );
    }
    const routeFiles = sources(ctx.root, 'routes').filter((f) =>
      /assignee/.test(read(ctx.root, f)),
    );
    if (routeFiles.length === 0) {
      return fail('no file in app/src/routes/ mentions the assignee', SPEC);
    }
    const quiet = routeFiles.filter((f) => !throwsHttpError(read(ctx.root, f)));
    if (quiet.length > 0) {
      return fail(
        `${quiet.join(', ')} throws no HttpError`,
        'new routes throw HttpError(status, code, message) from app/src/errors.ts',
      );
    }
    if (!tagExists(ctx.root, TAG)) {
      return fail(
        `the tag ${TAG} does not exist here`,
        'run this inside a git clone of Shoal, then git fetch --tags',
      );
    }
    const added = addedRouteLines(ctx);
    if (!added.ok) return fail(added.error);
    const plain = plainErrorBodies(added.lines);
    if (plain.length > 0) {
      return fail(
        `new { error: string } bodies: ` +
          plain.slice(0, 3).map((l) => `${l.file}:${l.line}`).join(', '),
        'throw HttpError instead; the old string errors stay only where they were',
      );
    }
    let doc;
    try {
      doc = JSON.parse(read(ctx.root, OPENAPI));
    } catch (err) {
      return fail(`${OPENAPI}: ${err.message}`, 'restore it from the tag and add to it');
    }
    const missing = openApiProblems(doc);
    if (missing.length > 0) return fail(`${OPENAPI}: ${missing.join('; ')}`, SPEC);
    const result = runVitest(ctx.root, [API_TEST, OPENAPI_TEST]);
    if (!result.ok) return fail(result.error);
    const mine = result.tests.filter((t) => posix(t.file).endsWith(API_TEST));
    const spec = result.tests.filter((t) => posix(t.file).endsWith(OPENAPI_TEST));
    const failed = result.tests.filter((t) => t.status !== 'passed');
    if (mine.length < 3) {
      return fail(`${API_TEST} has ${mine.length} tests; write at least 3`, SPEC);
    }
    if (spec.length === 0) return fail(`${OPENAPI_TEST} did not run`);
    if (failed.length > 0) {
      return fail(
        `${failed.length} failed: ${failed.slice(0, 3).map((t) => t.name).join(', ')}`,
        `npx vitest run ${API_TEST} ${OPENAPI_TEST}`,
      );
    }
    return {
      ok: true,
      detail:
        `${mine.length} tests in ${API_TEST}; SQL only in repo/; ` +
        `HttpError thrown in ${routeFiles.join(', ')}; OpenAPI test green`,
    };
  },
};

// The text under the first ## heading that names Chapter 9, up to the next
// heading of the same level.
export function chapterSection(text) {
  const all = text.split(/\r?\n/);
  const start = all.findIndex((l) => /^##\s/.test(l) && /\bchapter\s+9\b|\bch09\b/i.test(l));
  if (start === -1) return null;
  const rest = all.slice(start + 1);
  const end = rest.findIndex((l) => /^##?\s/.test(l));
  return [all[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}

const changelog = {
  name: 'CHANGELOG.md has a Chapter 9 entry',
  run(ctx) {
    const file = join(ctx.root, 'CHANGELOG.md');
    const hint = 'the release-notes skill writes it; head the entry "## Chapter 9 ..."';
    if (!existsSync(file)) return { ok: false, detail: 'there is no CHANGELOG.md', hint };
    const section = chapterSection(readFileSync(file, 'utf8'));
    if (section === null) {
      return { ok: false, detail: 'no ## heading names Chapter 9 or ch09', hint };
    }
    if (!/assignee/i.test(section)) {
      return { ok: false, detail: 'the Chapter 9 entry does not mention the assignee', hint };
    }
    return { ok: true, detail: section.split('\n')[0].replace(/^##\s*/, '') };
  },
};

function tagTime(ctx, tag) {
  if (!tagExists(ctx.root, tag)) return null;
  const run = ctx.exec('git', ['log', '-1', '--format=%cI', tag]);
  const time = Date.parse(run.stdout.trim());
  return run.status === 0 && !Number.isNaN(time) ? time : null;
}

const logged = {
  name: 'Leverage Log: two assignee runs, with and without the skill',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const runs = qualifyingRuns(log.entries, {
      repos: ['shoal', repo],
      task: 'assignee',
      modes: ['assisted', 'delegated'],
      since,
    });
    const verdict = judgeSkillRuns(runs);
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    if (verdict.ok) {
      return {
        ok: true,
        detail:
          `${verdict.runs} assisted/delegated runs: ${verdict.withSkill} with the skill, ` +
          `${verdict.withoutSkill} without${note}`,
      };
    }
    return {
      ok: false,
      detail:
        `found ${verdict.runs} assisted/delegated entries with "assignee" in the task ` +
        `(${verdict.withSkill} with the skill, ${verdict.withoutSkill} without), for repo ` +
        `shoal or ${repo}${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        (log.exists ? '' : ' (the file does not exist yet)') +
        note,
      hint:
        'log both runs with the word assignee in the task name, and say which had ' +
        'the skill: "Assignee, with the add-endpoint skill" and "Assignee, without ' +
        'the skill"',
    };
  },
};

export const checks = [
  skillsValid,
  descriptions,
  worksheet,
  group('acceptance: assignee API', 'assignee API', 10),
  group('acceptance: CLI and web view', 'assignee CLI and web view', 8),
  pattern,
  changelog,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  logged,
];
