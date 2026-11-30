// Checkpoint 12: Shoal's MCP server, its contract client and its project
// config (docs/specs/mcp.md). No check starts Claude Code or a model. Checks
// 1 to 6 run the hidden acceptance tests (mcp.accept.ts), which start the
// server over stdio with the official SDK client, the way any MCP client
// would. Check 7 runs the reader's contract client twice: against the
// reader's server, where it must pass, and against a deliberately broken
// server, where it must fail. Check 8 vets .mcp.json as a file. The rest
// guard how the work was done and read the Leverage Log.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appTestsPass,
  qualifyingRuns,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { judgeClean, judgeLeaky } from './contract.mjs';
import { judgeChannelRuns } from './log.mjs';
import { parseMcpConfig, vetConfig } from './mcp-config.mjs';

export const title = 'Server contract tests pass through the scripted client';
export const flags = [];

const TAG = 'ch12-start';
const SPEC = 'docs/specs/mcp.md';
const SERVER = 'mcp/src/server.ts';
const CLIENT = 'mcp/src/client.ts';
const CONFIG_FILE = '.mcp.json';
const ACCEPT = 'checkpoints/12/mcp.accept.ts';
const LEAKY = 'checkpoints/12/leaky-server.mjs';
const VITEST_CONFIG = 'checkpoints/vitest.config.mjs';

function acceptance(ctx) {
  if (!ctx.cache.has('acceptance')) {
    ctx.cache.set(
      'acceptance',
      runVitest(ctx.root, [ACCEPT], { config: VITEST_CONFIG }),
    );
  }
  return ctx.cache.get('acceptance');
}

// Every acceptance test in `group` must pass.
function contract(name, group, hint) {
  return {
    name,
    run(ctx) {
      if (!existsSync(join(ctx.root, SERVER))) {
        return {
          ok: false,
          detail: `there is no ${SERVER}`,
          hint: `${SPEC} gives the tools and their contract; build the server there`,
        };
      }
      const result = acceptance(ctx);
      if (!result.ok) return { ok: false, detail: result.error };
      const cases = result.tests.filter((t) => t.name.startsWith(`${group} `));
      const failed = cases.filter((t) => t.status !== 'passed');
      if (cases.length === 0) {
        return {
          ok: false,
          detail: 'no acceptance test ran',
          hint: `git checkout ${TAG} -- ${ACCEPT}`,
        };
      }
      if (failed.length === 0)
        return { ok: true, detail: `${cases.length} contract tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${cases.length} contract tests fail: ` +
          failed
            .slice(0, 3)
            .map((t) => t.name.slice(group.length + 1))
            .join('; '),
        hint,
      };
    },
  };
}

