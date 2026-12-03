// Checkpoint 24: measuring your 100x. Two seeded defects of one shape (the
// matched replication: one by hand, one with an agent, both timed), the
// Leverage Log annotated, and the build report written from it. The report
// is the author's own data, so the checker reads it, never makes it: the
// figures in the report's marked block must be the ones
// `leverage build-report --json` gives from your log now, and the block
// must hold no task text and no single multiplier. The rules are in
// rules.mjs and are tested in rules.test.mjs.
//
// SHOAL_BUILD_REPORT names the report file (relative to the repository root
// or absolute); the default is docs/build-report.md.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { startTestsUnchanged, leverageRuns } from '../lib/guards.mjs';
import { runVitest } from '../lib/vitest.mjs';
import {
  annotatedShare,
  checkHygiene,
  compareFigures,
  extractBlock,
  parseHeader,
} from './rules.mjs';

export const title = 'Report generated from the log';
export const flags = [];

const TAG = 'ch24-start';
const TEST_FILE = 'app/src/replication.test.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';
const DEFAULT_REPORT = 'docs/build-report.md';
const MIN_SHARE = 0.8;

// The two seeded tests, by full name (describe and test).
export const SEEDED = {
  rate:
    'replication: the rate limiter forgets idle clients ' +
    'forgets a client whose last request is exactly one window old',
  overdue:
    'replication: the overdue list of the reminders ' +
    'leaves out an issue that is due on the day itself',
};

const ACCEPT = {
  rate: 'checkpoints/14/rate-limit.accept.ts',
  overdue: 'checkpoints/14/reminders.accept.ts',
};

const posix = (path) => path.split('\\').join('/');
const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

function suite(ctx) {
  if (!ctx.cache.has('suite')) ctx.cache.set('suite', runVitest(ctx.root, []));
  return ctx.cache.get('suite');
}

function acceptance(ctx, file) {
  const key = `accept:${file}`;
  if (!ctx.cache.has(key)) {
    ctx.cache.set(key, runVitest(ctx.root, [file], { config: CONFIG }));
  }
  return ctx.cache.get(key);
}

// The seeded test `full` must pass in the replication file, and the
// acceptance suite of the feature it belongs to with it.
function seeded(name, which, hint) {
  return {
    name,
    run(ctx) {
      const all = suite(ctx);
      if (!all.ok) return { ok: false, detail: all.error };
      const mine = all.tests.find(
        (t) => posix(t.file).endsWith(TEST_FILE) && t.name === SEEDED[which],
      );
      if (!mine) {
        return {
          ok: false,
          detail: `the test "${SEEDED[which]}" did not run`,
          hint: `git checkout ${TAG} -- ${TEST_FILE}`,
        };
      }
      const accept = acceptance(ctx, ACCEPT[which]);
      if (!accept.ok) return { ok: false, detail: accept.error };
      const failed = accept.tests.filter((t) => t.status !== 'passed');
      const problems = [];
      if (mine.status !== 'passed') problems.push(`${TEST_FILE} still fails`);
      if (accept.tests.length === 0) problems.push('no acceptance test ran');
      if (failed.length > 0) {
        problems.push(
          `${failed.length} of ${accept.tests.length} acceptance tests fail: ` +
            failed.slice(0, 2).map((t) => t.name).join(', '),
        );
      }
      if (problems.length === 0) {
        return {
          ok: true,
          detail: `1 seeded test and ${accept.tests.length} acceptance tests`,
        };
      }
      return { ok: false, detail: problems.join('; '), hint };
    },
  };
}

// Both runs: one by hand, one with the agent, "replication" in each task.
const replicationRuns = {
  name: 'Leverage Log: a hand run and an agent run of the replication',
  run(ctx) {
    const hand = leverageRuns({
      tag: TAG,
      task: 'replication',
      modes: ['hand'],
      min: 1,
    }).run(ctx);
    const agent = leverageRuns({
      tag: TAG,
      task: 'replication',
      modes: ['assisted', 'delegated'],
      min: 1,
    }).run(ctx);
    if (hand.ok && agent.ok) {
      return { ok: true, detail: `${hand.detail}; ${agent.detail}` };
    }
    const problems = [];
    if (!hand.ok) problems.push(`hand: ${hand.detail}`);
    if (!agent.ok) problems.push(`agent: ${agent.detail}`);
    return {
      ok: false,
      detail: problems.join(' | '),
      hint:
        'time the same kind of fix twice: leverage start "replication: ..." ' +
        'with --mode hand for one and --mode assisted or delegated for the other',
    };
  },
};

const annotated = {
  name: 'Leverage Log: 80 percent of the Shoal entries carry an activity',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repos = ['shoal', ctx.repoName()];
    const share = annotatedShare(log.entries, repos);
    if (share.total === 0) {
      return {
        ok: false,
        detail: `no stopped entries for repo shoal or ${repos[1]} in ${log.path}`,
        hint: 'the log holds your Shoal runs from Chapter 1 on; set LEVERAGE_DIR if it is elsewhere',
      };
    }
    const percent = Math.round(share.share * 100);
    const text = `${share.annotated} of ${share.total} stopped entries (${percent}%)`;
    if (share.share >= MIN_SHARE) return { ok: true, detail: text };
    return {
      ok: false,
      detail: `${text}; ${first(share.missing)} still need one`,
      hint: 'leverage list --repo shoal --unannotated, then leverage annotate ID --activity NAME',
    };
  },
};

