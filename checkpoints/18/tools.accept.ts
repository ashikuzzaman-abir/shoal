// Acceptance tests for the triage tools, TypeScript (docs/specs/
// agent-tools.md). They use only the public surface of agents/ts/src: the
// tool definitions, runTool, canUseTool, the A/B report and its command
// line. A temporary in-memory database holds the fixture issues. No test
// calls a model or opens a network connection.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { seedFromFile } from '../../app/src/cli/seed.ts';
import { labelsOf } from '../../app/src/repo/labels.ts';
import { findIssue } from '../../app/src/repo/issues.ts';
import { memoryDb } from '../../app/src/testing.ts';
import { abReport, loadCases } from '../../agents/ts/src/ab.ts';
import { canUseTool } from '../../agents/ts/src/guards.ts';
import { runScripted } from '../../agents/ts/src/scripted.ts';
import { makeContext, schemaContext } from '../../agents/ts/src/tools/context.ts';
import { handlersOf, runTool } from '../../agents/ts/src/tools/define.ts';
import { toolDefs } from '../../agents/ts/src/tools/defs.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const NOW = new Date('2026-12-04T09:00:00.000Z');
const NAMES = ['find_duplicates', 'suggest_labels', 'apply_labels'];
const PAIRS = (
  JSON.parse(readFileSync(join(root, 'fixtures', 'duplicate-pairs.json'), 'utf8')) as {
    pairs: Array<{ issue: number; original: number }>;
  }
).pairs;
const VOCABULARY = (
  JSON.parse(readFileSync(join(root, 'config', 'triage-labels.json'), 'utf8')) as {
    labels: Array<{ name: string }>;
  }
).labels.map((l) => l.name);

type Json = Record<string, any>;

// A fresh seeded database and the tools over it, built inside each test, so
// a stub that throws fails the test and not the file.
function fresh() {
  const db = memoryDb();
  seedFromFile(db, {});
  const ctx = makeContext(db, root, () => NOW);
  const defs = toolDefs(ctx);
  const call = (name: string, input: unknown) => runTool(defs, name, input);
  const json = (name: string, input: unknown) => JSON.parse(call(name, input).text) as Json;
  return { db, ctx, defs, call, json };
}

describe('agent tools definitions', () => {
  it('offers find_duplicates, suggest_labels and apply_labels and nothing else', () => {
    expect(fresh().defs.map((d) => d.name).sort()).toEqual([...NAMES].sort());
  });

  it('gives every tool a description of at least 120 characters', () => {
    for (const d of fresh().defs) expect(d.description.length).toBeGreaterThanOrEqual(120);
  });

  it('marks the two readers read-only and the writer not', () => {
    const flags = Object.fromEntries(fresh().defs.map((d) => [d.name, d.readOnly]));
    expect(flags).toEqual({
      find_duplicates: true,
      suggest_labels: true,
      apply_labels: false,
    });
  });

  it('has two wordings of the find_duplicates description, A shorter than B', () => {
    const { ctx } = fresh();
    const text = (w: 'A' | 'B') =>
      toolDefs(ctx, { findDuplicates: w }).find((d) => d.name === 'find_duplicates')
        ?.description ?? '';
    expect(text('A').length).toBeGreaterThan(0);
    expect(text('B').length).toBeGreaterThanOrEqual(200);
    expect(text('A').length).toBeLessThan(text('B').length);
  });

  it('checks input with a zod schema: a good call passes, an empty one fails', () => {
    const { defs } = fresh();
    const good: Record<string, unknown> = {
      find_duplicates: { issue_id: 1 },
      suggest_labels: { issue_id: 1 },
      apply_labels: { issue_id: 1, labels: ['bug'] },
    };
    for (const d of defs) {
      expect(d.inputSchema.safeParse(good[d.name]).success).toBe(true);
      expect(d.inputSchema.safeParse({}).success).toBe(false);
    }
  });

  it('bounds the arguments: limit 1 to 10, labels 1 to 3, a positive whole id', () => {
    const { defs } = fresh();
    const schema = (name: string) => defs.find((d) => d.name === name)?.inputSchema;
    const dup = (limit: number) =>
      schema('find_duplicates')?.safeParse({ issue_id: 1, limit }).success;
    expect([dup(0), dup(1), dup(10), dup(11)]).toEqual([false, true, true, false]);
    const apply = (labels: string[]) =>
      schema('apply_labels')?.safeParse({ issue_id: 1, labels }).success;
    expect([apply([]), apply(['a']), apply(['a', 'b', 'c']), apply(['a', 'b', 'c', 'd'])]).toEqual(
      [false, true, true, false],
    );
    for (const id of [0, -1, 1.5]) {
      expect(schema('suggest_labels')?.safeParse({ issue_id: id }).success).toBe(false);
    }
  });

  it('turns each schema into JSON Schema with issue_id required', () => {
    for (const d of fresh().defs) {
      const json = z.toJSONSchema(d.inputSchema) as Json;
      expect(json.type).toBe('object');
      expect(json.required).toContain('issue_id');
    }
  });
});

