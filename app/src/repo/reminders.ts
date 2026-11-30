// The reminders_sent table, and the query for the issues due by a day.
import type { Database } from '../db.ts';
import type { Status } from '../types.ts';

export interface DueReminder {
  id: number;
  title: string;
  status: Status;
  due_date: string;
  assignee: string | null;
  sent: boolean;
}

interface Row extends Omit<DueReminder, 'sent'> {
  sent: number;
}

// Open and in-progress issues due on or before `day`, by due date then id,
// each with whether a reminder for `day` has been recorded.
export function dueBy(db: Database, day: string): DueReminder[] {
  const rows = db
    .prepare(
      'SELECT i.id, i.title, i.status, i.due_date, i.assignee, ' +
        'EXISTS (SELECT 1 FROM reminders_sent r ' +
        'WHERE r.issue_id = i.id AND r.day = ?) AS sent ' +
        'FROM issues i ' +
        "WHERE i.status IN ('open', 'in_progress') " +
        'AND i.due_date IS NOT NULL AND i.due_date <= ? ' +
        'ORDER BY i.due_date, i.id',
    )
    .all(day, day) as Row[];
  return rows.map((r) => ({ ...r, sent: r.sent === 1 }));
}

// Records that `ids` were reminded for `day`, in one transaction. An id
// already recorded for that day is left as it was.
export function recordSent(
  db: Database,
  ids: readonly number[],
  day: string,
  sentAt: string,
): void {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO reminders_sent (issue_id, day, sent_at) VALUES (?, ?, ?)',
  );
  db.transaction(() => {
    for (const id of ids) insert.run(id, day, sentAt);
  })();
}
