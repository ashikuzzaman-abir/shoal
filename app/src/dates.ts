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

export function addDays(date: string, days: number): string {
  const ms = (toDayNumber(date) + days) * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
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
