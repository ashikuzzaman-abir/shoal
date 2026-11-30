// Acceptance tests for feature A of Chapter 14 (docs/specs/reminders.md).
// They use only Shoal's public entry points: createApp, run (the CLI) and
// openDatabase. They never import a reminders module, so the code under
// test can be organised however its author likes. Run them with
// npm run checkpoint 14.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { run } from '../../app/src/cli/main.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const MORNING = '2026-12-01T09:00:00.000Z';
const EVENING = '2026-12-01T20:00:00.000Z';
const EARLY = '2026-12-01T03:00:00.000Z';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const openDbs: Database[] = [];
const tempDirs: string[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function memoryDb(): Database {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  return db;
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-ch14-'));
  tempDirs.push(dir);
  return dir;
}

interface Reply {
  status: number;
  body: Body;
}

// The options object is built first, so an option the app does not know
// yet is not a type error here; the test fails on behaviour instead.
function api(db: Database, at: string, tzOffset?: string) {
  const options: Record<string, unknown> = { db, now: () => new Date(at) };
  if (tzOffset !== undefined) options.tzOffset = tzOffset;
  const app = createApp(options as unknown as Parameters<typeof createApp>[0]);
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { 'content-type': 'application/json' };
    }
    const res = await app.request(path, init);
    const text = await res.text();
    let parsed: Body = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed };
  };
}

interface CliResult {
  code: number;
  out: string;
  err: string;
}

async function shoal(
  argv: string[],
  db: Database,
  at = MORNING,
  env: Record<string, string> = {},
): Promise<CliResult> {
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

interface Seed {
  title: string;
  due?: string | null;
  status?: 'open' | 'in_progress' | 'closed';
  assignee?: string | null;
}

// Inserts issues straight into the table, so a due date in the past is
// allowed and the order of ids is known.
function seed(db: Database, issues: Seed[]): number[] {
  const insert = db.prepare(
    'INSERT INTO issues (title, body, status, due_date, created_at, ' +
      'updated_at, closed_at, assignee) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  return issues.map((s) => {
    const status = s.status ?? 'open';
    const stamp = '2026-11-01T08:00:00.000Z';
    const info = insert.run(
      s.title,
      '',
      status,
      s.due ?? null,
      stamp,
      stamp,
      status === 'closed' ? stamp : null,
      s.assignee ?? null,
    );
    return Number(info.lastInsertRowid);
  });
}

// Ids: 1 due today (ines), 2 overdue (nobody), 3 due tomorrow, 4 closed
// and overdue, 5 no date, 6 in progress due today (ines), 7 overdue
// (marta), 8 due today (nobody).
function standard(db: Database): void {
  seed(db, [
    { title: 'Fix the login', due: '2026-12-01', assignee: 'ines' },
    { title: 'Export is slow', due: '2026-11-28' },
    { title: 'Not yet', due: '2026-12-02', assignee: 'ines' },
    { title: 'Already done', due: '2026-11-20', status: 'closed', assignee: 'ines' },
    { title: 'No date at all', assignee: 'marta' },
    {
      title: 'Tidy the help',
      due: '2026-12-01',
      status: 'in_progress',
      assignee: 'ines',
    },
    { title: 'Old promise', due: '2026-11-15', assignee: 'marta' },
    { title: 'Count the fish', due: '2026-12-01' },
  ]);
}

const ids = (body: Body): number[] =>
  (body.reminders as { id: number }[]).map((r) => r.id);

