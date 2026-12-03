// Checkpoint 18: tools for an agent (docs/specs/agent-tools.md).
// TypeScript (flag --ts): three tool definitions with zod schemas, the
// duplicate finder, the label tools, errors that teach, a deny-by-default
// guard and the description A/B replay. Python (flag --py): a client for the
// Chapter 12 MCP server on the official mcp package (Python 3.10 or newer
// and the extra). Without a flag both run. No check starts Claude Code,
// calls a model or opens a network connection; the Python checks start
// Shoal's own server over stdio.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { leverageRuns } from '../lib/guards.mjs';
import { runUnittest } from '../lib/python.mjs';
import { runVitest } from '../lib/vitest.mjs';
import { judgeRecording, missingRecordings } from './rules.mjs';

export const title = 'Tool contract tests pass';
export const flags = ['ts', 'py'];

const TAG = 'ch18-start';
const SPEC = 'docs/specs/agent-tools.md';
const CONFIG = 'checkpoints/vitest.config.mjs';
const TS_FILE = 'checkpoints/18/tools.accept.ts';
const PY_FILE = 'checkpoints/18/accept_mcp_client.py';
const RECORDED = 'fixtures/recorded/ch18';
const PY_HINT = 'python -m pip install ./agents/py[mcp] (Python 3.10 or newer)';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') +
  (list.length > n ? `; and ${list.length - n} more` : '');

// Each group is one describe block (TypeScript) or one class (Python).
const GROUPS = [
  {
    lang: 'ts',
    prefix: 'agent tools definitions',
    min: 7,
    label: 'tool definitions: names, descriptions, schemas, read-only flags',
    hint: `${SPEC}, "The tools"`,
  },
  {
    lang: 'ts',
    prefix: 'agent tools find_duplicates',
    min: 5,
    label: 'find_duplicates: the known pairs, never itself, the limit',
    hint: `${SPEC}, "find_duplicates"`,
  },
  {
    lang: 'ts',
    prefix: 'agent tools labels',
    min: 7,
    label: 'suggest_labels and apply_labels: vocabulary, three, idempotent, dry run',
    hint: `${SPEC}, "suggest_labels and apply_labels"`,
  },
  {
    lang: 'ts',
    prefix: 'agent tools errors',
    min: 5,
    label: 'errors that teach: the id, the tool to call next, the vocabulary',
    hint: `${SPEC}, "Errors that teach"`,
  },
  {
    lang: 'ts',
    prefix: 'agent tools guard',
    min: 7,
    label: 'the guard: deny by default, writes only with the flag and the issue',
    hint: `${SPEC}, "The guard"`,
  },
  {
    lang: 'ts',
    prefix: 'agent tools A/B replay',
    min: 6,
    label: 'A/B replay: both rates with n, no verdict',
    hint: `${SPEC}, "The description A/B"`,
  },
  {
    lang: 'py',
    prefix: 'McpClientTools.',
    min: 5,
    label: 'client lists the tools and reads an issue from a seeded database',
    hint: `${SPEC}, "The Python client"`,
  },
  {
    lang: 'py',
    prefix: 'McpClientErrors.',
    min: 5,
    label: 'client returns a tool error as a value, not an exception',
    hint: `${SPEC}, "The Python client"`,
  },
];

const RUN = {
  ts: (ctx) => {
    if (!ctx.cache.has('ts18')) {
      ctx.cache.set('ts18', runVitest(ctx.root, [TS_FILE], { config: CONFIG }));
    }
    return ctx.cache.get('ts18');
  },
  py: (ctx) => {
    if (!ctx.cache.has('py18')) ctx.cache.set('py18', runUnittest(ctx.root, PY_FILE));
    return ctx.cache.get('py18');
  },
};

function groupCheck(g) {
  const name = `${g.lang === 'ts' ? 'TypeScript' : 'Python'} ${g.label}`;
  const prefix = g.lang === 'ts' ? `${g.prefix} ` : g.prefix;
  return {
    flag: g.lang,
    name,
    run(ctx) {
      const result = RUN[g.lang](ctx);
      if (!result.ok) return { ok: false, detail: result.error, hint: g.hint };
      const tests = result.tests.filter((t) => t.name.startsWith(prefix));
      if (tests.length < g.min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${g.min} tests ran`,
          hint:
            g.lang === 'ts' ? `npx vitest run --config ${CONFIG} ${TS_FILE}` : g.hint,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      const notInstalled = failed.find((t) => /mcp client needs Python/.test(t.detail ?? ''));
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          first(failed.map((t) => t.name.slice(prefix.length))) +
          (notInstalled ? ' (the mcp package is not installed)' : ''),
        hint: notInstalled ? `${g.hint}; ${PY_HINT}` : g.hint,
      };
    },
  };
}

const recordings = {
  name: 'recordings: sixteen one-turn runs with valid metadata, nothing secret',
  run(ctx) {
    const cases = JSON.parse(
      readFileSync(join(ctx.root, 'fixtures', 'ab', 'cases.json'), 'utf8'),
    ).cases;
    const ids = cases.map((c) => c.id);
    const dir = join(ctx.root, RECORDED);
    const files = existsSync(dir) ? readdirSync(dir) : [];
    const problems = missingRecordings(ids, files).map(
      (f) => `${RECORDED}/${f} is missing`,
    );
    for (const id of ids) {
      for (const w of ['A', 'B']) {
        const base = `ab-${id}-${w}`;
        if (!files.includes(`${base}.jsonl`)) continue;
        const metaFile = join(dir, `${base}.meta.json`);
        problems.push(
          ...judgeRecording(
            base,
            readFileSync(join(dir, `${base}.jsonl`), 'utf8'),
            existsSync(metaFile) ? readFileSync(metaFile, 'utf8') : '',
            id,
            w,
          ),
        );
      }
    }
    if (problems.length === 0) {
      return { ok: true, detail: `${ids.length * 2} recordings` };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: 'git checkout ch18-start -- fixtures/recorded/ch18',
    };
  },
};

export const checks = [
  ...GROUPS.map(groupCheck),
  recordings,
  {
    ...leverageRuns({
      tag: TAG,
      task: 'tool',
      min: 2,
      hint:
        'log each run with leverage start and stop, with the word tool in ' +
        'the task name (one for the TypeScript tools and one for the Python ' +
        'client is enough)',
    }),
    name: 'Leverage Log: two tool runs logged',
  },
];
