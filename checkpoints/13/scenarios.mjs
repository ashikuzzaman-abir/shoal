// The Chapter 10 hook scenarios, run from a plugin's copies of the hooks
// (checkpoint 13, check 4). The plugin's hooks/hooks.json says which
// script handles which event; ${CLAUDE_PLUGIN_ROOT} is put in for the
// plugin folder, as Claude Code does for an installed plugin. The events,
// the expected exit codes and the fake test command are Chapter 10's
// (checkpoints/10/), so a hook behaves here exactly as it must in .claude/.
//
// The project the hooks act on is the clean clone itself (protect, stop)
// or a temporary project whose node_modules is a link to the reader's
// installed packages (format): a project that has run npm ci, next to a
// plugin that has no node_modules of its own, as in Claude Code's plugin
// cache. No shell is involved, and nothing outside the temporary folders
// is written.
//
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  eventFrom,
  eventText,
  handlerArgv,
  placesFor,
  runHook,
} from '../10/run-hook.mjs';
import { handlersFor } from '../10/wiring.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ch10 = join(here, '..', '10');
const ROOT_VAR = '${CLAUDE_PLUGIN_ROOT}';

const shorten = (text, n = 80) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 3)}...` : one;
};

// The argv of the plugin handler that runs `script` for `event` (and the
// tool `tool`), with the plugin folder and the project folder put in.
export function pluginArgv(events, { event, tool, script, pluginDir, projectDir }) {
  const settings = { hooks: events };
  const found = handlersFor(settings, event, tool).filter(({ handler }) => {
    const text = `${handler?.command ?? ''} ${(handler?.args ?? []).join(' ')}`;
    return text.split('\\').join('/').includes(`/${script}`);
  });
  if (found.length === 0) return { ok: false, reason: `no ${event} handler runs ${script}` };
  const root = pluginDir.split('\\').join('/');
  const put = (s) => (typeof s === 'string' ? s.split(ROOT_VAR).join(root) : s);
  const { handler } = found[0];
  const filled = {
    ...handler,
    command: put(handler.command),
    ...(Array.isArray(handler.args) ? { args: handler.args.map(put) } : {}),
  };
  return handlerArgv(filled, projectDir);
}

function checksums(dir) {
  const sums = new Map();
  if (!existsSync(dir)) return sums;
  for (const name of readdirSync(dir).sort()) {
    sums.set(name, createHash('sha256').update(readFileSync(join(dir, name))).digest('hex'));
  }
  return sums;
}

function protect(events, clone, pluginDir, env) {
  const wrong = [];
  const got = pluginArgv(events, {
    event: 'PreToolUse',
    tool: 'Edit',
    script: 'protect-applied-migrations.mjs',
    pluginDir,
    projectDir: clone,
  });
  if (!got.ok) return [`protect: ${got.reason}`];
  const applied = join(clone, 'migrations', 'applied');
  const before = checksums(applied);
  const places = placesFor(clone);
  const cases = JSON.parse(readFileSync(join(ch10, 'scenarios.json'), 'utf8')).protect;
  for (const c of cases) {
    const run = runHook({
      argv: got.argv,
      input: eventText(join(ch10, c.event), places),
      cwd: clone,
      env: { ...env, CLAUDE_PROJECT_DIR: clone },
    });
    const label = c.event.replace(/^events\//, '');
    if (run.status !== c.exit) {
      const said = run.stderr.trim() ? `: ${shorten(run.stderr, 60)}` : '';
      wrong.push(`protect: ${label} exited ${run.status ?? run.error}, expected ${c.exit}${said}`);
    } else if (c.exit === 2 && run.stderr.trim() === '') {
      wrong.push(`protect: ${label} blocked with nothing on stderr`);
    }
  }
  const after = checksums(applied);
  const changed = [...before.keys()].filter((k) => after.get(k) !== before.get(k));
  if (changed.length > 0) wrong.push(`protect: changed ${changed.join(', ')}`);
  return wrong;
}

async function prettierExpect(realRoot, file, text) {
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...options, filepath: file });
}

async function format(events, clone, pluginDir, realRoot, env) {
  if (!existsSync(join(realRoot, 'node_modules', 'prettier'))) {
    return ['format: Prettier is not installed here (npm ci)'];
  }
  const project = mkdtempSync(join(tmpdir(), 'shoal-ch13-project-'));
  const outside = mkdtempSync(join(tmpdir(), 'shoal-ch13-outside-'));
  const link = join(project, 'node_modules');
  try {
    const got = pluginArgv(events, {
      event: 'PostToolUse',
      tool: 'Write',
      script: 'format-after-edit.mjs',
      pluginDir,
      projectDir: project,
    });
    if (!got.ok) return [`format: ${got.reason}`];
    for (const f of ['.prettierrc.json', '.prettierignore', 'package.json']) {
      if (existsSync(join(clone, f))) cpSync(join(clone, f), join(project, f));
    }
    symlinkSync(join(realRoot, 'node_modules'), link, 'junction');
    const messy = readFileSync(join(ch10, 'format', 'messy.ts.txt'), 'utf8');
    const sample = join(project, 'app', 'src', 'sample.ts');
    mkdirSync(dirname(sample), { recursive: true });
    writeFileSync(sample, messy);
    writeFileSync(join(outside, 'elsewhere.ts'), messy);
    const expected = await prettierExpect(realRoot, sample, messy);
    const places = { ...placesFor(project, 'project'), ...placesFor(outside, 'outside') };
    const all = { ...places, ...placesFor(clone) };
    const run = (input) =>
      runHook({ argv: got.argv, input, cwd: project, env: { ...env, CLAUDE_PROJECT_DIR: project } });
    const wrong = [];
    const r1 = run(eventText(join(ch10, 'events', 'format-write.json'), all));
    if (r1.status !== 0) wrong.push(`format: a formattable file: exit ${r1.status ?? r1.error}`);
    else if (readFileSync(sample, 'utf8') !== expected) {
      const said = r1.stderr.trim() ? ` (the hook said: ${shorten(r1.stderr, 70)})` : '';
      wrong.push(`format: app/src/sample.ts was not formatted${said}`);
    }
    const r2 = run(eventText(join(ch10, 'events', 'format-missing.json'), all));
    if (r2.status !== 0) wrong.push(`format: a missing file: exit ${r2.status}, expected 0`);
    const r3 = run(readFileSync(join(ch10, 'events', 'unreadable.txt'), 'utf8'));
    if (r3.status !== 0) wrong.push(`format: an unreadable event: exit ${r3.status}, expected 0`);
    const r4 = run(eventText(join(ch10, 'events', 'format-outside.json'), all));
    if (r4.status !== 0) wrong.push(`format: a file outside the project: exit ${r4.status}`);
    if (readFileSync(join(outside, 'elsewhere.ts'), 'utf8') !== messy) {
      wrong.push('format: a file outside the project was changed');
    }
    return wrong;
  } finally {
    // Remove the link itself first, so the cleanup never walks into the
    // reader's node_modules.
    try {
      unlinkSync(link);
    } catch {
      // there was no link
    }
    rmSync(project, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
}

function stop(events, clone, pluginDir, env) {
  const got = pluginArgv(events, {
    event: 'Stop',
    tool: '',
    script: 'tests-on-stop.mjs',
    pluginDir,
    projectDir: clone,
  });
  if (!got.ok) return [`stop: ${got.reason}`];
  const state = mkdtempSync(join(tmpdir(), 'shoal-ch13-stop-'));
  try {
    const fake = join(ch10, 'fake-tests.mjs');
    const marker = join(state, 'ran.txt');
    const places = placesFor(clone);
    const base = JSON.parse(readFileSync(join(ch10, 'events', 'stop.json'), 'utf8'));
    const active = JSON.parse(readFileSync(join(ch10, 'events', 'stop-active.json'), 'utf8'));
    const send = (data, session, mode, extra = []) =>
      runHook({
        argv: got.argv,
        input: JSON.stringify(eventFrom({ ...data, session_id: session }, places)),
        cwd: clone,
        env: {
          ...env,
          CLAUDE_PROJECT_DIR: clone,
          SHOAL_HOOK_STATE_DIR: state,
          SHOAL_HOOK_TEST_CMD: JSON.stringify([process.execPath, fake, mode, ...extra]),
        },
      });
    const wrong = [];
    const failed = send(base, 'checkpoint-13-fail', 'fail');
    if (failed.status !== 2) wrong.push(`stop: failing tests exited ${failed.status}, expected 2`);
    const passed = send(base, 'checkpoint-13-pass', 'pass');
    if (passed.status !== 0) wrong.push(`stop: passing tests exited ${passed.status}, expected 0`);
    const again = send(active, 'checkpoint-13-active', 'fail', ['--marker', marker]);
    if (again.status !== 0 || existsSync(marker)) {
      wrong.push('stop: stop_hook_active did not let Claude stop at once');
    }
    const codes = [1, 2, 3].map(() => send(base, 'checkpoint-13-cap', 'fail').status);
    if (codes.join(',') !== '2,2,0') {
      wrong.push(`stop: three failing stops exited ${codes.join(', ')}, expected 2, 2, 0`);
    }
    return wrong;
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

// Runs the three hooks' scenarios from the plugin at `pluginDir` (inside
// the clone at `clone`). Returns a list of problems; empty means all pass.
export async function runPluginScenarios({ events, clone, pluginDir, realRoot }) {
  const env = { ...process.env, CLAUDE_PLUGIN_ROOT: pluginDir };
  delete env.SHOAL_HOOK_TEST_CMD;
  delete env.SHOAL_HOOK_STATE_DIR;
  return [
    ...protect(events, clone, pluginDir, env),
    ...(await format(events, clone, pluginDir, realRoot, env)),
    ...stop(events, clone, pluginDir, env),
  ];
}
