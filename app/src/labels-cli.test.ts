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

describe('shoal label add and remove', () => {
  it('adds, normalising the name, and reports a repeat', async () => {
    const db = memoryDb();
    addIssue(db);
    expect((await shoal(['label', 'add', '1', 'Docs'], db)).out).toBe(
      'Added label docs to issue #1.\n',
    );
    expect((await shoal(['label', 'add', '1', 'docs'], db)).out).toBe(
      'Issue #1 already has label docs.\n',
    );
  });

  it('treats a bad name as a usage mistake', async () => {
    const db = memoryDb();
    addIssue(db);
    const res = await shoal(['label', 'add', '1', 'Bad Name'], db);
    expect(res).toEqual({
      code: 2,
      out: '',
      err: 'shoal: invalid label: Bad Name\n',
    });
  });

  it('stops at ten labels and for a missing issue', async () => {
    const db = memoryDb();
    addIssue(db);
    for (let i = 1; i <= 10; i += 1) {
      await shoal(['label', 'add', '1', `tag-${i}`], db);
    }
    const eleventh = await shoal(['label', 'add', '1', 'tag-11'], db);
    expect(eleventh.code).toBe(1);
    expect(eleventh.err).toBe('shoal: issue 1 already has 10 labels\n');
    const missing = await shoal(['label', 'add', '5', 'tag'], db);
    expect(missing.err).toBe('shoal: issue 5 not found\n');
  });

  it('removes a label and fails when it is not there', async () => {
    const db = memoryDb();
    addIssue(db);
    await shoal(['label', 'add', '1', 'docs'], db);
    expect((await shoal(['label', 'remove', '1', 'docs'], db)).out).toBe(
      'Removed label docs from issue #1.\n',
    );
    const again = await shoal(['label', 'remove', '1', 'docs'], db);
    expect(again.code).toBe(1);
    expect(again.err).toBe('shoal: issue 1 has no label docs\n');
  });

  it('rejects an unknown subcommand', async () => {
    const res = await shoal(['label', 'rename']);
    expect(res.code).toBe(2);
    expect(res.err).toBe(
      'shoal: unknown label command: rename (use add, remove or list)\n',
    );
  });
});

describe('shoal label list', () => {
  it('prints a table of labels with their counts', async () => {
    const db = memoryDb();
    addIssue(db);
    addIssue(db);
    expect((await shoal(['label', 'list'], db)).out).toBe('No labels yet.\n');
    await shoal(['label', 'add', '1', 'docs'], db);
    await shoal(['label', 'add', '2', 'docs'], db);
    await shoal(['label', 'add', '2', 'api'], db);
    const lines = (await shoal(['label', 'list'], db)).out.trimEnd().split('\n');
    expect(lines).toEqual(['LABEL  ISSUES', 'api    1', 'docs   2']);
  });

  it('prints one issue\'s labels, and JSON', async () => {
    const db = memoryDb();
    addIssue(db);
    expect((await shoal(['label', 'list', '1'], db)).out).toBe(
      'Issue #1 has no labels.\n',
    );
    await shoal(['label', 'add', '1', 'b'], db);
    await shoal(['label', 'add', '1', 'a'], db);
    expect((await shoal(['label', 'list', '1'], db)).out).toBe('a\nb\n');
    const asJson = await shoal(['label', 'list', '1', '--json'], db);
    expect(JSON.parse(asJson.out)).toEqual({ labels: ['a', 'b'] });
  });
});

describe('labels in other commands', () => {
  it('filters list by --label and shows labels in --json', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Tagged one' });
    addIssue(db, { title: 'Plain one' });
    await shoal(['label', 'add', '1', 'docs'], db);
    const text = await shoal(['list', '--label', 'DOCS'], db);
    expect(text.out).toContain('Tagged one');
    expect(text.out).not.toContain('Plain one');
    const asJson = await shoal(['list', '--label', 'docs', '--json'], db);
    expect(JSON.parse(asJson.out).issues[0].labels).toEqual(['docs']);
  });

  it('adds a Labels line to show', async () => {
    const db = memoryDb();
    addIssue(db);
    expect((await shoal(['show', '1'], db)).out).toContain('Labels: none\n');
    await shoal(['label', 'add', '1', 'docs'], db);
    await shoal(['label', 'add', '1', 'api'], db);
    expect((await shoal(['show', '1'], db)).out).toContain('Labels: api, docs\n');
    const asJson = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(asJson.out).labels).toEqual(['api', 'docs']);
  });

  it('lists label in the help text', async () => {
    expect((await shoal(['help'])).out).toMatch(/^ +label +Add, remove/m);
  });
});
