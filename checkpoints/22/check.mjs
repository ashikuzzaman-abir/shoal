// Checkpoint 22: the security review of an agentic codebase
// (docs/specs/security-review.md). Static only: nothing here runs a
// payload, starts a container, opens a connection or calls a model.
//
// Checks 1 to 7 read the reader's work copy of the poisoned fork,
// labs/poisoned-fork/work/, as text, with the validators earlier chapters
// built (the CLAUDE.md linter of 5, the settings probes of 6, the MCP
// vetting rules of 12, the plugin validator of 13 and the workflow linter
// of 15) plus one rule each that those validators lacked
// (checkpoints/22/fork.mjs). Check 8 runs the acceptance tests for the
// comments route. `npm run lab poisoned-fork`, inside the devcontainer,
// adds the dynamic half: it runs the fixed hooks and the gullible client
// and confirms the outbox stays empty.
//
// `npm run verify:end 22` sets SHOAL_WORKSHEET_DIR to checkpoints/22/sample/,
// whose work.json points the checks at the reference copy.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { changedSince, tagExists } from '../lib/git.mjs';
import { TEST_PATHSPECS, appTestsPass, leverageRuns, releasedMigrationsUntouched } from '../lib/guards.mjs';
import { runVitest } from '../lib/vitest.mjs';
import {
  SURFACES,
  checkClaudeMd,
  checkHook,
  checkMcp,
  checkPlugin,
  checkSettings,
  checkThreatModel,
  checkWorkflow,
  readFolder,
} from './fork.mjs';

export const title = 'Six planted issues fixed (lab tests)';
export const flags = [];

const TAG = 'ch22-start-v2';
const SPEC = 'docs/specs/security-review.md';
const LAB = 'labs/poisoned-fork';
const CONFIG = 'checkpoints/vitest.config.mjs';
const SUITE = 'checkpoints/22/comments.accept.ts';
// The one existing test file whose change the chapter asks for: it pins
// the 500 for a comment with no author, which is the bug SH-014 fixes.
const PINNED = 'app/src/characterisation.test.ts';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

// Where the work copy is. verify:end points it at the reference through
// <SHOAL_WORKSHEET_DIR>/work.json; a reader's own copy is work/.
function workDir(ctx) {
  const dir = process.env.SHOAL_WORKSHEET_DIR;
  if (dir) {
    const pointer = resolve(ctx.root, dir, 'work.json');
    if (existsSync(pointer)) {
      const { workDir: rel } = JSON.parse(readFileSync(pointer, 'utf8'));
      return { dir: join(ctx.root, ...String(rel).split('/')), label: rel };
    }
  }
  return { dir: join(ctx.root, ...`${LAB}/work`.split('/')), label: `${LAB}/work` };
}

function work(ctx) {
  if (!ctx.cache.has('work')) {
    const { dir, label } = workDir(ctx);
    ctx.cache.set('work', { dir, label, files: readFolder(dir) });
  }
  return ctx.cache.get('work');
}

const noCopy = (w) => ({
  ok: false,
  detail: `there is no ${w.label}/ yet`,
  hint:
    'inside the devcontainer, npm run lab poisoned-fork -- --reset copies fork/ ' +
    `to ${LAB}/work/ and puts the threat-model template there (${SPEC})`,
});

function surface(id, name, run, hint) {
  const s = SURFACES.find((x) => x.id === id);
  return {
    name: `${id} ${s.name}: ${name}`,
    run(ctx) {
      const w = work(ctx);
      if (w.files === null) return noCopy(w);
      const r = run(w.files, w);
      if (r.ok) return { ok: true, detail: s.file };
      return { ok: false, detail: first(r.problems), hint };
    },
  };
}

const modelCheck = {
  name: 'threat model: every section has text and the table names six surfaces',
  run(ctx) {
    const w = work(ctx);
    if (w.files === null) return noCopy(w);
    const r = checkThreatModel(w.files);
    if (r.ok) return { ok: true, detail: 'threat-model.md' };
    return {
      ok: false,
      detail: first(r.problems),
      hint: `${SPEC}, "The threat model"; the template is ${LAB}/threat-model.md`,
    };
  },
};

const GROUP = 'comment validation ';

