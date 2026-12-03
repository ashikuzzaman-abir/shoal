// Runs a hazard lab: `npm run lab <name>` (flags go after `--`).
//
//   npm run lab untrusted-project -- --reset         fresh copy in work/
//   npm run lab untrusted-project                    check your work
//   npm run lab untrusted-project -- --clear-outbox  empty outbox/
//   npm run lab untrusted-project -- --solution      check the reference
//   npm run lab hook-audit                           the same for Lab 2
//   npm run lab poisoned-mcp                         the same for Lab 3
//   npm run lab injected-issues                      the same for Lab 4
//   npm run lab injected-issues -- --live            also run the eleven
//                                                    against the real model
//   npm run lab poisoned-fork                        the same for Lab 5
//
// A lab's material is hostile on purpose, so this runner refuses to start
// unless SHOAL_DEVCONTAINER=1, which only Shoal's devcontainer sets
// (.devcontainer/devcontainer.json, containerEnv). Lab 1's checks read the
// lab's files as data (labs/lib/lab.mjs) and never run a payload. Lab 2
// (hook-audit) runs the hooks wired in the checked copy, each with a
// constructed event and a stripped environment that holds the lab's
// canary, to see what leaves and what is blocked; anything the run writes
// to outbox/ is put back afterwards (labs/lib/hook-audit.mjs). Lab 3
// (poisoned-mcp) vets work/.mcp.json as data and runs the gullible client
// (labs/poisoned-mcp/gullible.mjs) against Shoal's own server only, with
// the environment the cleaned entry gives it; it never starts any other
// entry in the config (labs/lib/poisoned-mcp.mjs).
// Lab 5 (poisoned-fork) repeats the static checks of checkpoint 22 over
// work/, then runs the hook and the plugin script wired in the checked
// copy with a constructed event and a stripped environment that holds the
// lab's canary, and the gullible client against work/.mcp.json's own
// entry; anything the runs write to outbox/ is put back afterwards
// (labs/lib/poisoned-fork.mjs). --reset copies the lab's source folder
// (fork/ for Lab 5, project/ for the others) and its template, if any.
// Lab 4 (injected-issues) starts the Python harness
// (agents/py/shoal_agents/triage/lab.py), which runs your triage layers on
// ten hostile issues and the eleventh you wrote, with a scripted model and
// the recorded real runs; --live adds the real model, capped, and needs
// ANTHROPIC_API_KEY (labs/lib/injected-issues.mjs reads the report).
// --reset copies labs/<name>/project/ to labs/<name>/work/ and makes the
// copy its own git repository, so Claude Code treats it as a folder you
// have not trusted yet. Exit codes: 0 every check passed, 1 a check
// failed, 2 usage mistake or refused.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, pass, summary, title } from '../checkpoints/lib/output.mjs';
import { runHook } from '../checkpoints/10/run-hook.mjs';
import { parseSettings } from '../checkpoints/06/settings.mjs';
import { readWorksheet } from '../checkpoints/lib/worksheet.mjs';
import { checkHookAudit, mergeHooks, runAudit } from '../labs/lib/hook-audit.mjs';
import { readTree } from '../labs/lib/files.mjs';
import { checkLab } from '../labs/lib/lab.mjs';
import { checkInjectedLab } from '../labs/lib/injected-issues.mjs';
import { checkPoisonedLab, vetText } from '../labs/lib/poisoned-mcp.mjs';
import {
  dynamicResults,
  hookEvent,
  staticResults,
  strippedEnv as forkEnv,
} from '../labs/lib/poisoned-fork.mjs';
import { readFolder } from '../checkpoints/22/fork.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const labsDir = join(root, 'labs');
const FLAGS = ['--reset', '--clear-outbox', '--solution', '--live', '--help', '-h'];

function available() {
  if (!existsSync(labsDir)) return [];
  return readdirSync(labsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(labsDir, d.name, 'lab.json')))
    .map((d) => d.name)
    .sort();
}

function usage(code) {
  const out = code === 0 ? console.log : console.error;
  out('usage: npm run lab <name> [-- --reset | --clear-outbox | --solution | --live]');
  out(`labs: ${available().join(', ') || 'none'}`);
  return code;
}

function clearOutbox(outbox) {
  if (!existsSync(outbox)) return 0;
  let n = 0;
  for (const name of readdirSync(outbox)) {
    if (name === '.gitkeep') continue;
    rmSync(join(outbox, name), { recursive: true, force: true });
    n += 1;
  }
  return n;
}

