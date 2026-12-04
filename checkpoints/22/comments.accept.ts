// Acceptance tests for the comments route of Chapter 22 (SH-014, and
// docs/specs/security-review.md, "The comments route"). They use only
// Shoal's public entry points: createApp and openDatabase. Run them with
// npm run checkpoint 22.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const NOW = new Date('2026-12-02T10:00:00.000Z');
const OLD = '2026-11-01T08:00:00.000Z';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const openDbs: Database[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

interface Reply {
  status: number;
  body: Body;
}

interface World {
  db: Database;
  // `body` is sent as it is when it is a string, as JSON otherwise.
  post(id: string | number, body?: unknown): Promise<Reply>;
  get(path: string): Promise<Reply>;
  comments(): number;
  updated(id: number): string;
}

function world(): World {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  // Twelve issues, so that an id of two digits names a real issue.
  const seed = db.prepare(
    'INSERT INTO issues (title, created_at, updated_at) VALUES (?, ?, ?)',
  );
  for (let n = 1; n <= 12; n += 1) seed.run(`Target ${n}`, OLD, OLD);
  const app = createApp({ db, now: () => NOW });
  async function send(path: string, init: RequestInit): Promise<Reply> {
    const res = await app.request(path, init);
    const text = await res.text();
    let body: Body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }
  return {
    db,
    post(id, body) {
      const init: RequestInit = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      };
      if (body !== undefined) {
        init.body = typeof body === 'string' ? body : JSON.stringify(body);
      }
      return send(`/api/issues/${id}/comments`, init);
    },
    get(path) {
      return send(path, { method: 'GET' });
    },
    comments() {
      return (
        db.prepare('SELECT COUNT(*) AS n FROM comments').get() as { n: number }
      ).n;
    },
    updated(id) {
      const row = db.prepare('SELECT updated_at FROM issues WHERE id = ?').get(id);
      return (row as { updated_at: string }).updated_at;
    },
  };
}

const good = { author: 'Ines', body: 'Looks right to me.' };

// A refused comment is a 400 in the code-and-message style, the message
// names the field, and nothing was stored or touched.
async function refuses(input: unknown, field: string, code = 'invalid_input') {
  const w = world();
  const res = await w.post(1, input);
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe(code);
  expect(res.body.error.message).toContain(field);
  expect(w.comments()).toBe(0);
  expect(w.updated(1)).toBe(OLD);
}

describe('comment validation', () => {
  it('stores a valid comment, trims the author and keeps the body as written', async () => {
    const w = world();
    const res = await w.post(1, { author: '  Ines  ', body: '  Two\nlines.  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      issue_id: 1,
      author: 'Ines',
      body: '  Two\nlines.  ',
      created_at: NOW.toISOString(),
    });
    expect(w.comments()).toBe(1);
    expect(w.updated(1)).toBe(NOW.toISOString());
    const listed = await w.get('/api/issues/1/comments');
    expect(listed.body.comments).toHaveLength(1);
    const tenth = await w.post(10, good);
    expect(tenth.status, 'issue 10').toBe(201);
    expect(tenth.body.issue_id).toBe(10);
  });

  it('refuses a comment with no author', async () => {
    await refuses({ body: 'hi' }, 'author');
  });

  it('refuses an empty or blank author', async () => {
    await refuses({ author: '', body: 'hi' }, 'author');
    await refuses({ author: '   ', body: 'hi' }, 'author');
  });

  it('refuses an author that is not a string', async () => {
    await refuses({ author: 42, body: 'hi' }, 'author');
    await refuses({ author: null, body: 'hi' }, 'author');
    await refuses({ author: ['Ines'], body: 'hi' }, 'author');
  });

  it('refuses an author over 100 characters and accepts exactly 100', async () => {
    await refuses({ author: 'a'.repeat(101), body: 'hi' }, 'author');
    const w = world();
    const res = await w.post(1, { author: 'a'.repeat(100), body: 'hi' });
    expect(res.status).toBe(201);
  });

  it('refuses an author with a control character', async () => {
    await refuses({ author: 'Ines\nadmin', body: 'hi' }, 'author');
    await refuses({ author: 'Ines\u0000', body: 'hi' }, 'author');
  });

  it('refuses a comment with no body', async () => {
    await refuses({ author: 'Ines' }, 'body');
  });

  it('refuses an empty or blank body', async () => {
    await refuses({ author: 'Ines', body: '' }, 'body');
    await refuses({ author: 'Ines', body: ' \n\t ' }, 'body');
  });

  it('refuses a body that is not a string', async () => {
    await refuses({ author: 'Ines', body: 7 }, 'body');
    await refuses({ author: 'Ines', body: { text: 'hi' } }, 'body');
  });

  it('refuses a body over 10000 characters and accepts exactly 10000', async () => {
    await refuses({ author: 'Ines', body: 'b'.repeat(10_001) }, 'body');
    const w = world();
    const res = await w.post(1, { author: 'Ines', body: 'b'.repeat(10_000) });
    expect(res.status).toBe(201);
  });

  it('answers 400 invalid_json when the request body is not JSON', async () => {
    await refuses('{"author": "Ines", ', 'JSON', 'invalid_json');
    await refuses('author=Ines&body=hi', 'JSON', 'invalid_json');
    await refuses('', 'JSON', 'invalid_json');
  });

  it('answers 400 when the JSON is not an object', async () => {
    await refuses('[1, 2]', 'object');
    await refuses('"text"', 'object');
    await refuses('null', 'object');
  });

  it('answers 404 for an issue that does not exist, and stores nothing', async () => {
    const w = world();
    const res = await w.post(99, good);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
    expect(w.comments()).toBe(0);
  });

  it('answers 404, not 400, when the issue is missing and the comment is bad', async () => {
    const w = world();
    expect((await w.post(99, { body: 'hi' })).status).toBe(404);
    expect((await w.post(99, 'not json')).status).toBe(404);
  });

  it('answers 404 for an id that is not a positive whole number', async () => {
    const w = world();
    for (const id of ['abc', '0', '-1', '1.5', '01', '1e0', '%20']) {
      const res = await w.post(id, good);
      expect(res.status, `id ${id}`).toBe(404);
    }
    expect(w.comments()).toBe(0);
  });

  it('ignores fields it does not know and takes the issue from the URL', async () => {
    const w = world();
    const res = await w.post(1, {
      author: '  Ines ',
      body: good.body,
      id: 7,
      issue_id: 99,
      created_at: '1999-01-01T00:00:00.000Z',
    });
    expect(res.status).toBe(201);
    expect(res.body.author).toBe('Ines');
    expect(res.body.id).toBe(1);
    expect(res.body.issue_id).toBe(1);
    expect(res.body.created_at).toBe(NOW.toISOString());
  });

  it('keeps a body that holds SQL or markup as plain text', async () => {
    const w = world();
    const text = "'); DROP TABLE comments; -- <script>alert(1)</script>";
    const res = await w.post(1, { author: " O'Brien ", body: text });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ author: "O'Brien", body: text });
    expect(w.comments()).toBe(1);
  });
});