describe('reminders API', () => {
  it('lists open and in-progress issues due on or before the date', async () => {
    const db = memoryDb();
    standard(db);
    const res = await api(db, MORNING)('GET', '/api/reminders?date=2026-12-01');
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2026-12-01');
    expect(ids(res.body)).toEqual([7, 2, 1, 6, 8]);
    expect(res.body.count).toBe(5);
    expect(res.body.reminders[0]).toEqual({
      id: 7,
      title: 'Old promise',
      status: 'open',
      due_date: '2026-11-15',
      assignee: 'marta',
      sent: false,
    });
    expect(res.body.reminders[1].assignee).toBeNull();
  });

  it('includes the issues due on the date itself and none after it', async () => {
    const db = memoryDb();
    standard(db);
    const call = api(db, MORNING);
    expect(ids((await call('GET', '/api/reminders?date=2026-11-28')).body)).toEqual([
      7, 2,
    ]);
    expect(ids((await call('GET', '/api/reminders?date=2026-12-02')).body)).toEqual([
      7, 2, 1, 6, 8, 3,
    ]);
    const none = await call('GET', '/api/reminders?date=2026-11-01');
    expect(none.body).toEqual({ date: '2026-11-01', reminders: [], count: 0 });
  });

  it('uses today in UTC when no date is given and no offset is set', async () => {
    const db = memoryDb();
    standard(db);
    const res = await api(db, EVENING)('GET', '/api/reminders');
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2026-12-01');
  });

  it('moves today with the tzOffset option, both ways', async () => {
    const db = memoryDb();
    standard(db);
    const ahead = await api(db, EVENING, '+06:00')('GET', '/api/reminders');
    expect(ahead.body.date).toBe('2026-12-02');
    expect(ids(ahead.body)).toContain(3);
    const behind = await api(db, EARLY, '-05:00')('GET', '/api/reminders');
    expect(behind.body.date).toBe('2026-11-30');
    expect(ids(behind.body)).toEqual([7, 2]);
    const half = await api(
      db,
      '2026-12-01T18:30:00.000Z',
      '+05:30',
    )('GET', '/api/reminders');
    expect(half.body.date).toBe('2026-12-02');
  });

  it('answers 400 invalid_date for a date that is not a real day', async () => {
    const db = memoryDb();
    const call = api(db, MORNING);
    for (const bad of ['2026-02-30', '2026-13-01', '01-12-2026', 'tomorrow', '']) {
      const res = await call(
        'GET',
        `/api/reminders?date=${encodeURIComponent(bad)}`,
      );
      expect(res, bad).toEqual({
        status: 400,
        body: { error: { code: 'invalid_date', message: `invalid date: ${bad}` } },
      });
    }
  });

  it('refuses a bad tzOffset when the app is created', () => {
    const db = memoryDb();
    for (const bad of ['6', '+6:00', '+15:00', '-12:30', '+05:60', 'UTC']) {
      const options = { db, now: () => new Date(MORNING), tzOffset: bad };
      expect(() => createApp(options), bad).toThrow(
        `invalid SHOAL_TZ_OFFSET: ${bad}`,
      );
    }
  });

  it('resolves today, tomorrow and +3d in a new due date with the offset', async () => {
    const db = memoryDb();
    const call = api(db, EVENING, '+06:00');
    const today = await call('POST', '/api/issues', {
      title: 'a',
      due_date: 'today',
    });
    const later = await call('POST', '/api/issues', { title: 'b', due_date: '+3d' });
    expect(today.status).toBe(201);
    expect(today.body.due_date).toBe('2026-12-02');
    expect(later.body.due_date).toBe('2026-12-05');
    const patched = await call('PATCH', `/api/issues/${today.body.id}`, {
      due_date: 'tomorrow',
    });
    expect(patched.body.due_date).toBe('2026-12-03');
    const utc = await api(db, EVENING)('POST', '/api/issues', {
      title: 'c',
      due_date: 'today',
    });
    expect(utc.body.due_date).toBe('2026-12-01');
  });
});

