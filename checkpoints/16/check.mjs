// Checkpoint 16: signed outbound webhooks built from a long spec over
// several sessions (docs/specs/webhooks.md, docs/specs/long-run.md), and
// the unattended backlog loop (docs/specs/backlog-loop.md).
//
// The webhook suites run hidden acceptance tests through Shoal's public
// entry points. The progress file is read and every test it names is run.
// The loop is run with a fake agent (fake-agent.mjs) in temporary clones,
// never in your checkout, with SHOAL_DEVCONTAINER=1 set for the child only;
// the fake agent needs no model, no key and no network. What the loop did
// overnight on your own machine is yours to review and log.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appTestsPass,
  qualifyingRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { findTest, runVitest } from '../lib/vitest.mjs';
import {
  LOOP,
  collectFacts,
  fakeAgent,
  makeClone,
  quickGate,
  removeClone,
  runLoop,
  snapshot,
  testGate,
} from './loop-run.mjs';
import {
  MAIN_TASKS,
  STOP_CASES,
  backlogText,
  judgeAgentCommand,
  judgeMain,
  judgeStop,
} from './loop.test-cases.mjs';
import { checkProgress } from './progress.mjs';

export const title = 'Signature and retry tests pass';
export const flags = [];

const TAG = 'ch16-start';
const CONFIG = 'checkpoints/vitest.config.mjs';
const ACCEPT = 'checkpoints/16/webhooks.accept.ts';
const SPEC = 'docs/specs/webhooks.md';
const PROGRESS = 'docs/progress/webhooks.json';
const LOOP_SPEC = 'docs/specs/backlog-loop.md';

function acceptance(ctx) {
  if (!ctx.cache.has('accept')) {
    ctx.cache.set('accept', runVitest(ctx.root, [ACCEPT], { config: CONFIG }));
  }
  return ctx.cache.get('accept');
}

function suite(name, min) {
  return {
    name: `suite: ${name}`,
    run(ctx) {
      const result = acceptance(ctx);
      const hint = `${SPEC} states each rule; npx vitest run --config ${CONFIG} ${ACCEPT}`;
      if (!result.ok) return { ok: false, detail: result.error, hint };
      const tests = result.tests.filter((t) => t.name.startsWith(`${name} `));
      if (tests.length < min) {
        return { ok: false, detail: `only ${tests.length} of ${min} tests ran`, hint };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          failed
            .slice(0, 3)
            .map((t) => t.name.slice(name.length + 1))
            .join(', '),
        hint,
      };
    },
  };
}

const progress = {
  name: 'progress file: every feature done and tested, three or more sessions',
  run(ctx) {
    const file = join(ctx.root, PROGRESS);
    const hint = `docs/specs/long-run.md gives the format; keep ${PROGRESS} as you go`;
    if (!existsSync(file)) {
      return { ok: false, detail: `there is no ${PROGRESS} yet`, hint };
    }
    let data;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      return { ok: false, detail: `${PROGRESS}: ${err.message}`, hint };
    }
    const { problems, tests } = checkProgress(data);
    const missing = [...new Set(tests.map((t) => t.file))].filter(
      (f) => !existsSync(join(ctx.root, f)),
    );
    for (const f of missing) problems.push(`${f} does not exist`);
    const files = [...new Set(tests.map((t) => t.file))].filter((f) => !missing.includes(f));
    if (files.length > 0) {
      const result = runVitest(ctx.root, files);
      if (!result.ok) problems.push(result.error);
      else {
        for (const t of tests) {
          if (missing.includes(t.file)) continue;
          const found = findTest(result, t.name);
          if (!found) problems.push(`${t.id}: no test "${t.name}" in ${t.file}`);
          else if (found.status !== 'passed') problems.push(`${t.id}: "${t.name}" ${found.status}`);
        }
      }
    }
    if (problems.length === 0) {
      return {
        ok: true,
        detail: `${data.features.length} features, ${data.sessions.length} sessions`,
      };
    }
    return {
      ok: false,
      detail: problems.slice(0, 3).join('; ') + (problems.length > 3 ? `; and ${problems.length - 3} more` : ''),
      hint,
    };
  },
};

function noLoop(ctx) {
  if (existsSync(join(ctx.root, LOOP))) return null;
  return {
    ok: false,
    detail: `there is no ${LOOP.replace(/\\/g, '/')} yet`,
    hint: `${LOOP_SPEC} says what it does`,
  };
}

function inClone(ctx, tasks, options, body) {
  const clone = makeClone(ctx.root, backlogText(tasks), options);
  try {
    return body(clone.repo);
  } finally {
    removeClone(clone);
  }
}

function summary(problems, okDetail, hint) {
  if (problems.length === 0) return { ok: true, detail: okDetail };
  return {
    ok: false,
    detail: problems.slice(0, 3).join('; ') + (problems.length > 3 ? `; and ${problems.length - 3} more` : ''),
    hint,
  };
}

