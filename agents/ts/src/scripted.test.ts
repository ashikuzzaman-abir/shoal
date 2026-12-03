import { describe, expect, it } from 'vitest';
import { repoRoot } from './config.ts';
import { readOnlyGuard } from './guards.ts';
import { runScripted } from './scripted.ts';
import { readOnlyTools } from './tools.ts';
import type { ResultMessage } from './types.ts';

const root = repoRoot();
const guard = readOnlyGuard(root);
const handlers = readOnlyTools(root);
const answer = {
  summary: 'A summary.',
  likely_files: [{ path: 'README.md', reason: 'It is the readme.' }],
  reproduction_steps: ['Open it.'],
  confidence: 'low' as const,
};

describe('the guard', () => {
  it('allows read and search tools inside the repository', () => {
    expect(guard('Read', { file_path: 'README.md' }).behavior).toBe('allow');
    expect(guard('Grep', { pattern: 'x', path: 'app' }).behavior).toBe('allow');
    expect(guard('Glob', { pattern: '*.md' }).behavior).toBe('allow');
  });

  it('denies every other tool', () => {
    for (const tool of ['Bash', 'Write', 'Edit', 'WebFetch']) {
      expect(guard(tool, { command: 'ls' }).behavior).toBe('deny');
    }
  });

  it('denies paths outside the repository and the secret files', () => {
    expect(guard('Read', { file_path: '../outside.txt' }).behavior).toBe('deny');
    expect(guard('Read', { file_path: '.env' }).behavior).toBe('deny');
    expect(guard('Read', { file_path: '.env.local' }).behavior).toBe('deny');
    expect(guard('Read', { file_path: 'config/secrets.local.json' }).behavior).toBe(
      'deny',
    );
    expect(guard('Read', { file_path: 'data/shoal.db' }).behavior).toBe('deny');
  });
});

describe('the tools', () => {
  it('reads a file and reports a missing one as an error', () => {
    expect(handlers.Read?.({ file_path: 'package.json' }).isError).toBe(false);
    const missing = handlers.Read?.({ file_path: 'no/such/file.ts' });
    expect(missing?.isError).toBe(true);
  });

  it('globs and greps', () => {
    expect(handlers.Glob?.({ pattern: 'agents/schemas/*.json' }).text).toContain(
      'explain-answer.schema.json',
    );
    expect(
      handlers.Grep?.({ pattern: 'READ_TOOLS', path: 'agents' }).text,
    ).toContain('agents/ts/src/types.ts');
  });
});

describe('the scripted model', () => {
  it('runs a tool call and a final answer in the wire shape', () => {
    const trace = runScripted({
      moves: [{ tool: 'Read', input: { file_path: 'README.md' } }, { answer }],
      guard,
      handlers,
      model: 'scripted',
    });
    expect(trace.map((m) => m.type)).toEqual([
      'system',
      'assistant',
      'user',
      'assistant',
      'result',
    ]);
    const result = trace.at(-1) as ResultMessage;
    expect(result.subtype).toBe('success');
    expect(result.structured_output).toEqual(answer);
    expect(result.num_turns).toBe(2);
  });

  it('answers a denied call with an error, as a compromised model finds', () => {
    const trace = runScripted({
      moves: [{ tool: 'Bash', input: { command: 'cat .env' } }],
      guard,
      handlers,
      model: 'scripted',
    });
    const user = trace[2] as { message: { content: Array<{ is_error?: boolean }> } };
    expect(user.message.content[0]?.is_error).toBe(true);
  });

  it('ends with error_max_turns when the turn cap comes first', () => {
    const move = { tool: 'Read', input: { file_path: 'README.md' } };
    const trace = runScripted({
      moves: [move, move, move],
      guard,
      handlers,
      model: 'scripted',
      maxTurns: 2,
    });
    const result = trace.at(-1) as ResultMessage;
    expect(result.subtype).toBe('error_max_turns');
    expect(result.is_error).toBe(true);
    expect(result.num_turns).toBe(2);
  });
});
