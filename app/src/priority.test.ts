import { describe, expect, it } from 'vitest';
import {
  BAD_PRIORITY,
  PRIORITIES,
  PriorityError,
  isPriority,
  parsePriority,
} from './priority.ts';
import { memoryDb } from './testing.ts';
import { validateIssuePatch, validateNewIssue } from './validate.ts';

const TODAY = '2026-12-01';
const T0 = '2026-12-01T09:00:00.000Z';

describe('priority values', () => {
  it('are low, normal, high and urgent, in that order', () => {
    expect(PRIORITIES).toEqual(['low', 'normal', 'high', 'urgent']);
  });

  it('match exactly: no other case, no blanks, no other words', () => {
    for (const p of PRIORITIES) expect(parsePriority(p)).toBe(p);
    for (const bad of ['High', 'URGENT', ' low', 'medium', '']) {
      expect(() => parsePriority(bad)).toThrow(PriorityError);
      expect(() => parsePriority(bad)).toThrow(BAD_PRIORITY);
    }
  });

  it('are strings only', () => {
    for (const bad of [null, undefined, 3, ['high'], { high: true }]) {
      expect(isPriority(bad)).toBe(false);
    }
  });
});

describe('validating priority on issues', () => {
  it('leaves priority out of a new issue that has none', () => {
    const result = validateNewIssue({ title: 'a' }, TODAY);
    expect(result.ok && 'priority' in result.value).toBe(false);
  });

  it('keeps a given priority and refuses a bad one', () => {
    const good = validateNewIssue({ title: 'a', priority: 'urgent' }, TODAY);
    expect(good.ok && good.value.priority).toBe('urgent');
    for (const priority of ['High', null, 2]) {
      expect(validateNewIssue({ title: 'a', priority }, TODAY)).toEqual({
        ok: false,
        error: BAD_PRIORITY,
      });
    }
  });

  it('accepts a patch with only a priority', () => {
    expect(validateIssuePatch({ priority: 'low' }, TODAY)).toEqual({
      ok: true,
      value: { priority: 'low' },
    });
    expect(validateIssuePatch({ priority: 'none' }, TODAY).ok).toBe(false);
  });
});

describe('the priority column', () => {
  it('defaults to normal and refuses other values', () => {
    const db = memoryDb();
    const insert = db.prepare(
      'INSERT INTO issues (title, priority, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?)',
    );
    db.prepare(
      'INSERT INTO issues (title, created_at, updated_at) VALUES (?, ?, ?)',
    ).run('Plain', T0, T0);
    expect(db.prepare('SELECT priority FROM issues').get()).toEqual({
      priority: 'normal',
    });
    expect(() => insert.run('Bad', 'High', T0, T0)).toThrow(/CHECK/);
    db.close();
  });

  it('is indexed together with status, replacing the status index', () => {
    const db = memoryDb();
    const names = (
      db.prepare('PRAGMA index_list(issues)').all() as { name: string }[]
    ).map((ix) => ix.name);
    expect(names).toContain('issues_status_priority_idx');
    expect(names).not.toContain('issues_status_idx');
    const cols = (
      db.prepare('PRAGMA index_info(issues_status_priority_idx)').all() as {
        name: string;
      }[]
    ).map((c) => c.name);
    expect(cols).toEqual(['status', 'priority']);
    db.close();
  });
});
