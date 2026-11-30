// Acceptance tests for Chapter 9 (docs/specs/assignee.md). They use only
// Shoal's public entry points: createApp, run (the CLI), openDatabase and
// migrate. They never import an assignee module, so the code under test can
// be organised however its author likes. Run them with npm run checkpoint 09.
//
// The upgrade test starts from copies of the five migrations released at
// ch09-start, kept in checkpoints/09/released/.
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
const NOT_OBJECT = 'request body must be a JSON object';
const REQUIRED = 'assignee is required';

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

interface Reply {
  status: number;
  body: Body;
}

interface World {
  db: Database;
  clock: { at: string };
  api(method: string, path: string, body?: unknown): Promise<Reply>;
  page(path: string): Promise<{ status: number; html: string }>;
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
  };
}

async function addIssue(w: World, fields: Record<string, unknown> = {}): Promise<number> {
  const res = await w.api('POST', '/api/issues', { title: 'An issue', ...fields });
  expect(res.status).toBe(201);
  return res.body.id as number;
}

async function assign(w: World, id: number, assignee: unknown): Promise<Reply> {
  return w.api('PUT', `/api/issues/${id}/assignee`, { assignee });
}

async function listIds(w: World, query: string): Promise<number[]> {
  const res = await w.api('GET', `/api/issues?${query}`);
  expect(res.status).toBe(200);
  return (res.body.issues as { id: number }[]).map((i) => i.id).sort((a, b) => a - b);
}

function coded(status: number, code: string, message: string): Reply {
  return { status, body: { error: { code, message } } };
}

interface CliResult {
  code: number;
  out: string;
  err: string;
}

async function shoal(argv: string[], db?: Database, at = T0): Promise<CliResult> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: {},
    now: () => new Date(at),
    ...(db ? { db } : {}),
  });
  return { code, out, err };
}

function usageFailure(message: string): CliResult {
  return { code: 2, out: '', err: `shoal: ${message}\n` };
}

// A database file built from the migrations released at ch09-start, with
// two issues in it.
function releasedDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-accept-'));
  tempDirs.push(dir);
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
      'INSERT INTO issues (title, body, status, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?)',
    );
    insert.run('Older open issue', '', 'open', T0, T0);
    insert.run('Older closed issue', '', 'closed', T0, T0);
  } finally {
    db.close();
  }
  return file;
}

