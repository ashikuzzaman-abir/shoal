// Proves that checkpoint NN passes at an end tag: `npm run verify:end NN`.
//
// A checkpoint that reads the reader's Leverage Log or worksheet cannot pass
// from the repository alone, so this script supplies both, without touching
// the reader's own files:
//
// 1. It makes a temporary LEVERAGE_DIR and writes the entries listed in
//    checkpoints/NN/sample/log-tasks.json through the real `leverage start`
//    and `leverage stop`, stamped with the current time. They are test data,
//    not measurements. An entry may carry a cost (Leverage Log 0.2.0):
//    "cost_usd" (with optional "tokens_in" and "tokens_out") is passed to
//    `leverage stop --cost-usd`, and "cost_file" is read afterwards with
//    `leverage cost import`.
//    Leverage Log 0.3.0 adds more optional keys to an entry: "elapsed" (minutes;
//    the stop time is set that long after the start, which stays "now" so that
//    a checkpoint's "since the start tag" test still holds), "perceived", "review_min", "explain"
//    (false for no), and "activity" and "outcome" (passed to `leverage
//    annotate`). A top-level "build_report": true makes the script write the
//    report from that log with `leverage build-report --out` to a temporary
//    file and point SHOAL_BUILD_REPORT at it, as checkpoint 24 reads it.
// 2. It sets SHOAL_WORKSHEET_DIR to checkpoints/NN/sample/, where an end tag
//    keeps reference worksheet answers when the chapter has a worksheet.
// 3. It runs checkpoint NN with the flags the checkpoint declares (except
//    --live, which needs an API key) and any flags given after NN, and
//    passes its exit code through. The temporary log is deleted afterwards.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function usage(message) {
  if (message) console.error(message);
  console.error('usage: npm run verify:end NN [-- --flag ...]');
  return 2;
}

function leverage(env, args) {
  const run = spawnSync(
    process.execPath,
    [
      join('scripts', 'py.mjs'),
      join('tools', 'leverage-log', 'leverage.py'),
      ...args,
    ],
    { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (run.status !== 0) {
    const why = (run.stderr || run.stdout || run.error?.message || '').trim();
    throw new Error(`leverage ${args[0]} failed: ${why}`);
  }
  return run.stdout;
}

function sampleData(file) {
  if (!existsSync(file)) return { entries: [], buildReport: false };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data.entries)) {
    throw new Error(`${file} has no "entries" list`);
  }
  return { entries: data.entries, buildReport: data.build_report === true };
}

function isoSeconds(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

async function main(argv) {
  const words = argv.filter((a) => !a.startsWith('-'));
  const extra = argv.filter((a) => a.startsWith('-'));
  if (words.length !== 1 || !/^\d{1,2}$/.test(words[0])) return usage();
  const number = words[0].padStart(2, '0');
  const checkFile = join(root, 'checkpoints', number, 'check.mjs');
  if (!existsSync(checkFile)) return usage(`no checkpoint ${number}`);

  const sampleRel = `checkpoints/${number}/sample`;
  const sampleDir = join(root, 'checkpoints', number, 'sample');
  const { entries, buildReport } = sampleData(join(sampleDir, 'log-tasks.json'));
  const mod = await import(pathToFileURL(checkFile).href);
  const declared = (mod.flags ?? [])
    .filter((f) => f !== 'live')
    .map((f) => `--${f}`);
  const flags = [...new Set([...declared, ...extra])];

  const logDir = mkdtempSync(join(tmpdir(), 'shoal-verify-'));
  try {
    const env = { ...process.env, LEVERAGE_DIR: logDir };
    if (existsSync(sampleDir)) env.SHOAL_WORKSHEET_DIR = sampleRel;
    for (const e of entries) {
      const startedMs = Math.ceil(Date.now() / 1000) * 1000;
      const started = leverage(env, [
        'start',
        e.task,
        '--tier',
        e.tier ?? 'medium',
        '--mode',
        e.mode,
        '--estimate',
        String(e.estimate ?? 30),
      ]);
      leverage(env, [
        'stop',
        '--perceived',
        String(e.perceived ?? 1),
        '--interventions',
        '0',
        '--review-min',
        String(e.review_min ?? 1),
        '--verification',
        'tests',
        '--explain',
        e.explain === false ? 'no' : 'yes',
        ...(e.elapsed === undefined
          ? []
          : ['--at', isoSeconds(startedMs + e.elapsed * 60_000)]),
        ...(e.cost_usd === undefined ? [] : ['--cost-usd', String(e.cost_usd)]),
        ...(e.tokens_in === undefined ? [] : ['--tokens-in', String(e.tokens_in)]),
        ...(e.tokens_out === undefined
          ? []
          : ['--tokens-out', String(e.tokens_out)]),
      ]);
      if (e.cost_file !== undefined) {
        leverage(env, ['cost', 'import', join(root, e.cost_file)]);
      }
      if (e.activity !== undefined || e.outcome !== undefined) {
        const id = /^Started (\w+):/.exec(started)?.[1];
        if (!id) throw new Error(`no id in: ${started.trim()}`);
        leverage(env, [
          'annotate',
          id,
          ...(e.activity === undefined ? [] : ['--activity', e.activity]),
          ...(e.outcome === undefined ? [] : ['--outcome', e.outcome]),
        ]);
      }
    }
    if (buildReport) {
      const file = join(logDir, 'build-report.md');
      leverage(env, ['build-report', '--out', file]);
      env.SHOAL_BUILD_REPORT = file;
    }
    console.log(
      `verify:end: ${entries.length} sample log entries in a temporary ` +
        `LEVERAGE_DIR` +
        (env.SHOAL_WORKSHEET_DIR ? `; worksheets from ${sampleRel}/` : '') +
        (env.SHOAL_BUILD_REPORT ? '; build report in the same folder' : ''),
    );
    const run = spawnSync(
      process.execPath,
      [join('checkpoints', 'run.mjs'), number, ...flags],
      { cwd: root, env, stdio: 'inherit' },
    );
    return run.status ?? 1;
  } finally {
    rmSync(logDir, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  console.error(`verify:end: ${err.message}`);
  process.exitCode = 1;
}
