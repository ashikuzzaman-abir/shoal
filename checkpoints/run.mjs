// Checkpoint runner: `npm run checkpoint 01` (flags go after `--`).
// Each checkpoint lives in checkpoints/NN/check.mjs and exports a title
// and a list of checks. Plain JavaScript, so it runs even if tsx breaks.
//
// A check returns { ok, detail, hint }. It may instead return
// { ok: false, skip: true, detail } for something that cannot be checked
// yet and is not the reader's fault. Exit code: 1 if any check failed,
// else 3 if any was skipped (3 means "not available yet", as in the
// Leverage Log), else 0. Usage mistakes exit 2.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exec } from './lib/exec.mjs';
import { repoName } from './lib/git.mjs';
import { readEntries } from './lib/leverage.mjs';
import { fail, pass, skip, summary, title } from './lib/output.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const KNOWN_FLAGS = ['--mutate', '--live', '--json', '--ts', '--py'];

function available() {
  return readdirSync(here, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{2}$/.test(d.name))
    .filter((d) => existsSync(join(here, d.name, 'check.mjs')))
    .map((d) => d.name)
    .sort();
}

function usage(code) {
  const list = available();
  const out = code === 0 ? console.log : console.error;
  out('usage: npm run checkpoint NN [-- --mutate|--live|--json|--ts|--py]');
  out(`available checkpoints: ${list.length ? list.join(', ') : 'none'}`);
  return code;
}

async function main(argv) {
  const flags = argv.filter((a) => a.startsWith('-'));
  const words = argv.filter((a) => !a.startsWith('-'));
  if (flags.includes('--help') || flags.includes('-h')) return usage(0);
  if (words.length !== 1 || !/^\d{1,2}$/.test(words[0])) return usage(2);
  const unknown = flags.filter((f) => !KNOWN_FLAGS.includes(f));
  if (unknown.length > 0) {
    console.error(`unknown flag: ${unknown.join(' ')}`);
    return usage(2);
  }

  const number = words[0].padStart(2, '0');
  if (!available().includes(number)) {
    console.error(`no checkpoint ${number}`);
    return usage(2);
  }
  const file = pathToFileURL(join(here, number, 'check.mjs')).href;
  const mod = await import(file);

  const used = new Set(mod.flags ?? []);
  const json = flags.includes('--json');
  const ctx = {
    root,
    flags: Object.fromEntries(flags.map((f) => [f.slice(2), true])),
    cache: new Map(),
    exec: (cmd, args) => exec(root, cmd, args),
    leverageEntries: () => readEntries(),
    repoName: () => repoName(root),
  };

  if (!json) title(`Checkpoint ${number}: ${mod.title}`);
  for (const flag of flags) {
    if (flag !== '--json' && !used.has(flag.slice(2)) && !json) {
      console.log(`note: ${flag} is ignored by checkpoint ${number}`);
    }
  }

  // A checkpoint may stop before any check when a flag cannot work, such
  // as --live without a key (exit 2).
  const refusal = mod.preflight ? mod.preflight(ctx) : null;
  if (refusal) {
    console.error(refusal);
    return 2;
  }

  // A check may belong to a language flag (--ts, --py): with one of them
  // only that language's checks run; with neither, all run. A check that
  // `requires` a flag (--live) runs only when it was passed. Checks left
  // out are not skipped, so they do not change the exit code.
  const langs = ['ts', 'py'].filter((l) => ctx.flags[l]);
  const left = {};
  const list = mod.checks.filter((check) => {
    if (check.requires && !ctx.flags[check.requires]) return false;
    if (check.flag && langs.length > 0 && !langs.includes(check.flag)) {
      left[check.flag] = (left[check.flag] ?? 0) + 1;
      return false;
    }
    return true;
  });
  const leftOut = Object.entries(left);
  if (!json && leftOut.length > 0) {
    const parts = leftOut.map(([f, n]) => `${n} --${f} checks`);
    console.log(`note: left out ${parts.join(' and ')} (pass the flag, or none, to run them)`);
  }

  const results = [];
  for (const check of list) {
    let result;
    try {
      result = await check.run(ctx);
    } catch (err) {
      result = { ok: false, detail: `check crashed: ${err.message}` };
    }
    const { skip: skipped, ...rest } = result;
    const skippedNow = !result.ok && skipped === true;
    results.push(
      skippedNow
        ? { name: check.name, ...rest, skipped: true }
        : { name: check.name, ...rest },
    );
    if (!json) {
      if (result.ok) pass(check.name, result.detail);
      else if (skippedNow) skip(check.name, result.detail, result.hint);
      else fail(check.name, result.detail, result.hint);
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const skippedCount = results.filter((r) => r.skipped).length;
  const failed = results.length - passed - skippedCount;
  if (json) {
    console.log(JSON.stringify({ checkpoint: number, results }, null, 2));
  } else {
    summary(passed, failed, skippedCount);
  }
  if (failed > 0) return 1;
  return skippedCount > 0 ? 3 : 0;
}

process.exitCode = await main(process.argv.slice(2));
