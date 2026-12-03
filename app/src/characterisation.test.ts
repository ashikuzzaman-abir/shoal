// Characterisation tests: what Shoal does today, pinned before the SQL
// moves into app/src/repo/ (docs/specs/repository-steps.md, step 1). They
// describe the code as it is, odd parts included, so a refactor that
// changes any of it fails here first. They go through the public surfaces
// only, never through the repository modules, so they hold for the code
// before and after the move.
import { describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import type { Database } from './db.ts';
import {
  NOW,
  addComment,
  addIssue,
  memoryDb,
  sendForm,
  sendJson,
  testApp,
} from './testing.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

async function json(res: Response): Promise<Body> {
  return res.json();
}

async function shoal(db: Database, argv: string[]) {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: { SHOAL_USER: 'tester' },
    now: () => NOW,
    db,
  });
  return { code, out, err };
}

function rowCount(db: Database, table: 'issues' | 'comments'): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

describe('characterisation: the API', () => {
  it('lists active issues, last updated first, each with its labels', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'Older', updated_at: '2026-11-02T08:00:00.000Z' });
    addIssue(db, { title: 'Newer', updated_at: '2026-11-03T08:00:00.000Z' });
    addIssue(db, { title: 'Done', status: 'closed' });
    await sendJson(app, 'POST', '/api/issues/1/labels', { name: 'bug' });
    const body = await json(await app.request('/api/issues'));
    expect(body.count).toBe(2);
    // Adding the label touched issue 1, so it is now the newest.
    expect(body.issues.map((i: Body) => [i.title, i.labels])).toEqual([
      ['Older', ['bug']],
      ['Newer', []],
    ]);
  });

  it('combines the status, label and priority filters', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'High bug', priority: 'high' });
    addIssue(db, { title: 'Low bug', priority: 'low' });
    addIssue(db, { title: 'Closed high bug', priority: 'high', status: 'closed' });
    for (const id of [1, 2, 3]) {
      await sendJson(app, 'POST', `/api/issues/${id}/labels`, { name: 'bug' });
    }
    const some = await json(
      await app.request('/api/issues?label=BUG&priority=high'),
    );
    expect(some.issues.map((i: Body) => i.title)).toEqual(['High bug']);
    const all = await json(
      await app.request('/api/issues?label=bug&priority=high&status=all'),
    );
    expect(all.issues.map((i: Body) => i.title)).toEqual([
      'Closed high bug',
      'High bug',
    ]);
  });

  it('creates an issue as normal priority, open, with no labels', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues', { title: 'New one' });
    expect(res.status).toBe(201);
    // toMatchObject from ch09-start: this pins every field an issue body had
    // at Chapter 8, and lets a later spec add one (Chapter 9's assignee).
    expect(await json(res)).toMatchObject({
      id: 1,
      title: 'New one',
      body: '',
      status: 'open',
      priority: 'normal',
      due_date: null,
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      closed_at: null,
      labels: [],
    });
  });

  it('shows one issue with its comments, oldest first', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { title: 'Talked about' });
    addComment(db, id, 'Ines', 'First');
    addComment(db, id, 'Tomas', 'Second');
    const body = await json(await app.request(`/api/issues/${id}`));
    expect(body.comments.map((c: Body) => [c.id, c.author, c.body])).toEqual([
      [1, 'Ines', 'First'],
      [2, 'Tomas', 'Second'],
    ]);
    expect(body.labels).toEqual([]);
  });

  it('answers in two error styles: a string, or a code and message', async () => {
    const { app } = testApp();
    const invalid = await sendJson(app, 'POST', '/api/issues', { body: 'no title' });
    expect(invalid.status).toBe(400);
    expect(await json(invalid)).toEqual({ error: 'title is required' });
    const missing = await app.request('/api/issues/42');
    expect(missing.status).toBe(404);
    expect(await json(missing)).toEqual({
      error: { code: 'not_found', message: 'issue 42 not found' },
    });
  });

  it('gives a 400 for a comment without an author, and stores nothing', async () => {
    const { app, db } = testApp();
    addIssue(db);
    const res = await sendJson(app, 'POST', '/api/issues/1/comments', {
      body: 'hi',
    });
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({
      error: { code: 'invalid_input', message: 'author is required' },
    });
    expect(rowCount(db, 'comments')).toBe(0);
  });

  it('marks the issue as updated when a comment is added', async () => {
    const { app, db } = testApp();
    addIssue(db, { updated_at: '2026-11-01T08:00:00.000Z' });
    const res = await sendJson(app, 'POST', '/api/issues/1/comments', {
      author: 'Ines',
      body: 'Seen it',
    });
    expect(res.status).toBe(201);
    expect((await json(res)).issue_id).toBe(1);
    const issue = await json(await app.request('/api/issues/1'));
    expect(issue.updated_at).toBe(NOW.toISOString());
  });

  it('adds a label once, refuses an eleventh, and 404s a missing one', async () => {
    const { app, db } = testApp();
    addIssue(db);
    const first = await sendJson(app, 'POST', '/api/issues/1/labels', { name: 'x' });
    const again = await sendJson(app, 'POST', '/api/issues/1/labels', { name: 'X' });
    expect([first.status, again.status]).toEqual([201, 200]);
    for (let n = 2; n <= 10; n += 1) {
      await sendJson(app, 'POST', '/api/issues/1/labels', { name: `l${n}` });
    }
    const eleventh = await sendJson(app, 'POST', '/api/issues/1/labels', {
      name: 'z',
    });
    expect(eleventh.status).toBe(400);
    expect((await json(eleventh)).error.code).toBe('too_many_labels');
    const gone = await app.request('/api/issues/1/labels/nope', {
      method: 'DELETE',
    });
    expect(gone.status).toBe(404);
    expect((await json(gone)).error.message).toBe('issue 1 has no label nope');
  });
});

