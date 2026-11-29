import { describe, expect, it } from 'vitest';
import { run } from './cli/main.ts';
import { BAD_PRIORITY } from './priority.ts';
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

const usage = (message: string): Result => ({
  code: 2,
  out: '',
  err: `shoal: ${message}\n`,
});

describe('shoal create and edit with --priority', () => {
  it('creates with a priority, or normal without one', async () => {
    const db = memoryDb();
    const high = await shoal(['create', 'A', '--priority', 'high', '--json'], db);
    expect(JSON.parse(high.out).priority).toBe('high');
    const plain = await shoal(['create', 'B', '--json'], db);
    expect(JSON.parse(plain.out).priority).toBe('normal');
  });

  it('edits the priority on its own', async () => {
    const db = memoryDb();
    addIssue(db);
    expect(await shoal(['edit', '1', '--priority', 'low'], db)).toEqual({
      code: 0,
      out: 'Updated issue #1.\n',
      err: '',
    });
    const shown = await shoal(['show', '1', '--json'], db);
    expect(JSON.parse(shown.out).priority).toBe('low');
  });

  it('treats a bad priority as a usage mistake', async () => {
    const db = memoryDb();
    addIssue(db);
    expect(await shoal(['create', 'A', '--priority', 'Low'], db)).toEqual(
      usage(BAD_PRIORITY),
    );
    expect(await shoal(['edit', '1', '--priority', 'soon'], db)).toEqual(
      usage(BAD_PRIORITY),
    );
  });

  it('names --priority when there is nothing to change', async () => {
    const db = memoryDb();
    addIssue(db);
    expect(await shoal(['edit', '1'], db)).toEqual(
      usage(
        'nothing to change; pass --title, --body, --due, --status or --priority',
      ),
    );
  });
});

describe('shoal list and show with priorities', () => {
  it('filters list by --priority and keeps the table layout', async () => {
    const db = memoryDb();
    addIssue(db, { title: 'Urgent one', priority: 'urgent' });
    addIssue(db, { title: 'Normal one' });
    const res = await shoal(['list', '--priority', 'urgent'], db);
    expect(res.out.split('\n')[0]).toBe('ID  STATUS       DUE         TITLE');
    expect(res.out).toContain('Urgent one');
    expect(res.out).not.toContain('Normal one');
    const json = await shoal(['list', '--json'], db);
    const priorities = JSON.parse(json.out).issues.map(
      (i: { priority: string }) => i.priority,
    );
    expect(priorities.sort()).toEqual(['normal', 'urgent']);
    expect(await shoal(['list', '--priority', ''], db)).toEqual(
      usage(BAD_PRIORITY),
    );
  });

  it('prints the priority under the status in show', async () => {
    const db = memoryDb();
    addIssue(db, { priority: 'high' });
    const lines = (await shoal(['show', '1'], db)).out.split('\n');
    expect(lines.slice(1, 3)).toEqual(['Status:  open', 'Priority: high']);
  });

  it('documents --priority in the help of create, edit and list', async () => {
    for (const command of ['create', 'edit', 'list']) {
      expect((await shoal([command, '--help'])).out).toContain('[--priority P]');
    }
  });
});