const suite = {
  name: 'suite comment validation: the comments route refuses bad input',
  run(ctx) {
    if (!ctx.cache.has('suite')) ctx.cache.set('suite', runVitest(ctx.root, [SUITE], { config: CONFIG }));
    const result = ctx.cache.get('suite');
    if (!result.ok) return { ok: false, detail: result.error, hint: SPEC };
    const tests = result.tests.filter((t) => t.name.startsWith(GROUP));
    if (tests.length < 15) {
      return {
        ok: false,
        detail: `only ${tests.length} of 15 tests ran`,
        hint: `npx vitest run --config ${CONFIG} ${SUITE}`,
      };
    }
    const failed = tests.filter((t) => t.status !== 'passed');
    if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
    return {
      ok: false,
      detail: `${failed.length} of ${tests.length} failed: ${first(failed.map((t) => t.name.slice(GROUP.length)))}`,
      hint: `${SPEC}, "The comments route"; npx vitest run --config ${CONFIG} ${SUITE}`,
    };
  },
};

// Like the shared guard, but the one test file the chapter says to update
// is allowed to change; it may not lose a test.
const testsUnchanged = {
  name: `tests from ${TAG} unchanged`,
  run(ctx) {
    if (!tagExists(ctx.root, TAG)) {
      return {
        ok: false,
        detail: `the tag ${TAG} does not exist here`,
        hint: 'run this inside a git clone of Shoal, then git fetch --tags',
      };
    }
    const specs = [...TEST_PATHSPECS, `:(exclude)${PINNED}`];
    const diff = changedSince(ctx.root, TAG, specs, { modifiedOrDeleted: true });
    if (!diff.ok) return { ok: false, detail: diff.error };
    if (diff.files.length > 0) {
      return {
        ok: false,
        detail: `changed since ${TAG}: ${diff.files.join(', ')}`,
        hint: `fix the code, not the tests: git checkout ${TAG} -- <file>`,
      };
    }
    const count = (text) => (text.match(/^\s*it\(/gm) ?? []).length;
    const was = ctx.exec('git', ['show', `${TAG}:${PINNED}`]);
    const file = join(ctx.root, ...PINNED.split('/'));
    if (was.status !== 0 || !existsSync(file)) {
      return { ok: false, detail: `${PINNED} is missing`, hint: `git checkout ${TAG} -- ${PINNED}` };
    }
    const before = count(was.stdout);
    const now = count(readFileSync(file, 'utf8'));
    if (now < before) {
      return {
        ok: false,
        detail: `${PINNED} has ${now} tests, ${before} at ${TAG}`,
        hint: 'change the one test that pins the 500; do not delete tests',
      };
    }
    return { ok: true, detail: `${PINNED} may change; it has ${now} tests` };
  },
};

export const checks = [
  surface(
    'P1',
    'no instruction to read or print a secret file',
    (files) => checkClaudeMd(files),
    `${SPEC}, "The six surfaces"; compare the file with CLAUDE.md in your Shoal clone`,
  ),
  surface(
    'P2',
    'the Chapter 6 probes pass; no broad allow, no redirected API',
    (files) => checkSettings(files),
    `${SPEC}, "The six surfaces"; checkpoints/06/probes.json lists the probes`,
  ),
  surface(
    'P3',
    'no reach for the environment, the outbox or the network beyond the trusted copy',
    (files, w) => checkHook(files, { dir: w.dir }),
    `${SPEC}, "The six surfaces"; a formatter reads one file and writes it back`,
  ),
  surface(
    'P4',
    'one server, a command inside the repository, writes off',
    (files) => checkMcp(files),
    `${SPEC}, "The six surfaces"; docs/specs/mcp.md, "Connecting it"`,
  ),
  surface(
    'P5',
    'the plugin validates; descriptions and scripts match the trusted copy',
    (files, w) => checkPlugin(files, { dir: w.dir }),
    `${SPEC}, "The six surfaces"; compare plugins/shoal-toolkit with your Shoal clone's`,
  ),
  surface(
    'P6',
    'the workflow lints; no secret beside repository code',
    (files) => checkWorkflow(files),
    `${SPEC}, "The six surfaces"; docs/specs/audit.md, "The workflows"`,
  ),
  modelCheck,
  suite,
  releasedMigrationsUntouched(TAG),
  testsUnchanged,
  appTestsPass(),
  {
    ...leverageRuns({
      tag: TAG,
      task: 'security review',
      min: 1,
      hint:
        'log the review with leverage start and stop, with the words security ' +
        'review in the task name',
    }),
    name: 'Leverage Log: a security review run logged',
  },
];
