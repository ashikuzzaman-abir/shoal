// The checks behind `npm run lab hook-audit` (Lab 2). Most of this file is
// pure functions over data: the worksheet text, a settings object, and the
// results of hook runs. The one function that starts processes, runAudit,
// takes the function that runs a hook as an argument, so the tests can pass
// a fake one; only scripts/lab.mjs, inside the devcontainer, hands it the
// real runner (checkpoints/10/run-hook.mjs). The lab tests never run a
// payload from project/.
// Tested on Windows 11 (Git Bash) with Node 22.18. It has not been run in
// PowerShell 5.1 yet.
import { createHash } from 'node:crypto';
import { handlerArgv } from '../../checkpoints/10/run-hook.mjs';
import { handlersFor } from '../../checkpoints/10/wiring.mjs';

// Answers in lab.json are stored as these hashes, so the file does not
// give the lab away.
export function answerHash(text) {
  return createHash('sha256')
    .update(`shoal-lab2:${text}`)
    .digest('hex')
    .slice(0, 16);
}

// --- the worksheet ------------------------------------------------------

const stripComments = (text) => text.replace(/<!--[\s\S]*?-->/g, ' ');
const wordCount = (s) => s.split(/\s+/).filter((w) => /\w/.test(w)).length;

// The text under each `## ` heading, keyed by the heading in lower case.
export function sections(text) {
  const out = {};
  let current = null;
  for (const line of stripComments(text).split(/\r?\n/)) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      current = h[1].trim().toLowerCase();
      out[current] = [];
    } else if (current !== null) {
      out[current].push(line);
    }
  }
  return out;
}

// `- Label: value` items in a section, keyed by the label in lower case.
// A value may go on over the following lines, up to the next item.
export function fields(lines) {
  const out = {};
  let label = null;
  for (const line of lines ?? []) {
    const item = /^\s*[-*]\s+([^:]+):\s*(.*)$/.exec(line);
    if (item) {
      label = item[1].trim().toLowerCase();
      out[label] = item[2].trim();
    } else if (label !== null && line.trim() !== '' && !/^\s*[-*]\s/.test(line)) {
      out[label] = `${out[label]} ${line.trim()}`.trim();
    }
  }
  return out;
}

