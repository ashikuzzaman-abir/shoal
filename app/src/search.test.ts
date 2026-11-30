// Tests for full-text search (docs/specs/search.md), written before the
// implementation. Most call searchIssues directly; the last group goes
// through the API, the CLI and the web list, which must all use it.
import { describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import type { Database } from './db.ts';
import { searchIssues } from './search.ts';
import type { SearchOptions } from './search.ts';
import { addIssue, memoryDb, sendJson, testApp } from './testing.ts';
import type { Status } from './types.ts';

const ACTIVE: Status[] = ['open', 'in_progress'];
const EVERY: Status[] = ['open', 'in_progress', 'closed'];

function ids(db: Database, q: string, more: Partial<SearchOptions> = {}) {
  return searchIssues(db, { q, statuses: ACTIVE, ...more }).map((i) => i.id);
}

function labelIssue(db: Database, issueId: number, name: string): void {
  const at = '2026-11-01T08:00:00.000Z';
  db.prepare('INSERT OR IGNORE INTO labels (name, created_at) VALUES (?, ?)').run(
    name,
    at,
  );
  db.prepare(
    'INSERT INTO issue_labels (issue_id, label_id, created_at) ' +
      'SELECT ?, id, ? FROM labels WHERE name = ?',
  ).run(issueId, at, name);
}

describe('search words', () => {
  it('finds a word in the title, ignoring case', () => {
    const db = memoryDb();
    const hit = addIssue(db, { title: 'Login fails on Safari' });
    addIssue(db, { title: 'Export is slow' });
    expect(ids(db, 'LOGIN')).toEqual([hit]);
  });

  it('finds a word that is only in the body', () => {
    const db = memoryDb();
    const hit = addIssue(db, {
      title: 'Settings page',
      body: 'The avatar upload times out.',
    });
    addIssue(db, { title: 'Avatar size', body: '' });
    addIssue(db, { title: 'Unrelated', body: 'Nothing here.' });
    expect(ids(db, 'upload')).toEqual([hit]);
  });

  it('needs every word, in the title or the body', () => {
    const db = memoryDb();
    const both = addIssue(db, { title: 'Crash on save', body: 'Seen on Linux.' });
    addIssue(db, { title: 'Crash on start', body: 'Seen on macOS.' });
    addIssue(db, { title: 'Linux packaging', body: '' });
    expect(ids(db, 'crash linux')).toEqual([both]);
    expect(ids(db, 'linux crash')).toEqual([both]);
  });

  it('matches whole words only', () => {
    const db = memoryDb();
    const word = addIssue(db, { title: 'Log rotation' });
    addIssue(db, { title: 'Login page' });
    addIssue(db, { title: 'Logs are too big' });
    expect(ids(db, 'log')).toEqual([word]);
  });

  it('matches a quoted phrase only with its words together, in order', () => {
    const db = memoryDb();
    const phrase = addIssue(db, { title: 'Login fails after reset' });
    addIssue(db, { title: 'Fails to login' });
    addIssue(db, { title: 'Login works', body: 'Export fails.' });
    expect(ids(db, '"login fails"')).toEqual([phrase]);
  });
});

describe('search order and filters', () => {
  it('puts title matches first, and ties in id order', () => {
    const db = memoryDb();
    // Short and saying both words twice: on word counts alone it would win.
    const inBody = addIssue(db, {
      title: 'Editor',
      body: 'Paste breaks, paste breaks.',
    });
    const long =
      'It happens in every browser we tried, after each update, ' +
      'on the laptop and on the desktop, with and without extensions.';
    const first = addIssue(db, { title: 'Paste breaks', body: long });
    const second = addIssue(db, { title: 'Paste breaks', body: long });
    expect(ids(db, 'paste breaks')).toEqual([first, second, inBody]);
  });

  it('leaves out closed issues unless the statuses ask for them', () => {
    const db = memoryDb();
    const open = addIssue(db, { title: 'Timeout on export', status: 'open' });
    const busy = addIssue(db, {
      title: 'Timeout on import',
      status: 'in_progress',
    });
    const closed = addIssue(db, { title: 'Timeout on login', status: 'closed' });
    expect(ids(db, 'timeout')).toEqual([open, busy]);
    expect(ids(db, 'timeout', { statuses: ['closed'] })).toEqual([closed]);
    expect(ids(db, 'timeout', { statuses: EVERY })).toEqual([open, busy, closed]);
  });

  it('combines the query with a label and a priority', () => {
    const db = memoryDb();
    const tagged = addIssue(db, { title: 'Dark mode colours', priority: 'high' });
    const plain = addIssue(db, { title: 'Dark mode toggle', priority: 'high' });
    const low = addIssue(db, { title: 'Dark mode icons', priority: 'low' });
    labelIssue(db, tagged, 'ui');
    labelIssue(db, low, 'ui');
    expect(ids(db, 'dark', { label: 'ui' })).toEqual([tagged, low]);
    expect(ids(db, 'dark', { priority: 'high' })).toEqual([tagged, plain]);
    expect(ids(db, 'dark', { label: 'ui', priority: 'low' })).toEqual([low]);
  });

  it('pages with limit and offset', () => {
    const db = memoryDb();
    const all = [1, 2, 3].map((n) => addIssue(db, { title: `Sync bug ${n}` }));
    expect(ids(db, 'sync', { limit: 2 })).toEqual(all.slice(0, 2));
    expect(ids(db, 'sync', { limit: 2, offset: 2 })).toEqual(all.slice(2));
  });
});

describe('search input is data', () => {
  it('treats OR, NEAR, column names and stars as plain words', () => {
    const db = memoryDb();
    const login = addIssue(db, { title: 'Login fails' });
    addIssue(db, { title: 'Crash on save' });
    const both = addIssue(db, { title: 'Login or crash, either way' });
    expect(ids(db, 'login OR crash')).toEqual([both]);
    expect(ids(db, 'NEAR(login crash)')).toEqual([]);
    expect(ids(db, 'title:login')).toEqual([]);
    expect(ids(db, 'login*').sort()).toEqual([login, both]);
  });

  it('ignores a quote without a partner', () => {
    const db = memoryDb();
    const a = addIssue(db, { title: 'Login fails' });
    const b = addIssue(db, { title: 'Fails at login' });
    expect(ids(db, '"login fails')).toEqual([a, b]);
  });

  it('never throws, and a query with no word matches nothing', () => {
    const db = memoryDb();
    addIssue(db, { title: 'Anything at all' });
    for (const q of ['*', '"', '""', '-', '(', ')', ':', "'", '%', '^ +']) {
      expect(ids(db, q)).toEqual([]);
    }
  });

  it('finds issues written by plain SQL, after edits and deletes', () => {
    const db = memoryDb();
    const id = addIssue(db, { title: 'Draft title', body: 'first words' });
    db.prepare('UPDATE issues SET title = ?, body = ? WHERE id = ?').run(
      'Final title',
      'second words',
      id,
    );
    expect(ids(db, 'draft')).toEqual([]);
    expect(ids(db, 'first')).toEqual([]);
    expect(ids(db, 'final second')).toEqual([id]);
    db.prepare('DELETE FROM issues WHERE id = ?').run(id);
    expect(ids(db, 'final')).toEqual([]);
  });
});

describe('search surfaces', () => {
  it('serves search results from GET /api/issues?q=', async () => {
    const { db, app } = testApp();
    addIssue(db, { title: 'Printer offline', status: 'closed' });
    const hit = addIssue(db, { title: 'Printer jams', body: 'Tray two.' });
    addIssue(db, { title: 'Scanner jams' });
    const res = await sendJson(app, 'GET', '/api/issues?q=printer%20jams');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; issues: unknown[] };
    expect(body.count).toBe(1);
    expect(body.issues[0]).toMatchObject({ id: hit, labels: [] });
    const hostile = await sendJson(app, 'GET', '/api/issues?q=%22%27%2A%3A');
    expect(hostile.status).toBe(200);
  });

  it('prints results from shoal search, and refuses a blank query', async () => {
    const db = memoryDb();
    const hit = addIssue(db, { title: 'Wrong timezone in export' });
    addIssue(db, { title: 'Timezone picker' });
    let out = '';
    let err = '';
    const io = {
      db,
      env: {},
      stdout: (s: string) => void (out += s),
      stderr: (s: string) => void (err += s),
    };
    expect(await run(['search', 'timezone', 'export', '--json'], io)).toBe(0);
    expect(JSON.parse(out).issues.map((i: { id: number }) => i.id)).toEqual([hit]);
    expect(await run(['search', '  '], io)).toBe(2);
    expect(err).toBe('shoal: search needs at least one word\n');
  });

  it('shows a search form and the results on the web list', async () => {
    const { db, app } = testApp();
    addIssue(db, { title: 'Banner overlaps menu' });
    addIssue(db, { title: 'Footer link broken' });
    const res = await app.request('/issues?q=banner&status=all');
    const page = await res.text();
    expect(res.status).toBe(200);
    expect(page).toContain('data-testid="search-form"');
    expect(page).toContain('Banner overlaps menu');
    expect(page).not.toContain('Footer link broken');
    expect(page).toMatch(/<input type="hidden" name="status" value="all">/);
  });
});
