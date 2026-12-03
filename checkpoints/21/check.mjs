// Checkpoint 21: the triage agent as a service (docs/specs/triage-service.md).
// Two twins, TypeScript (agents/ts/src/service, flag --ts) and Python
// (agents/py/shoal_agents/service, flag --py); without a flag both run. One
// black-box suite (service.accept.ts) starts each twin's command line, and
// the agent step is replayed from fixtures/recorded/ch21. No check calls a
// model, reads a key, opens a real pull request or listens on anything but
// the loopback address. The container files and the live code are read, not
// run.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { leverageRuns } from '../lib/guards.mjs';
import { runVitest } from '../lib/vitest.mjs';
import {
  composeProblems,
  dockerfileProblems,
  dockerignoreProblems,
  liveProblems,
  recordingProblems,
} from './rules.mjs';

export const title = 'End-to-end dry run against recorded responses';
export const flags = ['ts', 'py'];

const TAG = 'ch21-start';
const SPEC = 'docs/specs/triage-service.md';
const CONFIG = 'checkpoints/vitest.config.mjs';
const SUITE = 'checkpoints/21/service.accept.ts';
const RECORDED = 'fixtures/recorded/ch21';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

// Each group is one describe block of the suite, named "<lang> <describe>".
const GROUPS = [
  {
    key: 'signatures',
    min: 10,
    label: 'bad and stale signatures are rejected; a rejected id is not used up',
    hint: `${SPEC}, "intake" (signature, the delivery id is the signed one)`,
  },
  {
    key: 'idempotency',
    min: 6,
    label: 'one delivery sent twice makes one job',
    hint: `${SPEC}, "intake" (idempotency)`,
  },
  {
    key: 'retry',
    min: 6,
    label: 'a failing step is retried with backoff, then dead',
    hint: `${SPEC}, "work --once" (the last step)`,
  },
  {
    key: 'kill',
    min: 5,
    label: 'the kill switch holds jobs and writes nothing',
    hint: `${SPEC}, "work --once" (1) and "kill and status"`,
  },
  {
    key: 'cost',
    min: 4,
    label: 'the cost envelope holds jobs once the day has spent it',
    hint: `${SPEC}, "work --once" (2) and "kill and status"`,
  },
  {
    key: 'gates',
    min: 9,
    label: 'the comment waits for every check; labels always wait for a person',
    hint: `${SPEC}, "The job" (4 to 6) and "The service's own check"`,
  },
  {
    key: 'dry run',
    min: 2,
    label: 'dry run: webhook to comment, labels pending, a trace id on every line, serve',
    hint: `${SPEC}, "The log" and "serve"`,
  },
  {
    key: 'bundle',
    min: 9,
    label: 'draft pull request bundle: the patch applies in a worktree and passes its gate',
    hint: `${SPEC}, "Draft pull request"`,
  },
];

const LANGS = {
  ts: {
    name: 'TypeScript',
    dir: 'agents/ts/src/service',
    ext: /\.ts$/,
    install: 'npm ci',
  },
  py: {
    name: 'Python',
    dir: 'agents/py/shoal_agents/service',
    ext: /\.py$/,
  },
};

// The suite runs once per twin; SHOAL_SERVICE_TWINS picks the twin.
function suiteRun(ctx, lang) {
  const key = `suite-${lang}`;
  if (!ctx.cache.has(key)) {
    const before = process.env.SHOAL_SERVICE_TWINS;
    process.env.SHOAL_SERVICE_TWINS = lang;
    try {
      ctx.cache.set(key, runVitest(ctx.root, [SUITE], { config: CONFIG }));
    } finally {
      if (before === undefined) delete process.env.SHOAL_SERVICE_TWINS;
      else process.env.SHOAL_SERVICE_TWINS = before;
    }
  }
  return ctx.cache.get(key);
}

function groupCheck(lang, g) {
  const L = LANGS[lang];
  const prefix = `${lang} ${g.key} `;
  return {
    flag: lang,
    name: `${L.name} ${g.label}`,
    run(ctx) {
      const result = suiteRun(ctx, lang);
      if (!result.ok) return { ok: false, detail: result.error, hint: g.hint };
      const tests = result.tests.filter((t) => t.name.startsWith(prefix));
      if (tests.length < g.min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${g.min} tests ran`,
          hint: `npx vitest run --config ${CONFIG} ${SUITE}`,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          first(failed.map((t) => t.name.slice(prefix.length))),
        hint: g.hint,
      };
    },
  };
}

function sourceFiles(root, lang) {
  const L = LANGS[lang];
  const dir = join(root, L.dir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && L.ext.test(e.name))
    .map((e) => ({ path: `${L.dir}/${e.name}`, text: readFileSync(join(dir, e.name), 'utf8') }));
}

function liveCheck(lang) {
  const L = LANGS[lang];
  return {
    flag: lang,
    name: `${L.name} live path: model from config, a capped call, no key in the code`,
    run(ctx) {
      const files = sourceFiles(ctx.root, lang);
      const problems = liveProblems(lang, files);
      if (problems.length === 0) return { ok: true, detail: `${files.length} files read` };
      return { ok: false, detail: first(problems), hint: `${SPEC}, "The agent step"` };
    },
  };
}

function readText(ctx, rel) {
  const file = join(ctx.root, rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

const container = {
  name: 'container files: non-root user, no secret in the image, a health check',
  run(ctx) {
    const problems = [];
    const rules = [
      ['agents/Dockerfile', dockerfileProblems],
      ['agents/compose.yaml', composeProblems],
      ['agents/Dockerfile.dockerignore', dockerignoreProblems],
    ];
    for (const [rel, rule] of rules) {
      const text = readText(ctx, rel);
      if (text === null) problems.push(`${rel} does not exist`);
      else problems.push(...rule(text).map((p) => `${rel}: ${p}`));
    }
    if (problems.length === 0) return { ok: true, detail: 'Dockerfile, compose.yaml, ignore file' };
    return { ok: false, detail: first(problems), hint: `${SPEC}, "Details the checkpoint reads"` };
  },
};

const recordings = {
  name: 'recordings: six results and one fix draft, valid metadata, nothing secret',
  run(ctx) {
    const dir = join(ctx.root, RECORDED);
    const files = {};
    for (const name of existsSync(dir) ? readdirSync(dir) : []) {
      if (/\.(json|diff)$/.test(name)) files[name] = readFileSync(join(dir, name), 'utf8');
    }
    const problems = recordingProblems(files);
    if (problems.length === 0) return { ok: true, detail: `${Object.keys(files).length} files` };
    return { ok: false, detail: first(problems), hint: `${RECORDED}/README.md` };
  },
};

export const checks = [
  ...['ts', 'py'].flatMap((lang) => [
    ...GROUPS.map((g) => groupCheck(lang, g)),
    liveCheck(lang),
  ]),
  container,
  recordings,
  {
    ...leverageRuns({
      tag: TAG,
      task: 'service',
      min: 2,
      hint:
        'log each run with leverage start and stop, with the word service in ' +
        'the task name (one per twin is enough)',
    }),
    name: 'Leverage Log: two service runs logged',
  },
];
