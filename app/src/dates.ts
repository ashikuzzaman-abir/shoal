export class DueDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DueDateError';
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function toDayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

// Today as a UTC calendar date, YYYY-MM-DD.
export function todayUtc(now: Date): string {
  return now.toISOString().slice(0, 10);
}

// A bad SHOAL_TZ_OFFSET. The message is the one every surface shows.
export class TzOffsetError extends Error {
  constructor(raw: string) {
    super(`invalid SHOAL_TZ_OFFSET: ${raw} (use +HH:MM or -HH:MM)`);
    this.name = 'TzOffsetError';
  }
}

// SHOAL_TZ_OFFSET as minutes east of UTC: +HH:MM or -HH:MM, from -12:00
// to +14:00. Unset or empty is 0.
export function parseTzOffset(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 0;
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(raw);
  if (!match) throw new TzOffsetError(raw);
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  const signed = match[1] === '-' ? -minutes : minutes;
  if (Number(match[3]) > 59 || signed < -12 * 60 || signed > 14 * 60) {
    throw new TzOffsetError(raw);
  }
  return signed;
}

// Today as the calendar date `offsetMinutes` east of UTC (D9: "today" is
// the user's day, not the UTC one). Stored timestamps stay UTC.
export function todayAt(now: Date, offsetMinutes: number): string {
  return todayUtc(new Date(now.getTime() + offsetMinutes * 60_000));
}

export function addDays(date: string, days: number): string {
  const ms = (toDayNumber(date) + days) * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Turns what a person typed into a stored YYYY-MM-DD date, or null.
export function parseDueDate(
  input: string | null | undefined,
  today: string,
): string | null {
  if (input === null || input === undefined) return null;
  const text = input.trim().toLowerCase();
  if (text === '' || text === 'none') return null;
  if (text === 'today') return today;
  if (text === 'tomorrow') return addDays(today, 1);

  const relative = /^\+(\d{1,3})([dw])$/.exec(text);
  if (relative) {
    const count = Number(relative[1]);
    return addDays(today, relative[2] === 'w' ? count * 7 : count);
  }

  const fail = () => new DueDateError(`invalid due date: ${input}`);
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (!match) throw fail();
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) throw fail();
  if (day < 1 || day > daysInMonth(year, month)) throw fail();
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}
