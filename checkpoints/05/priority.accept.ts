// Acceptance tests for Chapter 5 (docs/specs/priority.md). They use only
// Shoal's public entry points: createApp, run (the CLI), openDatabase and
// migrate. They never import a priority module, so the code under test can
// be organised however its author likes. Run them with npm run checkpoint 05.
//
// The upgrade tests start from copies of the three migrations that were
// released at ch05-start, kept in checkpoints/05/released/. A database built
// from them is what every existing Shoal install has, so the new migration
// must apply on top of it without any released file changing.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { run } from '../../app/src/cli/main.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';
import { migrate } from '../../app/src/migrate.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const RELEASED = join(HERE, 'released');
const T0 = '2026-12-01T09:00:00.000Z';
const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-01T11:00:00.000Z';
const BAD = 'priority must be one of low, normal, high, urgent';
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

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

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-accept-'));
  tempDirs.push(dir);
  return dir;
}

function memoryDb(): Database {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  return db;
}

function track(db: Database): Database {
  openDbs.push(db);
  return db;
}

interface Reply {
  status: number;
  body: Body;
}

interface World {
  db: Database;
  clock: { at: string };
  api(method: string, path: string, body?: unknown): Promise<Reply>;
  page(path: string): Promise<{ status: number; html: string }>;
  form(
    path: string,
    fields: Record<string, string>,
  ): Promise<{ status: number; html: string; location: string | null }>;
}

function world(): World {
  const db = memoryDb();
  const clock = { at: T0 };
  const app = createApp({ db, now: () => new Date(clock.at) });
  return {
    db,
    clock,
    async api(method, path, body) {
      const init: RequestInit = { method };
      if (body !== undefined) {
        init.body = typeof body === 'string' ? body : JSON.stringify(body);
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
    },
    async page(path) {
      const res = await app.request(path);
      return { status: res.status, html: await res.text() };
    },
    async form(path, fields) {
      const res = await app.request(path, {
        method: 'POST',
        body: new URLSearchParams(fields),
      });
      return {
        status: res.status,
        html: await res.text(),
        location: res.headers.get('location'),
      };
    },
  };
}

async function addIssue(
  w: World,
  fields: Record<string, unknown> = {},
): Promise<number> {
  const res = await w.api('POST', '/api/issues', { title: 'An issue', ...fields });
  expect(res.status).toBe(201);
  return res.body.id as number;
}

async function listIds(w: World, query: string): Promise<number[]> {
  const res = await w.api('GET', `/api/issues?${query}`);
  expect(res.status).toBe(200);
  return (res.body.issues as { id: number }[]).map((i) => i.id).sort();
}

function invalidFilter(): Reply {
  return {
    status: 400,
    body: { error: { code: 'invalid_priority', message: BAD } },
  };
}

interface CliResult {
  code: number;
  out: string;
  err: string;
}

async function shoal(
  argv: string[],
  db?: Database,
  clock: { at: string } = { at: T0 },
): Promise<CliResult> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: {},
    now: () => new Date(clock.at),
    ...(db ? { db } : {}),
  });
  return { code, out, err };
}

function usageFailure(message: string): CliResult {
  return { code: 2, out: '', err: `shoal: ${message}\n` };
}