describe('assignee API', () => {
  it('has exactly one 0006_add_assignee.sql, pending or released', () => {
    const name = '0006_add_assignee.sql';
    const where = [
      join(ROOT, 'migrations', name),
      join(ROOT, 'migrations', 'applied', name),
    ];
    expect(where.filter((path) => existsSync(path))).toHaveLength(1);
  });

  it('upgrades a database from the released migrations, nobody assigned', async () => {
    const file = releasedDatabase();
    const res = await shoal(['migrate', '--db', file]);
    expect({ code: res.code, err: res.err }).toEqual({ code: 0, err: '' });
    expect(res.out.split('\n')[0]).toBe('Applied 0006_add_assignee.');
    const db = openDatabase(file);
    openDbs.push(db);
    const rows = db.prepare('SELECT title, assignee FROM issues ORDER BY id').all();
    expect(rows).toEqual([
      { title: 'Older open issue', assignee: null },
      { title: 'Older closed issue', assignee: null },
    ]);
    const cols = db.prepare('PRAGMA table_info(issues)').all() as {
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
    }[];
    expect(cols.find((c) => c.name === 'assignee')).toMatchObject({
      type: 'TEXT',
      notnull: 0,
      dflt_value: null,
    });
  });

  it('sets a normalised assignee with PUT and returns the issue', async () => {
    const w = world();
    const id = await addIssue(w);
    await w.api('POST', `/api/issues/${id}/labels`, { name: 'api' });
    w.clock.at = T1;
    const res = await assign(w, id, '  Ines ');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      title: 'An issue',
      assignee: 'ines',
      labels: ['api'],
      updated_at: T1,
    });
    const detail = await w.api('GET', `/api/issues/${id}`);
    expect(detail.body.assignee).toBe('ines');
  });

  it('accepts the whole name pattern and nothing outside it', async () => {
    const w = world();
    const id = await addIssue(w);
    for (const name of ['a', 'ines.o', 'dev_2', 'x-ray', '9lives', 'a'.repeat(40)]) {
      const res = await assign(w, id, name);
      expect(res.status, name).toBe(200);
      expect(res.body.assignee).toBe(name);
    }
    for (const name of ['Ines Ortiz', '.ines', '-x', '_x', 'ä', 'a,b', 'a'.repeat(41)]) {
      const res = await assign(w, id, name);
      expect(res, name).toEqual(
        coded(400, 'invalid_assignee', `invalid assignee: ${name}`),
      );
    }
  });

  it('changes nothing when PUT repeats the current name', async () => {
    const w = world();
    const id = await addIssue(w);
    w.clock.at = T1;
    await assign(w, id, 'ines');
    w.clock.at = T2;
    const again = await assign(w, id, 'INES');
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ assignee: 'ines', updated_at: T1 });
  });

  it('refuses a bad PUT in the coded error shape and writes nothing', async () => {
    const w = world();
    const id = await addIssue(w);
    await assign(w, id, 'ines');
    expect(await assign(w, 999, 'ines')).toEqual(
      coded(404, 'not_found', 'issue 999 not found'),
    );
    expect(await w.api('PUT', '/api/issues/999/assignee', '"x"')).toEqual(
      coded(404, 'not_found', 'issue 999 not found'),
    );
    for (const raw of ['"ines"', '[1]', 'not json', 'null']) {
      const res = await w.api('PUT', `/api/issues/${id}/assignee`, raw);
      expect(res, raw).toEqual(coded(400, 'invalid_request', NOT_OBJECT));
    }
    for (const body of [{}, { assignee: '' }, { assignee: '   ' }, { assignee: 7 },
      { assignee: null }, { name: 'ines' }]) {
      const res = await w.api('PUT', `/api/issues/${id}/assignee`, body);
      expect(res, JSON.stringify(body)).toEqual(
        coded(400, 'invalid_request', REQUIRED),
      );
    }
    const after = await w.api('GET', `/api/issues/${id}`);
    expect(after.body).toMatchObject({ assignee: 'ines', updated_at: T0 });
  });

  it('clears the assignee with DELETE, and changes nothing the second time', async () => {
    const w = world();
    const id = await addIssue(w);
    await assign(w, id, 'ines');
    w.clock.at = T1;
    const cleared = await w.api('DELETE', `/api/issues/${id}/assignee`);
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ id, assignee: null, updated_at: T1 });
    w.clock.at = T2;
    const again = await w.api('DELETE', `/api/issues/${id}/assignee`);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ assignee: null, updated_at: T1 });
    expect(await w.api('DELETE', '/api/issues/999/assignee')).toEqual(
      coded(404, 'not_found', 'issue 999 not found'),
    );
  });

  it('includes assignee in every response that returns an issue', async () => {
    const w = world();
    const created = await w.api('POST', '/api/issues', { title: 'One' });
    expect(created.body).toHaveProperty('assignee', null);
    const id = created.body.id as number;
    await assign(w, id, 'ines');
    const list = await w.api('GET', '/api/issues');
    expect(list.body.issues[0]).toHaveProperty('assignee', 'ines');
    const found = await w.api('GET', '/api/issues?q=one');
    expect(found.body.issues[0]).toHaveProperty('assignee', 'ines');
    const detail = await w.api('GET', `/api/issues/${id}`);
    expect(detail.body).toHaveProperty('assignee', 'ines');
    const patched = await w.api('PATCH', `/api/issues/${id}`, { title: 'New' });
    expect(patched.body).toHaveProperty('assignee', 'ines');
    const closed = await w.api('POST', `/api/issues/${id}/close`);
    expect(closed.body).toHaveProperty('assignee', 'ines');
    const reopened = await w.api('POST', `/api/issues/${id}/reopen`);
    expect(reopened.body).toHaveProperty('assignee', 'ines');
  });

  it('filters the list by assignee, combined with the other filters', async () => {
    const w = world();
    const a = await addIssue(w, { title: 'Parser crash', priority: 'high' });
    const b = await addIssue(w, { title: 'Parser docs', status: 'closed' });
    const c = await addIssue(w, { title: 'Theme colours' });
    const d = await addIssue(w, { title: 'Parser speed' });
    for (const id of [a, b, c]) await assign(w, id, 'ines');
    await assign(w, d, 'omar');
    await w.api('POST', `/api/issues/${c}/labels`, { name: 'web' });
    expect(await listIds(w, 'assignee=ines')).toEqual([a, c]);
    expect(await listIds(w, 'assignee=Ines&status=all')).toEqual([a, b, c]);
    expect(await listIds(w, 'assignee=ines&label=web')).toEqual([c]);
    expect(await listIds(w, 'assignee=ines&priority=high')).toEqual([a]);
    expect(await listIds(w, 'assignee=ines&q=parser&status=all')).toEqual([a, b]);
    expect(await listIds(w, 'assignee=omar&q=parser')).toEqual([d]);
    expect(await listIds(w, 'assignee=nobody-here')).toEqual([]);
  });

  it('refuses a bad or empty assignee filter', async () => {
    const w = world();
    await addIssue(w);
    expect(await w.api('GET', '/api/issues?assignee=Ines%20Ortiz')).toEqual(
      coded(400, 'invalid_assignee', 'invalid assignee: Ines Ortiz'),
    );
    const empty = await w.api('GET', '/api/issues?assignee=');
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('invalid_assignee');
  });
});