describe('characterisation: the web view', () => {
  it('shows each active row with its number of comments', async () => {
    const { app, db } = testApp();
    const busy = addIssue(db, { title: 'Busy' });
    addIssue(db, { title: 'Quiet' });
    addIssue(db, { title: 'Closed', status: 'closed' });
    addComment(db, busy);
    addComment(db, busy);
    addComment(db, busy);
    const html = await (await app.request('/issues')).text();
    const rows = html.split('data-testid="issue-row"').slice(1);
    expect(rows).toHaveLength(2);
    const counts = rows.map((row) => {
      const title = /<a href="\/issues\/\d+">([^<]*)<\/a>/.exec(row)?.[1];
      const cells = [...row.matchAll(/<td>(\d+)<\/td>/g)].map((m) => m[1]);
      return [title, cells.at(-1)];
    });
    expect(counts).toEqual([
      ['Quiet', '0'],
      ['Busy', '3'],
    ]);
  });

  it('re-renders the detail page with a 400 for a blank comment', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'Form target' });
    const res = await sendForm(app, '/issues/1/comments', {
      author: 'Ines',
      body: '  ',
    });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('comment text is required');
    expect(html).toContain('Comments (0)');
    expect(rowCount(db, 'comments')).toBe(0);
  });

  it('redirects to the new issue after the form, with closed_at empty', async () => {
    const { app, db } = testApp();
    const res = await sendForm(app, '/issues', { title: 'From the web' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/issues/1');
    const page = await (await app.request('/issues/1')).text();
    expect(page).toContain('data-testid="issue-title">From the web</h1>');
    expect(page).toMatch(/Labels: <span class="muted">none<\/span>/);
    expect(rowCount(db, 'issues')).toBe(1);
  });
});

describe('characterisation: the CLI, with no server running', () => {
  it('lists issues as a table, or as JSON with labels and a count', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Table row', due_date: '2026-12-10' });
    await shoal(db, ['label', 'add', '1', 'docs']);
    const table = await shoal(db, ['list']);
    expect(table.out).toBe(
      'ID  STATUS       DUE         TITLE\n 1  open         2026-12-10  Table row\n',
    );
    const data = JSON.parse((await shoal(db, ['list', '--json'])).out);
    expect(data.count).toBe(1);
    expect(data.issues[0].labels).toEqual(['docs']);
  });

  it('shows an issue with labels and comments, or names a missing one', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Shown' });
    await shoal(db, ['comment', '1', 'Looked at it']);
    const shown = await shoal(db, ['show', '1']);
    expect(shown.code).toBe(0);
    expect(shown.out).toContain('Labels: none');
    expect(shown.out).toContain('[#1] tester, 2026-11-29T09:00:00.000Z');
    const missing = await shoal(db, ['show', '99']);
    expect([missing.code, missing.err]).toEqual([1, 'shoal: issue 99 not found\n']);
  });

  it('adds and removes labels with the messages it prints today', async () => {
    const db = memoryDb();
    addIssue(db);
    const outputs = [];
    for (const argv of [
      ['label', 'add', '1', 'Docs'],
      ['label', 'add', '1', 'docs'],
      ['label', 'remove', '1', 'docs'],
      ['label', 'remove', '1', 'docs'],
    ]) {
      const r = await shoal(db, argv);
      outputs.push([r.code, r.out || r.err]);
    }
    expect(outputs).toEqual([
      [0, 'Added label docs to issue #1.\n'],
      [0, 'Issue #1 already has label docs.\n'],
      [0, 'Removed label docs from issue #1.\n'],
      [1, 'shoal: issue 1 has no label docs\n'],
    ]);
  });

  it('seeds only an empty database, unless told to reset', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'In the way' });
    const refused = await shoal(db, ['seed', '--db', ':memory:']);
    expect(refused.code).toBe(1);
    expect(refused.err).toBe(
      'shoal: database already has 1 issues; use --reset to replace them\n',
    );
    const reset = await shoal(db, ['seed', '--reset', '--db', ':memory:']);
    expect(reset.code).toBe(0);
    expect(reset.out).toMatch(
      /^Seeded \d+ issues and \d+ comments into :memory:\.\n$/,
    );
    const first = JSON.parse((await shoal(db, ['show', '1', '--json'])).out);
    expect(first.id).toBe(1);
    expect(first.title).not.toBe('In the way');
  });
});
