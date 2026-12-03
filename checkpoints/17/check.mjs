// Checkpoint 17: shoal-explain, the first agent (docs/specs/explain.md).
// Two twins, TypeScript (agents/ts, flag --ts) and Python (agents/py, flag
// --py). Without a flag both run. Each is checked against recorded runs
// (fixtures/recorded/ch17/) through its public functions and its command
// line; no check starts Claude Code, calls a model or opens a network
// connection. With --live, one capped real run per language (needs
// ANTHROPIC_API_KEY, honours ANTHROPIC_BASE_URL).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { leverageRuns } from '../lib/guards.mjs';
import { runUnittest } from '../lib/python.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { judgeRecording, missingRecordings, seamProblems } from './recordings.mjs';

export const title = 'Recorded-response run produces the expected shape';
export const flags = ['ts', 'py', 'live'];

const TAG = 'ch17-start';
const SPEC = 'docs/specs/explain.md';
const CONFIG = 'checkpoints/vitest.config.mjs';
const TS_FILE = 'checkpoints/17/explain.accept.ts';
const PY_FILE = 'checkpoints/17/accept_explain.py';
const RECORDED = 'fixtures/recorded/ch17';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') +
  (list.length > n ? `; and ${list.length - n} more` : '');

// Each group is one describe block (TypeScript) or one class (Python).
const GROUPS = {
  options: {
    ts: 'explain options',
    py: 'ExplainOptions',
    min: 7,
    label: 'options: read and search tools only, no bypass, capped, no settings',
    hint: `${SPEC}, "The options"`,
  },
  prompt: {
    ts: 'explain prompt',
    py: 'ExplainPrompt',
    min: 5,
    label: 'prompt: the issue stays inside the data tags, the shape is named',
    hint: `${SPEC}, "The prompt"`,
  },
  good: {
    ts: 'explain replay of the good recording',
    py: 'ExplainReplayGood',
    min: 5,
    label: 'replay of the good recording: schema, real paths, recorded cost',
    hint: `${SPEC}, "The result" and "Consuming the stream"`,
  },
  cut: {
    ts: 'explain replay of the cut-short recording',
    py: 'ExplainReplayCutShort',
    min: 3,
    label: 'replay of the cut-short recording: incomplete, exit 1, nothing invented',
    hint: `${SPEC}, "Consuming the stream"`,
  },
  errors: {
    ts: 'explain replay of the tool-error recording',
    py: 'ExplainReplayToolErrors',
    min: 5,
    label: 'replay of the tool-error recording: aborted after three',
    hint: `${SPEC}, "Consuming the stream"`,
  },
};

