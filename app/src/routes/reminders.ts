import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { HttpError } from '../errors.ts';
import { isCalendarDate } from '../reminders.ts';
import { dueBy } from '../repo/reminders.ts';

// GET /api/reminders?date=YYYY-MM-DD (docs/specs/reminders.md). `today`
// gives the date when none is asked for, with SHOAL_TZ_OFFSET applied.
export function reminderRoutes(db: Database, today: () => string): Hono {
  const routes = new Hono();

  routes.get('/', (c) => {
    const raw = c.req.query('date');
    const day = raw ?? today();
    if (!isCalendarDate(day)) {
      throw new HttpError(400, 'invalid_date', `invalid date: ${day}`);
    }
    const reminders = dueBy(db, day);
    return c.json({ date: day, reminders, count: reminders.length });
  });

  return routes;
}
