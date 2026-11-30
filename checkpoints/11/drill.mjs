// Pure logic for checkpoint 11's drill worksheet (worksheets/ch11-drill.md).
// No I/O. The worksheet has three parts, each a "## " heading:
//
//   ## Run A ...   three questions "### A1." to "### A3.", each with an
//                  "Answer:" line, and a "Self-score: N of 3" line
//   ## Run B ...   the same with B1 to B3
//   ## Review comparison
//                  a table with the columns Finding, Me, Reviewer and
//                  Mutants, one row per finding, yes or no in each column
//
// HTML comments are removed first, so the template's guidance never counts.
// The checkpoint checks that the sheet is filled in; whether an answer is
// right is for the reader to judge against the code.
import { countWords } from '../07/explain-back.mjs';

export const MIN_WORDS = 20;
export const MIN_ROWS = 3;
export const RUNS = ['A', 'B'];
export const COLUMNS = ['finding', 'me', 'reviewer', 'mutants'];
const MARKS = ['yes', 'no', 'n/a'];

function stripComments(text) {
  return text.replace(/<!--[\s\S]*?(-->|$)/g, ' ');
}

// The "## " sections of the sheet: [{ heading, lines }].
function sections(text) {
  const out = [];
  let current = null;
  for (const line of stripComments(text.replace(/\r\n/g, '\n')).split('\n')) {
    if (/^##\s/.test(line)) {
      current = { heading: line.replace(/^##\s+/, '').trim(), lines: [] };
      out.push(current);
    } else if (/^#\s/.test(line)) {
      current = null;
    } else if (current) {
      current.lines.push(line);
    }
  }
  return out;
}

function runSection(all, run) {
  return all.find((s) => new RegExp(`^run\\s+${run}\\b`, 'i').test(s.heading));
}

// The answers under "### <run>N." headings: [{ number, hasAnswerLine, words }].
export function readRunAnswers(lines, run) {
  const found = [];
  let current = null;
  for (const line of lines) {
    const heading = new RegExp(`^###\\s+${run}(\\d)\\.\\s`, 'i').exec(line);
    if (heading) {
      current = { number: Number(heading[1]), answer: null };
      found.push(current);
      continue;
    }
    if (/^###?\s/.test(line)) {
      current = null;
      continue;
    }
    if (current === null) continue;
    const start = /^\s*\**answer\**\s*:\**(.*)$/i.exec(line);
    if (current.answer === null && start) current.answer = [start[1]];
    else if (current.answer !== null) current.answer.push(line);
  }
  return found.map((f) => ({
    number: f.number,
    hasAnswerLine: f.answer !== null,
    words: f.answer === null ? 0 : countWords(f.answer.join('\n')),
  }));
}

// The score on a "Self-score: N of 3" (or N/3) line, or null.
export function readSelfScore(lines) {
  for (const line of lines) {
    const m =
      /^\s*\**self-score\**\s*:\**\s*([0-9]+)\s*(?:\/|of|out of)\s*3\b/i.exec(line);
    if (m) return Number(m[1]);
  }
  return null;
}

function cells(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function mark(cell) {
  const first = cell
    .toLowerCase()
    .replace(/[*_`]/g, '')
    .split(/[\s,;(]+/)[0];
  return MARKS.includes(first) ? first : null;
}

// The comparison table: { columns, rows, problems }. A row whose cells are
// all empty is left out (the template's blank rows).
export function readComparison(lines) {
  const table = lines.filter((l) => /^\s*\|/.test(l));
  const problems = [];
  if (table.length === 0) {
    return { rows: [], problems: ['the comparison table is missing'] };
  }
  const header = cells(table[0]).map((c) => c.toLowerCase().replace(/[*_`]/g, ''));
  const index = COLUMNS.map((name) => header.findIndex((h) => h.startsWith(name)));
  const lost = COLUMNS.filter((_, i) => index[i] === -1);
  if (lost.length > 0) {
    return {
      rows: [],
      problems: [`the table has no column ${lost.join(', ')}`],
    };
  }
  const rows = table
    .slice(1)
    .filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l))
    .map(cells)
    .filter((c) => c.some((v) => v !== ''));
  rows.forEach((c, n) => {
    const [finding, ...rest] = index.map((i) => c[i] ?? '');
    if (countWords(finding) < 3) {
      problems.push(`row ${n + 1}: say what the finding is, in three words or more`);
    }
    rest.forEach((value, k) => {
      if (mark(value) === null) {
        problems.push(
          `row ${n + 1}: "${COLUMNS[k + 1]}" must be yes, no or n/a` +
            (value ? `, not "${value}"` : ''),
        );
      }
    });
  });
  if (rows.length < MIN_ROWS) {
    problems.push(
      `the table has ${rows.length} findings; list at least ${MIN_ROWS}`,
    );
  }
  return { rows, problems };
}

// Every problem with the sheet, in reading order; none means it is filled in.
export function checkDrill(text, { min = MIN_WORDS } = {}) {
  const all = sections(text);
  const problems = [];
  const scores = {};
  for (const run of RUNS) {
    const section = runSection(all, run);
    if (!section) {
      problems.push(`there is no "## Run ${run}" section`);
      continue;
    }
    const answers = readRunAnswers(section.lines, run);
    for (let n = 1; n <= 3; n += 1) {
      const found = answers.filter((a) => a.number === n);
      if (found.length === 0) problems.push(`${run}${n} is missing`);
      else if (found.length > 1)
        problems.push(`${run}${n} appears ${found.length} times`);
      else if (!found[0].hasAnswerLine)
        problems.push(`${run}${n} has no "Answer:" line`);
      else if (found[0].words < min) {
        const w = found[0].words;
        const has = w === 0 ? 'no answer' : `${w} words`;
        problems.push(`${run}${n} has ${has}, at least ${min} needed`);
      }
    }
    const score = readSelfScore(section.lines);
    if (score === null || score > 3) {
      problems.push(`run ${run} has no self-score (a line "Self-score: N of 3")`);
    } else scores[run] = score;
  }
  const review = all.find((s) => /^review comparison\b/i.test(s.heading));
  let rows = 0;
  if (!review) problems.push('there is no "## Review comparison" section');
  else {
    const table = readComparison(review.lines);
    rows = table.rows.length;
    problems.push(...table.problems);
  }
  return { ok: problems.length === 0, problems, scores, rows };
}
