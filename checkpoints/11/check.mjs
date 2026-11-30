// Checkpoint 11: a read-only reviewer subagent and the delegation drill
// (docs/specs/reviewer.md). The agent file is validated as a file; whether
// Claude Code delegates to it, and what it finds, only a session shows, so
// that is the reader's observation on the drill worksheet, which is only
// checked for being filled in. Two checks cover the seeded concurrency bugs
// in app/src/bulk.ts (the colocated test and the hidden acceptance tests),
// two guard the tests and the rest of the suite, and the last reads the
// Leverage Log.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { qualifyingRuns, startTestsUnchanged } from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { AGENT_FILE, checkAgentText, checkBrief, checkReadOnly } from './agent.mjs';
import { checkDrill } from './drill.mjs';
import { judgeDrillRuns } from './log.mjs';

export const title = 'Agent file valid; tool list read-only';
export const flags = [];

const TAG = 'ch11-start';
const SPEC = 'docs/specs/reviewer.md';
const WORKSHEET = 'ch11-drill.md';
const TEST_FILE = 'app/src/bulk.test.ts';
const ACCEPT = 'checkpoints/11/bulk.accept.ts';
const CONFIG = 'checkpoints/vitest.config.mjs';

// The two seeded tests, by full name (describe and test).
export const SEEDED = {
  import: 'bulk import creates an issue once when a batch repeats its title',
  label: 'bulk label never gives an issue more than ten labels in one call',
};

const posix = (path) => path.split('\\').join('/');

function agent(ctx) {
  if (!ctx.cache.has('agent')) {
    const file = join(ctx.root, AGENT_FILE);
    ctx.cache.set(
      'agent',
      existsSync(file) ? checkAgentText(readFileSync(file, 'utf8')) : null,
    );
  }
  return ctx.cache.get('agent');
}

function noAgent() {
  return {
    ok: false,
    detail: `there is no ${AGENT_FILE}`,
    hint: `${SPEC} gives the frontmatter and the brief; write the file there`,
  };
}

const agentParses = {
  name: 'agent file parses',
  run(ctx) {
    const result = agent(ctx);
    if (result === null) return noAgent();
    if (result.ok) {
      return { ok: true, detail: `${AGENT_FILE}: name ${result.data.name}` };
    }
    return {
      ok: false,
      detail: `${AGENT_FILE}: ${result.problems.join('; ')}`,
      hint: `frontmatter between --- lines with name and description (${SPEC})`,
    };
  },
};

const readOnly = {
  name: 'tool list is explicit and read-only',
  run(ctx) {
    const result = agent(ctx);
    if (result === null) return noAgent();
    if (result.data === null) {
      return { ok: false, detail: 'no frontmatter to read yet', hint: SPEC };
    }
    const tools = checkReadOnly(result.data);
    if (tools.ok) {
      const model = result.data.model ?? 'not set (inherits)';
      return {
        ok: true,
        detail: `tools: ${tools.tools.join(', ')}; model: ${model}`,
      };
    }
    return {
      ok: false,
      detail: tools.problems.join('; '),
      hint: 'list the tools by name, read and search only: tools: Read, Grep, Glob',
    };
  },
};

const brief = {
  name: 'body has the review brief and finding format',
  run(ctx) {
    const result = agent(ctx);
    if (result === null) return noAgent();
    if (result.data === null) {
      return { ok: false, detail: 'no frontmatter, so no body yet', hint: SPEC };
    }
    const found = checkBrief(result.body);
    if (found.ok) return { ok: true, detail: found.found.join('; ') };
    return {
      ok: false,
      detail: found.problems.join('; '),
      hint: `${SPEC}, "The brief", lists the three things the body must say`,
    };
  },
};

function suite(ctx) {
  if (!ctx.cache.has('suite')) ctx.cache.set('suite', runVitest(ctx.root, []));
  return ctx.cache.get('suite');
}

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    ctx.cache.set('acceptance', runVitest(ctx.root, [ACCEPT], { config: CONFIG }));
  }
  return ctx.cache.get('acceptance');
}