describe('assignee CLI and web view', () => {
  it('assigns with shoal assign, and says so when nothing changes', async () => {
    const db = memoryDb();
    await shoal(['create', 'One'], db);
    expect(await shoal(['assign', '1', 'Ines'], db)).toEqual({
      code: 0,
      out: 'Assigned issue #1 to ines.\n',
      err: '',
    });
    expect(await shoal(['assign', '1', 'ines'], db)).toEqual({
      code: 0,
      out: 'Issue #1 is already assigned to ines.\n',
      err: '',
    });
    const shown = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(shown.out).assignee).toBe('ines');
  });

  it('unassigns with shoal unassign, and says so when nobody is assigned', async () => {
    const db = memoryDb();
    await shoal(['create', 'One'], db);
    await shoal(['assign', '1', 'ines'], db);
    expect(await shoal(['unassign', '1'], db)).toEqual({
      code: 0,
      out: 'Unassigned issue #1.\n',
      err: '',
    });
    expect(await shoal(['unassign', '1'], db)).toEqual({
      code: 0,
      out: 'Issue #1 has no assignee.\n',
      err: '',
    });
    const shown = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(shown.out).assignee).toBeNull();
  });

  it('treats a bad name as a usage mistake and a missing issue as a failure', async () => {
    const db = memoryDb();
    await shoal(['create', 'One'], db);
    expect(await shoal(['assign', '1', 'Ines Ortiz'], db)).toEqual(
      usageFailure('invalid assignee: Ines Ortiz'),
    );
    expect(await shoal(['assign', '9', 'ines'], db)).toEqual({
      code: 1,
      out: '',
      err: 'shoal: issue 9 not found\n',
    });
    expect(await shoal(['unassign', '9'], db)).toEqual({
      code: 1,
      out: '',
      err: 'shoal: issue 9 not found\n',
    });
    expect((await shoal(['assign', '1'], db)).code).toBe(2);
    expect((await shoal(['unassign'], db)).code).toBe(2);
  });

  it('filters list and search by --assignee', async () => {
    const db = memoryDb();
    await shoal(['create', 'Parser crash'], db);
    await shoal(['create', 'Parser docs', '--status', 'closed'], db);
    await shoal(['create', 'Theme colours'], db);
    for (const id of ['1', '2']) await shoal(['assign', id, 'ines'], db);
    await shoal(['assign', '3', 'omar'], db);
    const table = await shoal(['list', '--assignee', 'Ines'], db);
    expect(table.code).toBe(0);
    expect(table.out).toContain('Parser crash');
    expect(table.out).not.toContain('Parser docs');
    expect(table.out).not.toContain('Theme colours');
    const all = await shoal(['list', '--assignee', 'ines', '--status', 'all', '--json'], db);
    const items = JSON.parse(all.out).issues as { id: number; assignee: string }[];
    expect(items.map((i) => i.id).sort()).toEqual([1, 2]);
    expect(items.every((i) => i.assignee === 'ines')).toBe(true);
    const found = await shoal(['search', 'parser', '--assignee', 'ines', '--json'], db);
    expect(JSON.parse(found.out).issues.map((i: Body) => i.id)).toEqual([1]);
    expect(await shoal(['list', '--assignee', '-bad'], db)).toMatchObject({ code: 2 });
    expect(await shoal(['list', '--assignee', 'A B'], db)).toEqual(
      usageFailure('invalid assignee: A B'),
    );
  });

  it('prints the assignee in show, straight after the priority line', async () => {
    const db = memoryDb();
    await shoal(['create', 'One'], db);
    const before = (await shoal(['show', '1'], db)).out.split('\n');
    const p = before.findIndex((l) => l.startsWith('Priority:'));
    expect(p).toBeGreaterThan(-1);
    expect(before[p + 1]).toBe('Assignee: none');
    await shoal(['assign', '1', 'ines'], db);
    const after = (await shoal(['show', '1'], db)).out.split('\n');
    expect(after[p + 1]).toBe('Assignee: ines');
  });

  it('lists assign and unassign in the help, and --assignee for list', async () => {
    const help = await shoal(['help']);
    expect(help.code).toBe(0);
    expect(help.out).toMatch(/^\s+assign\s/m);
    expect(help.out).toMatch(/^\s+unassign\s/m);
    const list = await shoal(['list', '--help']);
    expect(list.out).toContain('--assignee');
    expect((await shoal(['assign', '--help'])).code).toBe(0);
    expect((await shoal(['unassign', '--help'])).code).toBe(0);
  });

  it('shows the assignee on the issue page, or nobody', async () => {
    const w = world();
    const id = await addIssue(w);
    const text = (html: string) =>
      /data-testid="issue-assignee"[^>]*>\s*([^<]*?)\s*</.exec(html)?.[1] ?? null;
    expect(text((await w.page(`/issues/${id}`)).html)).toBe('nobody');
    await assign(w, id, 'ines');
    const page = await w.page(`/issues/${id}`);
    expect(page.status).toBe(200);
    expect(text(page.html)).toBe('ines');
  });

  it('shows each row\'s assignee in the list, under an Assignee heading', async () => {
    const w = world();
    const mine = await addIssue(w, { title: 'Mine' });
    const free = await addIssue(w, { title: 'Free' });
    await assign(w, mine, 'ines');
    const list = await w.page('/issues');
    expect(list.html).toMatch(/<th[^>]*>\s*Assignee\s*<\/th>/);
    const cell = (id: number) => {
      const row = new RegExp(`<tr[^>]*data-issue-id="${id}"[^>]*>([\\s\\S]*?)</tr>`).exec(
        list.html,
      )?.[1];
      return /data-testid="issue-assignee"[^>]*>\s*([^<]*?)\s*</.exec(row ?? '')?.[1] ?? null;
    };
    expect(cell(mine)).toBe('ines');
    expect(cell(free)).toBe('');
  });
});
