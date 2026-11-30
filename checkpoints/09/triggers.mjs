// Pure logic for the trigger worksheet (worksheets/ch09-triggers.md): five
// rows, three requests that should load the add-endpoint skill and two that
// should not, each with what the reader saw. Whether the skill fired is the
// reader's observation; this only checks that the table is filled in.

export const ROWS = 5;
export const SHOULD_FIRE = 3;
export const MIN_TYPED_WORDS = 3;
export const MIN_SEEN_WORDS = 4;

const YES = ['yes', 'y'];
const NO = ['no', 'n'];

function cells(line) {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split('|').map((c) => c.trim());
}

function wordCount(text) {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).length;
}

function yesNo(text) {
  const t = text.trim().toLowerCase().replace(/[.!]$/, '');
  if (YES.includes(t)) return 'yes';
  if (NO.includes(t)) return 'no';
  return null;
}

// The data rows of the first table whose header has a "typed" column, as
// { number, typed, should, fired, seen }.
export function parseTable(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const start = lines.findIndex(
    (l) => l.trim().startsWith('|') && /typed/i.test(l),
  );
  if (start === -1) return null;
  const header = cells(lines[start]).map((h) => h.toLowerCase());
  const col = (re) => header.findIndex((h) => re.test(h));
  const at = {
    number: col(/^#|^no\.?$/),
    typed: col(/typed/),
    should: col(/should/),
    fired: col(/did it fire|^fired/),
    seen: col(/saw|seen|happened/),
  };
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim().startsWith('|')) break;
    const c = cells(line);
    if (c.every((x) => /^:?-{3,}:?$/.test(x) || x === '')) continue;
    const get = (i) => (i === -1 ? '' : c[i] ?? '');
    rows.push({
      number: get(at.number),
      typed: get(at.typed),
      should: get(at.should),
      fired: get(at.fired),
      seen: get(at.seen),
    });
  }
  return { rows, columns: at };
}

// { ok, problems, fired } where fired counts the rows on which the reader
// wrote that the skill loaded.
export function checkTriggers(text, skill = 'add-endpoint') {
  const table = parseTable(text);
  if (!table) return { ok: false, problems: ['there is no table with a "What you typed" column'] };
  const missing = Object.entries(table.columns)
    .filter(([key, i]) => i === -1 && key !== 'number')
    .map(([key]) => key);
  if (missing.length > 0) {
    return { ok: false, problems: [`the table has lost a column (${missing.join(', ')})`] };
  }
  const { rows } = table;
  const problems = [];
  if (rows.length !== ROWS) problems.push(`the table has ${rows.length} rows, not ${ROWS}`);
  const should = rows.map((r) => yesNo(r.should));
  const yes = should.filter((s) => s === 'yes').length;
  const no = should.filter((s) => s === 'no').length;
  if (yes !== SHOULD_FIRE || no !== ROWS - SHOULD_FIRE) {
    problems.push(
      `"Should it fire?" says yes ${yes} times and no ${no} times ` +
        `(needs ${SHOULD_FIRE} and ${ROWS - SHOULD_FIRE})`,
    );
  }
  const seenTyped = new Map();
  rows.forEach((r, i) => {
    const n = i + 1;
    if (wordCount(r.typed) < MIN_TYPED_WORDS) {
      problems.push(`row ${n}: write the request you typed (${MIN_TYPED_WORDS} words or more)`);
    } else {
      const key = r.typed.toLowerCase().replace(/\s+/g, ' ');
      if (seenTyped.has(key)) problems.push(`row ${n} repeats row ${seenTyped.get(key)}`);
      else seenTyped.set(key, n);
      if (should[i] === 'yes' && (r.typed.trim().startsWith('/') || r.typed.includes(skill))) {
        problems.push(
          `row ${n} names the skill; describe the task in your own words, ` +
            'so the description has to do the work',
        );
      }
    }
    if (yesNo(r.fired) === null) problems.push(`row ${n}: "Did it fire?" is not yes or no`);
    if (wordCount(r.seen) < MIN_SEEN_WORDS) {
      problems.push(`row ${n}: say what you saw (${MIN_SEEN_WORDS} words or more)`);
    }
  });
  const fired = rows.filter((r) => yesNo(r.fired) === 'yes').length;
  return { ok: problems.length === 0, problems, rows: rows.length, fired };
}