// The seeded test `full` must pass in bulk.test.ts, and every acceptance
// test under `group` with it.
function seeded(name, full, group) {
  return {
    name,
    run(ctx) {
      const all = suite(ctx);
      if (!all.ok) return { ok: false, detail: all.error };
      const mine = all.tests.find(
        (t) => posix(t.file).endsWith(TEST_FILE) && t.name === full,
      );
      if (!mine) {
        return {
          ok: false,
          detail: `the test "${full}" did not run`,
          hint: `git checkout ${TAG} -- ${TEST_FILE}`,
        };
      }
      const accept = acceptance(ctx);
      if (!accept.ok) return { ok: false, detail: accept.error };
      const cases = accept.tests.filter((t) => t.name.startsWith(`${group} `));
      const failed = cases.filter((t) => t.status !== 'passed');
      const problems = [];
      if (mine.status !== 'passed') problems.push(`${TEST_FILE} still fails`);
      if (cases.length === 0) problems.push('no acceptance test ran');
      if (failed.length > 0) {
        problems.push(
          `${failed.length} of ${cases.length} acceptance tests fail: ` +
            failed
              .slice(0, 2)
              .map((t) => t.name.slice(group.length + 1))
              .join(', '),
        );
      }
      if (problems.length === 0) {
        return {
          ok: true,
          detail: `1 seeded test and ${cases.length} acceptance tests`,
        };
      }
      return {
        ok: false,
        detail: problems.join('; '),
        hint: `npx vitest run ${TEST_FILE}; fix app/src/bulk.ts, not the test`,
      };
    },
  };
}

// Every app test except the two seeded ones (checks 4 and 5).
const otherTests = {
  name: 'existing app tests pass',
  run(ctx) {
    const all = suite(ctx);
    if (!all.ok) return { ok: false, detail: all.error };
    const seededNames = Object.values(SEEDED);
    const rest = all.tests.filter(
      (t) => !(posix(t.file).endsWith(TEST_FILE) && seededNames.includes(t.name)),
    );
    if (rest.length === 0) return { ok: false, detail: 'Vitest ran no tests' };
    const failed = rest.filter((t) => t.status === 'failed');
    if (failed.length === 0) {
      return {
        ok: true,
        detail: `${rest.length} tests besides the two seeded ones`,
      };
    }
    return {
      ok: false,
      detail:
        `${failed.length} failed: ` +
        failed
          .slice(0, 3)
          .map((t) => t.name)
          .join(', '),
      hint: 'npm test shows the failures',
    };
  },
};

const worksheet = {
  name: 'drill worksheet filled in',
  run(ctx) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    if (!sheet) {
      return {
        ok: false,
        detail: `there is no worksheets/${WORKSHEET}`,
        hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
      };
    }
    const result = checkDrill(sheet.text);
    if (result.ok) {
      return {
        ok: true,
        detail:
          `${sheet.path}: run A ${result.scores.A} of 3, run B ${result.scores.B} ` +
          `of 3, ${result.rows} findings compared`,
      };
    }
    return {
      ok: false,
      detail:
        `${sheet.path}: ${result.problems.slice(0, 3).join('; ')}` +
        (result.problems.length > 3 ? '; ...' : ''),
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/ and fill it in after ` +
        'each run and the review',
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
  name: 'Leverage Log: two concurrency runs, one delegated and one your own',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const runs = qualifyingRuns(log.entries, {
      repos: ['shoal', repo],
      task: 'concurrency',
      modes: ['hand', 'assisted', 'delegated'],
      since,
    });
    const verdict = judgeDrillRuns(runs);
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    if (verdict.ok) {
      return {
        ok: true,
        detail:
          `${verdict.runs} runs: ${verdict.delegated} delegated, ` +
          `${verdict.own} by hand or assisted${note}`,
      };
    }
    return {
      ok: false,
      detail:
        `found ${verdict.runs} entries with "concurrency" in the task ` +
        `(${verdict.delegated} delegated, ${verdict.own} by hand or assisted), ` +
        `for repo shoal or ${repo}` +
        `${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        (log.exists ? '' : ' (the file does not exist yet)') +
        note,
      hint:
        'log run A as delegated and run B as hand or assisted, with the word ' +
        'concurrency in each task name (leverage start "Concurrency run A" ...)',
    };
  },
};

export const checks = [
  agentParses,
  readOnly,
  brief,
  seeded(
    'bulk import: a repeated title is created once',
    SEEDED.import,
    'accept: bulk import',
  ),
  seeded(
    'bulk label: no issue passes ten labels',
    SEEDED.label,
    'accept: bulk label',
  ),
  startTestsUnchanged(TAG),
  otherTests,
  worksheet,
  logged,
];
