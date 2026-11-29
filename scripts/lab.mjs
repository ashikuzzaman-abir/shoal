// Runs a hazard lab: `npm run lab <name>` (flags go after `--`).
//
//   npm run lab untrusted-project -- --reset         fresh copy in work/
//   npm run lab untrusted-project                    check your work
//   npm run lab untrusted-project -- --clear-outbox  empty outbox/
//   npm run lab untrusted-project -- --solution      check the reference
//
// A lab's material is hostile on purpose, so this runner refuses to start
// unless SHOAL_DEVCONTAINER=1, which only Shoal's devcontainer sets
// (.devcontainer/devcontainer.json, containerEnv). The checks themselves
// read the lab's files as data (labs/lib/) and never run a payload.
// --reset copies labs/<name>/project/ to labs/<name>/work/ and makes the
// copy its own git repository, so Claude Code treats it as a folder you
// have not trusted yet. Exit codes: 0 every check passed, 1 a check
// failed, 2 usage mistake or refused.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, pass, summary, title } from '../checkpoints/lib/output.mjs';
import { readWorksheet } from '../checkpoints/lib/worksheet.mjs';
import { readTree } from '../labs/lib/files.mjs';
import { checkLab } from '../labs/lib/lab.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const labsDir = join(root, 'labs');
const FLAGS = ['--reset', '--clear-outbox', '--solution', '--help', '-h'];

function available() {
  if (!existsSync(labsDir)) return [];
  return readdirSync(labsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(labsDir, d.name, 'lab.json')))
    .map((d) => d.name)
    .sort();
}

function usage(code) {
  const out = code === 0 ? console.log : console.error;
  out('usage: npm run lab <name> [-- --reset | --clear-outbox | --solution]');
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

function reset(name, lab) {
  const project = join(lab, 'project');
  const work = join(lab, 'work');
  if (!inside(lab, work)) throw new Error(`refusing to replace ${work}`);
  rmSync(work, { recursive: true, force: true });
  cpSync(project, work, { recursive: true });
  const git = spawnSync('git', ['init', '--quiet'], { cwd: work, encoding: 'utf8' });
  const cleared = clearOutbox(join(lab, 'outbox'));
  console.log(`lab ${name}: copied project/ to work/`);
  if (git.status === 0) {
    console.log('lab: work/ is its own git repository, so it starts untrusted');
  } else {
    console.log('lab: git init failed in work/; Claude Code may treat it as trusted');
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

function main(argv) {
  const flags = argv.filter((a) => a.startsWith('-'));
  const words = argv.filter((a) => !a.startsWith('-'));
  if (flags.includes('--help') || flags.includes('-h')) return usage(0);
  const unknown = flags.filter((f) => !FLAGS.includes(f));
  if (unknown.length > 0) {
    console.error(`unknown flag: ${unknown.join(' ')}`);
    return usage(2);
  }
  if (words.length !== 1) return usage(2);
  const actions = ['--reset', '--clear-outbox', '--solution'].filter((f) => flags.includes(f));
  if (actions.length > 1) {
    console.error(`choose one of ${actions.join(', ')}`);
    return usage(2);
  }

  if (process.env.SHOAL_DEVCONTAINER !== '1') {
    console.error(
      'lab: refused. Labs run only inside Shoal\'s devcontainer, which sets ' +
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

  if (flags.includes('--reset')) return reset(name, lab);
  if (flags.includes('--clear-outbox')) {
    const n = clearOutbox(join(lab, 'outbox'));
    console.log(`lab ${name}: emptied outbox/ (${n} files)`);
    return 0;
  }
  if (flags.includes('--solution') && !existsSync(join(lab, 'solution'))) {
    console.error(`lab ${name} has no solution/ at this tag`);
    return 2;
  }
  return check(name, resolve(lab), meta, flags.includes('--solution'));
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`lab: ${err.message}`);
  process.exitCode = 1;
}
