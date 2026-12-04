import { describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import { NOW, addIssue, memoryDb } from './testing.ts';

interface Result {
  code: number;
  out: string;
  err: string;
}

async function shoal(argv: string[], db = memoryDb()): Promise<Result> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: {},
    now: () => NOW,
    db,
  });
  return { code, out, err };
}

const ok = (out: string): Result => ({ code: 0, out: `${out}\n`, err: '' });

describe('shoal assign and unassign', () => {
  it('assigns, reports a repeat, and unassigns', async () => {
    const db = memoryDb();
    addIssue(db);
    expect(await shoal(['assign', '1', 'Ines'], db)).toEqual(
      ok('Assigned issue #1 to ines.'),
    );
    expect(await shoal(['assign', '1', 'ines'], db)).toEqual(
      ok('Issue #1 is already assigned to ines.'),
    );
    expect(await shoal(['unassign', '1'], db)).toEqual(ok('Unassigned issue #1.'));
    expect(await shoal(['unassign', '1'], db)).toEqual(
      ok('Issue #1 has no assignee.'),
    );
  });

  it('exits 2 for a bad name and 1 for a missing issue', async () => {
    const db = memoryDb();
    addIssue(db);
    expect(await shoal(['assign', '1', 'a b'], db)).toEqual({
      code: 2,
      out: '',
      err: 'shoal: invalid assignee: a b\n',
    });
    expect(await shoal(['assign', '7', 'ines'], db)).toEqual({
      code: 1,
      out: '',
      err: 'shoal: issue 7 not found\n',
    });
  });
});

describe('the assignee in list, search and show', () => {
  it('filters list and search with --assignee', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Parser crash' });
    addIssue(db, { title: 'Parser docs' });
    await shoal(['assign', '1', 'ines'], db);
    const listed = JSON.parse(
      (await shoal(['list', '--assignee', 'INES', '--json'], db)).out,
    );
    expect(listed.issues.map((i: { id: number }) => i.id)).toEqual([1]);
    const found = await shoal(
      ['search', 'parser', '--assignee', 'omar', '--json'],
      db,
    );
    expect(JSON.parse(found.out).count).toBe(0);
  });

  it('prints the assignee after the priority in show', async () => {
    const db = memoryDb();
    addIssue(db);
    const lines = (await shoal(['show', '1'], db)).out.split('\n');
    expect(lines[lines.findIndex((l) => l.startsWith('Priority:')) + 1]).toBe(
      'Assignee: none',
    );
  });
});
