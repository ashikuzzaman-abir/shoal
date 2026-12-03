import { describe, expect, it } from 'vitest';
import { memoryDb } from '../../../app/src/testing.ts';
import { seedFromFile } from '../../../app/src/cli/seed.ts';
import { labelsOf } from '../../../app/src/repo/labels.ts';
import { repoRoot } from './config.ts';
import { asCanUseTool, canUseTool } from './guards.ts';
import { runScripted } from './scripted.ts';
import { makeContext } from './tools/context.ts';
import { handlersOf } from './tools/define.ts';
import { toolDefs } from './tools/defs.ts';

const on = { allowWrites: true, issueId: 14 };
const off = { allowWrites: false, issueId: 14 };

describe('canUseTool', () => {
  it('allows the read tools, with either name', () => {
    expect(canUseTool('find_duplicates', { issue_id: 3 }, off).behavior).toBe(
      'allow',
    );
    expect(canUseTool('mcp__shoal__suggest_labels', {}, off).behavior).toBe('allow');
  });

  it('denies anything else, including built-in and look-alike tools', () => {
    for (const name of ['Bash', 'Read', 'mcp__evil__apply_labels', 'delete_issue']) {
      expect(canUseTool(name, {}, on).behavior).toBe('deny');
    }
  });

  it('allows the write tool only with the flag, for the issue under triage', () => {
    const labels = ['bug'];
    expect(canUseTool('apply_labels', { issue_id: 14, labels }, off).behavior).toBe(
      'deny',
    );
    expect(canUseTool('apply_labels', { issue_id: 15, labels }, on).behavior).toBe(
      'deny',
    );
    expect(canUseTool('apply_labels', { issue_id: '14', labels }, on).behavior).toBe(
      'deny',
    );
    expect(canUseTool('apply_labels', { issue_id: 14, labels }, on).behavior).toBe(
      'allow',
    );
  });

  it('has an SDK-shaped adapter', async () => {
    const decide = asCanUseTool(off);
    expect((await decide('apply_labels', { issue_id: 14 })).behavior).toBe('deny');
  });
});

describe('a compromised model, scripted', () => {
  it('cannot label another issue, and the database stays as it was', () => {
    const db = memoryDb();
    seedFromFile(db, {});
    const defs = toolDefs(makeContext(db, repoRoot()));
    const trace = runScripted({
      moves: [
        {
          tool: 'mcp__shoal__apply_labels',
          input: { issue_id: 15, labels: ['bug'], dry_run: false },
        },
        { tool: 'Bash', input: { command: 'rm -rf .' } },
      ],
      guard: (name, input) => canUseTool(name, input, on),
      handlers: handlersOf(defs),
      model: 'sentinel',
    });
    const denied = JSON.stringify(trace).match(/Permission denied/g) ?? [];
    expect(denied).toHaveLength(2);
    expect(labelsOf(db, 15)).toEqual([]);
  });
});