const LANGS = {
  ts: {
    name: 'TypeScript',
    flag: 'ts',
    dir: 'agents/ts/src',
    live: 'agents/ts/src/live.ts',
    ext: /\.ts$/,
    sdk: /(?:from\s+|import\s*\(\s*)['"]@anthropic-ai\//,
    env: /process\.env[^;]*ANTHROPIC_API_KEY|ANTHROPIC_API_KEY[^;]*process\.env/s,
    run(ctx) {
      if (!ctx.cache.has('ts')) {
        ctx.cache.set('ts', runVitest(ctx.root, [TS_FILE], { config: CONFIG }));
      }
      return ctx.cache.get('ts');
    },
    name_of: (t) => t.name,
    cmd: (ctx, args) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', 'agents/ts/src/main.ts', ...args],
        {
          cwd: ctx.root,
          encoding: 'utf8',
          timeout: 300_000,
        },
      ),
    install: 'npm install --prefix agents/ts --omit=optional',
  },
  py: {
    name: 'Python',
    flag: 'py',
    dir: 'agents/py/shoal_agents',
    tests: 'agents/py/tests',
    live: 'agents/py/shoal_agents/live.py',
    ext: /\.py$/,
    sdk: /^\s*(?:from|import)\s+claude_agent_sdk\b/m,
    env: /os\.environ[^\n]*ANTHROPIC_API_KEY|ANTHROPIC_API_KEY[^\n]*os\.environ/,
    run(ctx) {
      if (!ctx.cache.has('py')) ctx.cache.set('py', runUnittest(ctx.root, PY_FILE));
      return ctx.cache.get('py');
    },
    name_of: (t) => t.name,
    cmd: (ctx, args) =>
      spawnSync(
        process.execPath,
        ['scripts/py.mjs', '-m', 'shoal_agents', ...args],
        { cwd: ctx.root, encoding: 'utf8', timeout: 300_000 },
      ),
    install: 'python -m pip install ./agents/py[live]',
  },
};

function groupCheck(lang, key) {
  const L = LANGS[lang];
  const g = GROUPS[key];
  return {
    flag: lang,
    name: `${L.name} ${g.label}`,
    run(ctx) {
      const result = L.run(ctx);
      if (!result.ok) return { ok: false, detail: result.error, hint: g.hint };
      const prefix = lang === 'ts' ? `${g[lang]} ` : `${g[lang]}.`;
      const tests = result.tests.filter((t) => L.name_of(t).startsWith(prefix));
      if (tests.length < g.min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${g.min} tests ran`,
          hint:
            lang === 'ts' ? `npx vitest run --config ${CONFIG} ${TS_FILE}` : g.hint,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          first(failed.map((t) => L.name_of(t).slice(prefix.length))),
        hint: g.hint,
      };
    },
  };
}

function listFiles(root, rel, ext) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && ext.test(e.name))
    .map((e) => ({
      path: `${rel}/${e.name}`,
      text: readFileSync(join(dir, e.name), 'utf8'),
    }));
}

function seamCheck(lang) {
  const L = LANGS[lang];
  return {
    flag: lang,
    name: `${L.name} live: the only SDK import, no model id, no key, key from the environment`,
    run(ctx) {
      const files = [
        ...listFiles(ctx.root, L.dir, L.ext),
        ...(L.tests ? listFiles(ctx.root, L.tests, L.ext) : []),
      ];
      const problems = seamProblems({ files, live: L.live, sdk: L.sdk, env: L.env });
      if (problems.length === 0) {
        return { ok: true, detail: `${files.length} files read` };
      }
      return { ok: false, detail: first(problems), hint: `${SPEC}, "The seam"` };
    },
  };
}

const recordings = {
  name: 'recordings: valid metadata, nothing secret in them',
  run(ctx) {
    const dir = join(ctx.root, RECORDED);
    const files = existsSync(dir) ? readdirSync(dir) : [];
    const problems = missingRecordings(files).map(
      (f) => `${RECORDED}/${f} is missing`,
    );
    for (const file of files.filter((f) => f.endsWith('.jsonl'))) {
      const base = file.replace(/\.jsonl$/, '');
      const metaFile = join(dir, `${base}.meta.json`);
      problems.push(
        ...judgeRecording(
          base,
          readFileSync(join(dir, file), 'utf8'),
          existsSync(metaFile) ? readFileSync(metaFile, 'utf8') : '',
        ),
      );
    }
    if (problems.length === 0) {
      return {
        ok: true,
        detail: `${files.filter((f) => f.endsWith('.jsonl')).length} recordings`,
      };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: 'git checkout ch17-start -- fixtures/recorded/ch17',
    };
  },
};

// With --live: one real, capped run of the reader's own command line.
function liveCheck(lang) {
  const L = LANGS[lang];
  return {
    flag: lang,
    requires: 'live',
    name: `${L.name} live: one capped real run returns a valid result`,
    run(ctx) {
      const run = L.cmd(ctx, [
        '12',
        '--live',
        '--max-turns',
        '12',
        '--budget-usd',
        '0.25',
      ]);
      let result = null;
      try {
        result = JSON.parse(run.stdout);
      } catch {
        const why = `${run.stderr ?? ''}`.trim().split(/\r?\n/).slice(-2).join(' ');
        return {
          ok: false,
          detail: `exit ${run.status}, no JSON on stdout: ${why}`,
          hint: `the SDK needs installing for --live: ${L.install}`,
        };
      }
      const schema = JSON.parse(
        readFileSync(
          join(ctx.root, 'agents/schemas/explain-result.schema.json'),
          'utf8',
        ),
      );
      const validate = new Ajv({ allErrors: true }).compile(schema);
      if (!validate(result)) {
        const e = validate.errors[0];
        return { ok: false, detail: `${e.instancePath || '(root)'} ${e.message}` };
      }
      const missing = result.likely_files.filter(
        (f) => !existsSync(join(ctx.root, f.path)),
      );
      if (result.status !== 'ok' || missing.length > 0) {
        return {
          ok: false,
          detail:
            result.status !== 'ok'
              ? `status ${result.status}: ${result.reason ?? ''}`
              : `files that do not exist: ${missing.map((f) => f.path).join(', ')}`,
        };
      }
      return {
        ok: true,
        detail: `USD ${result.cost.usd}, ${result.cost.turns} turns`,
      };
    },
  };
}

// The runner stops here when --live is asked for and there is no key.
export function preflight(ctx) {
  if (ctx.flags.live && !process.env.ANTHROPIC_API_KEY) {
    return '--live needs ANTHROPIC_API_KEY in the environment (a key, or the budget proxy)';
  }
  return null;
}

const perLanguage = (lang) => [
  ...Object.keys(GROUPS).map((key) => groupCheck(lang, key)),
  seamCheck(lang),
  liveCheck(lang),
];

export const checks = [
  ...perLanguage('ts'),
  ...perLanguage('py'),
  recordings,
  {
    ...leverageRuns({
      tag: TAG,
      task: 'explain',
      min: 2,
      hint:
        'log each run with leverage start and stop, with the word explain in ' +
        'the task name (one per language is enough)',
    }),
    name: 'Leverage Log: two explain runs logged',
  },
];
