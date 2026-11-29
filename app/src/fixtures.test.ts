import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSeedFile, seedFromFile } from './cli/seed.ts';
import { NOW, memoryDb } from './testing.ts';
import type { Comment, Issue } from './types.ts';

const FIXTURE = defaultSeedFile();

describe('the seed fixture', () => {
  it.skipIf(!existsSync(FIXTURE))('loads and keeps the invariants', () => {
    const db = memoryDb();
    const counts = seedFromFile(db, { now: () => NOW });
    expect(counts.issues).toBeGreaterThanOrEqual(50);
    const issues = db.prepare('SELECT * FROM issues ORDER BY id').all() as Issue[];
    expect(issues).toHaveLength(counts.issues);
    issues.forEach((issue, i) => {
      expect(issue.id).toBe(i + 1);
      expect(issue.updated_at >= issue.created_at).toBe(true);
      expect(issue.closed_at !== null).toBe(issue.status === 'closed');
      if (issue.closed_at) expect(issue.closed_at >= issue.created_at).toBe(true);
      if (issue.due_date) expect(issue.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
    const comments = db.prepare('SELECT * FROM comments').all() as Comment[];
    expect(comments).toHaveLength(counts.comments);
    const created = new Map(issues.map((i) => [i.id, i.created_at]));
    for (const cm of comments) {
      expect(cm.created_at >= (created.get(cm.issue_id) ?? '')).toBe(true);
    }
  });
});

describe('seeding', () => {
  function write(data: unknown): string {
    const dir = mkdtempSync(join(tmpdir(), 'shoal-seed-'));
    const file = join(dir, 'issues.json');
    writeFileSync(file, JSON.stringify(data));
    return file;
  }

  const good = {
    title: 'Seeded one',
    status: 'closed',
    created_at: '2026-10-01T08:00:00.000Z',
    updated_at: '2026-10-02T08:00:00.000Z',
    closed_at: '2026-10-02T08:00:00.000Z',
    comments: [
      { author: 'Ines', body: 'Hi', created_at: '2026-10-01T09:00:00.000Z' },
    ],
  };

  it('keeps fixture timestamps and assigns ids in order', () => {
    const file = write({ version: 1, issues: [good, { ...good, title: 'Two' }] });
    try {
      const db = memoryDb();
      const counts = seedFromFile(db, { file, now: () => NOW });
      expect(counts).toEqual({ issues: 2, comments: 2 });
      const row = db.prepare('SELECT * FROM issues WHERE id = 2').get();
      expect(row).toMatchObject({ title: 'Two', created_at: good.created_at });
    } finally {
      rmSync(file, { force: true });
    }
  });
});