const loopRun = {
  name: 'loop with the fake agent: good task committed, bad one discarded, main untouched',
  run(ctx) {
    const missing = noLoop(ctx);
    if (missing) return missing;
    const problems = inClone(ctx, MAIN_TASKS, {}, (repo) => {
      const before = snapshot(repo);
      const run = runLoop(repo, ['--agent-cmd', fakeAgent(), '--gate-cmd', testGate()]);
      return judgeMain(collectFacts(repo, before, run));
    });
    return summary(
      problems,
      'SH-901 and SH-906 committed, SH-902 discarded, the checkout untouched',
      `${LOOP_SPEC}, "One iteration"; the test backlog is in checkpoints/16/loop.test-cases.mjs`,
    );
  },
};

const loopStops = {
  name: 'loop stop conditions: iteration cap, budget cap, STOP file, two failures',
  run(ctx) {
    const missing = noLoop(ctx);
    if (missing) return missing;
    const problems = [];
    for (const kase of STOP_CASES) {
      problems.push(
        ...inClone(ctx, kase.tasks, { stopFile: kase.stopFile }, (repo) => {
          const before = snapshot(repo);
          const run = runLoop(repo, [
            '--agent-cmd',
            fakeAgent(),
            '--gate-cmd',
            quickGate(),
            ...kase.args,
          ]);
          return judgeStop(kase, collectFacts(repo, before, run));
        }),
      );
    }
    return summary(problems, 'all four stopped where they should', `${LOOP_SPEC}, "Stop conditions"`);
  },
};

const loopSafety = {
  name: 'loop safety: capped default agent, real gate, refuses outside the devcontainer',
  run(ctx) {
    const missing = noLoop(ctx);
    if (missing) return missing;
    const problems = [];
    const shown = ctx.exec(process.execPath, [LOOP, '--print-config']);
    let config = null;
    try {
      config = JSON.parse(shown.stdout);
    } catch {
      problems.push(`--print-config did not print JSON (exit ${shown.status})`);
    }
    if (config) problems.push(...judgeAgentCommand(config));
    problems.push(
      ...inClone(ctx, MAIN_TASKS, {}, (repo) => {
        const found = [];
        const before = snapshot(repo);
        const refused = runLoop(repo, ['--agent-cmd', fakeAgent()], { container: false });
        if (refused.exit !== 2) found.push(`outside the devcontainer it exited ${refused.exit}, not 2`);
        if (!/devcontainer/i.test(refused.stderr)) found.push('the refusal does not name the devcontainer');
        const dry = runLoop(repo, ['--dry-run', '--agent-cmd', fakeAgent()], { container: false });
        if (dry.exit !== 0) found.push(`--dry-run outside the devcontainer exited ${dry.exit}`);
        for (const id of ['SH-901', 'SH-902', 'SH-906']) {
          if (!dry.stdout.includes(id)) found.push(`--dry-run does not list ${id}`);
        }
        for (const id of ['SH-903', 'SH-904', 'SH-905']) {
          if (dry.stdout.includes(id)) found.push(`--dry-run lists ${id}, which is not eligible`);
        }
        const facts = collectFacts(repo, before, dry);
        if (facts.branches.length > 0) found.push(`branches made: ${facts.branches.join(', ')}`);
        if (facts.status !== '' || facts.headAfter !== before.head) found.push('the checkout changed');
        return found;
      }),
    );
    return summary(
      problems,
      'turn and budget caps set, typecheck and tests gate, container guard holds',
      `${LOOP_SPEC}, "The agent command" and "Where it may run"`,
    );
  },
};

function tagTime(ctx, tag) {
  if (!tagExists(ctx.root, tag)) return null;
  const run = ctx.exec('git', ['log', '-1', '--format=%cI', tag]);
  const time = Date.parse(run.stdout.trim());
  return run.status === 0 && !Number.isNaN(time) ? time : null;
}

const logged = {
  name: 'Leverage Log: three webhook runs and one loop review',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const find = (task, modes) =>
      qualifyingRuns(log.entries, { repos: ['shoal', repo], task, modes, since });
    const webhook = find('webhook', ['assisted', 'delegated']).length;
    const review = find('loop review', ['hand', 'assisted', 'delegated']).length;
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    const detail = `${webhook} webhook runs, ${review} loop review${note}`;
    if (webhook >= 3 && review >= 1) return { ok: true, detail };
    return {
      ok: false,
      detail:
        `${detail} (stopped entries for repo shoal or ${repo}` +
        `${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        `${log.exists ? '' : ', which does not exist yet'})`,
      hint:
        'log each webhook session (assisted or delegated, "webhook" in the task) ' +
        'and the morning review as "loop review"',
    };
  },
};

export const checks = [
  suite('webhook signatures', 7),
  suite('webhook delivery', 8),
  suite('webhook API and CLI', 8),
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  progress,
  loopRun,
  loopStops,
  loopSafety,
  logged,
];
