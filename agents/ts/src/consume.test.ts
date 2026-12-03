import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { consume } from './consume.ts';
import { readRecording } from './replay.ts';
import { runScripted } from './scripted.ts';
import { readOnlyGuard } from './guards.ts';
import { readOnlyTools } from './tools.ts';
import { repoRoot } from './config.ts';
import type { ResultMessage, WireMessage } from './types.ts';

const recording = (name: string) =>
  readRecording(join(repoRoot(), 'fixtures', 'recorded', 'ch17', name));

describe('consume', () => {
  it('returns the structured answer and the recorded cost', async () => {
    const messages = recording('explain-ok.jsonl');
    const last = messages.at(-1) as ResultMessage;
    const result = await consume(messages, { issueId: 12 });
    expect(result.status).toBe('ok');
    expect(result.issue_id).toBe(12);
    expect(result.likely_files.length).toBeGreaterThan(0);
    expect(result.cost.usd).toBe(last.total_cost_usd);
    expect(result.cost.turns).toBe(last.num_turns);
    expect(result.cost.output_tokens).toBe(last.usage?.output_tokens);
  });

  it('reports incomplete when the turn cap cut the run short', async () => {
    const result = await consume(recording('explain-max-turns.jsonl'), {
      issueId: 12,
    });
    expect(result.status).toBe('incomplete');
    expect(result.likely_files).toEqual([]);
    expect(result.summary).toBe('');
    expect(result.reason).toContain('error_max_turns');
    expect(result.cost.turns).toBe(3);
  });

  it('never makes an answer up from the result text', async () => {
    const messages = recording('explain-ok.jsonl').map((m) => ({ ...m }));
    const last = messages.at(-1) as ResultMessage;
    last.result = 'The answer is in app/src/web/pages.ts';
    delete last.structured_output;
    const result = await consume(messages as WireMessage[], { issueId: 12 });
    expect(result.status).toBe('incomplete');
    expect(result.likely_files).toEqual([]);
  });

  it('reports incomplete for a stream with no result message', async () => {
    const messages = recording('explain-ok.jsonl').slice(0, 3);
    const result = await consume(messages, { issueId: 12 });
    expect(result.status).toBe('incomplete');
    expect(result.cost.usd).toBeNull();
  });

  it('aborts after three tool errors in a row and calls onAbort once', async () => {
    const onAbort = vi.fn();
    let read = 0;
    const messages = recording('explain-tool-errors.jsonl');
    async function* counted() {
      for (const m of messages) {
        read += 1;
        yield m;
      }
    }
    const result = await consume(counted(), { issueId: 12, onAbort });
    expect(result.status).toBe('aborted');
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(read).toBeLessThan(messages.length);
    expect(result.cost.turns).toBe(3);
  });

  it('does not abort when a success comes between the errors', async () => {
    const root = repoRoot();
    const bad = { tool: 'Read', input: { file_path: 'no/such.ts' } };
    const good = { tool: 'Read', input: { file_path: 'README.md' } };
    const trace = runScripted({
      moves: [bad, bad, good, bad, bad],
      guard: readOnlyGuard(root),
      handlers: readOnlyTools(root),
      model: 'scripted',
      maxTurns: 5,
    });
    const result = await consume(trace, { issueId: 1 });
    expect(result.status).toBe('incomplete');
  });
});