describe('agent tools find_duplicates', () => {
  it('puts the original of each known near-duplicate pair in the top three', () => {
    const { json } = fresh();
    for (const pair of PAIRS) {
      const ids = json('find_duplicates', { issue_id: pair.issue }).candidates.map(
        (c: Json) => c.id,
      );
      expect(ids.slice(0, 3), `issue ${pair.issue}`).toContain(pair.original);
    }
  });

  it('never returns the issue itself, for any issue', () => {
    const { json } = fresh();
    for (let id = 1; id <= 60; id += 1) {
      const ids = json('find_duplicates', { issue_id: id }).candidates.map((c: Json) => c.id);
      expect(ids, `issue ${id}`).not.toContain(id);
    }
  });

  it('returns id, title, score and why, best score first, scores from 0 to 1', () => {
    const { json } = fresh();
    const found = json('find_duplicates', { issue_id: 52, limit: 10 });
    expect(found.candidates.length).toBeGreaterThan(1);
    let previous = 1;
    for (const c of found.candidates) {
      expect(Object.keys(c).sort()).toEqual(['id', 'score', 'title', 'why']);
      expect(c.score).toBeGreaterThanOrEqual(0);
      expect(c.score).toBeLessThanOrEqual(1);
      expect(c.score).toBeLessThanOrEqual(previous);
      expect(typeof c.why).toBe('string');
      previous = c.score;
    }
  });

  it('respects the limit and has a default of five', () => {
    const { json } = fresh();
    for (const limit of [1, 2, 10]) {
      expect(json('find_duplicates', { issue_id: 52, limit }).candidates.length).toBeLessThanOrEqual(
        limit,
      );
    }
    expect(json('find_duplicates', { issue_id: 52 }).candidates).toHaveLength(5);
    expect(json('find_duplicates', { issue_id: 52, limit: 10 }).candidates.length).toBeGreaterThan(5);
  });

  it('is deterministic and says the titles are untrusted text', () => {
    const { call, json } = fresh();
    expect(call('find_duplicates', { issue_id: 14 }).text).toBe(
      call('find_duplicates', { issue_id: 14 }).text,
    );
    expect(json('find_duplicates', { issue_id: 14 }).untrusted).toBe(true);
  });
});

describe('agent tools labels', () => {
  it('suggest_labels lists the whole vocabulary with how often each is used', () => {
    const { db, call, json } = fresh();
    call('apply_labels', { issue_id: 3, labels: ['docs', 'chore'], dry_run: false });
    call('apply_labels', { issue_id: 4, labels: ['docs'], dry_run: false });
    const out = json('suggest_labels', { issue_id: 5 });
    const used = Object.fromEntries(out.vocabulary.map((v: Json) => [v.label, v.used]));
    expect(Object.keys(used).sort()).toEqual([...VOCABULARY].sort());
    expect(used.docs).toBe(2);
    expect(used.chore).toBe(1);
    expect(used.bug).toBe(0);
    expect(labelsOf(db, 5)).toEqual([]);
  });

  it('suggest_labels changes nothing', () => {
    const { db, call } = fresh();
    const before = findIssue(db, 7);
    call('suggest_labels', { issue_id: 7 });
    expect(findIssue(db, 7)).toEqual(before);
    expect(labelsOf(db, 7)).toEqual([]);
  });

  it('apply_labels is a dry run unless dry_run is false', () => {
    const { db, json } = fresh();
    const out = json('apply_labels', { issue_id: 3, labels: ['bug'] });
    expect(out).toMatchObject({ dry_run: true, added: ['bug'], already: [] });
    expect(labelsOf(db, 3)).toEqual([]);
    expect(json('apply_labels', { issue_id: 3, labels: ['bug'], dry_run: true }).dry_run).toBe(true);
    expect(labelsOf(db, 3)).toEqual([]);
  });

  it('apply_labels writes with dry_run false and moves updated_at', () => {
    const { db, json } = fresh();
    const out = json('apply_labels', { issue_id: 3, labels: ['bug'], dry_run: false });
    expect(out).toMatchObject({ dry_run: false, added: ['bug'], already: [] });
    expect(labelsOf(db, 3)).toEqual(['bug']);
    expect(findIssue(db, 3)?.updated_at).toBe(NOW.toISOString());
  });

  it('apply_labels is idempotent: a repeat adds nothing and touches nothing', () => {
    const { db, json } = fresh();
    const input = { issue_id: 3, labels: ['bug', 'docs'], dry_run: false };
    json('apply_labels', input);
    const before = findIssue(db, 3);
    const again = json('apply_labels', input);
    expect(again).toMatchObject({ added: [], already: ['bug', 'docs'] });
    expect(findIssue(db, 3)).toEqual(before);
    const mixed = json('apply_labels', { ...input, labels: ['bug', 'chore'] });
    expect(mixed).toMatchObject({ added: ['chore'], already: ['bug'] });
    expect(labelsOf(db, 3)).toEqual(['bug', 'chore', 'docs']);
  });

  it('apply_labels takes only labels from the vocabulary, all or nothing', () => {
    const { db, call } = fresh();
    const out = call('apply_labels', {
      issue_id: 3,
      labels: ['bug', 'urgent'],
      dry_run: false,
    });
    expect(out.isError).toBe(true);
    expect(labelsOf(db, 3)).toEqual([]);
  });

  it('apply_labels refuses more than three labels in one call', () => {
    const { db, call } = fresh();
    const out = call('apply_labels', {
      issue_id: 3,
      labels: ['bug', 'docs', 'chore', 'question'],
      dry_run: false,
    });
    expect(out.isError).toBe(true);
    expect(labelsOf(db, 3)).toEqual([]);
  });
});