// A database file built from the migrations released at ch05-start, with
// two issues in it.
function releasedDatabase(): string {
  const dir = tempDir();
  const applied = join(dir, 'root', 'migrations', 'applied');
  mkdirSync(applied, { recursive: true });
  for (const name of readdirSync(RELEASED)) {
    copyFileSync(join(RELEASED, name), join(applied, name));
  }
  const file = join(dir, 'released.db');
  const db = openDatabase(file, { apply: false });
  try {
    migrate(db, { root: join(dir, 'root') });
    const insert = db.prepare(
      'INSERT INTO issues ' +
        '(title, body, status, due_date, created_at, updated_at, closed_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insert.run('Older open issue', '', 'open', null, T0, T0, null);
    insert.run('Older closed issue', '', 'closed', null, T0, T0, T0);
  } finally {
    db.close();
  }
  return file;
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}

function issueIndexes(db: Database) {
  const list = db.prepare('PRAGMA index_list(issues)').all() as {
    name: string;
  }[];
  return list
    .map((ix) => {
      const cols = db.prepare(`PRAGMA index_info(${ix.name})`).all() as {
        name: string;
      }[];
      return { name: ix.name, on: cols.map((c) => c.name) };
    })
    .filter((ix) => !ix.name.startsWith('sqlite_autoindex'))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const STATUS_PRIORITY_INDEX = {
  name: 'issues_status_priority_idx',
  on: ['status', 'priority'],
};

describe('priority migration', () => {
  it('has exactly one 0004_add_priority.sql, pending or released', () => {
    const name = '0004_add_priority.sql';
    const where = [
      join(ROOT, 'migrations', name),
      join(ROOT, 'migrations', 'applied', name),
    ];
    expect(where.filter((path) => existsSync(path))).toHaveLength(1);
  });

  it('upgrades a database from the released migrations', async () => {
    const file = releasedDatabase();
    const res = await shoal(['migrate', '--db', file]);
    expect({ code: res.code, err: res.err }).toEqual({ code: 0, err: '' });
    expect(firstLine(res.out)).toBe('Applied 0004_add_priority.');
    const db = track(openDatabase(file));
    const rows = db
      .prepare('SELECT title, priority FROM issues ORDER BY id')
      .all();
    expect(rows).toEqual([
      { title: 'Older open issue', priority: 'normal' },
      { title: 'Older closed issue', priority: 'normal' },
    ]);
    const recorded = db
      .prepare('SELECT version, name FROM schema_migrations WHERE version = 4')
      .all();
    expect(recorded).toEqual([{ version: 4, name: '0004_add_priority' }]);
  });

  it('says the database is up to date on a second run', async () => {
    const file = releasedDatabase();
    const first = await shoal(['migrate', '--db', file]);
    expect(firstLine(first.out)).toBe('Applied 0004_add_priority.');
    const second = await shoal(['migrate', '--db', file]);
    expect(second).toEqual({ code: 0, out: 'Database is up to date.\n', err: '' });
  });

  it('adds priority as TEXT NOT NULL with normal as its default', () => {
    const db = memoryDb();
    const cols = db.prepare('PRAGMA table_info(issues)').all() as {
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
    }[];
    const col = cols.find((c) => c.name === 'priority');
    expect(col).toMatchObject({ type: 'TEXT', notnull: 1, dflt_value: "'normal'" });
  });

  it('accepts only the four priorities in the column', () => {
    const db = memoryDb();
    const insert = db.prepare(
      'INSERT INTO issues (title, priority, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?)',
    );
    for (const p of PRIORITIES) insert.run(`Issue ${p}`, p, T0, T0);
    for (const p of ['High', 'medium', '']) {
      expect(() => insert.run('Bad', p, T0, T0)).toThrow(/CHECK constraint/);
    }
    expect(() => insert.run('Null', null, T0, T0)).toThrow(/NOT NULL/);
  });

  it('replaces issues_status_idx with a status and priority index', async () => {
    expect(issueIndexes(memoryDb())).toEqual([STATUS_PRIORITY_INDEX]);
    const file = releasedDatabase();
    const res = await shoal(['migrate', '--db', file]);
    expect(res.code).toBe(0);
    const db = track(openDatabase(file));
    expect(issueIndexes(db)).toEqual([STATUS_PRIORITY_INDEX]);
  });
});

describe('priority API and CLI', () => {
  it('creates normal issues by default and accepts each priority', async () => {
    const w = world();
    const plain = await w.api('POST', '/api/issues', { title: 'Plain' });
    expect(plain.status).toBe(201);
    expect(plain.body.priority).toBe('normal');
    for (const p of PRIORITIES) {
      const res = await w.api('POST', '/api/issues', { title: p, priority: p });
      expect(res.status).toBe(201);
      expect(res.body.priority).toBe(p);
    }
  });

  it('refuses a bad priority on create, in the status error shape', async () => {
    const w = world();
    await addIssue(w, { title: 'Kept', priority: 'low' });
    for (const priority of ['High', 'medium', '', null, 5, ['high']]) {
      const res = await w.api('POST', '/api/issues', { title: 'X', priority });
      expect(res).toEqual({ status: 400, body: { error: BAD } });
    }
    const all = await w.api('GET', '/api/issues?status=all');
    expect(all.body.count).toBe(1);
  });

  it('changes the priority with a patch and refuses a bad one', async () => {
    const w = world();
    const id = await addIssue(w);
    w.clock.at = T1;
    const changed = await w.api('PATCH', `/api/issues/${id}`, {
      priority: 'urgent',
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ priority: 'urgent', updated_at: T1 });
    w.clock.at = T2;
    const bad = await w.api('PATCH', `/api/issues/${id}`, { priority: 'URGENT' });
    expect(bad).toEqual({ status: 400, body: { error: BAD } });
    const after = await w.api('GET', `/api/issues/${id}`);
    expect(after.body).toMatchObject({ priority: 'urgent', updated_at: T1 });
  });

  it('includes priority in every response that returns an issue', async () => {
    const w = world();
    const created = await w.api('POST', '/api/issues', {
      title: 'High one',
      priority: 'high',
    });
    expect(created.body.priority).toBe('high');
    const id = created.body.id as number;
    const list = await w.api('GET', '/api/issues');
    expect(list.body.issues[0].priority).toBe('high');
    const detail = await w.api('GET', `/api/issues/${id}`);
    expect(detail.body.priority).toBe('high');
    const patched = await w.api('PATCH', `/api/issues/${id}`, { title: 'New' });
    expect(patched.body.priority).toBe('high');
    const closed = await w.api('POST', `/api/issues/${id}/close`);
    expect(closed.body.priority).toBe('high');
    const reopened = await w.api('POST', `/api/issues/${id}/reopen`);
    expect(reopened.body.priority).toBe('high');
  });

  it('filters the list by priority, combined with status and label', async () => {
    const w = world();
    const highOpen = await addIssue(w, { priority: 'high' });
    const highClosed = await addIssue(w, { priority: 'high', status: 'closed' });
    const lowOpen = await addIssue(w, { priority: 'low' });
    for (const id of [highOpen, lowOpen]) {
      const res = await w.api('POST', `/api/issues/${id}/labels`, {
        name: 'docs',
      });
      expect(res.status).toBe(201);
    }
    expect(await listIds(w, 'priority=high')).toEqual([highOpen]);
    expect(await listIds(w, 'priority=high&status=all')).toEqual([
      highOpen,
      highClosed,
    ]);
    expect(await listIds(w, 'priority=low&label=docs')).toEqual([lowOpen]);
    expect(await listIds(w, 'priority=high&label=docs')).toEqual([highOpen]);
    expect(await listIds(w, 'priority=urgent&status=all')).toEqual([]);
  });

  it('refuses an unknown or empty priority filter', async () => {
    const w = world();
    await addIssue(w);
    for (const value of ['High', 'medium', '']) {
      const res = await w.api('GET', `/api/issues?priority=${value}`);
      expect(res).toEqual(invalidFilter());
    }
  });

  it('creates with --priority, defaulting to normal, in --json', async () => {
    const db = memoryDb();
    const high = await shoal(['create', 'High one', '--priority', 'high', '--json'], db);
    expect(high.code).toBe(0);
    expect(JSON.parse(high.out)).toMatchObject({ id: 1, priority: 'high' });
    const plain = await shoal(['create', 'Plain one', '--json'], db);
    expect(JSON.parse(plain.out)).toMatchObject({ id: 2, priority: 'normal' });
    const bad = await shoal(['create', 'Bad', '--priority', 'bogus'], db);
    expect(bad).toEqual(usageFailure(BAD));
  });

  it('edits only the priority, and treats a bad value as a usage mistake', async () => {
    const db = memoryDb();
    await shoal(['create', 'One'], db);
    const edited = await shoal(['edit', '1', '--priority', 'urgent'], db);
    expect(edited).toEqual({ code: 0, out: 'Updated issue #1.\n', err: '' });
    const shown = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(shown.out).priority).toBe('urgent');
    expect(await shoal(['edit', '1', '--priority', 'High'], db)).toEqual(
      usageFailure(BAD),
    );
    expect(await shoal(['edit', '1'], db)).toEqual(
      usageFailure(
        'nothing to change; pass --title, --body, --due, --status or --priority',
      ),
    );
  });

  it('filters list by --priority and puts priority in its JSON', async () => {
    const db = memoryDb();
    await shoal(['create', 'High open', '--priority', 'high'], db);
    await shoal(['create', 'High closed', '--priority', 'high', '--status', 'closed'], db);
    await shoal(['create', 'Low open', '--priority', 'low'], db);
    await shoal(['label', 'add', '3', 'docs'], db);

    const table = await shoal(['list', '--priority', 'high'], db);
    expect(table.code).toBe(0);
    expect(table.out).toContain('ID  STATUS       DUE         TITLE');
    expect(table.out).toContain('High open');
    expect(table.out).not.toContain('High closed');
    expect(table.out).not.toContain('Low open');

    const all = await shoal(
      ['list', '--priority', 'high', '--status', 'all', '--json'],
      db,
    );
    const items = JSON.parse(all.out).issues as { id: number; priority: string }[];
    expect(items.map((i) => i.id).sort()).toEqual([1, 2]);
    expect(items.every((i) => i.priority === 'high')).toBe(true);

    const labelled = await shoal(
      ['list', '--priority', 'low', '--label', 'docs', '--json'],
      db,
    );
    expect(JSON.parse(labelled.out).issues.map((i: Body) => i.id)).toEqual([3]);
    expect(await shoal(['list', '--priority', 'nope'], db)).toEqual(
      usageFailure(BAD),
    );
  });

  it('prints the priority in show, straight after the status line', async () => {
    const db = memoryDb();
    await shoal(['create', 'One', '--priority', 'high'], db);
    const shown = await shoal(['show', '1'], db);
    expect(shown.code).toBe(0);
    const lines = shown.out.split('\n');
    const status = lines.findIndex((l) => l.startsWith('Status:'));
    expect(status).toBeGreaterThan(-1);
    expect(lines[status + 1]).toBe('Priority: high');
  });

  it('lists --priority in the help for create, edit and list', async () => {
    for (const command of ['create', 'edit', 'list']) {
      const help = await shoal([command, '--help']);
      expect(help.code).toBe(0);
      expect(help.out).toContain('--priority');
    }
  });
});

describe('priority web view', () => {
  const priorityText = (html: string) =>
    /data-testid="issue-priority"[^>]*>\s*([^<]*?)\s*</.exec(html)?.[1] ?? null;

  function rows(html: string): Map<number, string> {
    const out = new Map<number, string>();
    const pattern = /<tr[^>]*data-issue-id="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g;
    for (const m of html.matchAll(pattern)) out.set(Number(m[1]), m[2] ?? '');
    return out;
  }

  it('shows the priority on the issue page', async () => {
    const w = world();
    const urgent = await addIssue(w, { priority: 'urgent' });
    const plain = await addIssue(w);
    const page = await w.page(`/issues/${urgent}`);
    expect(page.status).toBe(200);
    expect(priorityText(page.html)).toBe('urgent');
    expect(priorityText((await w.page(`/issues/${plain}`)).html)).toBe('normal');
  });

  it('shows each row\'s priority in the list, under a Priority heading', async () => {
    const w = world();
    const high = await addIssue(w, { priority: 'high' });
    const low = await addIssue(w, { priority: 'low' });
    const list = await w.page('/issues');
    expect(list.html).toMatch(/<th[^>]*>\s*Priority\s*<\/th>/);
    const byId = rows(list.html);
    expect([...byId.keys()].sort()).toEqual([high, low]);
    expect(priorityText(byId.get(high) ?? '')).toBe('high');
    expect(priorityText(byId.get(low) ?? '')).toBe('low');
  });

  it('offers a priority select on the new-issue form, normal selected', async () => {
    const w = world();
    const page = await w.page('/issues/new');
    const select = /<select[^>]*name="priority"[^>]*>([\s\S]*?)<\/select>/.exec(
      page.html,
    );
    expect(select).not.toBeNull();
    const options = [...(select?.[1] ?? '').matchAll(/<option\b([^>]*)>/g)].map(
      (m) => ({
        value: /value="([^"]*)"/.exec(m[1] ?? '')?.[1],
        selected: /\bselected\b/.test(m[1] ?? ''),
      }),
    );
    expect(options).toEqual(
      PRIORITIES.map((p) => ({ value: p, selected: p === 'normal' })),
    );
  });

  it('creates an issue with the posted priority, and refuses a bad one', async () => {
    const w = world();
    const made = await w.form('/issues', { title: 'From the web', priority: 'urgent' });
    expect(made.status).toBe(303);
    const id = Number(/\/issues\/(\d+)$/.exec(made.location ?? '')?.[1]);
    expect((await w.api('GET', `/api/issues/${id}`)).body.priority).toBe('urgent');

    const plain = await w.form('/issues', { title: 'No field' });
    expect(plain.status).toBe(303);
    const plainId = Number(/\/issues\/(\d+)$/.exec(plain.location ?? '')?.[1]);
    expect((await w.api('GET', `/api/issues/${plainId}`)).body.priority).toBe(
      'normal',
    );

    const bad = await w.form('/issues', { title: 'Bad', priority: 'High' });
    expect(bad.status).toBe(400);
    expect(bad.html).toContain(BAD);
    expect((await w.api('GET', '/api/issues?status=all')).body.count).toBe(2);
  });
});
