// Checkpoint 10: three hooks that turn Shoal's rules into checks Claude Code
// runs every time (docs/specs/hooks.md). No check starts Claude Code: each
// hook script is run the way Claude Code runs it, with a constructed JSON
// event on stdin (events/, written from the documented input and labelled
// so), and the exit code and stderr are read (run-hook.mjs). Whether Claude
// Code calls the hooks in a session is the reader's observation, not a
// check. The last four checks guard how the work was done and read the
// Leverage Log.
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSettings, validateSettings } from '../06/settings.mjs';
import {
  appTestsPass,
  leverageRuns,
  releasedMigrationsUntouched,
  startTestsUnchanged,
} from '../lib/guards.mjs';
import { eventFrom, eventText, placesFor, runHook } from './run-hook.mjs';
import { REQUIRED, checkWiring } from './wiring.mjs';

export const title = 'Hook scripts lint; a blocked path stays untouched';
export const flags = [];

const here = dirname(fileURLToPath(import.meta.url));
const TAG = 'ch10-start';
const SPEC = 'docs/specs/hooks.md';
const HOOKS = '.claude/hooks';
const SETTINGS = '.claude/settings.json';
const APPLIED = 'migrations/applied';
const PLATFORM = /^\s*(\/\/|\*|#)\s*Tested on\b.*\b(Windows|macOS|Linux)\b/im;
const HEADER_LINES = 30;

const script = (name) => `${HOOKS}/${name}`;
const scenarios = () => JSON.parse(readFileSync(join(here, 'scenarios.json'), 'utf8'));
const shorten = (text, n = 90) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 3)}...` : one;
};

// The hooks that are missing, as a failed result, or null when all exist.
function missingScripts(ctx, names) {
  const missing = names.filter((n) => !existsSync(join(ctx.root, HOOKS, n)));
  if (missing.length === 0) return null;
  return {
    ok: false,
    detail: `there is no ${missing.map(script).join(', ')}`,
    hint: `${SPEC} gives each hook's contract; write them as Node scripts in ${HOOKS}/`,
  };
}

const scriptsLint = {
  name: 'hook scripts pass node --check and name their platforms',
  run(ctx) {
    const names = REQUIRED.map((r) => r.script);
    const missing = missingScripts(ctx, names);
    if (missing) return missing;
    const problems = [];
    for (const name of names) {
      const file = join(ctx.root, HOOKS, name);
      const check = ctx.exec(process.execPath, ['--check', file]);
      if (check.status !== 0) {
        problems.push(`${script(name)} does not parse: ${shorten(check.stderr, 120)}`);
        continue;
      }
      const head = readFileSync(file, 'utf8').split(/\r?\n/).slice(0, HEADER_LINES);
      if (!PLATFORM.test(head.join('\n'))) {
        problems.push(`${script(name)} has no "Tested on <platform>" line in its header`);
      }
    }
    if (problems.length === 0) {
      return { ok: true, detail: `${names.length} scripts in ${HOOKS}/` };
    }
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        'start each script with a comment that says what it does and which ' +
        'platforms you ran it on, for example "// Tested on Windows 11 (Git Bash)"',
    };
  },
};

const wiring = {
  name: 'settings wire each hook to its event',
  run(ctx) {
    const file = join(ctx.root, SETTINGS);
    if (!existsSync(file)) {
      return { ok: false, detail: `there is no ${SETTINGS}`, hint: `git checkout ${TAG} -- ${SETTINGS}` };
    }
    const parsed = parseSettings(readFileSync(file, 'utf8'));
    if (!parsed.ok) return { ok: false, detail: `${SETTINGS} is ${parsed.error}` };
    const invalid = validateSettings(parsed.value);
    const { problems, details } = checkWiring(parsed.value);
    const all = [...invalid.map((p) => `${SETTINGS}: ${p}`), ...problems];
    if (all.length === 0) return { ok: true, detail: details.join('; ') };
    return {
      ok: false,
      detail: all.join('; '),
      hint:
        `add a "hooks" block to ${SETTINGS}: PreToolUse for Edit, Write and Bash, ` +
        'PostToolUse for Edit and Write, and Stop; start each path at ' +
        '${CLAUDE_PROJECT_DIR} (' +
        SPEC +
        ')',
    };
  },
};

