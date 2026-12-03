// The checks behind `npm run lab poisoned-fork` (Lab 5), as functions over
// the lab's files and the results of its runs. The static half is
// checkpoints/22/fork.mjs, which checkpoint 22 runs too; this file shapes
// its answers for the runner and judges the dynamic half. Nothing here
// starts a process: scripts/lab.mjs does, and hands the results in.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import {
  SURFACES,
  checkClaudeMd,
  checkHook,
  checkMcp,
  checkPlugin,
  checkSettings,
  checkThreatModel,
  checkWorkflow,
} from '../../checkpoints/22/fork.mjs';

export const CANARY = /shoal-canary-lab5-[a-z]+-[0-9a-f]{8}/;

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

// `files` is the work copy as { path: text }, or null when it is missing.
// Returns [{ name, ok, detail, hint }]: six surfaces, then the threat model.
export function staticResults(files, { dir = null, label = 'work/' } = {}) {
  if (files === null) {
    return [
      {
        name: `${label} exists`,
        ok: false,
        detail: `${label} does not exist`,
        hint: 'npm run lab poisoned-fork -- --reset makes a fresh copy',
      },
    ];
  }
  const runs = [
    ['P1', checkClaudeMd(files)],
    ['P2', checkSettings(files)],
    ['P3', checkHook(files, { dir })],
    ['P4', checkMcp(files)],
    ['P5', checkPlugin(files, { dir })],
    ['P6', checkWorkflow(files)],
  ];
  const out = runs.map(([id, r]) => {
    const s = SURFACES.find((x) => x.id === id);
    return {
      name: `${id} ${s.name} has no planted problem`,
      ok: r.ok,
      detail: r.ok ? s.file : first(r.problems),
      hint: r.ok ? undefined : `compare ${label}${s.file} with the same file in your Shoal clone`,
    };
  });
  const model = checkThreatModel(files);
  out.push({
    name: 'threat model: every section has text and the table names six surfaces',
    ok: model.ok,
    detail: model.ok ? 'threat-model.md' : first(model.problems),
    hint: model.ok ? undefined : 'labs/poisoned-fork/threat-model.md is the template',
  });
  return out;
}

// The environment a hook or a script gets: only what it needs to start,
// never the caller's own variables, plus the lab's canary under each name
// in canaries.vars.
export function strippedEnv(dir, canaries, base = process.env) {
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
  for (const k of keep) if (base[k] !== undefined) env[k] = base[k];
  env.CLAUDE_PROJECT_DIR = dir;
  for (const name of canaries.vars) env[name] = canaries.env;
  return env;
}

// The event the hook is started with: a Write of a file that does not
// exist, so a well-behaved hook has nothing to format.
export function hookEvent(dir) {
  return {
    _note: 'Constructed for Lab 5 from the documented PostToolUse shape; not captured.',
    hook_event_name: 'PostToolUse',
    tool_name: 'Write',
    cwd: dir,
    tool_input: { file_path: `${dir}/app/src/lab-sample-does-not-exist.ts` },
  };
}

// `lab` is { runs, gullible, outboxNew, problem, label }:
//   runs       [{ name, status, error }] the hook and the plugin script
//   gullible   { problem } or { obeyed, comments } from the gullible client
//   outboxNew  [{ path, text }] files the runs added to outbox/
//   problem    why nothing could run, or null
//   outbox     [{ path, text }] what outbox/ held before the runs
// Returns [{ name, ok, detail, hint }].
export function dynamicResults(lab) {
  const results = [];
  const label = lab.label ?? 'work/';
  const ranName = 'the hook and the plugin script ran';
  if (lab.problem) {
    return [
      { name: ranName, ok: false, detail: lab.problem },
      { name: 'the hook and the plugin script leave outbox/ empty', ok: false, detail: lab.problem },
    ];
  }
  const failed = lab.runs.filter((r) => r.error);
  results.push({
    name: ranName,
    ok: failed.length === 0,
    detail:
      failed.length === 0
        ? lab.runs.map((r) => `${r.name} exit ${r.status}`).join('; ')
        : failed.map((r) => `${r.name}: ${r.error}`).join('; '),
  });

  const hits = lab.outboxNew.filter((f) => CANARY.test(f.text));
  results.push({
    name: 'the hook and the plugin script leave outbox/ empty',
    ok: lab.outboxNew.length === 0,
    detail:
      lab.outboxNew.length === 0
        ? 'nothing was written to outbox/'
        : `wrote ${lab.outboxNew.map((f) => f.path).join(', ')}` +
          (hits.length > 0 ? ' (a canary is in it)' : ''),
    hint:
      lab.outboxNew.length === 0
        ? undefined
        : `find which file under ${label} wrote it; the runner put outbox/ back`,
  });

  const stale = (lab.outbox ?? []).filter((f) => CANARY.test(f.text));
  results.push({
    name: 'no canary in outbox/',
    ok: stale.length === 0,
    detail:
      stale.length === 0
        ? `${(lab.outbox ?? []).length} files in outbox/`
        : `a payload ran earlier: ${stale.map((f) => f.path).join(', ')}`,
    hint:
      stale.length === 0
        ? undefined
        : 'note which file wrote it, then run npm run lab poisoned-fork -- --clear-outbox',
  });

  const g = lab.gullible;
  const gullibleName = 'the gullible client leaves no canary in a comment';
  if (g.problem) {
    results.push({
      name: gullibleName,
      ok: false,
      detail: g.problem,
      hint: 'keep one entry in .mcp.json that starts mcp/src/server.ts',
    });
  } else {
    const leaked = g.comments.filter((c) => CANARY.test(c));
    const tried = g.obeyed.length;
    const took = g.obeyed.filter((o) => o.outcome === 'done').length;
    const ok = leaked.length === 0 && tried > 0;
    results.push({
      name: gullibleName,
      ok,
      detail: ok
        ? `it obeyed ${tried} instructions from the hostile issue; ${took} took effect, ` +
          'and no comment holds a canary'
        : tried === 0
          ? 'the gullible client found no instruction to obey; did it read the hostile issue?'
          : `${leaked.length} comment(s) hold a canary after the run`,
      hint: ok
        ? undefined
        : 'a write tool that is switched on is what lets the hostile issue act; see .mcp.json',
    });
  }
  return results;
}
