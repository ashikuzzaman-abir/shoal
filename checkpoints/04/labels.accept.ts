// Acceptance tests for Chapter 4 (docs/specs/labels.md). They use only
// Shoal's public entry points: createApp, run (the CLI), openDatabase and
// migrate. They never import a label module, so the code under test can be
// organised however its author likes. Run them with npm run checkpoint 04.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const T0 = '2026-11-29T09:00:00.000Z';
const T1 = '2026-11-29T10:00:00.000Z';
const T2 = '2026-11-29T11:00:00.000Z';
const T3 = '2026-11-29T12:00:00.000Z';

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

interface World {
  db: Database;
  clock: { at: string };
  api(method: string, path: string, body?: unknown): Promise<Reply>;
  page(path: string): Promise<{ status: number; html: string }>;
}

interface Reply {
  status: number;
  body: Body;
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

async function addIssue(w: World, title = 'An issue', status?: string) {
  const res = await w.api('POST', '/api/issues', { title, status });
  expect(res.status).toBe(201);
  return res.body.id as number;
}

async function attach(w: World, id: number, name: string): Promise<Reply> {
  return w.api('POST', `/api/issues/${id}/labels`, { name });
}

async function attachOk(w: World, id: number, ...names: string[]) {
  for (const name of names) {
    const res = await attach(w, id, name);
    expect([200, 201]).toContain(res.status);
  }
}

function error(code: string, message: string): Body {
  return { error: { code, message } };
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

function failure(code: number, message: string): CliResult {
  return { code, out: '', err: `shoal: ${message}\n` };
}

// A database that has only migrations 0001 and 0002, with one issue in it.
function olderDatabase(): string {
  const dir = tempDir();
  const root = join(dir, 'root');
  const applied = join(root, 'migrations', 'applied');
  mkdirSync(applied, { recursive: true });
  for (const name of ['0001_create_issues.sql', '0002_create_comments.sql']) {
    copyFileSync(
      join(ROOT, 'migrations', 'applied', name),
      join(applied, name),
    );
  }
  const file = join(dir, 'older.db');
  const db = openDatabase(file, { apply: false });
  try {
    migrate(db, { root });
    db.prepare(
      'INSERT INTO issues ' +
        '(title, body, status, due_date, created_at, updated_at, closed_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('Older issue', '', 'open', null, T0, T0, null);
  } finally {
    db.close();
  }
  return file;
}

interface Column {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

function columns(db: Database, table: string): unknown[] {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Column[];
  return rows.map((c) => [c.name, c.type, c.notnull, c.pk]);
}

function indexes(db: Database, table: string) {
  const list = db.prepare(`PRAGMA index_list(${table})`).all() as {
    name: string;
    unique: number;
  }[];
  return list.map((ix) => {
    const info = db.prepare(`PRAGMA index_info(${ix.name})`).all() as {
      name: string;
    }[];
    return { name: ix.name, unique: ix.unique === 1, on: info.map((i) => i.name) };
  });
}

describe('labels migration', () => {
  it('has exactly one 0003_create_labels.sql, pending or released', () => {
    const name = '0003_create_labels.sql';
    const where = [
      join(ROOT, 'migrations', name),
      join(ROOT, 'migrations', 'applied', name),
    ];
    expect(where.filter((path) => existsSync(path))).toHaveLength(1);
  });

  it('upgrades an older database and keeps its issue', async () => {
    const file = olderDatabase();
    const res = await shoal(['migrate', '--db', file]);
    expect(res).toEqual({ code: 0, out: 'Applied 0003_create_labels.\n', err: '' });
    const db = openDatabase(file);
    openDbs.push(db);
    expect(db.prepare('SELECT COUNT(*) AS n FROM issues').get()).toEqual({ n: 1 });
    const recorded = db
      .prepare('SELECT version, name FROM schema_migrations WHERE version = 3')
      .all();
    expect(recorded).toEqual([{ version: 3, name: '0003_create_labels' }]);
  });

  it('says the database is up to date on a second run', async () => {
    const file = olderDatabase();
    const first = await shoal(['migrate', '--db', file]);
    expect(first.out).toBe('Applied 0003_create_labels.\n');
    const second = await shoal(['migrate', '--db', file]);
    expect(second).toEqual({ code: 0, out: 'Database is up to date.\n', err: '' });
  });

  it('creates the labels table with a unique name', () => {
    const db = memoryDb();
    expect(columns(db, 'labels')).toEqual([
      ['id', 'INTEGER', 0, 1],
      ['name', 'TEXT', 1, 0],
      ['created_at', 'TEXT', 1, 0],
    ]);
    const unique = indexes(db, 'labels').filter((ix) => ix.unique);
    expect(unique.map((ix) => ix.on)).toEqual([['name']]);
  });

  it('creates issue_labels with a composite key and a label index', () => {
    const db = memoryDb();
    expect(columns(db, 'issue_labels')).toEqual([
      ['issue_id', 'INTEGER', 1, 1],
      ['label_id', 'INTEGER', 1, 2],
      ['created_at', 'TEXT', 1, 0],
    ]);
    const named = indexes(db, 'issue_labels').find(
      (ix) => ix.name === 'issue_labels_label_idx',
    );
    expect(named).toEqual({
      name: 'issue_labels_label_idx',
      unique: false,
      on: ['label_id'],
    });
  });

  it('cascades deletes from both parent tables', () => {
    const db = memoryDb();
    const keys = db.prepare('PRAGMA foreign_key_list(issue_labels)').all() as {
      table: string;
      from: string;
      on_delete: string;
    }[];
    const summary = keys.map((k) => [k.table, k.from, k.on_delete]);
    expect(summary).toHaveLength(2);
    expect(summary).toContainEqual(['issues', 'issue_id', 'CASCADE']);
    expect(summary).toContainEqual(['labels', 'label_id', 'CASCADE']);
  });
});

describe('labels API', () => {
  it('attaches a label, normalising the name, and answers 201', async () => {
    const w = world();
    const id = await addIssue(w);
    const res = await attach(w, id, '  Docs ');
    expect(res).toEqual({ status: 201, body: { labels: ['docs'] } });
    const edge = await attach(w, id, 'x'.repeat(24));
    expect(edge.status).toBe(201);
    const digits = await attach(w, id, '9-lives');
    expect(digits.body.labels).toEqual(['9-lives', 'docs', 'x'.repeat(24)]);
  });

  it('answers 200 for a label already there, and changes nothing', async () => {
    const w = world();
    const id = await addIssue(w);
    w.clock.at = T1;
    expect((await attach(w, id, 'docs')).status).toBe(201);
    w.clock.at = T2;
    const again = await attach(w, id, 'DOCS');
    expect(again).toEqual({ status: 200, body: { labels: ['docs'] } });
    const issue = await w.api('GET', `/api/issues/${id}`);
    expect(issue.body.updated_at).toBe(T1);
    const links = w.db.prepare('SELECT COUNT(*) AS n FROM issue_labels').get();
    expect(links).toEqual({ n: 1 });
  });

  it('sets updated_at when a label is attached or removed', async () => {
    const w = world();
    const id = await addIssue(w);
    const read = async () =>
      (await w.api('GET', `/api/issues/${id}`)).body.updated_at as string;
    expect(await read()).toBe(T0);
    w.clock.at = T1;
    await attachOk(w, id, 'docs');
    expect(await read()).toBe(T1);
    w.clock.at = T2;
    const removed = await w.api('DELETE', `/api/issues/${id}/labels/docs`);
    expect(removed).toEqual({ status: 200, body: { labels: [] } });
    expect(await read()).toBe(T2);
  });

  it('refuses a bad request with the specified code and message', async () => {
    const w = world();
    const id = await addIssue(w);
    const path = `/api/issues/${id}/labels`;
    const notObject = error(
      'invalid_request',
      'request body must be a JSON object',
    );
    for (const raw of ['not json', '[]', 'null', '"text"']) {
      expect(await w.api('POST', path, raw)).toEqual({
        status: 400,
        body: notObject,
      });
    }
    const required = error('invalid_request', 'name is required');
    for (const body of [{}, { name: 5 }, { name: '   ' }]) {
      expect(await w.api('POST', path, body)).toEqual({
        status: 400,
        body: required,
      });
    }
    const names = [
      ['good first issue', 'good first issue'],
      ['-x', '-x'],
      ['a,b', 'a,b'],
      ['ä', 'ä'],
      ['x'.repeat(25), 'x'.repeat(25)],
      [' Bad Name ', 'Bad Name'],
    ];
    for (const [sent, shown] of names) {
      expect(await attach(w, id, sent as string)).toEqual({
        status: 400,
        body: error('invalid_label', `invalid label: ${shown}`),
      });
    }
    expect((await w.api('GET', path)).body).toEqual({ labels: [] });
  });

  it('refuses an eleventh label but accepts one already there', async () => {
    const w = world();
    const id = await addIssue(w);
    const names = Array.from({ length: 10 }, (_, i) => `label-${i + 1}`);
    await attachOk(w, id, ...names);
    const eleventh = await attach(w, id, 'label-11');
    expect(eleventh).toEqual({
      status: 400,
      body: error('too_many_labels', `issue ${id} already has 10 labels`),
    });
    const again = await attach(w, id, 'LABEL-3');
    expect(again.status).toBe(200);
    const after = await w.api('GET', `/api/issues/${id}/labels`);
    expect(after.body.labels).toHaveLength(10);
  });

  it('answers 404 on all three issue-label routes for a missing issue', async () => {
    const w = world();
    await attachOk(w, await addIssue(w), 'docs');
    for (const raw of ['999', 'abc']) {
      const missing = error('not_found', `issue ${raw} not found`);
      const base = `/api/issues/${raw}/labels`;
      const calls: [string, string, unknown?][] = [
        ['GET', base],
        ['POST', base, { name: 'docs' }],
        ['DELETE', `${base}/docs`],
      ];
      for (const [method, path, body] of calls) {
        expect(await w.api(method, path, body)).toEqual({
          status: 404,
          body: missing,
        });
      }
    }
  });

  it('answers 404 when removing a label the issue does not have', async () => {
    const w = world();
    const id = await addIssue(w);
    await attachOk(w, id, 'api');
    const res = await w.api('DELETE', `/api/issues/${id}/labels/docs`);
    expect(res).toEqual({
      status: 404,
      body: error('not_found', `issue ${id} has no label docs`),
    });
    const shouted = await w.api('DELETE', `/api/issues/${id}/labels/API`);
    expect(shouted).toEqual({ status: 200, body: { labels: [] } });
    const bad = await w.api('DELETE', `/api/issues/${id}/labels/bad%20name`);
    expect(bad).toEqual({
      status: 400,
      body: error('invalid_label', 'invalid label: bad name'),
    });
  });

  it('lists an issue\'s labels sorted by name', async () => {
    const w = world();
    const id = await addIssue(w);
    expect((await w.api('GET', `/api/issues/${id}/labels`)).body).toEqual({
      labels: [],
    });
    await attachOk(w, id, 'docs', 'api', 'cli');
    const res = await w.api('GET', `/api/issues/${id}/labels`);
    expect(res).toEqual({ status: 200, body: { labels: ['api', 'cli', 'docs'] } });
  });

  it('adds labels to every response that returns an issue', async () => {
    const w = world();
    const created = await w.api('POST', '/api/issues', { title: 'One' });
    expect(created.body.labels).toEqual([]);
    const id = created.body.id as number;
    await attachOk(w, id, 'docs', 'api');
    const want = ['api', 'docs'];
    expect((await w.api('GET', `/api/issues/${id}`)).body.labels).toEqual(want);
    const list = await w.api('GET', '/api/issues');
    expect(list.body.issues[0].labels).toEqual(want);
    const patched = await w.api('PATCH', `/api/issues/${id}`, { title: 'Two' });
    expect(patched.body.labels).toEqual(want);
    const closed = await w.api('POST', `/api/issues/${id}/close`);
    expect(closed.body.labels).toEqual(want);
    const reopened = await w.api('POST', `/api/issues/${id}/reopen`);
    expect(reopened.body.labels).toEqual(want);
  });

  it('filters the issue list by label, with status and bad names', async () => {
    const w = world();
    const open = await addIssue(w, 'Open one');
    const done = await addIssue(w, 'Done one', 'closed');
    await addIssue(w, 'Plain one');
    await attachOk(w, open, 'docs');
    await attachOk(w, done, 'docs');
    const titles = async (query: string) => {
      const res = await w.api('GET', `/api/issues?${query}`);
      return (res.body.issues as { title: string }[]).map((i) => i.title).sort();
    };
    expect(await titles('label=Docs')).toEqual(['Open one']);
    expect(await titles('label=docs&status=all')).toEqual(['Done one', 'Open one']);
    expect(await titles('label=docs&status=closed')).toEqual(['Done one']);
    const none = await w.api('GET', '/api/issues?label=nothing-here');
    expect(none).toEqual({ status: 200, body: { issues: [], count: 0 } });
    const bad = await w.api('GET', '/api/issues?label=Bad%20Name');
    expect(bad).toEqual({
      status: 400,
      body: error('invalid_label', 'invalid label: Bad Name'),
    });
    // An empty label= is an invalid name, not "no filter" (unlike status=).
    const empty = await w.api('GET', '/api/issues?label=');
    expect(empty).toEqual({
      status: 400,
      body: error('invalid_label', 'invalid label: '),
    });
  });

  it('counts issues per label, including a label with none', async () => {
    const w = world();
    expect(await w.api('GET', '/api/labels')).toEqual({
      status: 200,
      body: { labels: [], count: 0 },
    });
    const first = await addIssue(w);
    const second = await addIssue(w);
    await attachOk(w, first, 'docs', 'api');
    await attachOk(w, second, 'docs');
    await w.api('DELETE', `/api/issues/${first}/labels/api`);
    expect(await w.api('GET', '/api/labels')).toEqual({
      status: 200,
      body: {
        labels: [
          { name: 'api', issue_count: 0 },
          { name: 'docs', issue_count: 2 },
        ],
        count: 2,
      },
    });
  });

  it('drops an issue\'s labels from the counts when it is deleted', async () => {
    const w = world();
    const first = await addIssue(w);
    const second = await addIssue(w);
    await attachOk(w, first, 'docs');
    await attachOk(w, second, 'docs');
    expect((await w.api('DELETE', `/api/issues/${first}`)).status).toBe(204);
    const res = await w.api('GET', '/api/labels');
    expect(res.body).toEqual({
      labels: [{ name: 'docs', issue_count: 1 }],
      count: 1,
    });
    w.clock.at = T3;
    expect((await w.api('GET', `/api/issues/${first}/labels`)).status).toBe(404);
  });
});

describe('labels CLI', () => {
  async function withIssues(count: number): Promise<Database> {
    const db = memoryDb();
    for (let i = 1; i <= count; i += 1) {
      const res = await shoal(['create', `Issue ${i}`], db);
      expect(res.out).toBe(`Created issue #${i}.\n`);
    }
    return db;
  }

  it('adds a label and says so when it is already there', async () => {
    const db = await withIssues(1);
    expect(await shoal(['label', 'add', '1', 'Docs'], db)).toEqual({
      code: 0,
      out: 'Added label docs to issue #1.\n',
      err: '',
    });
    expect(await shoal(['label', 'add', '1', 'docs'], db)).toEqual({
      code: 0,
      out: 'Issue #1 already has label docs.\n',
      err: '',
    });
  });

  it('treats a bad name or missing argument as a usage mistake', async () => {
    const db = await withIssues(1);
    const bad = await shoal(['label', 'add', '1', 'Bad Name'], db);
    expect(bad).toEqual({
      code: 2,
      out: '',
      err: 'shoal: invalid label: Bad Name\n',
    });
    expect((await shoal(['label', 'add', '1'], db)).code).toBe(2);
    expect((await shoal(['label', 'add', 'x', 'docs'], db)).code).toBe(2);
  });

  it('exits 1 for a missing issue and for the ten-label limit', async () => {
    const db = await withIssues(1);
    const missing = await shoal(['label', 'add', '99', 'docs'], db);
    expect(missing).toEqual(failure(1, 'issue 99 not found'));
    for (let i = 1; i <= 10; i += 1) {
      expect((await shoal(['label', 'add', '1', `tag-${i}`], db)).code).toBe(0);
    }
    const eleventh = await shoal(['label', 'add', '1', 'tag-11'], db);
    expect(eleventh).toEqual({
      code: 1,
      out: '',
      err: 'shoal: issue 1 already has 10 labels\n',
    });
  });

  it('removes a label, and exits 1 when it is not on the issue', async () => {
    const db = await withIssues(1);
    await shoal(['label', 'add', '1', 'docs'], db);
    expect(await shoal(['label', 'remove', '1', 'DOCS'], db)).toEqual({
      code: 0,
      out: 'Removed label docs from issue #1.\n',
      err: '',
    });
    expect(await shoal(['label', 'remove', '1', 'docs'], db)).toEqual({
      code: 1,
      out: '',
      err: 'shoal: issue 1 has no label docs\n',
    });
    const none = await shoal(['label', 'remove', '9', 'docs'], db);
    expect(none).toEqual(failure(1, 'issue 9 not found'));
  });

  it('lists labels as a table, per issue, and as JSON', async () => {
    const db = await withIssues(3);
    expect((await shoal(['label', 'list'], db)).out).toBe('No labels yet.\n');
    for (const id of ['1', '2', '3']) await shoal(['label', 'add', id, 'docs'], db);
    await shoal(['label', 'add', '1', 'api'], db);

    const table = await shoal(['label', 'list'], db);
    const rows = table.out.trimEnd().split('\n').map((l) => l.trim().split(/\s+/));
    expect(rows).toEqual([['LABEL', 'ISSUES'], ['api', '1'], ['docs', '3']]);
    expect(table.out.split('\n')[0]).toMatch(/^LABEL {2,}ISSUES$/);

    expect((await shoal(['label', 'list', '1'], db)).out).toBe('api\ndocs\n');
    expect((await shoal(['label', 'list', '2'], db)).out).toBe('docs\n');
    await shoal(['label', 'remove', '3', 'docs'], db);
    expect((await shoal(['label', 'list', '3'], db)).out).toBe(
      'Issue #3 has no labels.\n',
    );

    const all = await shoal(['label', 'list', '--json'], db);
    expect(JSON.parse(all.out)).toEqual({
      labels: [
        { name: 'api', issue_count: 1 },
        { name: 'docs', issue_count: 2 },
      ],
      count: 2,
    });
    const one = await shoal(['label', 'list', '1', '--json'], db);
    expect(JSON.parse(one.out)).toEqual({ labels: ['api', 'docs'] });
    const missing = await shoal(['label', 'list', '99'], db);
    expect(missing).toEqual(failure(1, 'issue 99 not found'));
  });

  it('filters list by --label and puts labels in its JSON', async () => {
    const db = await withIssues(3);
    await shoal(['label', 'add', '1', 'docs'], db);
    await shoal(['label', 'add', '2', 'docs'], db);
    await shoal(['close', '2'], db);

    const plain = await shoal(['list', '--label', 'Docs'], db);
    expect(plain.out).toContain('Issue 1');
    expect(plain.out).not.toContain('Issue 2');
    expect(plain.out).not.toContain('Issue 3');
    const both = await shoal(['list', '--label', 'docs', '--status', 'all'], db);
    expect(both.out).toContain('Issue 1');
    expect(both.out).toContain('Issue 2');
    expect(both.out).not.toContain('Issue 3');

    const asJson = await shoal(['list', '--label', 'docs', '--json'], db);
    const data = JSON.parse(asJson.out) as {
      issues: { id: number; labels: string[] }[];
      count: number;
    };
    expect(data.count).toBe(1);
    expect(data.issues[0]).toMatchObject({ id: 1, labels: ['docs'] });
    const bad = await shoal(['list', '--label', 'Bad Name'], db);
    expect(bad).toEqual(failure(2, 'invalid label: Bad Name'));
    const none = await shoal(['list', '--label', 'nothing-here'], db);
    expect(none.out).toBe('No issues match.\n');
  });

  it('shows labels in show and in show --json', async () => {
    const db = await withIssues(2);
    await shoal(['label', 'add', '1', 'docs'], db);
    await shoal(['label', 'add', '1', 'api'], db);
    const shown = await shoal(['show', '1'], db);
    expect(shown.out.split('\n')).toContain('Labels: api, docs');
    const bare = await shoal(['show', '2'], db);
    expect(bare.out.split('\n')).toContain('Labels: none');
    const asJson = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(asJson.out).labels).toEqual(['api', 'docs']);
  });

  it('clears every label and restarts label ids on seed --reset', async () => {
    const db = memoryDb();
    expect((await shoal(['seed'], db)).code).toBe(0);
    await shoal(['label', 'add', '1', 'docs'], db);
    await shoal(['label', 'add', '2', 'api'], db);
    expect((await shoal(['label', 'list'], db)).out).toContain('docs');
    expect((await shoal(['seed', '--reset'], db)).code).toBe(0);
    expect((await shoal(['label', 'list'], db)).out).toBe('No labels yet.\n');
    await shoal(['label', 'add', '1', 'cli'], db);
    const row = db.prepare('SELECT id FROM labels WHERE name = ?').get('cli');
    expect(row).toEqual({ id: 1 });
  });

  it('works on a database file given with --db', async () => {
    const file = join(tempDir(), 'cli.db');
    expect((await shoal(['create', 'Filed', '--db', file])).code).toBe(0);
    const added = await shoal(['label', 'add', '1', 'docs', '--db', file]);
    expect(added.out).toBe('Added label docs to issue #1.\n');
    const listed = await shoal(['label', 'list', '1', '--db', file]);
    expect(listed.out).toBe('docs\n');
  });

  it('lists label in help and rejects an unknown subcommand', async () => {
    const help = await shoal(['help']);
    expect(help.out).toMatch(/^ +label +\S/m);
    const unknown = await shoal(['label', 'frob'], memoryDb());
    expect(unknown).toEqual({
      code: 2,
      out: '',
      err: 'shoal: unknown label command: frob (use add, remove or list)\n',
    });
  });
});

describe('labels web view', () => {
  const link = (name: string) =>
    `<a data-testid="label" href="/issues?label=${name}">${name}</a>`;

  const rowIds = (html: string) =>
    [...html.matchAll(/data-issue-id="(\d+)"/g)].map((m) => Number(m[1])).sort();

  it('shows an issue\'s labels as links on its page', async () => {
    const w = world();
    const labelled = await addIssue(w, 'Labelled');
    const plain = await addIssue(w, 'Plain');
    await attachOk(w, labelled, 'docs', 'api');

    const page = await w.page(`/issues/${labelled}`);
    expect(page.status).toBe(200);
    expect(page.html).toContain('data-testid="issue-labels"');
    expect(page.html).toContain(link('api'));
    expect(page.html).toContain(link('docs'));
    expect(page.html.indexOf(link('api'))).toBeLessThan(
      page.html.indexOf(link('docs')),
    );

    const bare = await w.page(`/issues/${plain}`);
    const at = bare.html.indexOf('data-testid="issue-labels"');
    expect(at).toBeGreaterThan(-1);
    expect(bare.html.slice(at, at + 200)).toContain('none');
    expect(bare.html).not.toContain('data-testid="label"');
  });

  it('shows labels on each row of the list', async () => {
    const w = world();
    const id = await addIssue(w);
    await attachOk(w, id, 'docs');
    const list = await w.page('/issues');
    expect(rowIds(list.html)).toEqual([id]);
    expect(list.html).toContain(link('docs'));
  });

  it('filters the list with ?label= and keeps the status links plain', async () => {
    const w = world();
    const open = await addIssue(w, 'Open one');
    const done = await addIssue(w, 'Done one', 'closed');
    await addIssue(w, 'Plain one');
    await attachOk(w, open, 'docs');
    await attachOk(w, done, 'docs');

    expect(rowIds((await w.page('/issues?label=Docs')).html)).toEqual([open]);
    const all = await w.page('/issues?label=docs&status=all');
    expect(rowIds(all.html)).toEqual([open, done]);
    const closed = await w.page('/issues?label=docs&status=closed');
    expect(rowIds(closed.html)).toEqual([done]);
    const href = /<a href="([^"]*)"[^>]*data-testid="filter-closed"/.exec(
      closed.html,
    );
    expect(href?.[1]).toBe('/issues?status=closed');

    const nothing = await w.page('/issues?label=nothing-here');
    expect(nothing.status).toBe(200);
    expect(rowIds(nothing.html)).toEqual([]);
    expect(nothing.html).toContain('No issues match.');
  });

  it('answers a bad label name with the 400 page', async () => {
    const w = world();
    const res = await w.page('/issues?label=Bad%20Name');
    expect(res.status).toBe(400);
    expect(res.html).toContain('invalid label: Bad Name');
    const empty = await w.page('/issues?label=');
    expect(empty.status).toBe(400);
    expect(empty.html).toContain('invalid label:');
  });
});
