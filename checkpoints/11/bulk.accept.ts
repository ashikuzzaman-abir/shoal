// Acceptance tests for the two seeded concurrency bugs of Chapter 11
// (app/src/bulk.ts). They go through the HTTP API only (createApp and
// openDatabase), never through the bulk module, so a fix may be organised
// however its author likes. Each group adds cases the colocated test in
// app/src/bulk.test.ts does not cover, so a fix shaped to that one test
// does not pass here. Run them with npm run checkpoint 11.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const NOW = new Date('2026-11-29T09:00:00.000Z');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const openDbs: Database[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

function world() {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  const app = createApp({ db, now: () => NOW });
  async function api(method: string, path: string, body?: unknown) {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { 'content-type': 'application/json' };
    }
    const res = await app.request(path, init);
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as Body };
  }
  async function issue(labels: number): Promise<number> {
    const made = await api('POST', '/api/issues', { title: `Labelled ${labels}` });
    for (let n = 1; n <= labels; n += 1) {
      await api('POST', `/api/issues/${made.body.id}/labels`, { name: `l${n}` });
    }
    return made.body.id as number;
  }
  async function titles(): Promise<string[]> {
    const list = await api('GET', '/api/issues?status=all&limit=200');
    return list.body.issues.map((i: Body) => i.title).sort();
  }
  async function labels(id: number): Promise<string[]> {
    return (await api('GET', `/api/issues/${id}/labels`)).body.labels;
  }
  return { api, issue, titles, labels };
}

const statuses = (body: Body) => body.results.map((r: Body) => r.status);

describe('accept: bulk import', () => {
  it('three copies of one title create one issue', async () => {
    const w = world();
    const res = await w.api('POST', '/api/issues/import', {
      issues: [
        { title: 'Export fails' },
        { title: 'Export fails' },
        { title: 'Export fails' },
      ],
    });
    expect(res.status).toBe(200);
    expect(statuses(res.body)).toEqual(['created', 'skipped', 'skipped']);
    expect(await w.titles()).toEqual(['Export fails']);
  });

  it('titles that differ only in case and spaces count as one', async () => {
    const w = world();
    const res = await w.api('POST', '/api/issues/import', {
      issues: [{ title: 'Export fails' }, { title: '  export FAILS ' }],
    });
    expect(statuses(res.body)).toEqual(['created', 'skipped']);
    expect(res.body.created).toBe(1);
  });

  it('repeats later in a longer batch are skipped', async () => {
    const w = world();
    const res = await w.api('POST', '/api/issues/import', {
      issues: ['A', 'B', 'A', 'C', 'B'].map((title) => ({ title })),
    });
    expect(statuses(res.body)).toEqual([
      'created',
      'created',
      'skipped',
      'created',
      'skipped',
    ]);
    expect(await w.titles()).toEqual(['A', 'B', 'C']);
  });

  it('distinct titles are all created', async () => {
    const w = world();
    const res = await w.api('POST', '/api/issues/import', {
      issues: [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }],
    });
    expect(res.body.created).toBe(3);
    expect(await w.titles()).toEqual(['One', 'Three', 'Two']);
  });
});

describe('accept: bulk label', () => {
  it('two new labels for an issue with nine: one added, one rejected', async () => {
    const w = world();
    const id = await w.issue(9);
    const res = await w.api('POST', '/api/issues/bulk-label', {
      items: [
        { issue: id, label: 'docs' },
        { issue: id, label: 'api' },
      ],
    });
    expect(res.status).toBe(200);
    expect(statuses(res.body)).toEqual(['added', 'rejected']);
    expect(await w.labels(id)).toHaveLength(10);
  });

  it('three new labels for an issue with eight: two added, one not', async () => {
    const w = world();
    const id = await w.issue(8);
    const res = await w.api('POST', '/api/issues/bulk-label', {
      items: ['docs', 'api', 'web'].map((label) => ({ issue: id, label })),
    });
    expect(statuses(res.body)).toEqual(['added', 'added', 'rejected']);
    expect(await w.labels(id)).toHaveLength(10);
  });

  it('the same label twice for one issue is added once', async () => {
    const w = world();
    const id = await w.issue(0);
    const res = await w.api('POST', '/api/issues/bulk-label', {
      items: [
        { issue: id, label: 'docs' },
        { issue: id, label: 'Docs' },
      ],
    });
    expect(res.status).toBe(200);
    expect(statuses(res.body)).toEqual(['added', 'unchanged']);
    expect(await w.labels(id)).toEqual(['docs']);
  });

  it('issues below the limit all get their labels', async () => {
    const w = world();
    const a = await w.issue(0);
    const b = await w.issue(3);
    const res = await w.api('POST', '/api/issues/bulk-label', {
      items: [
        { issue: a, label: 'docs' },
        { issue: b, label: 'docs' },
      ],
    });
    expect(res.body.added).toBe(2);
    expect(await w.labels(a)).toEqual(['docs']);
    expect(await w.labels(b)).toContain('docs');
  });
});
