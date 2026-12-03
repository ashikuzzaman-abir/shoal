import { beforeEach, describe, expect, it } from 'vitest';
import { memoryDb } from '../../../../app/src/testing.ts';
import { seedFromFile } from '../../../../app/src/cli/seed.ts';
import { labelsOf } from '../../../../app/src/repo/labels.ts';
import { repoRoot } from '../config.ts';
import { makeContext } from './context.ts';
import { handlersOf, runTool } from './define.ts';
import { FIND_DUPLICATES_A, toolDefs } from './defs.ts';

const root = repoRoot();
const NOW = new Date('2026-12-04T09:00:00.000Z');
let ctx = makeContext(memoryDb(), root, () => NOW);
let defs = toolDefs(ctx);

beforeEach(() => {
  const db = memoryDb();
  seedFromFile(db, {});
  ctx = makeContext(db, root, () => NOW);
  defs = toolDefs(ctx);
});

const call = (name: string, input: unknown) => runTool(defs, name, input);
const json = (text: string) => JSON.parse(text) as Record<string, any>;

describe('tool definitions', () => {
  it('has three tools, two of them read-only', () => {
    expect(defs.map((d) => [d.name, d.readOnly])).toEqual([
      ['find_duplicates', true],
      ['suggest_labels', true],
      ['apply_labels', false],
    ]);
  });

  it('keeps wording A terse and the registered wording long', () => {
    expect(FIND_DUPLICATES_A.length).toBeLessThan(40);
    expect(defs[0]?.description.length).toBeGreaterThan(300);
    expect(toolDefs(ctx, { findDuplicates: 'A' })[0]?.description).toBe(
      FIND_DUPLICATES_A,
    );
  });
});

describe('find_duplicates', () => {
  it('ranks the earlier report of a known pair first', () => {
    const found = json(call('find_duplicates', { issue_id: 14 }).text);
    expect(found.candidates[0].id).toBe(13);
    expect(
      json(call('find_duplicates', { issue_id: 6 }).text).candidates[0].id,
    ).toBe(1);
  });

  it('never lists the issue itself and respects the limit', () => {
    const found = json(call('find_duplicates', { issue_id: 52, limit: 2 }).text);
    expect(found.candidates).toHaveLength(2);
    expect(found.candidates.map((c: { id: number }) => c.id)).not.toContain(52);
    expect(
      json(call('find_duplicates', { issue_id: 52 }).text).candidates,
    ).toHaveLength(5);
  });
});

describe('apply_labels', () => {
  it('is a dry run unless told otherwise', () => {
    const out = json(call('apply_labels', { issue_id: 3, labels: ['docs'] }).text);
    expect(out).toMatchObject({ dry_run: true, added: ['docs'], already: [] });
    expect(labelsOf(ctx.db, 3)).toEqual([]);
  });

  it('writes with dry_run false and is idempotent', () => {
    const input = { issue_id: 3, labels: ['docs', 'chore'], dry_run: false };
    expect(json(call('apply_labels', input).text).added).toEqual(['docs', 'chore']);
    expect(labelsOf(ctx.db, 3)).toEqual(['chore', 'docs']);
    const again = json(call('apply_labels', input).text);
    expect(again).toMatchObject({ added: [], already: ['docs', 'chore'] });
  });
});

describe('teaching errors', () => {
  it('names the id and the tool to call again', () => {
    const out = call('suggest_labels', { issue_id: 999 });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('999');
    expect(out.text).toContain('suggest_labels');
  });

  it('lists the vocabulary for a label outside it', () => {
    const out = call('apply_labels', { issue_id: 3, labels: ['urgent'] });
    expect(out.isError).toBe(true);
    for (const v of ctx.vocabulary) expect(out.text).toContain(v.name);
    expect(labelsOf(ctx.db, 3)).toEqual([]);
  });

  it('refuses a fourth label and a bad argument, saying how to fix it', () => {
    const four = call('apply_labels', {
      issue_id: 3,
      labels: ['bug', 'docs', 'chore', 'question'],
    });
    expect(four.text).toContain('at most 3');
    expect(call('find_duplicates', { issue_id: 'x' }).text).toContain('issue_id');
  });

  it('answers an unknown tool with the list of tools', () => {
    expect(call('drop_tables', {}).text).toContain('find_duplicates');
  });
});

describe('handlersOf', () => {
  it('serves each tool under both names', () => {
    const handlers = handlersOf(defs);
    expect(Object.keys(handlers)).toContain('mcp__shoal__apply_labels');
    expect(handlers.find_duplicates?.({ issue_id: 14 }).isError).toBe(false);
  });
});
