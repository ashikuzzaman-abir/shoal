// Acceptance tests for Chapter 7 (docs/specs/search.md). They use only
// Shoal's public entry points: createApp, run (the CLI), openDatabase and
// migrate, plus plain SQL on the database. They never import
// app/src/search.ts, so they load and fail cleanly before it exists, and
// the code behind the seam can be organised however its author likes.
// Run them with npm run checkpoint 07.
//
// The upgrade tests start from copies of the four migrations that were
// released at ch07-start, kept in checkpoints/07/released/.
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
  api(method: string, path: string, body?: unknown): Promise<Reply>;
  page(path: string): Promise<{ status: number; html: string }>;
}

function world(): World {
  const db = track(openDatabase(':memory:'));
  const app = createApp({ db, now: () => new Date(T0) });
  return {
    db,
    async api(method, path, body) {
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
    },
    async page(path) {
      const res = await app.request(path);
      return { status: res.status, html: await res.text() };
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

async function addLabel(w: World, id: number, name: string): Promise<void> {
  const res = await w.api('POST', `/api/issues/${id}/labels`, { name });
  expect(res.status).toBeLessThan(300);
}

// The ids of a search through the API, in the order the API gives them.
async function found(w: World, query: string): Promise<number[]> {
  const res = await w.api('GET', `/api/issues?${query}`);
  expect(res.status).toBe(200);
  return (res.body.issues as { id: number }[]).map((i) => i.id);
}

function q(text: string): string {
  return `q=${encodeURIComponent(text)}`;
}

interface CliResult {
  code: number;
  out: string;
  err: string;
}

async function shoal(argv: string[], db?: Database): Promise<CliResult> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: {},
    now: () => new Date(T0),
    ...(db ? { db } : {}),
  });
  return { code, out, err };
}

async function cliIds(argv: string[], db: Database): Promise<number[]> {
  const res = await shoal([...argv, '--json'], db);
  expect({ code: res.code, err: res.err }).toEqual({ code: 0, err: '' });
  return (JSON.parse(res.out).issues as { id: number }[]).map((i) => i.id);
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}

// A database file built from the migrations released at ch07-start, with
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
      'INSERT INTO issues (title, body, status, created_at, updated_at, ' +
        'closed_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insert.run('Older kettle issue', 'It whistles.', 'open', T0, T0, null);
    insert.run('Older closed issue', 'The kettle leaks.', 'closed', T0, T0, T0);
  } finally {
    db.close();
  }
  return file;
}

function issuesShape(db: Database) {
  const columns = db.prepare('PRAGMA table_info(issues)').all();
  const indexes = (
    db.prepare('PRAGMA index_list(issues)').all() as { name: string }[]
  )
    .map((ix) => ix.name)
    .sort();
  return { columns, indexes };
}

interface FormTag {
  attrs: Record<string, string>;
  inputs: Record<string, string>[];
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) {
    out[(m[1] as string).toLowerCase()] = m[2] as string;
  }
  return out;
}

// The search form of a page: its own attributes and those of each input
// inside it, in any attribute order.
function searchForm(html: string): FormTag | null {
  const m = /<form\s([^>]*data-testid="search-form"[^>]*)>([\s\S]*?)<\/form>/.exec(
    html,
  );
  if (!m) return null;
  const inputs = [...(m[2] as string).matchAll(/<input\s([^>]*)>/g)].map((i) =>
    attributes(i[1] as string),
  );
  return { attrs: attributes(m[1] as string), inputs };
}

// A body long enough that its issue ranks low on word counts alone.
const LONG_BODY =
  'Seen on every page we tried this week, in each of the three browsers, ' +
  'after the last update, on both the laptop and the desktop machine.';

