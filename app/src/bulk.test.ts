import { describe, expect, it } from 'vitest';
import { bulkLabel, importIssues } from './bulk.ts';
import { MAX_LABELS } from './labels.ts';
import { countIssues, findIssue, listIssues } from './repo/issues.ts';
import { attachLabel, labelCount, labelsOf } from './repo/labels.ts';
import { NOW, addIssue, memoryDb, sendJson, testApp } from './testing.ts';
import type { Database } from './db.ts';
import { STATUSES } from './types.ts';

const options = { now: () => NOW };

function titles(db: Database): string[] {
  return listIssues(db, { statuses: STATUSES, limit: 200 }).map((i) => i.title);
}

// An issue that already carries `count` labels, named l1, l2 and so on.
function issueWithLabels(db: Database, count: number): number {
  const id = addIssue(db);
  for (let n = 1; n <= count; n += 1) {
    attachLabel(db, id, `l${n}`, NOW.toISOString());
  }
  return id;
}

describe('bulk import', () => {
  it('creates each issue in order and returns the new ids', async () => {
    const db = memoryDb();
    const out = await importIssues(
      db,
      [{ title: 'Export fails' }, { title: 'Search is slow' }, { title: 'Typo' }],
      options,
    );
    expect(out.results.map((r) => r.status)).toEqual([
      'created',
      'created',
      'created',
    ]);
    expect(out.results.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(out.created).toBe(3);
    expect(countIssues(db)).toBe(3);
  });

  it('reports an item without a title as invalid and goes on', async () => {
    const db = memoryDb();
    const out = await importIssues(
      db,
      [{ title: 'First' }, { body: 'no title here' }, { title: 'Second' }],
      options,
    );
    expect(out.results.map((r) => r.status)).toEqual([
      'created',
      'invalid',
      'created',
    ]);
    expect(out.results[1].error).toBe('title is required');
    expect(countIssues(db)).toBe(2);
  });

  it('stamps imported issues with the clock and the defaults', async () => {
    const db = memoryDb();
    const out = await importIssues(db, [{ title: 'Stamped' }], options);
    const issue = findIssue(db, out.results[0].id as number);
    expect(issue?.status).toBe('open');
    expect(issue?.priority).toBe('normal');
    expect(issue?.created_at).toBe(NOW.toISOString());
  });

  it('awaits the progress callback for each valid item', async () => {
    const db = memoryDb();
    const seen: number[] = [];
    await importIssues(db, [{ title: 'One' }, { title: '' }, { title: 'Two' }], {
      ...options,
      progress: async (index) => {
        seen.push(index);
      },
    });
    expect(seen.sort()).toEqual([0, 2]);
  });

  it('creates an issue once when a batch repeats its title', async () => {
    const db = memoryDb();
    await importIssues(
      db,
      [{ title: 'Export fails' }, { title: 'Export fails' }],
      options,
    );
    const all = titles(db);
    expect(new Set(all).size === all.length).toBe(true);
  });
});

describe('bulk label', () => {
  it('adds one label to several issues', async () => {
    const db = memoryDb();
    const ids = [addIssue(db), addIssue(db), addIssue(db)];
    const out = await bulkLabel(
      db,
      ids.map((issue) => ({ issue, label: 'Docs' })),
      options,
    );
    expect(out.results.map((r) => r.status)).toEqual(['added', 'added', 'added']);
    expect(out.added).toBe(3);
    for (const id of ids) expect(labelsOf(db, id)).toEqual(['docs']);
  });

  it('leaves an issue that already has the label unchanged', async () => {
    const db = memoryDb();
    const id = issueWithLabels(db, 2);
    const out = await bulkLabel(db, [{ issue: id, label: 'l1' }], options);
    expect(out.results[0].status).toBe('unchanged');
    expect(labelCount(db, id)).toBe(2);
  });

  it('rejects a label for an issue that already has ten', async () => {
    const db = memoryDb();
    const id = issueWithLabels(db, MAX_LABELS);
    const out = await bulkLabel(db, [{ issue: id, label: 'docs' }], options);
    expect(out.results[0].status).toBe('rejected');
    expect(out.results[0].error).toBe(`issue ${id} already has 10 labels`);
    expect(labelCount(db, id)).toBe(MAX_LABELS);
  });

  it('reports a missing issue and a bad name, and goes on', async () => {
    const db = memoryDb();
    const id = addIssue(db);
    const out = await bulkLabel(
      db,
      [
        { issue: 99, label: 'docs' },
        { issue: id, label: 'Bad Name' },
        { issue: id, label: 'api' },
      ],
      options,
    );
    expect(out.results.map((r) => r.status)).toEqual([
      'not_found',
      'invalid',
      'added',
    ]);
    expect(out.results[1].error).toBe('invalid label: Bad Name');
    expect(labelsOf(db, id)).toEqual(['api']);
  });

  it('never gives an issue more than ten labels in one call', async () => {
    const db = memoryDb();
    const id = issueWithLabels(db, MAX_LABELS - 1);
    await bulkLabel(
      db,
      [
        { issue: id, label: 'docs' },
        { issue: id, label: 'api' },
      ],
      options,
    );
    expect(labelCount(db, id) <= MAX_LABELS).toBe(true);
  });
});

describe('bulk API', () => {
  it('POST /api/issues/import answers with one result per item', async () => {
    const { app, db } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues/import', {
      issues: [{ title: 'From the API' }, { title: 'Also from the API' }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { created: number; results: unknown[] };
    expect(body.created).toBe(2);
    expect(body.results).toHaveLength(2);
    expect(titles(db).sort()).toEqual(['Also from the API', 'From the API']);
  });

  it('POST /api/issues/import refuses a body without a list', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues/import', { issues: 'x' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 'invalid_request', message: 'issues must be a list' },
    });
  });

  it('POST /api/issues/bulk-label answers with one result per item', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const res = await sendJson(app, 'POST', '/api/issues/bulk-label', {
      items: [{ issue: id, label: 'api' }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [{ index: 0, status: 'added' }],
      added: 1,
    });
  });

  it('POST /api/issues/bulk-label refuses more than 100 items', async () => {
    const { app } = testApp();
    const items = Array.from({ length: 101 }, () => ({ issue: 1, label: 'api' }));
    const res = await sendJson(app, 'POST', '/api/issues/bulk-label', { items });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 'too_many_items', message: 'at most 100 items in one request' },
    });
  });
});
