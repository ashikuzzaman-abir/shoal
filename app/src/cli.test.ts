import { describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import { NOW, addComment, addIssue, memoryDb } from './testing.ts';

interface Result {
  code: number;
  out: string;
  err: string;
}

async function shoal(
  argv: string[],
  db = memoryDb(),
  env: Record<string, string | undefined> = {},
): Promise<Result> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env,
    now: () => NOW,
    db,
  });
  return { code, out, err };
}

describe('shoal list', () => {
  it('prints a table of active issues', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'First thing', due_date: '2026-12-10' });
    addIssue(db, { title: 'Done thing', status: 'closed' });
    const res = await shoal(['list'], db);
    expect(res.code).toBe(0);
    expect(res.out).toContain('ID  STATUS       DUE         TITLE');
    expect(res.out).toContain('First thing');
    expect(res.out).not.toContain('Done thing');
  });

  it('filters with --status and prints JSON with --json', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'open one' });
    addIssue(db, { title: 'closed one', status: 'closed' });
    const res = await shoal(['list', '--status', 'closed', '--json'], db);
    const data = JSON.parse(res.out) as {
      issues: { title: string }[];
      count: number;
    };
    expect(data.count).toBe(1);
    expect(data.issues[0]?.title).toBe('closed one');
  });

  it('explains a value that starts with a dash or is missing', async () => {
    const dash = await shoal(['list', '--limit', '-3']);
    expect(dash.code).toBe(2);
    expect(dash.err).toContain('--limit needs a value');
    expect(dash.err).not.toContain('ambiguous');
    const missing = await shoal(['list', '--limit']);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain('--limit needs a value');
  });
});

describe('shoal show', () => {
  it('shows the issue, its due label and its comments', async () => {
    const db = memoryDb();
    const id = addIssue(db, { title: 'Look at me', due_date: '2026-12-01' });
    addComment(db, id, 'Ines', 'A note.');
    const res = await shoal(['show', String(id)], db);
    expect(res.out).toContain('#1 Look at me');
    expect(res.out).toContain('Due:     2026-12-01 (due in 2 days)');
    expect(res.out).toContain('Comments (1):');
    expect(res.out).toContain('Ines');
  });

  it('exits 1 for a missing issue and 2 for a bad id', async () => {
    const missing = await shoal(['show', '9']);
    expect(missing.code).toBe(1);
    expect(missing.err).toBe('shoal: issue 9 not found\n');
    expect((await shoal(['show', 'abc'])).code).toBe(2);
  });
});

describe('shoal create and edit', () => {
  it('creates an issue with options', async () => {
    const db = memoryDb();
    const res = await shoal(
      ['create', 'Write docs', '--body', 'Soon', '--due', '+1w'],
      db,
    );
    expect(res.out).toBe('Created issue #1.\n');
    expect(db.prepare('SELECT * FROM issues').get()).toMatchObject({
      title: 'Write docs',
      body: 'Soon',
      due_date: '2026-12-06',
      created_at: '2026-11-29T09:00:00.000Z',
    });
  });

  it('edits fields and clears the due date with none', async () => {
    const db = memoryDb();
    const id = addIssue(db, { title: 'Old', due_date: '2026-12-10' });
    const args = ['edit', String(id), '--title', 'New', '--due', 'none'];
    const res = await shoal(args, db);
    expect(res.out).toBe('Updated issue #1.\n');
    expect(db.prepare('SELECT title, due_date FROM issues').get()).toEqual({
      title: 'New',
      due_date: null,
    });
  });
});

describe('shoal close, reopen, comment and delete', () => {
  it('closes and reopens, and notes when nothing changes', async () => {
    const db = memoryDb();
    const id = String(addIssue(db));
    expect((await shoal(['close', id], db)).out).toBe('Closed issue #1.\n');
    expect((await shoal(['close', id], db)).out).toBe(
      'Issue #1 is already closed.\n',
    );
    expect((await shoal(['reopen', id], db)).out).toBe('Reopened issue #1.\n');
    expect((await shoal(['reopen', id], db)).out).toBe(
      'Issue #1 is already open.\n',
    );
  });

  it('refuses to delete without --yes, and deletes with it', async () => {
    const db = memoryDb();
    const id = String(addIssue(db));
    const refused = await shoal(['delete', id], db);
    expect(refused.code).toBe(2);
    expect(refused.err).toBe('shoal: refusing to delete without --yes\n');
    const done = await shoal(['delete', id, '--yes'], db);
    expect(done.out).toBe('Deleted issue #1.\n');
  });
});

describe('shoal help and errors', () => {
  it('prints usage for help, --help and a command --help', async () => {
    expect((await shoal(['help'])).out).toContain('Usage: shoal <command>');
    expect((await shoal(['--help'])).code).toBe(0);
    const one = await shoal(['create', '--help']);
    expect(one.out).toContain('Usage: shoal create <title>');
  });
});