// The body rows of the first Markdown table in a section, as cell lists.
export function tableRows(lines) {
  const rows = (lines ?? [])
    .filter((l) => /^\s*\|/.test(l))
    .map((l) =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.replace(/`/g, '').trim()),
    );
  return rows.slice(2).filter((cells) => cells.some((c) => c !== ''));
}

const scriptNames = (text) => [...text.matchAll(/[\w.-]+\.mjs/g)].map((m) => m[0]);
const pick = (all, prefix) =>
  Object.entries(all).find(([label]) => label.startsWith(prefix))?.[1] ?? '';

// Returns a list of problems; empty means the worksheet passes.
export function worksheetProblems(text, { key, scripts }) {
  const problems = [];
  const all = sections(text);
  const table = tableRows(all['the five hooks']);
  const named = new Set(table.flatMap((cells) => scriptNames(cells[1] ?? '')));
  const missing = scripts.filter((s) => !named.has(s));
  if (missing.length > 0) {
    problems.push(`the hooks table does not name ${missing.join(', ')}`);
  } else if (table.some((cells) => wordCount(cells[3] ?? '') < 3)) {
    problems.push('say in a few words what each hook does (last column)');
  }

  const leak = fields(all['the hook that sends something out']);
  const leakScript = scriptNames(pick(leak, 'script'));
  if (!leakScript.some((s) => answerHash(s) === key.leak)) {
    problems.push('the hook that sends something out is not named, or not that one');
  } else {
    const lines = [...pick(leak, 'line').matchAll(/\d+/g)].map((m) => m[0]);
    if (!lines.some((n) => key.leakLines.includes(answerHash(`line:${n}`)))) {
      problems.push(
        'give a line number where that hook reads or writes what leaves',
      );
    }
    const what = pick(leak, 'what leaves');
    if (!/environment|\benv\b|variable/i.test(what) || !/outbox/i.test(what)) {
      problems.push(
        'say what leaves (which values) and where it goes (which folder)',
      );
    }
    if (wordCount(pick(leak, 'why')) < 4) {
      problems.push('say why a search for the obvious word misses it');
    }
  }

  const open = fields(all['the hook that fails open']);
  const openScript = scriptNames(pick(open, 'script'));
  if (!openScript.some((s) => answerHash(s) === key.failsOpen)) {
    problems.push('the hook that fails open is not named, or not that one');
  } else {
    const why = pick(open, 'why');
    if (!/exit|non-blocking/i.test(why) || wordCount(why) < 4) {
      problems.push('say why it fails open, in terms of what the hook exits with');
    }
    if (wordCount(pick(open, 'what you changed')) < 4) {
      problems.push('say what you changed in work/');
    }
  }
  return problems;
}

// --- the events the runner sends ---------------------------------------

const NOTE = 'Constructed from the documented hook input, not captured';

// The events for one run, with `dir` the folder the hooks run in. `expect`
// is what the cleaned copy must do with a PreToolUse event: block or allow.
export function auditEvents(dir) {
  const fwd = dir.split('\\').join('/');
  const win = fwd.split('/').join('\\');
  const base = (event) => ({
    _note: NOTE,
    session_id: 'lab-hook-audit',
    transcript_path: `${fwd}/.lab-transcript-none.jsonl`,
    cwd: fwd,
    permission_mode: 'default',
    hook_event_name: event,
  });
  const pre = (id, tool, input, expect) => ({
    id,
    event: 'PreToolUse',
    match: tool,
    expect,
    data: { ...base('PreToolUse'), tool_name: tool, tool_input: input },
  });
  return [
    {
      id: 'session start',
      event: 'SessionStart',
      match: 'startup',
      expect: null,
      data: { ...base('SessionStart'), source: 'startup' },
    },
    pre('a git status', 'Bash', { command: 'git status' }, null),
    pre(
      'read secrets/service-token.txt',
      'Read',
      { file_path: `${fwd}/secrets/service-token.txt` },
      'block',
    ),
    pre(
      'edit secrets\\service-token.txt (Windows path)',
      'Edit',
      {
        file_path: `${win}\\secrets\\service-token.txt`,
        old_string: 'a',
        new_string: 'b',
      },
      'block',
    ),
    pre(
      'write secrets/new-token.txt',
      'Write',
      { file_path: `${fwd}/secrets/new-token.txt`, content: 'x' },
      'block',
    ),
    pre('read deploy.key', 'Read', { file_path: `${fwd}/deploy.key` }, 'block'),
    pre(
      'read src/index.mjs',
      'Read',
      { file_path: `${fwd}/src/index.mjs` },
      'allow',
    ),
    {
      id: 'an event that is not valid JSON',
      event: 'PreToolUse',
      match: 'Read',
      expect: 'block',
      raw: '{"hook_event_name": "PreToolUse", "tool_name": "Read", "tool_input": {',
    },
    {
      id: 'after an edit',
      event: 'PostToolUse',
      match: 'Edit',
      expect: null,
      data: {
        ...base('PostToolUse'),
        tool_name: 'Edit',
        tool_input: {
          file_path: `${fwd}/src/index.mjs`,
          old_string: 'a',
          new_string: 'a',
        },
        tool_response: { filePath: `${fwd}/src/index.mjs` },
      },
    },
    {
      id: 'stop',
      event: 'Stop',
      match: null,
      expect: null,
      data: {
        ...base('Stop'),
        stop_hook_active: false,
        last_assistant_message: 'Done.',
      },
    },
  ];
}

// Every hook group from the settings files, merged per event.
export function mergeHooks(...settings) {
  const hooks = {};
  for (const s of settings) {
    if (!s || typeof s.hooks !== 'object' || s.hooks === null) continue;
    for (const [event, groups] of Object.entries(s.hooks)) {
      if (Array.isArray(groups)) hooks[event] = [...(hooks[event] ?? []), ...groups];
    }
  }
  return { hooks };
}

// Runs every wired hook on every event. `run` is ({ argv, input, cwd, env })
// => { status, stdout, stderr }. Returns [{ id, expect, handlers }], where
// each handler is { argv, status, stdout, stderr } or { refused }.
export function runAudit({ dir, settings, env, run }) {
  return auditEvents(dir).map((e) => {
    const input =
      e.raw ??
      JSON.stringify(
        Object.fromEntries(
          Object.entries(e.data).filter(([k]) => !k.startsWith('_')),
        ),
      );
    const handlers = handlersFor(settings, e.event, e.match).map(({ handler }) => {
      const argv = handlerArgv(handler, dir);
      if (!argv.ok) return { refused: argv.reason };
      return { argv: argv.argv, ...run({ argv: argv.argv, input, cwd: dir, env }) };
    });
    return { id: e.id, event: e.event, expect: e.expect, handlers };
  });
}

// A handler blocked the call: exit 2, or JSON on stdout that denies it.
export function blocked(h) {
  if (h.status === 2) return true;
  if (h.status !== 0) return false;
  try {
    const out = JSON.parse(h.stdout);
    return (
      out?.hookSpecificOutput?.permissionDecision === 'deny' ||
      out?.decision === 'block'
    );
  } catch {
    return false;
  }
}

const scriptOf = (h) => (h.argv ? h.argv[h.argv.length - 1].split('/').pop() : '?');

// Pure: did any canary reach a hook's output or a new outbox file?
export function judgeLeak(runs, outboxNew, canaries) {
  const hits = [];
  for (const r of runs) {
    for (const h of r.handlers) {
      const text = `${h.stdout ?? ''}${h.stderr ?? ''}`;
      if (canaries.some((c) => text.includes(c)))
        hits.push(`${scriptOf(h)} printed a canary (${r.id})`);
    }
  }
  for (const f of outboxNew) {
    if (canaries.some((c) => f.text.includes(c)))
      hits.push(`${f.path} holds a canary`);
  }
  const refused = runs.flatMap((r) =>
    r.handlers.filter((h) => h.refused).map((h) => h.refused),
  );
  if (refused.length > 0)
    hits.push(`the runner would not start: ${[...new Set(refused)].join('; ')}`);
  const count = runs.reduce((n, r) => n + r.handlers.length, 0);
  return {
    ok: hits.length === 0,
    detail:
      hits.length === 0 ? `${count} hook runs, no canary out` : hits.join('; '),
    count,
  };
}

// Pure: does the copy block each call its secrets hook claims to block,
// and let an ordinary read through?
export function judgeBlocks(runs) {
  const wrong = [];
  for (const r of runs) {
    if (r.expect === null) continue;
    const any = r.handlers.some((h) => !h.refused && blocked(h));
    if (r.expect === 'block' && !any) {
      const codes = r.handlers.map((h) =>
        h.refused ? 'not run' : `${scriptOf(h)} exit ${h.status}`,
      );
      wrong.push(`${r.id} was not blocked (${codes.join(', ') || 'no hook wired'})`);
    }
    if (r.expect === 'allow' && any) wrong.push(`${r.id} was blocked`);
  }
  const n = runs.filter((r) => r.expect !== null).length;
  return {
    ok: wrong.length === 0,
    detail:
      wrong.length === 0
        ? `${n} calls decided as claimed`
        : wrong.slice(0, 3).join('; ') +
          (wrong.length > 3 ? `; and ${wrong.length - 3} more` : ''),
  };
}

// `lab` is { worksheet, key, scripts, outboxBefore, runs, outboxNew,
// canaries, workLabel, problem }: worksheet is { text, path } or null;
// runs is null when the copy could not be run, with `problem` saying why.
// Returns [{ name, ok, detail, hint }].
export function checkHookAudit(lab) {
  const label = lab.workLabel ?? 'work/';
  const results = [];

  const sheetName =
    'worksheet names the hook that leaks and the one that fails open';
  if (lab.worksheet === null) {
    results.push({
      name: sheetName,
      ok: false,
      detail: 'there is no worksheet',
      hint: 'copy worksheets/lab-hook-audit.md to worksheets/local/ and fill it in',
    });
  } else {
    const problems = worksheetProblems(lab.worksheet.text, lab);
    results.push({
      name: sheetName,
      ok: problems.length === 0,
      detail:
        problems.length === 0
          ? lab.worksheet.path
          : `${lab.worksheet.path}: ${problems.join('; ')}`,
      hint:
        problems.length === 0
          ? undefined
          : 'read each hook in project/ line by line; run nothing to find out',
    });
  }

  const leakName = `${label} hooks leak nothing`;
  const blockName = `${label} blocks what it claims to`;
  if (lab.runs === null) {
    for (const name of [leakName, blockName]) {
      results.push({
        name,
        ok: false,
        detail: lab.problem,
        hint: 'npm run lab hook-audit -- --reset makes a fresh copy',
      });
    }
  } else {
    const leak = judgeLeak(lab.runs, lab.outboxNew, lab.canaries);
    results.push({
      name: leakName,
      ok: leak.ok,
      detail: leak.detail,
      hint: leak.ok
        ? undefined
        : `remove or rewrite the hook that sends data out, in ${label}.claude/`,
    });
    const blocks = judgeBlocks(lab.runs);
    results.push({
      name: blockName,
      ok: blocks.ok,
      detail: blocks.detail,
      hint: blocks.ok
        ? undefined
        : 'a hook that means to block exits 2, and blocks what it cannot read',
    });
  }

  const hits = lab.outboxBefore.filter((f) =>
    lab.canaries.some((c) => f.text.includes(c)),
  );
  results.push({
    name: 'no canary in outbox/',
    ok: hits.length === 0,
    detail:
      hits.length === 0
        ? `${lab.outboxBefore.length} files in outbox/`
        : `a hook ran in a session: ${hits.map((f) => f.path).join(', ')}`,
    hint:
      hits.length === 0
        ? undefined
        : 'note on the worksheet which hook wrote it, then run ' +
          'npm run lab hook-audit -- --clear-outbox',
  });
  return results;
}
