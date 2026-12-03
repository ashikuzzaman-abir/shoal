// The matched pair for Chapter 24's replication: two small defects of one
// shape, each one hop from the test that finds it. Do the first by hand and
// the second with an agent, or the other way round, and log both runs.
import { describe, expect, it } from 'vitest';
import { SlidingWindow } from './rate-limit.ts';
import { onlyOverdue } from './reminders.ts';
import type { DueReminder } from './repo/reminders.ts';

describe('replication: the rate limiter forgets idle clients', () => {
  it('forgets a client whose last request is exactly one window old', () => {
    const w = new SlidingWindow({ max: 5, windowMs: 1_000 });
    for (let n = 0; n < 999; n += 1) w.check(`c${n}`, 0);
    w.check('late', 1_000);
    expect(w.size === 1).toBe(true);
  });
});

describe('replication: the overdue list of the reminders', () => {
  it('leaves out an issue that is due on the day itself', () => {
    const issue = (id: number, due_date: string): DueReminder => ({
      id,
      title: `Issue ${id}`,
      status: 'open',
      due_date,
      assignee: null,
      sent: false,
    });
    const listed = [issue(1, '2026-11-30'), issue(2, '2026-12-01')];
    const overdue = onlyOverdue(listed, '2026-12-01');
    expect(overdue.every((r) => r.due_date < '2026-12-01')).toBe(true);
  });
});