describe('reminders CLI', () => {
  it('lists the due issues as text', async () => {
    const db = memoryDb();
    standard(db);
    const res = await shoal(['reminders', '--date', '2026-12-01'], db);
    expect(res).toEqual({
      code: 0,
      err: '',
      out: [
        'Reminders for 2026-12-01:',
        '  #7 Old promise (due 2026-11-15, marta)',
        '  #2 Export is slow (due 2026-11-28, nobody)',
        '  #1 Fix the login (due 2026-12-01, ines)',
        '  #6 Tidy the help (due 2026-12-01, ines)',
        '  #8 Count the fish (due 2026-12-01, nobody)',
        '',
      ].join('\n'),
    });
  });

  it('says so when nothing is due, and prints the API object with --json', async () => {
    const db = memoryDb();
    standard(db);
    const none = await shoal(['reminders', '--date', '2026-11-01'], db);
    expect(none).toEqual({
      code: 0,
      err: '',
      out: 'No reminders for 2026-11-01.\n',
    });
    const res = await shoal(['reminders', '--date', '2026-11-28', '--json'], db);
    expect(res.code).toBe(0);
    expect(JSON.parse(res.out)).toEqual({
      date: '2026-11-28',
      reminders: [
        {
          id: 7,
          title: 'Old promise',
          status: 'open',
          due_date: '2026-11-15',
          assignee: 'marta',
          sent: false,
        },
        {
          id: 2,
          title: 'Export is slow',
          status: 'open',
          due_date: '2026-11-28',
          assignee: null,
          sent: false,
        },
      ],
      count: 2,
    });
  });

  it('reads SHOAL_TZ_OFFSET for today, in reminders and in create', async () => {
    const db = memoryDb();
    standard(db);
    const env = { SHOAL_TZ_OFFSET: '+06:00' };
    const res = await shoal(['reminders', '--json'], db, EVENING, env);
    expect(JSON.parse(res.out).date).toBe('2026-12-02');
    const utc = await shoal(['reminders', '--json'], db, EVENING);
    expect(JSON.parse(utc.out).date).toBe('2026-12-01');
    const made = await shoal(
      ['create', 'Dated', '--due', 'today', '--json'],
      db,
      EVENING,
      env,
    );
    expect(made.code).toBe(0);
    expect(JSON.parse(made.out).due_date).toBe('2026-12-02');
  });

  it('exits 1 on a bad SHOAL_TZ_OFFSET and 2 on a bad --date', async () => {
    const db = memoryDb();
    const bad = await shoal(['reminders'], db, MORNING, { SHOAL_TZ_OFFSET: '6' });
    expect(bad).toEqual({
      code: 1,
      out: '',
      err: 'shoal: invalid SHOAL_TZ_OFFSET: 6 (use +HH:MM or -HH:MM)\n',
    });
    const date = await shoal(['reminders', '--date', '2026-02-30'], db);
    expect(date.code).toBe(2);
    expect(date.err).toContain('invalid date: 2026-02-30');
  });

  it('appears in shoal help', async () => {
    const db = memoryDb();
    const res = await shoal(['help'], db);
    expect(res.out).toMatch(/^\s+reminders\s+\S/m);
  });
});