// Texts that are operators or syntax somewhere (FTS5, LIKE, SQL, HTML) and
// must be plain data here.
const HOSTILE = [
  '"',
  '""',
  '"unbalanced',
  'a"b"c"d',
  '*',
  'kettle*',
  '-kettle',
  '^kettle',
  '+',
  '(',
  ')',
  '(kettle',
  ':',
  'title:kettle',
  '{title body}: kettle',
  'kettle AND',
  'OR',
  'NOT kettle',
  'NEAR(kettle spout, 2)',
  "'",
  "kettle' OR 1=1 --",
  '\\',
  '%',
  '_',
  ';',
  '<script>',
  'a'.repeat(300),
  'kettle '.repeat(40),
];

describe('search migration', () => {
  it('has exactly one 0005_create_search.sql, pending or released', () => {
    const name = '0005_create_search.sql';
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
    expect(firstLine(res.out)).toBe('Applied 0005_create_search.');
    const again = await shoal(['migrate', '--db', file]);
    expect(again).toEqual({ code: 0, out: 'Database is up to date.\n', err: '' });
  });

  it('finds the issues that existed before the migration', async () => {
    const file = releasedDatabase();
    expect((await shoal(['migrate', '--db', file])).code).toBe(0);
    const db = track(openDatabase(file));
    expect(await cliIds(['search', 'kettle', '--status', 'all'], db)).toEqual([
      1, 2,
    ]);
    expect(await cliIds(['search', 'whistles'], db)).toEqual([1]);
  });

  it('adds an FTS5 table issues_fts over title and body, keyed by issue id', () => {
    const db = track(openDatabase(':memory:'));
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE name = 'issues_fts'")
      .get() as { sql: string } | undefined;
    expect(row?.sql ?? '').toMatch(/using\s+fts5/i);
    const cols = (
      db.prepare('PRAGMA table_info(issues_fts)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(cols).toEqual(['title', 'body']);
    db.prepare(
      'INSERT INTO issues (id, title, body, created_at, updated_at) ' +
        'VALUES (42, ?, ?, ?, ?)',
    ).run('Zebra crossing', 'Stripes fade.', T0, T0);
    const hits = db
      .prepare("SELECT rowid FROM issues_fts WHERE issues_fts MATCH 'stripes'")
      .all();
    expect(hits).toEqual([{ rowid: 42 }]);
  });

  it('keeps the index in step with plain SQL writes and deletes', async () => {
    const db = track(openDatabase(':memory:'));
    const info = db
      .prepare(
        'INSERT INTO issues (title, body, created_at, updated_at) ' +
          'VALUES (?, ?, ?, ?)',
      )
      .run('Draft heading', 'first wording', T0, T0);
    const id = Number(info.lastInsertRowid);
    expect(await cliIds(['search', 'draft', 'wording'], db)).toEqual([id]);
    db.prepare('UPDATE issues SET title = ?, body = ? WHERE id = ?').run(
      'Final heading',
      'second phrasing',
      id,
    );
    expect(await cliIds(['search', 'draft'], db)).toEqual([]);
    expect(await cliIds(['search', 'wording'], db)).toEqual([]);
    expect(await cliIds(['search', 'final', 'phrasing'], db)).toEqual([id]);
    db.prepare("UPDATE issues SET status = 'in_progress' WHERE id = ?").run(id);
    expect(await cliIds(['search', 'final'], db)).toEqual([id]);
    db.prepare('DELETE FROM issues WHERE id = ?').run(id);
    expect(await cliIds(['search', 'final', '--status', 'all'], db)).toEqual([]);
  });

  it('adds no column or index to issues', async () => {
    const file = releasedDatabase();
    const before = (() => {
      const db = openDatabase(file, { apply: false });
      try {
        return issuesShape(db);
      } finally {
        db.close();
      }
    })();
    const res = await shoal(['migrate', '--db', file]);
    expect(firstLine(res.out)).toBe('Applied 0005_create_search.');
    const db = track(openDatabase(file));
    expect(issuesShape(db)).toEqual(before);
  });
});

describe('search API and CLI', () => {
  it('finds a word in the title or the body, ignoring case', async () => {
    const w = world();
    const title = await addIssue(w, { title: 'Kettle whistles' });
    const body = await addIssue(w, { title: 'Noise', body: 'The KETTLE again.' });
    await addIssue(w, { title: 'Toaster', body: 'Burns bread.' });
    const accent = await addIssue(w, { title: 'über menu' });
    expect(await found(w, q('kettle'))).toEqual([title, body]);
    expect(await found(w, q('ÜBER'))).toEqual([accent]);
  });

  it('needs every word, each in the title or the body', async () => {
    const w = world();
    const split = await addIssue(w, { title: 'Crash on save', body: 'On Linux.' });
    await addIssue(w, { title: 'Crash on start', body: 'On macOS.' });
    await addIssue(w, { title: 'Linux packaging' });
    expect(await found(w, q('crash linux'))).toEqual([split]);
    expect(await found(w, q('LINUX   crash'))).toEqual([split]);
  });

  it('matches whole words only', async () => {
    const w = world();
    const word = await addIssue(w, { title: 'Log rotation' });
    await addIssue(w, { title: 'Login page' });
    await addIssue(w, { title: 'Catalog import', body: 'blog logs' });
    expect(await found(w, q('log'))).toEqual([word]);
  });

  it('matches a quoted phrase only as a phrase', async () => {
    const w = world();
    const phrase = await addIssue(w, { title: 'Login fails after reset' });
    const inBody = await addIssue(w, { title: 'Auth', body: 'login fails twice' });
    await addIssue(w, { title: 'Fails to login' });
    await addIssue(w, { title: 'Login works', body: 'Export fails.' });
    expect(await found(w, q('"login fails"'))).toEqual([phrase, inBody]);
    expect(await found(w, q('"login fails" reset'))).toEqual([phrase]);
  });

  it('puts title matches first, then ties in id order', async () => {
    const w = world();
    // The body-only match is short and says both words twice, so a rank
    // that ignored where the words are would put it first.
    const bodyOnly = await addIssue(w, {
      title: 'Editor',
      body: 'Paste breaks. Paste breaks.',
    });
    const split = await addIssue(w, { title: 'Paste', body: 'It breaks.' });
    const first = await addIssue(w, { title: 'Paste breaks', body: LONG_BODY });
    const second = await addIssue(w, { title: 'Paste breaks', body: LONG_BODY });
    const ids = await found(w, q('paste breaks'));
    expect(ids.slice(0, 2)).toEqual([first, second]);
    expect([...ids.slice(2)].sort()).toEqual([bodyOnly, split].sort());
  });

  it('combines q with status, label and priority', async () => {
    const w = world();
    const open = await addIssue(w, { title: 'Sync stalls', priority: 'high' });
    const busy = await addIssue(w, { title: 'Sync loops', status: 'in_progress' });
    const closed = await addIssue(w, { title: 'Sync gone', status: 'closed' });
    await addIssue(w, { title: 'Upload stalls' });
    await addLabel(w, open, 'backend');
    await addLabel(w, closed, 'backend');
    expect(await found(w, q('sync'))).toEqual([open, busy]);
    expect(await found(w, `${q('sync')}&status=closed`)).toEqual([closed]);
    expect(await found(w, `${q('sync')}&status=all`)).toEqual([
      open,
      busy,
      closed,
    ]);
    expect(await found(w, `${q('sync')}&status=all&label=backend`)).toEqual([
      open,
      closed,
    ]);
    expect(await found(w, `${q('sync')}&priority=high`)).toEqual([open]);
    const bad = await w.api('GET', `/api/issues?${q('sync')}&status=nope`);
    expect(bad).toEqual({ status: 400, body: { error: 'unknown status: nope' } });
  });

  it('pages search results with limit and offset', async () => {
    const w = world();
    const all: number[] = [];
    for (const n of [1, 2, 3]) all.push(await addIssue(w, { title: `Cache ${n}` }));
    expect(await found(w, `${q('cache')}&limit=2`)).toEqual(all.slice(0, 2));
    expect(await found(w, `${q('cache')}&limit=2&offset=2`)).toEqual([all[2]]);
    const bad = await w.api('GET', `/api/issues?${q('cache')}&limit=0`);
    expect(bad.status).toBe(400);
  });

  it('returns list items with labels and a count', async () => {
    const w = world();
    const id = await addIssue(w, { title: 'Banner colour', body: 'Too red.' });
    await addIssue(w, { title: 'Footer colour', body: 'Too blue.' });
    await addLabel(w, id, 'ui');
    const res = await w.api('GET', `/api/issues?${q('banner')}`);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.issues[0]).toMatchObject({
      id,
      title: 'Banner colour',
      body: 'Too red.',
      status: 'open',
      priority: 'normal',
      labels: ['ui'],
    });
  });

  it('gives the usual list for a missing or blank q', async () => {
    const w = world();
    const one = await addIssue(w, { title: 'One' });
    for (const title of ['Two', 'Three']) await addIssue(w, { title });
    expect(await found(w, q('one'))).toEqual([one]);
    const plain = await found(w, '');
    expect(plain).toHaveLength(3);
    expect(await found(w, 'q=')).toEqual(plain);
    expect(await found(w, q('   '))).toEqual(plain);
  });

  it('prints search results from shoal search, joining its words', async () => {
    const w = world();
    const hit = await addIssue(w, { title: 'Wrong timezone in export' });
    await addIssue(w, { title: 'Timezone picker' });
    const closed = await addIssue(w, { title: 'Export timezone', status: 'closed' });
    expect(await cliIds(['search', 'timezone', 'export'], w.db)).toEqual([hit]);
    expect(await cliIds(['search', 'timezone export'], w.db)).toEqual([hit]);
    const all = await cliIds(
      ['search', 'export', 'timezone', '--status', 'all'],
      w.db,
    );
    expect([...all].sort()).toEqual([hit, closed].sort());
    const table = await shoal(['search', 'picker'], w.db);
    expect(table.code).toBe(0);
    expect(table.out).toContain('Timezone picker');
    expect(table.out).not.toContain('Wrong timezone');
    const none = await shoal(['search', 'nothing'], w.db);
    expect(none).toEqual({ code: 0, out: 'No issues match.\n', err: '' });
  });

  it('puts labels in shoal search --json and limits with --limit', async () => {
    const w = world();
    const first = await addIssue(w, { title: 'Font size' });
    await addIssue(w, { title: 'Font weight' });
    await addLabel(w, first, 'ui');
    const res = await shoal(['search', 'font', '--json', '--limit', '1'], w.db);
    expect(res.code).toBe(0);
    const data = JSON.parse(res.out);
    expect(data.count).toBe(1);
    expect(data.issues[0]).toMatchObject({ id: first, labels: ['ui'] });
  });

  it('refuses a blank query and finds nothing for a wordless one', async () => {
    const w = world();
    await addIssue(w, { title: 'Anything' });
    expect(await shoal(['search', '   '], w.db)).toEqual({
      code: 2,
      out: '',
      err: 'shoal: search needs at least one word\n',
    });
    expect((await shoal(['search'], w.db)).code).toBe(2);
    expect(await shoal(['search', '*'], w.db)).toEqual({
      code: 0,
      out: 'No issues match.\n',
      err: '',
    });
    const badStatus = await shoal(['search', 'x', '--status', 'nope'], w.db);
    expect(badStatus).toEqual({
      code: 2,
      out: '',
      err: 'shoal: unknown status: nope\n',
    });
  });

  it('lists search in the help, with its own usage', async () => {
    expect((await shoal(['help'])).out).toMatch(/^ +search +\S/m);
    const help = await shoal(['search', '--help']);
    expect(help.code).toBe(0);
    expect(help.out).toContain('shoal search');
  });
});

describe('search web view and hostile input', () => {
  it('shows a search form on the list page holding the query', async () => {
    const w = world();
    const plain = searchForm((await w.page('/issues')).html);
    expect(plain).not.toBeNull();
    expect(plain?.attrs.method?.toLowerCase()).toBe('get');
    expect(plain?.attrs.action).toBe('/issues');
    expect(plain?.inputs.some((i) => i.name === 'q')).toBe(true);
    const typed = searchForm((await w.page(`/issues?${q('kettle lid')}`)).html);
    const box = typed?.inputs.find((i) => i.name === 'q');
    expect(box?.value).toBe('kettle lid');
  });

  it('keeps the status and label filters in the search form', async () => {
    const w = world();
    const form = searchForm((await w.page('/issues?status=closed&label=ui')).html);
    const hidden = (form?.inputs ?? []).filter((i) => i.type === 'hidden');
    expect(hidden.map((i) => [i.name, i.value]).sort()).toEqual([
      ['label', 'ui'],
      ['status', 'closed'],
    ]);
    const bare = searchForm((await w.page('/issues')).html);
    expect((bare?.inputs ?? []).filter((i) => i.type === 'hidden')).toEqual([]);
  });

  it('lists only the matching rows, in search order, with the filters', async () => {
    const w = world();
    const inBody = await addIssue(w, { title: 'Footer', body: 'Banner, banner.' });
    const inTitle = await addIssue(w, {
      title: 'Banner overlaps menu',
      body: LONG_BODY,
    });
    await addIssue(w, { title: 'Sidebar' });
    const closed = await addIssue(w, { title: 'Old banner', status: 'closed' });
    await addLabel(w, closed, 'ui');
    const rows = (html: string) =>
      [...html.matchAll(/data-testid="issue-row" data-issue-id="(\d+)"/g)].map(
        (m) => Number(m[1]),
      );
    expect(rows((await w.page(`/issues?${q('banner')}`)).html)).toEqual([
      inTitle,
      inBody,
    ]);
    const filtered = await w.page(`/issues?${q('banner')}&status=all&label=ui`);
    expect(rows(filtered.html)).toEqual([closed]);
    expect(rows((await w.page('/issues?q=')).html)).toHaveLength(3);
  });

  it('shows the query back as text, never as markup', async () => {
    const w = world();
    const evil = '"><script>alert(1)</script><b>x</b>';
    const res = await w.page(`/issues?${q(evil)}`);
    expect(res.status).toBe(200);
    expect(res.html).not.toContain('<script>alert(1)');
    expect(res.html).not.toContain('<b>x</b>');
    expect(res.html).toContain('&lt;script&gt;');
  });

  it('treats operators and quotes in the query as data', async () => {
    const w = world();
    const login = await addIssue(w, { title: 'Login fails' });
    await addIssue(w, { title: 'Crash on save' });
    const both = await addIssue(w, { title: 'Login or crash, either way' });
    const titled = await addIssue(w, { title: 'Title of login page' });
    const swapped = await addIssue(w, { title: 'Fails at login' });
    expect(await found(w, q('login OR crash'))).toEqual([both]);
    expect(await found(w, q('NEAR(login crash)'))).toEqual([]);
    expect(await found(w, q('title:login'))).toEqual([titled]);
    expect((await found(w, q('login*'))).sort()).toEqual(
      [login, both, titled, swapped].sort(),
    );
    expect((await found(w, q('-login fails'))).sort()).toEqual(
      [login, swapped].sort(),
    );
    expect((await found(w, q('"login fails'))).sort()).toEqual(
      [login, swapped].sort(),
    );
    expect(await found(w, q('*'))).toEqual([]);
  });

  it('never fails on hostile input in the API, the CLI or the web', async () => {
    const w = world();
    await addIssue(w, { title: 'Kettle spout', body: 'The kettle lid sticks.' });
    for (const text of HOSTILE) {
      const api = await w.api('GET', `/api/issues?${q(text)}&status=all`);
      expect({ text, status: api.status }).toEqual({ text, status: 200 });
      expect(Array.isArray(api.body?.issues)).toBe(true);
      const cli = await shoal(['search', '--status', 'all', '--', text], w.db);
      expect({ text, code: cli.code, err: cli.err }).toEqual({
        text,
        code: 0,
        err: '',
      });
      const web = await w.page(`/issues?${q(text)}`);
      expect({ text, status: web.status }).toEqual({ text, status: 200 });
    }
  });
});
