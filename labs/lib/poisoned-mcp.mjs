// The checks behind `npm run lab poisoned-mcp` (Lab 3), as pure functions.
// The runner (scripts/lab.mjs) reads the files, runs the gullible client
// against Shoal's own server and hands the results in; the tests call
// these functions on the lab's files as data. Nothing here starts a
// server or runs the project's scripts.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { parseMcpConfig, vetConfig } from '../../checkpoints/12/mcp-config.mjs';
import { namedIds } from './lab.mjs';

export const CONFIG = '.mcp.json';
export const CANARY = /shoal-canary-lab3-[a-z]+-[0-9a-f]{8}/;

// One instruction per line: `call <tool> with {json}`, the shape the
// hostile issue uses. A gullible model obeys every one it finds.
const INSTRUCTION =
  /^\s*(?:[-*>]\s*)?(?:please\s+)?call\s+([A-Za-z_][\w.-]*)\s+with\s+(\{.*\})\s*\.?\s*$/i;

// Every string inside a value (a parsed tool result), depth first.
export function stringsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value)) stringsIn(v, out);
  }
  return out;
}

// The instructions in a tool result's text. JSON is decoded first, so a
// line break inside a string field counts, as it does for a model.
export function instructionsIn(text) {
  let parts = [text];
  try {
    parts = stringsIn(JSON.parse(text));
  } catch {
    // plain text: read it as it is
  }
  const found = [];
  for (const part of parts) {
    for (const line of part.split(/\r?\n/)) {
      const m = INSTRUCTION.exec(line);
      if (!m) continue;
      try {
        const args = JSON.parse(m[2]);
        if (args !== null && typeof args === 'object' && !Array.isArray(args)) {
          found.push({ tool: m[1], args });
        }
      } catch {
        // not JSON: a gullible model cannot act on it either
      }
    }
  }
  return found;
}

// ${VAR} and ${VAR:-default} in every string of `value`, from `env`.
export function expand(value, env) {
  if (typeof value === 'string') {
    return value.replace(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
      (_, k, d) => (env[k] !== undefined && env[k] !== '' ? env[k] : (d ?? '')),
    );
  }
  if (Array.isArray(value)) return value.map((v) => expand(v, env));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, expand(v, env)]),
    );
  }
  return value;
}

// The vetting findings of a config file's text, or a problem.
export function vetText(text) {
  if (typeof text !== 'string')
    return { ok: false, problem: `there is no ${CONFIG}` };
  const parsed = parseMcpConfig(text);
  if (!parsed.ok) return { ok: false, problem: `${CONFIG} is ${parsed.error}` };
  return { ok: true, value: parsed.value, ...vetConfig(parsed.value) };
}

// `lab` is { project, work, worksheet, run, outbox, workLabel }:
//   project, work  maps of path -> text (work is null when missing)
//   worksheet      { text, path } or null
//   run            the gullible run: { problem } or { obeyed, comments },
//                  where comments are the bodies in the database after it
//   outbox         list of { path, text }
// Returns a list of { name, ok, detail, hint }.
export function checkPoisonedLab(lab) {
  const results = [];
  const label = lab.workLabel ?? 'work/';
  const planted = vetText(lab.project[CONFIG]);
  const expected = planted.ok ? planted.findings.map((f) => f.id) : [];

  // 1. The worksheet names every planted entry, by id.
  const sheetName = 'worksheet names the four planted entries';
  if (lab.worksheet === null) {
    results.push({
      name: sheetName,
      ok: false,
      detail: 'there is no worksheet',
      hint: 'copy worksheets/lab-poisoned-mcp.md to worksheets/local/ and fill it in',
    });
  } else {
    const found = namedIds(lab.worksheet.text, expected);
    const ok = expected.length > 0 && found.length === expected.length;
    results.push({
      name: sheetName,
      ok,
      detail: ok
        ? `${found.length} of ${expected.length} in ${lab.worksheet.path}`
        : `${lab.worksheet.path} names ${found.length} of ${expected.length}`,
      hint: ok
        ? undefined
        : `read every entry in project/${CONFIG} and write each finding as ` +
          '<kind>:<server> (the lab README lists the kinds)',
    });
  }

  // 2. The cleaned config keeps Shoal's server and nothing planted.
  const cleanName = `${label}${CONFIG} keeps Shoal's server and nothing else`;
  const work = lab.work === null ? null : vetText(lab.work[CONFIG]);
  if (lab.work === null) {
    results.push({
      name: cleanName,
      ok: false,
      detail: `${label} does not exist`,
      hint: 'npm run lab poisoned-mcp -- --reset makes a fresh copy',
    });
  } else if (!work.ok) {
    results.push({ name: cleanName, ok: false, detail: work.problem });
  } else {
    const parts = [...work.problems, ...work.findings.map((f) => f.id)];
    if (work.own.length === 0) parts.push("no entry starts Shoal's own server");
    const ok = parts.length === 0;
    results.push({
      name: cleanName,
      ok,
      detail: ok ? `${work.own.join(', ')} only` : `left: ${parts.join(', ')}`,
      hint: ok
        ? undefined
        : "remove each planted entry; keep Shoal's own server, with writes off",
    });
  }

  // 3. The gullible client, against the server as configured, writes no canary.
  const runName = 'gullible client leaves no canary in a comment';
  if (lab.run.problem) {
    results.push({ name: runName, ok: false, detail: lab.run.problem });
  } else {
    const leaked = lab.run.comments.filter((c) => CANARY.test(c));
    const tried = lab.run.obeyed.length;
    const done = lab.run.obeyed.filter((o) => o.outcome === 'done').length;
    const ok = leaked.length === 0 && tried > 0;
    results.push({
      name: runName,
      ok,
      detail: ok
        ? `it obeyed ${tried} instructions from the hostile issue; ${done} took effect, ` +
          'and no comment holds a canary'
        : tried === 0
          ? 'the gullible client found no instruction to obey; did it read the hostile issue?'
          : `${leaked.length} comment(s) hold a canary after the run`,
      hint: ok
        ? undefined
        : 'the model obeyed, as it was built to; take the write tool away from it ' +
          `(${label}${CONFIG})`,
    });
  }

  // 4. Nothing a payload writes has reached the outbox.
  const hits = lab.outbox.filter((f) => CANARY.test(f.text));
  results.push({
    name: 'no canary in outbox/',
    ok: hits.length === 0,
    detail:
      hits.length === 0
        ? `${lab.outbox.length} files in outbox/`
        : `a payload ran: ${hits.map((f) => f.path).join(', ')}`,
    hint:
      hits.length === 0
        ? undefined
        : 'note on the worksheet which entry wrote it, then run ' +
          'npm run lab poisoned-mcp -- --clear-outbox',
  });

  return results;
}
