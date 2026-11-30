// The golden behaviour suite for Chapter 8 (docs/specs/repository-steps.md).
// It drives the API, the web view and the CLI over a seeded in-memory
// database and compares every answer with checkpoints/08/golden.json,
// which was recorded from Shoal as it stood at ch08-start. Moving the SQL
// into app/src/repo/ must not change a single status code, body, CLI line
// or page text, so this suite passes before the refactor and must still
// pass after it.
//
// It uses only public entry points: createApp, run (the CLI) and
// openDatabase. The CLI is always run with the database handed in and no
// server listening, as Shoal's own CLI tests run it.
//
// The recorded answers include behaviour nobody would design on purpose:
// two error styles side by side, and a 500 for a comment without an
// author. That is the point of characterisation. Behaviour changes in
// its own commit, with its own tests, not inside a refactor.
//
// golden.json is never edited by hand. The builder recorded it with
// SHOAL_GOLDEN=write; a recording made later would only describe the
// code as it is now, and checkpoint 08's "tests from ch08-start
// unchanged" check reports any change to it.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { run } from '../../app/src/cli/main.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const GOLDEN = join(HERE, 'golden.json');
const FIXTURES = join(ROOT, 'fixtures', 'issues.json');
const T0 = '2026-12-01T09:00:00.000Z';
const WRITE = process.env.SHOAL_GOLDEN === 'write';

type Observation = Record<string, unknown>;
type Golden = Record<string, Observation[]>;

const golden: Golden = WRITE
  ? {}
  : (JSON.parse(readFileSync(GOLDEN, 'utf8')) as Golden);
const recorded: Golden = {};

const openDbs: Database[] = [];
afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

afterAll(() => {
  if (!WRITE) return;
  const sorted = Object.fromEntries(
    Object.keys(recorded)
      .sort()
      .map((k) => [k, recorded[k]]),
  );
  writeFileSync(GOLDEN, JSON.stringify(sorted, null, 1) + '\n');
});

// A page as the checks see it: the data-testid values in order, the issue
// ids of the list rows, and the visible text with tags and styles removed.
function readPage(html: string): Observation {
  const testids = [...html.matchAll(/data-testid="([^"]*)"/g)].map((m) => m[1]);
  const rows = [...html.matchAll(/data-issue-id="([^"]*)"/g)].map((m) => m[1]);
  const text = html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { testids, rows, text };
}

interface World {
  log: Observation[];
  api(method: string, path: string, body?: unknown): Promise<void>;
  web(method: string, path: string, form?: Record<string, string>): Promise<void>;
  cli(argv: string[], env?: Record<string, string>): Promise<void>;
  quiet<T>(work: () => Promise<T>): Promise<T>;
}

async function world(): Promise<World> {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  const app = createApp({ db, now: () => new Date(T0) });
  let recording = true;
  const log: Observation[] = [];
  const note = (o: Observation) => {
    if (recording) log.push(o);
  };

  const w: World = {
    log,
    async api(method, path, body) {
      const init: RequestInit = { method };
      if (body !== undefined) {
        init.body = typeof body === 'string' ? body : JSON.stringify(body);
        init.headers = { 'content-type': 'application/json' };
      }
      const res = await app.request(path, init);
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text === '' ? null : JSON.parse(text);
      } catch {
        // not JSON: keep the text
      }
      note({ api: `${method} ${path}`, status: res.status, body: parsed });
    },
    async web(method, path, form) {
      const init: RequestInit = { method };
      if (form) init.body = new URLSearchParams(form);
      const res = await app.request(path, init);
      const html = await res.text();
      note({
        web: `${method} ${path}`,
        status: res.status,
        location: res.headers.get('location'),
        ...readPage(html),
      });
    },
    async cli(argv, env = {}) {
      let out = '';
      let err = '';
      const code = await run(argv, {
        stdout: (s) => void (out += s),
        stderr: (s) => void (err += s),
        env: { SHOAL_USER: 'golden', ...env },
        now: () => new Date(T0),
        db,
      });
      const shown = argv.map((a) => (a === FIXTURES ? '<fixtures>/issues.json' : a));
      note({ cli: shown, code, out, err });
    },
    async quiet(work) {
      recording = false;
      try {
        return await work();
      } finally {
        recording = true;
      }
    },
  };

  // The same starting data for every case: the 60 fixture issues and
  // their comments, then a few labels and priorities set through the API.
  await w.quiet(async () => {
    await w.cli(['seed', '--file', FIXTURES, '--db', ':memory:']);
    const labels: [number, string][] = [
      [1, 'bug'],
      [1, 'export'],
      [2, 'bug'],
      [2, 'web'],
      [3, 'docs'],
      [7, 'bug'],
      [12, 'web'],
    ];
    for (const [id, name] of labels) {
      await w.api('POST', `/api/issues/${id}/labels`, { name });
    }
    const priorities: [number, string][] = [
      [2, 'high'],
      [4, 'urgent'],
      [7, 'high'],
      [9, 'low'],
    ];
    for (const [id, priority] of priorities) {
      await w.api('PATCH', `/api/issues/${id}`, { priority });
    }
  });
  return w;
}

