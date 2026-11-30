import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import { loadConfig } from './config.ts';
import { TzOffsetError, parseTzOffset, todayAt } from './dates.ts';
import type { Database } from './db.ts';
import { formatReminders, isCalendarDate, reminderFiles } from './reminders.ts';
import type { DueReminder } from './repo/reminders.ts';
import { addIssue, memoryDb, sendJson, testApp } from './testing.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function reminder(
  id: number,
  assignee: string | null,
  due = '2026-12-01',
): DueReminder {
  return {
    id,
    title: `Issue ${id}`,
    status: 'open',
    due_date: due,
    assignee,
    sent: false,
  };
}

async function shoal(
  argv: string[],
  db: Database,
  env = {},
  at = '2026-12-01T09:00:00Z',
) {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env,
    now: () => new Date(at),
    db,
  });
  return { code, out, err };
}

describe('SHOAL_TZ_OFFSET', () => {
  it('reads +HH:MM and -HH:MM as minutes east of UTC', () => {
    expect(parseTzOffset(undefined)).toBe(0);
    expect(parseTzOffset('')).toBe(0);
    expect(parseTzOffset('+06:00')).toBe(360);
    expect(parseTzOffset('-03:30')).toBe(-210);
    expect(parseTzOffset('+14:00')).toBe(840);
    expect(parseTzOffset('-12:00')).toBe(-720);
  });

  it('refuses other forms and out-of-range values', () => {
    for (const bad of ['6', '+6:00', '06:00', '+14:01', '-12:01', '+05:60', 'Z']) {
      expect(() => parseTzOffset(bad), bad).toThrow(TzOffsetError);
    }
    expect(() => parseTzOffset('x')).toThrow(
      'invalid SHOAL_TZ_OFFSET: x (use +HH:MM or -HH:MM)',
    );
  });

  it('moves today across midnight both ways', () => {
    const evening = new Date('2026-12-31T20:00:00Z');
    expect(todayAt(evening, 0)).toBe('2026-12-31');
    expect(todayAt(evening, 360)).toBe('2027-01-01');
    expect(todayAt(new Date('2026-12-01T03:00:00Z'), -300)).toBe('2026-11-30');
  });

  it('is part of the server config, checked at start', () => {
    expect(loadConfig({}).tzOffset).toBe('+00:00');
    expect(loadConfig({ SHOAL_TZ_OFFSET: '+05:30' }).tzOffset).toBe('+05:30');
    expect(() => loadConfig({ SHOAL_TZ_OFFSET: 'UTC' })).toThrow(TzOffsetError);
  });
});

describe('reminder rules', () => {
  it('accepts only real days written as YYYY-MM-DD', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    for (const bad of ['2026-02-29', '2026-2-01', '2026-12-32', 'today', '']) {
      expect(isCalendarDate(bad), bad).toBe(false);
    }
  });

  it('groups one file per assignee, keeping the order it was given', () => {
    const files = reminderFiles(
      [reminder(7, 'marta', '2026-11-15'), reminder(2, null), reminder(1, 'marta')],
      '2026-12-01',
    );
    expect(files.map((f) => [f.file, f.issues])).toEqual([
      ['2026-12-01-to-marta.txt', 2],
      ['2026-12-01-unassigned.txt', 1],
    ]);
    expect(files[0]?.text).toBe(
      'To: marta\nDate: 2026-12-01\nSubject: Shoal: 2 issues due by 2026-12-01\n\n' +
        '#7 Issue 7 (due 2026-11-15)\n#1 Issue 1 (due 2026-12-01)\n',
    );
    expect(files[1]?.text).toContain('To: nobody\n');
  });

  it('formats the list, or says that nothing is due', () => {
    expect(formatReminders([], '2026-12-01')).toBe('No reminders for 2026-12-01.');
    expect(formatReminders([reminder(3, null)], '2026-12-01')).toBe(
      'Reminders for 2026-12-01:\n  #3 Issue 3 (due 2026-12-01, nobody)',
    );
  });
});

describe('reminders through the API and the CLI', () => {
  it('answers GET /api/reminders and checks the date', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'Due', due_date: '2026-11-29' });
    addIssue(db, { title: 'Later', due_date: '2026-11-30' });
    const res = await sendJson(app, 'GET', '/api/reminders');
    const body = (await res.json()) as { date: string; count: number };
    expect([res.status, body.date, body.count]).toEqual([200, '2026-11-29', 1]);
    const bad = await sendJson(app, 'GET', '/api/reminders?date=2026-11-31');
    expect(bad.status).toBe(400);
  });

  it('sends once per issue and day, and records it', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Due', due_date: '2026-12-01' });
    const outbox = mkdtempSync(join(tmpdir(), 'shoal-reminders-'));
    dirs.push(outbox);
    const first = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(first.out).toBe(`Wrote 1 reminder file (1 issue) to ${outbox}.\n`);
    const second = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(second.out).toBe('No reminders to send for 2026-12-01.\n');
    expect(readdirSync(outbox)).toEqual(['2026-12-01-unassigned.txt']);
    expect(
      readFileSync(join(outbox, '2026-12-01-unassigned.txt'), 'utf8'),
    ).toContain('#1 Due (due 2026-12-01)\n');
    db.close();
  });

  it('uses the offset for today in the CLI and refuses a bad one', async () => {
    const db = memoryDb();
    const list = await shoal(
      ['reminders', '--json'],
      db,
      { SHOAL_TZ_OFFSET: '+06:00' },
      '2026-12-01T19:00:00Z',
    );
    expect(JSON.parse(list.out).date).toBe('2026-12-02');
    addIssue(db, { title: 'Shown' });
    const bad = await shoal(['show', '1'], db, { SHOAL_TZ_OFFSET: 'nope' });
    expect([bad.code, bad.err]).toEqual([
      1,
      'shoal: invalid SHOAL_TZ_OFFSET: nope (use +HH:MM or -HH:MM)\n',
    ]);
    const usage = await shoal(['reminders', 'send'], db);
    expect(usage).toEqual({
      code: 2,
      out: '',
      err: 'shoal: reminders send needs --outbox DIR\n',
    });
    db.close();
  });
});