describe('reminders send', () => {
  it('writes one file per assignee and one for nobody', async () => {
    const db = memoryDb();
    standard(db);
    const outbox = join(tempDir(), 'outbox');
    const res = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(res).toEqual({
      code: 0,
      err: '',
      out: `Wrote 3 reminder files (5 issues) to ${outbox}.\n`,
    });
    expect(readdirSync(outbox).sort()).toEqual([
      '2026-12-01-to-ines.txt',
      '2026-12-01-to-marta.txt',
      '2026-12-01-unassigned.txt',
    ]);
    expect(readFileSync(join(outbox, '2026-12-01-to-ines.txt'), 'utf8')).toBe(
      [
        'To: ines',
        'Date: 2026-12-01',
        'Subject: Shoal: 2 issues due by 2026-12-01',
        '',
        '#1 Fix the login (due 2026-12-01)',
        '#6 Tidy the help (due 2026-12-01)',
        '',
      ].join('\n'),
    );
    expect(readFileSync(join(outbox, '2026-12-01-unassigned.txt'), 'utf8')).toBe(
      [
        'To: nobody',
        'Date: 2026-12-01',
        'Subject: Shoal: 2 issues due by 2026-12-01',
        '',
        '#2 Export is slow (due 2026-11-28)',
        '#8 Count the fish (due 2026-12-01)',
        '',
      ].join('\n'),
    );
    expect(readFileSync(join(outbox, '2026-12-01-to-marta.txt'), 'utf8')).toContain(
      'Subject: Shoal: 1 issue due by 2026-12-01\n\n#7 Old promise (due 2026-11-15)\n',
    );
  });

  it('is idempotent per issue and day', async () => {
    const db = memoryDb();
    standard(db);
    const outbox = tempDir();
    await shoal(['reminders', 'send', '--outbox', outbox], db);
    const before = readdirSync(outbox).map((f) =>
      readFileSync(join(outbox, f), 'utf8'),
    );
    const again = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(again).toEqual({
      code: 0,
      err: '',
      out: 'No reminders to send for 2026-12-01.\n',
    });
    const after = readdirSync(outbox).map((f) =>
      readFileSync(join(outbox, f), 'utf8'),
    );
    expect(after).toEqual(before);
    const listed = await api(db, MORNING)('GET', '/api/reminders?date=2026-12-01');
    expect(listed.body.reminders.every((r: Body) => r.sent === true)).toBe(true);
    const json = await shoal(['reminders', '--date', '2026-12-02', '--json'], db);
    expect(JSON.parse(json.out).reminders.every((r: Body) => r.sent === false)).toBe(
      true,
    );
  });

  it('appends a later message for the same person on the same day', async () => {
    const db = memoryDb();
    seed(db, [{ title: 'First', due: '2026-12-01', assignee: 'ines' }]);
    const outbox = tempDir();
    await shoal(['reminders', 'send', '--outbox', outbox], db);
    seed(db, [{ title: 'Second', due: '2026-11-30', assignee: 'ines' }]);
    const res = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(res.out).toBe(`Wrote 1 reminder file (1 issue) to ${outbox}.\n`);
    expect(readFileSync(join(outbox, '2026-12-01-to-ines.txt'), 'utf8')).toBe(
      [
        'To: ines',
        'Date: 2026-12-01',
        'Subject: Shoal: 1 issue due by 2026-12-01',
        '',
        '#1 First (due 2026-12-01)',
        '',
        'To: ines',
        'Date: 2026-12-01',
        'Subject: Shoal: 1 issue due by 2026-12-01',
        '',
        '#2 Second (due 2026-11-30)',
        '',
      ].join('\n'),
    );
  });

  it('reminds an overdue issue again the next day and never a closed one', async () => {
    const db = memoryDb();
    seed(db, [
      { title: 'Late', due: '2026-11-30', assignee: 'ines' },
      { title: 'Closed', due: '2026-11-30', status: 'closed', assignee: 'ines' },
    ]);
    const outbox = tempDir();
    await shoal(
      ['reminders', 'send', '--outbox', outbox, '--date', '2026-11-30'],
      db,
    );
    const next = await shoal(['reminders', 'send', '--outbox', outbox], db);
    expect(next.out).toBe(`Wrote 1 reminder file (1 issue) to ${outbox}.\n`);
    expect(readdirSync(outbox).sort()).toEqual([
      '2026-11-30-to-ines.txt',
      '2026-12-01-to-ines.txt',
    ]);
    for (const f of readdirSync(outbox)) {
      expect(readFileSync(join(outbox, f), 'utf8')).not.toContain('Closed');
    }
  });

  it('treats a missing --outbox, a stray --outbox or another word as usage mistakes', async () => {
    const db = memoryDb();
    standard(db);
    const outbox = tempDir();
    expect((await shoal(['reminders', '--date', '2026-12-01'], db)).code).toBe(0);
    for (const argv of [
      ['reminders', 'send'],
      ['reminders', '--outbox', outbox],
      ['reminders', 'mail', '--outbox', outbox],
    ]) {
      const res = await shoal(argv, db);
      expect(res.code, argv.join(' ')).toBe(2);
      expect(res.err, argv.join(' ')).toMatch(/^shoal: /);
    }
    expect(readdirSync(outbox)).toEqual([]);
  });

  it('keeps sent reminders in reminders_sent, deleted with their issue', async () => {
    const db = memoryDb();
    standard(db);
    const columns = db
      .prepare("SELECT name FROM pragma_table_info('reminders_sent') ORDER BY name")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(columns).toEqual(['day', 'issue_id', 'sent_at']);
    await shoal(['reminders', 'send', '--outbox', tempDir()], db);
    const count = () =>
      (db.prepare('SELECT COUNT(*) AS n FROM reminders_sent').get() as { n: number })
        .n;
    expect(count()).toBe(5);
    await shoal(['delete', '1', '--yes'], db);
    expect(count()).toBe(4);
  });
});
