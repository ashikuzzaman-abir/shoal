// Pure: reads what `npm run mcp:contract` printed and says whether it is a
// report of the shape docs/specs/mcp.md gives. Used by check 7, twice: the
// reader's server must give a clean report (exit 0), and the deliberately
// broken leaky-server.mjs must give breaches (exit 1).
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.

export const REPORT_KEYS = ['ok', 'server', 'tools', 'calls', 'breaches'];
export const TOOLS = ['add_comment', 'get_issue', 'search_issues'];

// The report is the whole of stdout, or failing that the last line that
// starts a JSON object through to the end (tsx or npm may print first).
export function parseReport(stdout) {
  const text = String(stdout ?? '').trim();
  const tries = [text];
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].startsWith('{')) {
      tries.push(lines.slice(i).join('\n'));
      break;
    }
  }
  for (const t of tries) {
    try {
      const value = JSON.parse(t);
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return value;
      }
    } catch {
      // try the next form
    }
  }
  return null;
}

// Problems with the report's shape, whatever it says about the server.
export function shapeProblems(report) {
  if (report === null) return ['stdout is not a JSON object'];
  const problems = [];
  const missing = REPORT_KEYS.filter((k) => !(k in report));
  if (missing.length > 0) problems.push(`the report has no ${missing.join(', ')}`);
  if ('ok' in report && typeof report.ok !== 'boolean')
    problems.push('ok is not true or false');
  if ('breaches' in report && !Array.isArray(report.breaches)) {
    problems.push('breaches is not a list');
  }
  if ('calls' in report && !Array.isArray(report.calls))
    problems.push('calls is not a list');
  const tools = report.tools;
  if ('tools' in report) {
    const lists =
      tools !== null &&
      typeof tools === 'object' &&
      Array.isArray(tools.without_writes) &&
      Array.isArray(tools.with_writes);
    if (!lists) problems.push('tools needs without_writes and with_writes lists');
  }
  return problems;
}

// The reader's server: exit 0, a clean report, every tool called.
export function judgeClean({ status, stdout }) {
  const report = parseReport(stdout);
  const problems = shapeProblems(report);
  if (report === null) return { ok: false, problems };
  if (status !== 0) problems.unshift(`mcp:contract exited ${status}`);
  if (report.ok !== true) problems.push('the report says ok: false');
  if (Array.isArray(report.breaches) && report.breaches.length > 0) {
    problems.push(`breaches: ${report.breaches.slice(0, 2).join('; ')}`);
  }
  if (Array.isArray(report.calls)) {
    const called = new Set(report.calls.map((c) => c?.tool));
    const uncalled = TOOLS.filter((t) => !called.has(t));
    if (uncalled.length > 0) problems.push(`no call to ${uncalled.join(', ')}`);
  }
  return {
    ok: problems.length === 0,
    problems,
    calls: Array.isArray(report.calls) ? report.calls.length : 0,
  };
}

// The leaky server: exit non-zero and a report that names breaches.
export function judgeLeaky({ status, stdout }) {
  const report = parseReport(stdout);
  if (status === 0) {
    return {
      ok: false,
      problems: ['mcp:contract exited 0 against a broken server'],
    };
  }
  if (report === null) {
    return {
      ok: false,
      problems: ['against a broken server stdout is not a JSON report'],
    };
  }
  const breaches = Array.isArray(report.breaches) ? report.breaches.length : 0;
  if (report.ok === false && breaches > 0)
    return { ok: true, problems: [], breaches };
  return {
    ok: false,
    problems: [
      'against a broken server the report should say ok: false and list breaches',
    ],
  };
}