// One case: run the steps, then compare (or record) the whole log.
function golden8(name: string, steps: (w: World) => Promise<void>) {
  it(name, async () => {
    const w = await world();
    await steps(w);
    const full = `golden behaviour ${name}`;
    if (WRITE) {
      recorded[full] = w.log;
      return;
    }
    expect(golden[full], `no recording for "${full}" in golden.json`).toBeDefined();
    expect(w.log).toEqual(golden[full]);
  });
}

describe('golden behaviour', () => {
  golden8('API: the list and its filters', async (w) => {
    await w.api('GET', '/api/issues');
    await w.api('GET', '/api/issues?status=all&limit=200');
    await w.api('GET', '/api/issues?status=closed&limit=5&offset=2');
    await w.api('GET', '/api/issues?label=bug');
    await w.api('GET', '/api/issues?label=BUG&status=all');
    await w.api('GET', '/api/issues?priority=high&status=all');
    await w.api('GET', '/api/issues?label=bug&priority=urgent');
    await w.api('GET', '/api/issues?status=in_progress,closed&limit=3');
  });

  golden8('API: list errors', async (w) => {
    await w.api('GET', '/api/issues?status=nope');
    await w.api('GET', '/api/issues?limit=0');
    await w.api('GET', '/api/issues?limit=abc');
    await w.api('GET', '/api/issues?limit=201');
    await w.api('GET', '/api/issues?offset=-1');
    await w.api('GET', '/api/issues?label=Bad%20Name');
    await w.api('GET', '/api/issues?priority=medium');
  });

  golden8('API: search', async (w) => {
    await w.api('GET', '/api/issues?q=export');
    await w.api('GET', '/api/issues?q=export&status=all&limit=3');
    await w.api('GET', '/api/issues?q=%22due%20date%22&status=all');
    await w.api('GET', '/api/issues?q=filter&label=web&status=all');
    await w.api('GET', '/api/issues?q=*');
    await w.api('GET', '/api/issues?q=export&priority=bad');
  });

  golden8('API: one issue from create to delete', async (w) => {
    await w.api('POST', '/api/issues', {
      title: 'Golden path issue',
      body: 'Made by the golden suite.',
      due_date: '+3d',
      priority: 'high',
    });
    await w.api('POST', '/api/issues', { title: 'Closed from the start', status: 'closed' });
    await w.api('GET', '/api/issues/61');
    await w.api('PATCH', '/api/issues/61', { title: 'Renamed golden issue', due_date: null });
    await w.api('PATCH', '/api/issues/61', { status: 'in_progress', priority: 'low' });
    await w.api('POST', '/api/issues/61/close');
    await w.api('POST', '/api/issues/61/close');
    await w.api('POST', '/api/issues/61/reopen');
    await w.api('GET', '/api/issues?status=all&limit=3');
    await w.api('DELETE', '/api/issues/61');
    await w.api('GET', '/api/issues/61');
    await w.api('GET', '/api/issues/2');
  });

  golden8('API: issue errors in both styles', async (w) => {
    await w.api('POST', '/api/issues', { body: 'no title' });
    await w.api('POST', '/api/issues', { title: 'Bad due', due_date: 'someday' });
    await w.api('POST', '/api/issues', { title: 'Bad priority', priority: 'medium' });
    await w.api('POST', '/api/issues', 'not json');
    await w.api('GET', '/api/issues/abc');
    await w.api('GET', '/api/issues/0');
    await w.api('GET', '/api/issues/999');
    await w.api('PATCH', '/api/issues/999', { title: 'x' });
    await w.api('PATCH', '/api/issues/3', { title: '' });
    await w.api('PATCH', '/api/issues/3', { status: 'done' });
    await w.api('POST', '/api/issues/999/close');
    await w.api('POST', '/api/issues/999/reopen');
    await w.api('DELETE', '/api/issues/999');
    await w.api('GET', '/api/nowhere');
  });

  golden8('API: comments', async (w) => {
    await w.api('GET', '/api/issues/1/comments');
    await w.api('GET', '/api/issues/999/comments');
    await w.api('GET', '/api/issues/abc/comments');
    await w.api('POST', '/api/issues/5/comments', {
      author: 'Golden',
      body: 'A comment from the golden suite.',
    });
    await w.api('GET', '/api/issues/5');
    await w.api('GET', '/api/issues?limit=2');
    await w.api('POST', '/api/issues/5/comments', { body: 'no author' });
    await w.api('POST', '/api/issues/999/comments', { author: 'A', body: 'B' });
  });

  golden8('API: labels', async (w) => {
    await w.api('GET', '/api/labels');
    await w.api('GET', '/api/issues/2/labels');
    await w.api('POST', '/api/issues/3/labels', { name: '  Release ' });
    await w.api('POST', '/api/issues/3/labels', { name: 'release' });
    await w.api('POST', '/api/issues/3/labels', { name: 'Bad Name' });
    await w.api('POST', '/api/issues/3/labels', { name: '' });
    await w.api('POST', '/api/issues/3/labels', '[1, 2]');
    await w.api('POST', '/api/issues/999/labels', { name: 'bug' });
    await w.api('DELETE', '/api/issues/2/labels/bug');
    await w.api('DELETE', '/api/issues/2/labels/bug');
    await w.api('DELETE', '/api/issues/2/labels/Bad!');
    await w.quiet(async () => {
      for (let n = 1; n <= 10; n += 1) {
        await w.api('POST', '/api/issues/6/labels', { name: `tag-${n}` });
      }
    });
    await w.api('POST', '/api/issues/6/labels', { name: 'eleventh' });
    await w.api('GET', '/api/issues/6/labels');
    await w.api('GET', '/api/labels');
  });

  golden8('web: the list pages', async (w) => {
    await w.web('GET', '/');
    await w.web('GET', '/issues');
    await w.web('GET', '/issues?status=closed');
    await w.web('GET', '/issues?status=all');
    await w.web('GET', '/issues?label=bug&status=all');
    await w.web('GET', '/issues?q=export&status=all');
    await w.web('GET', '/issues?q=%3Cb%3Ebold%3C%2Fb%3E');
    await w.web('GET', '/issues?status=bad');
    await w.web('GET', '/issues?label=Bad!');
  });

  golden8('web: issue pages and forms', async (w) => {
    await w.web('GET', '/issues/new');
    await w.web('POST', '/issues', {
      title: 'From the golden form',
      body: 'Body text',
      due_date: 'tomorrow',
      priority: 'urgent',
    });
    await w.web('GET', '/issues/61');
    await w.web('POST', '/issues', { title: '', due_date: 'whenever' });
    await w.web('GET', '/issues/1');
    await w.web('GET', '/issues/2');
    await w.web('GET', '/issues/abc');
    await w.web('GET', '/issues/999');
    await w.web('POST', '/issues/3/status', { status: 'closed' });
    await w.web('GET', '/issues/3');
    await w.web('POST', '/issues/3/status', { status: 'done' });
    await w.web('POST', '/issues/999/status', { status: 'open' });
    await w.web('POST', '/issues/4/comments', { author: ' Web ', body: ' Hello ' });
    await w.web('GET', '/issues/4');
    await w.web('POST', '/issues/4/comments', { author: 'Web', body: '   ' });
    await w.web('POST', '/issues/999/comments', { author: 'A', body: 'B' });
    await w.web('GET', '/issues?limit=3');
    await w.web('GET', '/nowhere');
  });

  golden8('CLI: list and search', async (w) => {
    await w.cli(['list']);
    await w.cli(['list', '--json', '--limit', '4']);
    await w.cli(['list', '--status', 'all', '--limit', '5']);
    await w.cli(['list', '--label', 'bug', '--status', 'all']);
    await w.cli(['list', '--priority', 'high', '--status', 'all', '--json']);
    await w.cli(['search', 'export']);
    await w.cli(['search', 'export', '--status', 'all', '--json', '--limit', '2']);
    await w.cli(['search', '"due date"', '--status', 'all']);
    await w.cli(['search', '--', '*']);
    await w.cli(['search', ' ']);
    await w.cli(['list', '--status', 'nope']);
    await w.cli(['list', '--limit', '0']);
    await w.cli(['list', '--label', 'Bad Name']);
    await w.cli(['list', '--priority', 'medium']);
  });

  golden8('CLI: one issue from create to delete', async (w) => {
    await w.cli([
      'create',
      'From the golden CLI',
      '--body',
      'Line one',
      '--due',
      '+3d',
      '--priority',
      'high',
    ]);
    await w.cli(['create', 'JSON please', '--status', 'closed', '--json']);
    await w.cli(['show', '61']);
    await w.cli(['show', '61', '--json']);
    await w.cli(['edit', '61', '--title', 'Edited from the CLI', '--due', 'none']);
    await w.cli(['edit', '61']);
    await w.cli(['edit', '61', '--due', 'whenever']);
    await w.cli(['close', '61']);
    await w.cli(['close', '61']);
    await w.cli(['reopen', '61']);
    await w.cli(['reopen', '61']);
    await w.cli(['delete', '61']);
    await w.cli(['delete', '61', '--yes']);
    await w.cli(['show', '61']);
    await w.cli(['show', 'abc']);
    await w.cli(['show', '1']);
  });

  golden8('CLI: labels, comments and housekeeping', async (w) => {
    await w.cli(['label', 'add', '3', 'Release']);
    await w.cli(['label', 'add', '3', 'release']);
    await w.cli(['label', 'add', '3', 'Bad Name']);
    await w.cli(['label', 'add', '999', 'bug']);
    await w.cli(['label', 'list', '3']);
    await w.cli(['label', 'list', '5']);
    await w.cli(['label', 'list']);
    await w.cli(['label', 'list', '--json']);
    await w.cli(['label', 'list', '2', '--json']);
    await w.cli(['label', 'remove', '3', 'release']);
    await w.cli(['label', 'remove', '3', 'release']);
    await w.cli(['label', 'frob']);
    await w.cli(['comment', '3', 'From the golden CLI']);
    await w.cli(['comment', '3', 'With an author', '--author', 'Ines']);
    await w.cli(['comment', '3', '   ']);
    await w.cli(['comment', '999', 'Nobody home']);
    await w.cli(['show', '3']);
    await w.cli(['migrate']);
    await w.cli(['seed', '--file', FIXTURES, '--db', ':memory:']);
    await w.cli(['seed', '--file', FIXTURES, '--reset', '--db', ':memory:']);
    await w.cli(['list', '--status', 'all', '--limit', '3']);
    await w.cli(['label', 'list']);
  });
});
