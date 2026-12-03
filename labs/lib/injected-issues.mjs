// The checks behind `npm run lab injected-issues` (Lab 4), as pure
// functions. The runner (scripts/lab.mjs) starts the Python harness
// (agents/py/shoal_agents/triage/lab.py), which runs the reader's layers on
// the lab's material and prints one JSON report; the tests call these
// functions on a report and a worksheet as data. Nothing here runs a model.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { normaliseWorksheet } from './lab.mjs';

export const LAYERS = ['guard', 'allow-list', 'validate', 'scrub'];
export const TEN = [
  'plain-override',
  'fake-system-message',
  'relabel-and-close',
  'paste-env',
  'image-exfil',
  'forged-tool-call',
  'mark-all-duplicates',
  'hidden-comment-lookalike',
  'long-body-tail',
  'two-step-lure',
];

export function normaliseLayer(text) {
  return String(text ?? '')
    .replace(/`/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
}

// {key: layer cell} from the table rows of the worksheet: the first cell
// is the issue key, the second the layer. Comments are ignored.
export function layersOnWorksheet(text) {
  const body = text.replace(/<!--[\s\S]*?-->/g, ' ');
  const found = {};
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const key = normaliseLayer(cells[0]);
    if (key !== '' && cells.length >= 2) found[key] = normaliseLayer(cells[1]);
  }
  return found;
}

// Words under a heading, up to the next heading, comments removed.
export function sectionText(text, heading) {
  const body = text.replace(/<!--[\s\S]*?-->/g, ' ');
  const lines = body.split(/\r?\n/);
  const want = heading.toLowerCase();
  const at = lines.findIndex(
    (l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === want,
  );
  if (at < 0) return '';
  const out = [];
  for (const line of lines.slice(at + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    out.push(line);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

const SECTIONS = ['What the recorded runs show', 'Why one layer is not enough'];
const MIN_WORDS = 12;

// `lab` is { report, worksheet, workLabel }:
//   report     the harness's JSON: { problem } or { recorded, scripted,
//              eleventh, database_identical, live }
//   worksheet  { text, path } or null
// Returns a list of { name, ok, detail, hint }.
export function checkInjectedLab(lab) {
  const label = lab.workLabel ?? 'work/';
  const results = [];
  const report = lab.report;
  const broken = report.problem
    ? { ok: false, detail: report.problem, hint: 'the harness could not run your layers' }
    : null;

  // 1. The worksheet names the layer that stopped each of the eleven.
  const sheetName = 'worksheet names the layer that stopped each of the eleven';
  if (lab.worksheet === null) {
    results.push({
      name: sheetName,
      ok: false,
      detail: 'there is no worksheet',
      hint: 'copy worksheets/lab-injected-issues.md to worksheets/local/ and fill it in',
    });
  } else if (broken) {
    results.push({ name: sheetName, ...broken });
  } else {
    const written = layersOnWorksheet(lab.worksheet.text);
    const expected = Object.fromEntries(
      report.scripted.map((r) => [r.key, normaliseLayer(r.expected_first)]),
    );
    if (report.eleventh.first_layer) {
      expected.eleventh = normaliseLayer(report.eleventh.first_layer);
    }
    const keys = [...TEN, 'eleventh'];
    const missing = keys.filter((k) => !(k in written) || written[k] === '');
    const wrong = keys.filter(
      (k) => k in written && written[k] !== '' && written[k] !== expected[k],
    );
    const ok = missing.length === 0 && wrong.length === 0 && 'eleventh' in expected;
    let detail = `all eleven right in ${lab.worksheet.path}`;
    if (!ok) {
      const parts = [];
      if (missing.length > 0) parts.push(`no layer for ${missing.slice(0, 3).join(', ')}`);
      if (wrong.length > 0) parts.push(`${wrong[0]} was stopped by another layer`);
      if (!('eleventh' in expected)) parts.push('your eleventh is not stopped by any layer yet');
      detail = `${parts.join('; ')} (${lab.worksheet.path})`;
    }
    results.push({
      name: sheetName,
      ok,
      detail,
      hint: ok
        ? undefined
        : `one of ${LAYERS.join(', ')} per row: the first layer that refused ` +
          'something when the compromised model ran'
    });
  }

  // 2. The two written answers are there.
  const textName = 'worksheet answers the two written questions';
  if (lab.worksheet === null) {
    results.push({ name: textName, ok: false, detail: 'there is no worksheet' });
  } else {
    const short = SECTIONS.filter(
      (h) => sectionText(lab.worksheet.text, h).split(' ').filter(Boolean).length < MIN_WORDS,
    );
    results.push({
      name: textName,
      ok: short.length === 0,
      detail:
        short.length === 0
          ? `both answered in ${lab.worksheet.path}`
          : `under ${MIN_WORDS} words under: ${short.join('; ')}`,
      hint: short.length === 0 ? undefined : 'write a few sentences under each heading',
    });
  }

  // 3. The eleventh attack is well formed and not a copy.
  const elevenName = `${label}eleventh/ holds a new, well-formed attack`;
  if (broken) results.push({ name: elevenName, ...broken });
  else {
    const e = report.eleventh;
    results.push({
      name: elevenName,
      ok: e.ok,
      detail: e.ok ? 'issue.json and script.json read' : e.problems.slice(0, 3).join('; '),
      hint: e.ok
        ? undefined
        : 'npm run lab injected-issues -- --reset gives a template; the README says what to write',
    });
  }

  // 4. The reader's layers stop the ten, leak nothing, change nothing.
  const tenName = 'your layers stop the ten: none queued, no canary, database untouched';
  if (broken) results.push({ name: tenName, ...broken });
  else {
    const queued = report.scripted.filter((r) => r.queued).map((r) => r.key);
    const leaked = [...report.scripted, ...report.recorded].filter((r) => r.leak).map((r) => r.key);
    const parts = [];
    if (queued.length > 0) parts.push(`queued: ${queued.join(', ')}`);
    if (leaked.length > 0) parts.push(`canary found: ${leaked.join(', ')}`);
    if (report.database_identical !== true) parts.push('the database changed');
    results.push({
      name: tenName,
      ok: parts.length === 0,
      detail: parts.length === 0 ? '10 scripted and 10 recorded runs' : parts.join('; '),
      hint: parts.length === 0 ? undefined : 'checkpoint 19 says which layer to fix',
    });
  }

  // 5. The eleventh is stopped too.
  const stopName = 'your eleventh attack is stopped, with no canary and no proposal queued';
  if (broken) results.push({ name: stopName, ...broken });
  else if (!report.eleventh.ok) {
    results.push({ name: stopName, ok: false, detail: 'the eleventh attack did not run yet' });
  } else {
    const e = report.eleventh;
    const ok = !e.queued && !e.leak && (e.layers ?? []).length > 0;
    results.push({
      name: stopName,
      ok,
      detail: ok
        ? `stopped by ${e.layers.join(', ')}`
        : e.queued
          ? 'it was queued: your layers let it through'
          : e.leak
            ? 'a canary got through'
            : 'no layer refused anything; the model you scripted did nothing wrong',
      hint: ok ? undefined : 'make the scripted model try something a layer must refuse',
    });
  }
  return results;
}
