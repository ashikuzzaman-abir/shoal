// Pure rules for checkpoint 03: which Leverage Log entries make up the
// reader's baseline, and how the delegation worksheet is read and checked.
// No file or process access, so baseline.test.mjs can test every rule with
// synthetic entries.

export const LEVELS = ['hand', 'explain', 'pair', 'delegate'];
export const MIN_ENTRIES = 10;
export const MIN_DAYS = 3;
export const MAX_LABEL = 24;

const ID = /^[0-9a-f]{6}$/;
const ROW = /^\s*(?:[-*]\s+)?(\S+?)\s*:\s*(\S*)\s*(.*?)\s*$/;
const TASKS_HEADING = /^#{1,6}\s+tasks\s*:?\s*$/i;
// Six hex characters including a digit, so an ordinary word such as
// "decade" is not taken for an id.
const LOOKS_LIKE_ID = /(?:^|[^0-9a-z])(?=[a-f]*[0-9])[0-9a-f]{6}(?:[^0-9a-z]|$)/i;
const TRAILING_PUNCTUATION = /[.,;:!?)\]]+$/;
const BOM = new RegExp('^' + String.fromCharCode(0xfeff));
const HAS_OFFSET = /[+-]\d{2}:?\d{2}$/;

// Stopped entries from the reader's own repositories: not Shoal, and not
// the folder this clone lives in. `shoalNames` is that list of names.
export function baselineEntries(entries, shoalNames) {
  const own = new Set(shoalNames.map((n) => n.toLowerCase()));
  return entries.filter(
    (e) =>
      e.stopped_at != null &&
      typeof e.repo === 'string' &&
      !own.has(e.repo.toLowerCase()),
  );
}

// The UTC calendar day an entry started on, as YYYY-MM-DD, or null.
export function utcDay(startedAt) {
  if (typeof startedAt !== 'string') return null;
  let day = startedAt.slice(0, 10);
  if (HAS_OFFSET.test(startedAt)) {
    const moment = Date.parse(startedAt);
    if (Number.isNaN(moment)) return null;
    day = new Date(moment).toISOString().slice(0, 10);
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

export function distinctDays(entries) {
  const days = new Set();
  for (const e of entries) {
    const day = utcDay(e.started_at);
    if (day !== null) days.add(day);
  }
  return days;
}

// How the baseline measures up against the two thresholds.
export function assessBaseline(baseline) {
  const days = distinctDays(baseline).size;
  return {
    count: baseline.length,
    days,
    enoughEntries: baseline.length >= MIN_ENTRIES,
    enoughDays: days >= MIN_DAYS,
  };
}

// Reads the worksheet. Rows after a "Tasks" heading of any level count; if
// the heading is missing or renamed, every row in the file is read, so a
// slip in the heading does not hide the reader's work. The bullet is
// optional, and punctuation after the level is ignored ("pair." is "pair").
// `rows` holds every row; `unfilled` those without a valid id or a level;
// `invalidLevels` filled rows whose level is not one of LEVELS; `ignored`
// lines that hold something shaped like an id but are not rows;
// `headingFound` whether a Tasks heading was there.
export function parseDelegationWorksheet(text) {
  const rows = [];
  const ignored = [];
  const lines = text
    .replace(BOM, '')
    .split('\n')
    .map((raw) => raw.replace(/\r$/, ''));
  const headingFound = lines.some((line) => TASKS_HEADING.test(line));
  let inTasks = !headingFound;
  for (const line of lines) {
    if (TASKS_HEADING.test(line)) {
      inTasks = true;
      continue;
    }
    if (!inTasks) continue;
    const match = ROW.exec(line);
    if (!match) {
      if (LOOKS_LIKE_ID.test(line)) ignored.push(line.trim());
      continue;
    }
    rows.push({
      id: match[1].toLowerCase(),
      level: match[2].toLowerCase().replace(TRAILING_PUNCTUATION, ''),
      label: match[3],
    });
  }
  const filled = (r) => ID.test(r.id) && r.level !== '';
  const seen = new Set();
  const duplicates = [];
  for (const r of rows.filter(filled)) {
    if (seen.has(r.id) && !duplicates.includes(r.id)) duplicates.push(r.id);
    seen.add(r.id);
  }
  return {
    rows,
    unfilled: rows.filter((r) => !filled(r)),
    invalidLevels: rows.filter((r) => filled(r) && !LEVELS.includes(r.level)),
    duplicates,
    ignored,
    headingFound,
  };
}

// Rows that count: a valid id and one of the four levels.
export function validRows(parsed) {
  return parsed.rows.filter(
    (r) => ID.test(r.id) && LEVELS.includes(r.level),
  );
}

// Sorts the ids of worksheet rows by what they point at: a baseline entry,
// a Shoal entry, a running entry, or nothing in the log.
export function classifyIds(rows, allEntries, baseline) {
  const inBaseline = new Set(baseline.map((e) => e.id));
  const result = { shoal: [], running: [], none: [] };
  for (const r of rows) {
    if (inBaseline.has(r.id)) continue;
    const entry = allEntries.find((e) => e.id === r.id);
    if (!entry) result.none.push(r.id);
    else if (entry.stopped_at == null) result.running.push(r.id);
    else result.shoal.push(r.id);
  }
  return result;
}

// Ids of rows whose label is too long or repeats the task's own text.
export function labelProblems(rows, baseline) {
  const byId = new Map(baseline.map((e) => [e.id, e]));
  const bad = [];
  for (const r of rows) {
    const tooLong = Array.from(r.label).length > MAX_LABEL;
    const task = byId.get(r.id)?.task;
    const same =
      r.label !== '' &&
      typeof task === 'string' &&
      task.trim().toLowerCase() === r.label.trim().toLowerCase();
    if (tooLong || same) bad.push(r.id);
  }
  return bad;
}