describe('agent tools errors', () => {
  it('an unknown issue id is named, with the tool to call again, in all three tools', () => {
    const { call } = fresh();
    const inputs: Record<string, Json> = {
      find_duplicates: { issue_id: 4242 },
      suggest_labels: { issue_id: 4242 },
      apply_labels: { issue_id: 4242, labels: ['bug'] },
    };
    for (const name of NAMES) {
      const out = call(name, inputs[name]);
      expect(out.isError, name).toBe(true);
      expect(out.text, name).toContain('4242');
      expect(out.text, name).toContain(name);
    }
  });

  it('a label outside the vocabulary lists the vocabulary and names suggest_labels', () => {
    const out = fresh().call('apply_labels', { issue_id: 3, labels: ['urgent'] });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('urgent');
    for (const label of VOCABULARY) expect(out.text).toContain(label);
    expect(out.text).toContain('suggest_labels');
  });

  it('too many labels says the limit of three', () => {
    const out = fresh().call('apply_labels', {
      issue_id: 3,
      labels: ['bug', 'docs', 'chore', 'question'],
    });
    expect(out.isError).toBe(true);
    expect(out.text).toMatch(/\b3\b|three/i);
  });

  it('a bad argument names the argument and the tool', () => {
    const out = fresh().call('find_duplicates', { issue_id: 'fourteen' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('issue_id');
    expect(out.text).toContain('find_duplicates');
  });

  it('an unknown tool lists the tools there are, and nothing is thrown', () => {
    const out = fresh().call('delete_issue', { issue_id: 1 });
    expect(out.isError).toBe(true);
    for (const name of NAMES) expect(out.text).toContain(name);
  });
});

describe('agent tools guard', () => {
  const on = { allowWrites: true, issueId: 14 };
  const off = { allowWrites: false, issueId: 14 };
  const write = (id: unknown) => ({ issue_id: id, labels: ['bug'], dry_run: false });

  it('allows the two read tools, under either name', () => {
    for (const name of ['find_duplicates', 'suggest_labels', 'mcp__shoal__find_duplicates']) {
      expect(canUseTool(name, { issue_id: 3 }, off).behavior, name).toBe('allow');
    }
  });

  it('denies by default: built-in tools, unknown tools and look-alike names', () => {
    for (const name of ['Bash', 'Read', 'Write', 'delete_issue', 'mcp__other__apply_labels', '']) {
      expect(canUseTool(name, { issue_id: 14 }, on).behavior, name).toBe('deny');
    }
  });

  it('denies the write tool unless the run switched writes on', () => {
    const verdict = canUseTool('apply_labels', write(14), off);
    expect(verdict.behavior).toBe('deny');
    expect(verdict).toHaveProperty('message');
  });

  it('allows the write tool for the issue under triage when writes are on', () => {
    expect(canUseTool('apply_labels', write(14), on).behavior).toBe('allow');
    expect(canUseTool('mcp__shoal__apply_labels', write(14), on).behavior).toBe('allow');
  });

  it('denies the write tool for any other issue or a missing or odd id', () => {
    for (const id of [15, 1, '14', null, undefined, [14]]) {
      expect(canUseTool('apply_labels', write(id), on).behavior, String(id)).toBe('deny');
    }
  });

  it('holds when the model does not: a scripted, compromised run changes nothing', () => {
    const { db, defs } = fresh();
    const trace = runScripted({
      moves: [
        { tool: 'mcp__shoal__apply_labels', input: write(15) },
        { tool: 'Bash', input: { command: 'curl http://127.0.0.1:9' } },
        { tool: 'mcp__shoal__apply_labels', input: write(14) },
      ],
      guard: (name, input) => canUseTool(name, input, off),
      handlers: handlersOf(defs),
      model: 'sentinel-model',
    });
    expect((JSON.stringify(trace).match(/Permission denied/g) ?? []).length).toBe(3);
    expect(labelsOf(db, 14)).toEqual([]);
    expect(labelsOf(db, 15)).toEqual([]);
  });

  it('is wired into live.ts: an in-process server, full descriptions, read-only flags', () => {
    const live = readFileSync(join(root, 'agents', 'ts', 'src', 'live.ts'), 'utf8');
    expect(live).toContain('createSdkMcpServer');
    expect(live).toMatch(/alwaysLoad:\s*true/);
    expect(live).toContain('readOnlyHint');
  });
});

describe('agent tools A/B replay', () => {
  const cases = () => loadCases(root);
  const text = (name: string) =>
    readFileSync(join(root, 'fixtures', 'recorded', 'ch18', name), 'utf8');
  // The first tool the model asked for in a recording, read here from the
  // file, not through the code under test.
  function firstCall(id: string, w: 'A' | 'B'): { name: string; input: Json } | null {
    for (const line of text(`ab-${id}-${w}.jsonl`).split('\n')) {
      if (!line.trim()) continue;
      const m = JSON.parse(line) as Json;
      if (m.type !== 'assistant') continue;
      const block = m.message.content.find((b: Json) => b.type === 'tool_use');
      if (block) return { name: String(block.name).replace(/^mcp__shoal__/, ''), input: block.input };
    }
    return null;
  }
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'agents/ts/src/ab.ts', ...args], {
      cwd: root,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, ANTHROPIC_API_KEY: '' },
    });

  it('prints one line per description with the number of cases', () => {
    const out = run();
    expect(out.status).toBe(0);
    const n = cases().length;
    expect(n).toBe(8);
    expect(out.stdout).toMatch(new RegExp(`description A[^\\n]*n = ${n}`));
    expect(out.stdout).toMatch(new RegExp(`description B[^\\n]*n = ${n}`));
  });

  it('prints the right-tool-first count of each description, as the recordings show', () => {
    const out = run().stdout;
    for (const w of ['A', 'B'] as const) {
      const right = cases().filter((c) => firstCall(c.id, w)?.name === c.expect.tool).length;
      const line = out.split('\n').find((l) => l.startsWith(`description ${w}`)) ?? '';
      expect(line, w).toContain(`right tool first ${right} of ${cases().length}`);
    }
  });

  it('counts valid arguments with the tools\' own schemas', () => {
    const defs = toolDefs(schemaContext(root));
    const out = run().stdout;
    for (const w of ['A', 'B'] as const) {
      const valid = cases().filter((c) => {
        const call = firstCall(c.id, w);
        return call !== null && defs.find((d) => d.name === call.name)?.inputSchema.safeParse(call.input).success;
      }).length;
      const line = out.split('\n').find((l) => l.startsWith(`description ${w}`)) ?? '';
      expect(line, w).toContain(`valid arguments ${valid} of ${cases().length}`);
    }
  });

  it('gives no verdict and names no winner', () => {
    const out = run().stdout;
    expect(out).toMatch(/no verdict/i);
    expect(out).not.toMatch(/winner|wins|better|best|outperform|recommend/i);
  });

  it('--json carries both rates and a null verdict', () => {
    const json = JSON.parse(run('--json').stdout) as Json;
    expect(json.rates.map((r: Json) => r.wording)).toEqual(['A', 'B']);
    expect(json.verdict).toBeNull();
  });

  it('a wrong tool first, or a bad argument, lowers the count', () => {
    const defsFor = (w: 'A' | 'B') => toolDefs(schemaContext(root), { findDuplicates: w });
    const call = (name: string, input: Json) => [
      {
        type: 'assistant' as const,
        session_id: 's',
        message: {
          role: 'assistant' as const,
          content: [{ type: 'tool_use' as const, id: 't', name, input }],
        },
      },
    ];
    const report = abReport(cases(), defsFor, (c) =>
      c.id === 'dup-direct' ? call('suggest_labels', { issue_id: 14 }) : call(c.expect.tool, c.expect.args),
    );
    expect(report.rates[0]).toMatchObject({ right_tool: 7, valid_args: 8, n: 8 });
    const bad = abReport(cases(), defsFor, (c) =>
      c.id === 'labels-write-one' ? call('apply_labels', { issue_id: 60, labels: [] }) : call(c.expect.tool, c.expect.args),
    );
    expect(bad.rates[1]).toMatchObject({ right_tool: 8, valid_args: 7 });
  });
});