function reportPath(ctx) {
  const given = process.env.SHOAL_BUILD_REPORT;
  const path = given && given.trim() !== '' ? given.trim() : DEFAULT_REPORT;
  return isAbsolute(path) ? path : join(ctx.root, ...path.split('/'));
}

function shown(ctx, path) {
  const rel = relative(ctx.root, path);
  return rel.startsWith('..') || isAbsolute(rel) ? path : posix(rel);
}

function readReport(ctx) {
  if (!ctx.cache.has('report')) {
    const path = reportPath(ctx);
    const text = existsSync(path) ? readFileSync(path, 'utf8') : null;
    ctx.cache.set('report', {
      path,
      text,
      extracted: text === null ? null : extractBlock(text),
    });
  }
  return ctx.cache.get('report');
}

const hasBlock = {
  name: 'the report file has the marked block',
  run(ctx) {
    const report = readReport(ctx);
    const where = shown(ctx, report.path);
    if (report.text === null) {
      return {
        ok: false,
        detail: `there is no ${where}`,
        hint: 'npm run leverage -- build-report --out docs/build-report.md',
      };
    }
    if (!report.extracted.ok) {
      return {
        ok: false,
        detail: `${where}: ${report.extracted.problem}`,
        hint: 'npm run leverage -- build-report --out docs/build-report.md writes the block',
      };
    }
    const lines = report.extracted.block.split('\n').length;
    return { ok: true, detail: `${where}, ${lines} lines between the markers` };
  },
};

function buildFigures(ctx, repo) {
  const run = ctx.exec(process.execPath, [
    join('scripts', 'py.mjs'),
    join('tools', 'leverage-log', 'leverage.py'),
    'build-report',
    '--repo',
    repo,
    '--json',
  ]);
  if (run.status !== 0) {
    const why = (run.stderr || run.error || run.stdout).trim();
    return { ok: false, error: `leverage build-report failed: ${why}` };
  }
  try {
    return { ok: true, figures: JSON.parse(run.stdout) };
  } catch {
    return { ok: false, error: 'leverage build-report --json did not print JSON' };
  }
}

const sameFigures = {
  name: 'the figures in the block are the ones the log gives now',
  run(ctx) {
    const report = readReport(ctx);
    if (report.text === null || !report.extracted.ok) {
      return {
        ok: false,
        detail: 'there is no marked block to compare yet',
        hint: 'check 6 says what is missing',
      };
    }
    const block = report.extracted.block;
    const { repo } = parseHeader(block);
    const mine = ['shoal', ctx.repoName()];
    if (repo === null || !mine.includes(repo)) {
      return {
        ok: false,
        detail: `the block is for repo ${repo ?? '(no Repo: line)'}; this report is for ${mine[0]}`,
        hint: 'leverage build-report --repo shoal --out docs/build-report.md',
      };
    }
    const built = buildFigures(ctx, repo);
    if (!built.ok) return { ok: false, detail: built.error };
    const problems = compareFigures(block, built.figures);
    if (problems.length === 0) {
      const n = built.figures.entries.stopped;
      return { ok: true, detail: `${n} stopped entries, every figure agrees` };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: 'the log changed since the report was written? run build-report --out again',
    };
  },
};

const hygiene = {
  name: 'the block has no task text, no single multiplier and a small-n note',
  run(ctx) {
    const report = readReport(ctx);
    if (report.text === null || !report.extracted.ok) {
      return {
        ok: false,
        detail: 'there is no marked block to read yet',
        hint: 'check 6 says what is missing',
      };
    }
    const tasks = ctx.leverageEntries().entries.map((e) => e.task);
    const problems = checkHygiene(report.extracted.block, tasks);
    if (problems.length === 0) {
      return { ok: true, detail: 'aggregates only; every row under n = 10 is marked' };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: 'write the block with leverage build-report, and keep your own words outside the markers',
    };
  },
};

const otherTests = {
  name: 'existing app tests pass',
  run(ctx) {
    const all = suite(ctx);
    if (!all.ok) return { ok: false, detail: all.error };
    const names = Object.values(SEEDED);
    const rest = all.tests.filter(
      (t) => !(posix(t.file).endsWith(TEST_FILE) && names.includes(t.name)),
    );
    if (rest.length === 0) return { ok: false, detail: 'Vitest ran no tests' };
    const failed = rest.filter((t) => t.status === 'failed');
    if (failed.length === 0) {
      return { ok: true, detail: `${rest.length} tests besides the two seeded ones` };
    }
    return {
      ok: false,
      detail: `${failed.length} failed: ` + failed.slice(0, 3).map((t) => t.name).join(', '),
      hint: 'npm test shows the failures',
    };
  },
};

export const checks = [
  seeded(
    'rate limiter: the forgetful-client test passes',
    'rate',
    `npx vitest run ${TEST_FILE}; fix app/src/rate-limit.ts, not the test`,
  ),
  seeded(
    'reminders: the overdue-list test passes',
    'overdue',
    `npx vitest run ${TEST_FILE}; fix app/src/reminders.ts, not the test`,
  ),
  startTestsUnchanged(TAG),
  replicationRuns,
  annotated,
  hasBlock,
  sameFigures,
  hygiene,
  otherTests,
];
