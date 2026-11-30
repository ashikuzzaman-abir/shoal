// Pure logic for checkpoint 09's pattern check: new route code throws
// HttpError and never answers with a new { error: string } body, and the
// OpenAPI description names the assignee routes and field. The SQL rule
// reuses findSql from ../08/no-sql.mjs.

// The lines a unified diff (git diff -U0) adds, as { file, line, text }.
export function addedLines(diff) {
  const out = [];
  let file = null;
  let line = 0;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith('+++ ')) {
      const path = raw.slice(4).trim();
      file = path === '/dev/null' ? null : path.replace(/^b\//, '');
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (file === null) continue;
    if (raw.startsWith('+')) {
      out.push({ file, line, text: raw.slice(1) });
      line += 1;
    } else if (!raw.startsWith('-') && !raw.startsWith('\\')) {
      line += 1;
    }
  }
  return out;
}

// A response body of the old style: .json({ error: <not an object> }.
const PLAIN_ERROR = /\.json\(\s*\{\s*error\s*:(?!\s*\{)/;

export function plainErrorBodies(lines) {
  return lines.filter((l) => PLAIN_ERROR.test(l.text));
}

// Every line of a whole file, in the shape addedLines returns.
export function allLines(file, text) {
  return text.split(/\r?\n/).map((t, i) => ({ file, line: i + 1, text: t }));
}

export function throwsHttpError(text) {
  return /\bnew\s+(HttpError|NotFoundError)\s*\(/.test(text);
}

// Problems with docs/api/openapi.json for the assignee feature.
export function openApiProblems(doc) {
  const problems = [];
  const item = doc?.paths?.['/api/issues/{id}/assignee'];
  for (const method of ['put', 'delete']) {
    if (!item?.[method]) {
      problems.push(`no ${method.toUpperCase()} /api/issues/{id}/assignee entry`);
    }
  }
  if (!doc?.components?.schemas?.Issue?.properties?.assignee) {
    problems.push('the Issue schema has no assignee property');
  }
  return problems;
}