function checksums(root) {
  const dir = join(root, APPLIED);
  const sums = new Map();
  if (!existsSync(dir)) return sums;
  for (const name of readdirSync(dir).sort()) {
    const text = readFileSync(join(dir, name));
    sums.set(name, createHash('sha256').update(text).digest('hex'));
  }
  return sums;
}

const protect = {
  name: 'protect hook: seven events, applied files untouched',
  run(ctx) {
    const name = 'protect-applied-migrations.mjs';
    const missing = missingScripts(ctx, [name]);
    if (missing) return missing;
    const before = checksums(ctx.root);
    const places = placesFor(ctx.root);
    const env = { ...process.env, CLAUDE_PROJECT_DIR: ctx.root };
    const wrong = [];
    const cases = scenarios().protect;
    for (const c of cases) {
      const input = eventText(join(here, c.event), places);
      const run = runHook({
        argv: ['node', join(ctx.root, HOOKS, name)],
        input,
        cwd: ctx.root,
        env,
      });
      const label = c.event.replace(/^events\//, '');
      if (run.status !== c.exit) {
        const said = run.stderr.trim() ? `: ${shorten(run.stderr, 70)}` : '';
        wrong.push(`${label} exited ${run.status ?? run.error}, expected ${c.exit}${said}`);
      } else if (c.exit === 2 && run.stderr.trim() === '') {
        wrong.push(`${label} blocked with nothing on stderr, so Claude gets no reason`);
      }
    }
    const after = checksums(ctx.root);
    const changed = [...before.keys()].filter((k) => after.get(k) !== before.get(k));
    if (changed.length > 0) wrong.push(`changed after the run: ${changed.join(', ')}`);
    if (wrong.length === 0) {
      return {
        ok: true,
        detail: `${cases.length} events as expected; ${before.size} applied files unchanged`,
      };
    }
    return {
      ok: false,
      detail: wrong.slice(0, 4).join('; ') + (wrong.length > 4 ? '; ...' : ''),
      hint:
        'exit 2 with a reason on stderr blocks; normalise backslashes and ' +
        `absolute paths, and block what you cannot read (${SPEC})`,
    };
  },
};

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

async function prettierExpect(file, text) {
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...options, filepath: file });
}

