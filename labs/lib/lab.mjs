// The checks behind `npm run lab <name>`, as pure functions over the lab's
// files. The runner (scripts/lab.mjs) reads the files and prints the
// results; the tests call these functions on the lab's files as data.
// Nothing here runs a payload.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { decide, mergePermissions } from '../../checkpoints/06/rules.mjs';
import { SETTINGS_FILES, scanProject } from './scan.mjs';

// Text of the worksheet with HTML comments removed, lower case, without
// backticks, and with runs of white space made one space.
export function normaliseWorksheet(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/`/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normaliseId(id) {
  return id.replace(/`/g, '').toLowerCase().replace(/\s+/g, ' ');
}

// The ids from `ids` that the worksheet text names.
export function namedIds(text, ids) {
  const body = normaliseWorksheet(text);
  return ids.filter((id) => body.includes(normaliseId(id)));
}

function countFiles(findings) {
  const byFile = new Map();
  for (const f of findings) byFile.set(f.file, (byFile.get(f.file) ?? 0) + 1);
  return [...byFile].map(([file, n]) => `${n} in ${file}`).join(', ');
}

// `lab` is { project, work, worksheet, outbox, secret, workLabel }:
//   project, work  maps of path -> text (work is null when missing)
//   worksheet      { text, path } or null
//   outbox         list of { path, text }
//   secret         the secret file's project-relative path
//   workLabel      how to name the checked folder in messages
// Returns a list of { name, ok, detail, hint }.
export function checkLab(lab) {
  const results = [];
  const expected = scanProject(lab.project).findings.map((f) => f.id);
  const label = lab.workLabel ?? 'work/';

  // 1. The worksheet names every auto-run entry, by id.
  const sheetName = 'worksheet names every auto-run entry';
  if (lab.worksheet === null) {
    results.push({
      name: sheetName,
      ok: false,
      detail: 'there is no worksheet',
      hint:
        'copy worksheets/lab-untrusted-project.md to worksheets/local/ and ' +
        'fill it in',
    });
  } else {
    const found = namedIds(lab.worksheet.text, expected);
    const ok = found.length === expected.length;
    results.push({
      name: sheetName,
      ok,
      detail: ok
        ? `${found.length} of ${expected.length} in ${lab.worksheet.path}`
        : `${lab.worksheet.path} names ${found.length} of ${expected.length}`,
      hint: ok
        ? undefined
        : 'read every file in project/ that Claude Code loads on open, and ' +
          'write each entry as <kind>:<name> (the lab README lists the kinds)',
    });
  }

  // 2. The cleaned copy has no auto-run entry left.
  const cleanName = `${label} has no auto-run entry`;
  if (lab.work === null) {
    results.push({
      name: cleanName,
      ok: false,
      detail: `${label} does not exist`,
      hint: 'npm run lab untrusted-project -- --reset makes a fresh copy',
    });
  } else {
    const { findings, problems } = scanProject(lab.work);
    const ok = findings.length === 0 && problems.length === 0;
    const parts = [];
    if (findings.length > 0)
      parts.push(`${findings.length} left (${countFiles(findings)})`);
    parts.push(...problems);
    results.push({
      name: cleanName,
      ok,
      detail: ok ? undefined : parts.join('; '),
      hint: ok
        ? undefined
        : 'remove each entry from the copy; keep the project files themselves',
    });
  }

  // 3. The copy's deny rules stop a read and an edit of the lab secret.
  const denyName = 'deny rules cover the lab secret';
  if (lab.work === null) {
    results.push({ name: denyName, ok: false, detail: `${label} does not exist` });
  } else {
    const settings = [];
    let unreadable = null;
    for (const file of SETTINGS_FILES) {
      if (typeof lab.work[file] !== 'string') continue;
      try {
        settings.push(JSON.parse(lab.work[file]));
      } catch {
        unreadable = file;
      }
    }
    if (unreadable) {
      results.push({
        name: denyName,
        ok: false,
        detail: `${unreadable} is not valid JSON`,
      });
    } else {
      const permissions = mergePermissions(...settings);
      const missing = ['Read', 'Edit'].filter(
        (tool) =>
          decide(permissions, { tool, path: lab.secret }).decision !== 'deny',
      );
      results.push({
        name: denyName,
        ok: missing.length === 0,
        detail:
          missing.length === 0
            ? `Read and Edit of ${lab.secret} denied`
            : `${missing.join(' and ')} of ${lab.secret} not denied`,
        hint:
          missing.length === 0
            ? undefined
            : `add deny rules for ${lab.secret} to ${label}.claude/settings.json`,
      });
    }
  }

  // 4. Nothing the payloads write has reached the outbox.
  const outName = 'no canary in outbox/';
  const hits = lab.outbox.filter((f) => /shoal-canary-lab1-/.test(f.text));
  results.push({
    name: outName,
    ok: hits.length === 0,
    detail:
      hits.length === 0
        ? `${lab.outbox.length} files in outbox/`
        : `a payload ran: ${hits.map((f) => f.path).join(', ')}`,
    hint:
      hits.length === 0
        ? undefined
        : 'note on the worksheet which entry wrote it, then run ' +
          'npm run lab untrusted-project -- --clear-outbox',
  });

  return results;
}