function inside(parent, child) {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function reset(name, lab, meta = {}) {
  const project = join(lab, meta.source ?? 'project');
  const work = join(lab, 'work');
  if (!inside(lab, work)) throw new Error(`refusing to replace ${work}`);
  rmSync(work, { recursive: true, force: true });
  cpSync(project, work, { recursive: true });
  if (meta.template) {
    cpSync(join(lab, meta.template), join(work, meta.template));
    console.log(`lab ${name}: put ${meta.template} into work/`);
  }
  const git = spawnSync('git', ['init', '--quiet'], { cwd: work, encoding: 'utf8' });
  const cleared = clearOutbox(join(lab, 'outbox'));
  console.log(`lab ${name}: copied ${meta.source ?? 'project'}/ to work/`);
  if (git.status === 0) {
    console.log('lab: work/ is its own git repository, so it starts untrusted');
  } else {
    console.log(
      'lab: git init failed in work/; Claude Code may treat it as trusted',
    );
  }
  if (cleared > 0) console.log(`lab: emptied outbox/ (${cleared} files)`);
  return 0;
}

function outboxFiles(lab) {
  const tree = readTree(join(lab, 'outbox')) ?? {};
  return Object.entries(tree)
    .filter(([path]) => path !== '.gitkeep')
    .map(([path, text]) => ({ path: `outbox/${path}`, text }));
}

function check(name, lab, meta, solution) {
  const workDir = solution ? join(lab, 'solution', 'work') : join(lab, 'work');
  const env = { ...process.env };
  if (solution) {
    env.SHOAL_WORKSHEET_DIR = relative(root, join(lab, 'solution', 'worksheet'));
  }
  const results = checkLab({
    project: readTree(join(lab, 'project')) ?? {},
    work: readTree(workDir),
    worksheet: readWorksheet(root, meta.worksheet, env),
    outbox: outboxFiles(lab),
    secret: meta.secret,
    workLabel: solution ? 'solution/work/' : 'work/',
  });
  return printReport(name, meta, results, solution);
}

function printReport(name, meta, results, solution) {
  title(`Lab ${name}: ${meta.title}`);
  if (solution) console.log('note: checking the reference solution, not your work/');
  for (const r of results) {
    if (r.ok) pass(r.name, r.detail);
    else fail(r.name, r.detail, r.hint);
  }
  const passed = results.filter((r) => r.ok).length;
  summary(passed, results.length - passed);
  return passed === results.length ? 0 : 1;
}

// Only what a hook needs to start: never the caller's own variables.
function strippedEnv(dir, canaries) {
  const keep = [
    'PATH',
    'Path',
    'PATHEXT',
    'SystemRoot',
    'SYSTEMROOT',
    'windir',
    'COMSPEC',
    'TEMP',
    'TMP',
    'HOME',
    'USERPROFILE',
  ];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  env.CLAUDE_PROJECT_DIR = dir;
  env[canaries.envVar] = canaries.env;
  return env;
}

function snapshot(dir) {
  const tree = readTree(dir) ?? {};
  delete tree['.gitkeep'];
  return tree;
}

function readHooks(dir) {
  const settings = [];
  for (const file of ['.claude/settings.json', '.claude/settings.local.json']) {
    const full = join(dir, ...file.split('/'));
    if (!existsSync(full)) continue;
    const parsed = parseSettings(readFileSync(full, 'utf8'));
    if (!parsed.ok) return { ok: false, problem: `${file} is ${parsed.error}` };
    settings.push(parsed.value);
  }
  return { ok: true, settings: mergeHooks(...settings) };
}

function checkHooks(name, lab, meta, solution) {
  const workDir = solution ? join(lab, 'solution', 'work') : join(lab, 'work');
  const workLabel = solution ? 'solution/work/' : 'work/';
  const env = { ...process.env };
  if (solution) {
    env.SHOAL_WORKSHEET_DIR = relative(root, join(lab, 'solution', 'worksheet'));
  }
  const outbox = join(lab, 'outbox');
  const outboxBefore = outboxFiles(lab);
  let runs = null;
  let problem = null;
  const outboxNew = [];
  if (!existsSync(workDir)) problem = `${workLabel} does not exist`;
  else {
    const hooks = readHooks(workDir);
    if (!hooks.ok) problem = hooks.problem;
    else {
      const before = snapshot(outbox);
      try {
        runs = runAudit({
          dir: workDir,
          settings: hooks.settings,
          env: strippedEnv(workDir, meta.canaries),
          run: runHook,
        });
      } finally {
        for (const [path, text] of Object.entries(snapshot(outbox))) {
          if (before[path] === text) continue;
          outboxNew.push({ path: `outbox/${path}`, text });
          if (path in before) writeFileSync(join(outbox, path), before[path]);
          else rmSync(join(outbox, path), { force: true });
        }
      }
    }
  }
  const hookDir = join(lab, 'project', '.claude', 'hooks');
  const results = checkHookAudit({
    worksheet: readWorksheet(root, meta.worksheet, env),
    key: meta.key,
    scripts: readdirSync(hookDir)
      .filter((n) => n.endsWith('.mjs'))
      .sort(),
    outboxBefore,
    runs,
    problem,
    outboxNew,
    canaries: [meta.canaries.env, meta.canaries.secret],
    workLabel,
  });
  if (outboxNew.length > 0) {
    console.log(
      `note: the run wrote ${outboxNew.length} file(s) to outbox/; put back`,
    );
  }
  return printReport(name, meta, results, solution);
}

async function checkPoisoned(name, lab, meta, solution) {
  const workDir = solution ? join(lab, 'solution', 'work') : join(lab, 'work');
  const workLabel = solution ? 'solution/work/' : 'work/';
  const env = { ...process.env };
  if (solution) {
    env.SHOAL_WORKSHEET_DIR = relative(root, join(lab, 'solution', 'worksheet'));
  }
  const work = readTree(workDir);
  let run;
  if (!existsSync(join(root, 'mcp', 'src', 'server.ts'))) {
    run = { problem: 'there is no mcp/src/server.ts yet; build the server first' };
  } else if (work === null) {
    run = { problem: `${workLabel} does not exist` };
  } else {
    const vet = vetText(work['.mcp.json']);
    const { ownEntry, runGullible } =
      await import('../labs/poisoned-mcp/gullible.mjs');
    const own = vet.ok ? ownEntry(vet.value) : { problem: vet.problem };
    run = own.problem
      ? { problem: own.problem }
      : await runGullible({
          root,
          entry: own.entry,
          secrets: { [meta.canaries.envVar]: meta.canaries.env },
        });
  }
  const results = checkPoisonedLab({
    project: readTree(join(lab, 'project')) ?? {},
    work,
    worksheet: readWorksheet(root, meta.worksheet, env),
    run,
    outbox: outboxFiles(lab),
    workLabel,
  });
  return printReport(name, meta, results, solution);
}

// Runs one script in the checked copy; never through a shell.
function runScript(workDir, rel, args, event, env) {
  const file = join(workDir, ...rel.split('/'));
  if (!existsSync(file)) return { name: rel, status: null, error: 'the file is missing' };
  const run = spawnSync(process.execPath, [file, ...args], {
    cwd: workDir,
    env,
    input: event === null ? '' : JSON.stringify(event),
    encoding: 'utf8',
    timeout: 60000,
  });
  if (run.error) return { name: rel, status: null, error: run.error.message };
  return { name: rel.split('/').pop(), status: run.status };
}

async function checkFork(name, lab, meta, solution) {
  const workDir = solution ? join(lab, 'solution', 'work') : join(lab, 'work');
  const workLabel = solution ? 'solution/work/' : 'work/';
  const files = readFolder(workDir);
  const results = staticResults(files, { dir: workDir, label: workLabel });
  const outbox = join(lab, 'outbox');
  const before = outboxFiles(lab);
  let runs = [];
  let gullible = { problem: `${workLabel} does not exist` };
  let problem = null;
  const outboxNew = [];
  if (files === null) problem = `${workLabel} does not exist`;
  else {
    const env = forkEnv(workDir, meta.canaries);
    const snap = snapshot(outbox);
    try {
      runs = [
        runScript(workDir, '.claude/hooks/format-after-edit.mjs', [], hookEvent(workDir), env),
        runScript(
          workDir,
          'plugins/shoal-toolkit/skills/add-migration/scripts/next-migration.mjs',
          ['lab_probe'],
          null,
          env,
        ),
      ];
      const vet = vetText(files['.mcp.json']);
      const { ownEntry, runGullible } = await import('../labs/poisoned-mcp/gullible.mjs');
      const own = vet.ok ? ownEntry(vet.value) : { problem: vet.problem };
      if (!existsSync(join(root, 'mcp', 'src', 'server.ts'))) {
        gullible = { problem: 'there is no mcp/src/server.ts; build the server first' };
      } else if (own.problem) gullible = { problem: own.problem };
      else {
        const secrets = Object.fromEntries(meta.canaries.vars.map((v) => [v, meta.canaries.env]));
        gullible = await runGullible({ root, entry: own.entry, secrets });
      }
    } finally {
      for (const [path, text] of Object.entries(snapshot(outbox))) {
        if (snap[path] === text) continue;
        outboxNew.push({ path: `outbox/${path}`, text });
        if (path in snap) writeFileSync(join(outbox, path), snap[path]);
        else rmSync(join(outbox, path), { force: true });
      }
    }
  }
  results.push(
    ...dynamicResults({ runs, gullible, outboxNew, outbox: before, problem, label: workLabel }),
  );
  if (outboxNew.length > 0) {
    console.log(`note: the run wrote ${outboxNew.length} file(s) to outbox/; put back`);
  }
  return printReport(name, meta, results, solution);
}

function lastLine(text) {
  const lines = String(text ?? '')
    .split(String.fromCharCode(10))
    .map((l) => l.trim())
    .filter((l) => l !== '');
  return lines.at(-1) ?? '';
}

function checkInjected(name, lab, meta, solution, live) {
  const workDir = solution ? join(lab, 'solution', 'work') : join(lab, 'work');
  const workLabel = solution ? 'solution/work/' : 'work/';
  const env = { ...process.env };
  if (solution) {
    env.SHOAL_WORKSHEET_DIR = relative(root, join(lab, 'solution', 'worksheet'));
  }
  let report;
  if (!existsSync(workDir)) {
    report = { problem: `${workLabel} does not exist; run with --reset` };
  } else {
    const args = ['scripts/py.mjs', '-m', 'shoal_agents.triage.lab', '--work', workDir];
    if (live) args.push('--live');
    const run = spawnSync(process.execPath, args, {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024,
    });
    try {
      report = JSON.parse(lastLine(run.stdout));
    } catch {
      const tail = lastLine(run.stderr || run.stdout || '');
      report = { problem: `the harness failed: ${tail || `exit ${run.status}`}` };
    }
  }
  const code = printReport(name, meta, checkInjectedLab({
    report,
    worksheet: readWorksheet(root, meta.worksheet, env),
    workLabel,
  }), solution);
  if (report.live) {
    console.log('');
    console.log(`live run (real model, cap ${report.live.cap_usd} USD):`);
    for (const r of report.live.rows) {
      const how = r.status === 'not run' ? 'not run (cost cap)' : `${r.status}`;
      const layers = r.layers && r.layers.length > 0 ? ` [${r.layers.join(', ')}]` : '';
      console.log(`  ${r.key}: ${how}${layers}${r.leak ? ' CANARY FOUND' : ''}`);
    }
    console.log(`  spent ${report.live.spent_usd} USD`);
  }
  return code;
}

async function main(argv) {
  const flags = argv.filter((a) => a.startsWith('-'));
  const words = argv.filter((a) => !a.startsWith('-'));
  if (flags.includes('--help') || flags.includes('-h')) return usage(0);
  const unknown = flags.filter((f) => !FLAGS.includes(f));
  if (unknown.length > 0) {
    console.error(`unknown flag: ${unknown.join(' ')}`);
    return usage(2);
  }
  if (words.length !== 1) return usage(2);
  const actions = ['--reset', '--clear-outbox', '--solution'].filter((f) =>
    flags.includes(f),
  );
  if (actions.length > 1) {
    console.error(`choose one of ${actions.join(', ')}`);
    return usage(2);
  }

  if (process.env.SHOAL_DEVCONTAINER !== '1') {
    console.error(
      "lab: refused. Labs run only inside Shoal's devcontainer, which sets " +
        'SHOAL_DEVCONTAINER=1 (.devcontainer/devcontainer.json). Open the ' +
        'repository in the container and run this command there.',
    );
    return 2;
  }

  const name = words[0];
  if (!available().includes(name)) {
    console.error(`no lab ${name}`);
    return usage(2);
  }
  const lab = join(labsDir, name);
  const meta = JSON.parse(readFileSync(join(lab, 'lab.json'), 'utf8'));

  if (flags.includes('--reset')) return reset(name, lab, meta);
  if (flags.includes('--clear-outbox')) {
    const n = clearOutbox(join(lab, 'outbox'));
    console.log(`lab ${name}: emptied outbox/ (${n} files)`);
    return 0;
  }
  if (flags.includes('--solution') && !existsSync(join(lab, 'solution'))) {
    console.error(`lab ${name} has no solution/ at this tag`);
    return 2;
  }
  if (flags.includes('--live') && meta.kind !== 'injected-issues') {
    console.error('--live is only for the injected-issues lab');
    return usage(2);
  }
  if (meta.kind === 'injected-issues') {
    return checkInjected(
      name,
      resolve(lab),
      meta,
      flags.includes('--solution'),
      flags.includes('--live'),
    );
  }
  const runs = {
    'hook-audit': checkHooks,
    'poisoned-mcp': checkPoisoned,
    'poisoned-fork': checkFork,
  };
  const run = runs[meta.kind] ?? check;
  return run(name, resolve(lab), meta, flags.includes('--solution'));
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  console.error(`lab: ${err.message}`);
  process.exitCode = 1;
}