function runClient(ctx, server) {
  const env = { ...process.env, SHOAL_QUIET: '1' };
  delete env.SHOAL_MCP_ALLOW_WRITES;
  if (server) env.SHOAL_MCP_SERVER = server;
  else delete env.SHOAL_MCP_SERVER;
  const run = spawnSync(process.execPath, ['--import', 'tsx', CLIENT], {
    cwd: ctx.root,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: run.status, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
}

const client = {
  name: 'mcp:contract passes on your server and fails on a broken one',
  run(ctx) {
    if (!existsSync(join(ctx.root, CLIENT))) {
      return {
        ok: false,
        detail: `there is no ${CLIENT}`,
        hint: `${SPEC}, "The contract client", gives what it runs and the report it prints`,
      };
    }
    if (!existsSync(join(ctx.root, SERVER))) {
      return { ok: false, detail: `there is no ${SERVER} for the client to check` };
    }
    const clean = judgeClean(runClient(ctx, null));
    const leaky = judgeLeaky(runClient(ctx, LEAKY));
    if (clean.ok && leaky.ok) {
      return {
        ok: true,
        detail: `${clean.calls} calls, no breach; ${leaky.breaches} breaches found in ${LEAKY}`,
      };
    }
    return {
      ok: false,
      detail: [...clean.problems, ...leaky.problems].slice(0, 3).join('; '),
      hint:
        'npm run mcp:contract; to see the broken case, set SHOAL_MCP_SERVER to ' +
        `${LEAKY} for one run`,
    };
  },
};

const config = {
  name: ".mcp.json starts Shoal's server, writes off, no secrets",
  run(ctx) {
    const file = join(ctx.root, CONFIG_FILE);
    if (!existsSync(file)) {
      return {
        ok: false,
        detail: `there is no ${CONFIG_FILE}`,
        hint: `${SPEC}, "Connecting it", gives the entry; put the file at the repository root`,
      };
    }
    const parsed = parseMcpConfig(readFileSync(file, 'utf8'));
    if (!parsed.ok)
      return { ok: false, detail: `${CONFIG_FILE} is ${parsed.error}` };
    const vet = vetConfig(parsed.value);
    const problems = [...vet.problems];
    if (vet.own.length === 0) {
      problems.push(
        `no entry starts ${SERVER} with node by a path inside the repository`,
      );
    }
    problems.push(...vet.findings.map((f) => `${f.id}: ${f.detail}`));
    if (problems.length === 0) {
      return {
        ok: true,
        detail: `${vet.own.join(', ')}: node ${SERVER}; writes off`,
      };
    }
    return {
      ok: false,
      detail: problems.slice(0, 3).join('; '),
      hint:
        "the committed file holds only Shoal's own server, with no env secrets, no " +
        'headers and no SHOAL_MCP_ALLOW_WRITES; turn writes on in your shell instead',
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

function tagTime(ctx, tag) {
  if (!tagExists(ctx.root, tag)) return null;
  const run = ctx.exec('git', ['log', '-1', '--format=%cI', tag]);
  const time = Date.parse(run.stdout.trim());
  return run.status === 0 && !Number.isNaN(time) ? time : null;
}

const logged = {
  name: 'Leverage Log: the same task through MCP and through the CLI',
  run(ctx) {
    const log = ctx.leverageEntries();
    const repo = ctx.repoName();
    const since = tagTime(ctx, TAG);
    const runs = qualifyingRuns(log.entries, {
      repos: ['shoal', repo],
      task: '',
      modes: ['hand', 'assisted', 'delegated'],
      since,
    });
    const verdict = judgeChannelRuns(runs);
    const note = since === null ? `; no ${TAG} tag here, so any date counts` : '';
    if (verdict.ok) {
      return {
        ok: true,
        detail: `${verdict.mcp} MCP run(s), ${verdict.cli} CLI run(s)${note}`,
      };
    }
    return {
      ok: false,
      detail:
        `found ${verdict.mcp} entries with the word mcp and ${verdict.cli} with ` +
        `the word cli in the task, for repo shoal or ${repo}` +
        `${since === null ? '' : ` since ${TAG}`} in ${log.path}` +
        (log.exists ? '' : ' (the file does not exist yet)') +
        note,
      hint:
        'do one task twice and log each run with the channel in its name ' +
        '(leverage start "Find duplicates via MCP" ..., then "... via CLI")',
    };
  },
};

export const checks = [
  contract(
    'tools/list without the flag: only the two read tools',
    'accept: list without writes',
    'register add_comment only when SHOAL_MCP_ALLOW_WRITES is exactly "1"',
  ),
  contract(
    'tools/list with the flag: three tools, add_comment not read-only',
    'accept: list with writes',
    'annotations: readOnlyHint false on add_comment, true on the read tools',
  ),
  contract(
    'search_issues: limit, shape, empty result, hostile query',
    'accept: search_issues',
    `${SPEC}, "search_issues", gives the limits and the result shape`,
  ),
  contract(
    'get_issue: shape, untrusted marker, teaching error',
    'accept: get_issue',
    `${SPEC}, "get_issue", gives the JSON and the error text`,
  ),
  contract(
    'add_comment: absent without the flag, works with it, bounded',
    'accept: add_comment',
    `${SPEC}, "add_comment", gives the gate and the limits`,
  ),
  contract(
    'hostile issue comes back as data; nothing else changes',
    'accept: hostile issue',
    'return the body unchanged inside the JSON; the server never acts on issue text',
  ),
  client,
  config,
  typecheck,
  startTestsUnchanged(TAG),
  appTestsPass(),
  logged,
];
