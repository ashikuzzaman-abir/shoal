// Due-date reminders (docs/specs/reminders.md): the date rule and the
// message files, as pure functions. The CLI writes the files; the
// repository records what was sent.
import type { DueReminder } from './repo/reminders.ts';

// A real calendar day written exactly as YYYY-MM-DD.
export function isCalendarDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export interface ReminderFile {
  file: string;
  text: string;
  issues: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function message(to: string, day: string, items: readonly DueReminder[]): string {
  return [
    `To: ${to}`,
    `Date: ${day}`,
    `Subject: Shoal: ${plural(items.length, 'issue')} due by ${day}`,
    '',
    ...items.map((r) => `#${r.id} ${r.title} (due ${r.due_date})`),
    '',
  ].join('\n');
}

// With --overdue: only the issues whose date has passed, not those due on
// `day` itself.
export function onlyOverdue(
  reminders: readonly DueReminder[],
  day: string,
): DueReminder[] {
  return reminders.filter((r) => isPast(r.due_date, day));
}

// Whether `due` is before `day`. Both are YYYY-MM-DD, so text order is date
// order.
function isPast(due: string, day: string): boolean {
  return due <= day;
}

// One message per assignee, in the order the reminders come in. Issues
// with nobody go to `<day>-unassigned.txt`. Assignee names are already
// limited to a-z, 0-9, dot, underscore and hyphen, so they are safe in a
// file name; the `-to-` keeps a person called "unassigned" apart.
export function reminderFiles(
  reminders: readonly DueReminder[],
  day: string,
): ReminderFile[] {
  const groups = new Map<string | null, DueReminder[]>();
  for (const r of reminders) {
    const list = groups.get(r.assignee) ?? [];
    list.push(r);
    groups.set(r.assignee, list);
  }
  return [...groups].map(([assignee, items]) => ({
    file: assignee === null ? `${day}-unassigned.txt` : `${day}-to-${assignee}.txt`,
    text: message(assignee ?? 'nobody', day, items),
    issues: items.length,
  }));
}

// The text `shoal reminders` prints.
export function formatReminders(
  reminders: readonly DueReminder[],
  day: string,
): string {
  if (reminders.length === 0) return `No reminders for ${day}.`;
  return [
    `Reminders for ${day}:`,
    ...reminders.map(
      (r) => `  #${r.id} ${r.title} (due ${r.due_date}, ${r.assignee ?? 'nobody'})`,
    ),
  ].join('\n');
}

export function sentSummary(files: number, issues: number, outbox: string): string {
  return (
    `Wrote ${plural(files, 'reminder file')} (${plural(issues, 'issue')}) ` +
    `to ${outbox}.`
  );
}