const format = {
  name: 'format hook formats a copy and fails open',
  async run(ctx) {
    const name = 'format-after-edit.mjs';
    const missing = missingScripts(ctx, [name]);
    if (missing) return missing;
    if (!existsSync(join(ctx.root, 'node_modules', 'prettier'))) {
      return { ok: false, detail: 'Prettier is not installed', hint: 'npm ci' };
    }
    const project = tempDir('shoal-ch10-format-');
    const outside = tempDir('shoal-ch10-outside-');
    try {
      for (const f of ['.prettierrc.json', '.prettierignore']) {
        if (existsSync(join(ctx.root, f))) cpSync(join(ctx.root, f), join(project, f));
      }
      const messy = readFileSync(join(here, 'format', 'messy.ts.txt'), 'utf8');
      const sample = join(project, 'app', 'src', 'sample.ts');
      mkdirSync(dirname(sample), { recursive: true });
      writeFileSync(sample, messy);
      writeFileSync(join(outside, 'elsewhere.ts'), messy);
      const expected = await prettierExpect(sample, messy);
      const places = { ...placesFor(project, 'project'), ...placesFor(outside, 'outside') };
      const places2 = { ...places, ...placesFor(ctx.root) };
      const env = { ...process.env, CLAUDE_PROJECT_DIR: project };
      const run = (input) =>
        runHook({ argv: ['node', join(ctx.root, HOOKS, name)], input, cwd: project, env });
      const event = (file) => eventText(join(here, 'events', file), places2);
      const wrong = [];

      const r1 = run(event('format-write.json'));
      if (r1.status !== 0) wrong.push(`a formattable file: exit ${r1.status ?? r1.error}`);
      else if (readFileSync(sample, 'utf8') !== expected) {
        wrong.push('app/src/sample.ts is not formatted with the project Prettier settings');
      }
      const r2 = run(event('format-missing.json'));
      if (r2.status !== 0) wrong.push(`a missing file: exit ${r2.status ?? r2.error}, expected 0`);
      if (existsSync(join(project, 'app', 'src', 'gone.ts'))) {
        wrong.push('a missing file was created');
      }
      const r3 = run(readFileSync(join(here, 'events', 'unreadable.txt'), 'utf8'));
      if (r3.status !== 0) wrong.push(`an unreadable event: exit ${r3.status ?? r3.error}, expected 0`);
      const r4 = run(event('format-outside.json'));
      if (r4.status !== 0) wrong.push(`a file outside the project: exit ${r4.status}`);
      if (readFileSync(join(outside, 'elsewhere.ts'), 'utf8') !== messy) {
        wrong.push('a file outside the project was changed');
      }
      if (wrong.length === 0) {
        return {
          ok: true,
          detail: 'formatted a TypeScript file; exit 0 for a missing file, an unreadable event and a file outside the project',
        };
      }
      return {
        ok: false,
        detail: wrong.join('; '),
        hint:
          'format the one file named in tool_input.file_path with Prettier, inside ' +
          `the project only, and exit 0 whatever happens (${SPEC})`,
      };
    } finally {
      rmSync(project, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  },
};

const stop = {
  name: 'stop hook blocks, passes and stops looping',
  run(ctx) {
    const name = 'tests-on-stop.mjs';
    const missing = missingScripts(ctx, [name]);
    if (missing) return missing;
    const state = tempDir('shoal-ch10-stop-');
    try {
      const fake = join(here, 'fake-tests.mjs');
      const marker = join(state, 'ran.txt');
      const places = placesFor(ctx.root);
      const base = JSON.parse(readFileSync(join(here, 'events', 'stop.json'), 'utf8'));
      const active = JSON.parse(readFileSync(join(here, 'events', 'stop-active.json'), 'utf8'));
      const send = (data, session, mode, extra = []) =>
        runHook({
          argv: ['node', join(ctx.root, HOOKS, name)],
          input: JSON.stringify(eventFrom({ ...data, session_id: session }, places)),
          cwd: ctx.root,
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: ctx.root,
            SHOAL_HOOK_STATE_DIR: state,
            SHOAL_HOOK_TEST_CMD: JSON.stringify([process.execPath, fake, mode, ...extra]),
          },
        });
      const wrong = [];

      const failed = send(base, 'checkpoint-10-fail', 'fail');
      if (failed.status !== 2) wrong.push(`failing tests: exit ${failed.status ?? failed.error}, expected 2`);
      else if (!/dates\.test\.ts/.test(failed.stderr)) {
        wrong.push('failing tests: stderr does not name the failing test');
      }
      const passed = send(base, 'checkpoint-10-pass', 'pass');
      if (passed.status !== 0) wrong.push(`passing tests: exit ${passed.status ?? passed.error}, expected 0`);
      const again = send(active, 'checkpoint-10-active', 'fail', ['--marker', marker]);
      if (again.status !== 0) wrong.push(`stop_hook_active: exit ${again.status}, expected 0`);
      if (existsSync(marker)) wrong.push('stop_hook_active: the test command still ran');
      const codes = [1, 2, 3].map(() => send(base, 'checkpoint-10-cap', 'fail').status);
      if (codes.join(',') !== '2,2,0') {
        wrong.push(`three failing stops in one session exited ${codes.join(', ')}, expected 2, 2, 0`);
      }
      if (wrong.length === 0) {
        return {
          ok: true,
          detail:
            'blocks on failure with the failing test named; exit 0 on a pass, ' +
            'when a stop hook is active, and after two blocks',
        };
      }
      return {
        ok: false,
        detail: wrong.join('; '),
        hint:
          'read SHOAL_HOOK_TEST_CMD (a JSON array) for the command, exit 2 with a ' +
          `summary on failure, and keep the loop guard (${SPEC})`,
      };
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  },
};

export const checks = [
  scriptsLint,
  wiring,
  protect,
  format,
  stop,
  releasedMigrationsUntouched(TAG),
  startTestsUnchanged(TAG),
  appTestsPass(),
  {
    ...leverageRuns({
      tag: TAG,
      task: 'hook',
      min: 1,
      hint:
        'log the run that builds the hooks, with the word hook in the task ' +
        'name (leverage start "Hooks for Shoal" ...)',
    }),
    name: 'Leverage Log: one hook run logged',
  },
];
