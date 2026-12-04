// consume counts each model response once, by its message id (the fix of
// ch17-end-v2). A file of its own, not an edit of consume.test.ts, so the
// checkpoints that guard the tests of their start tag still pass.
import { describe, expect, it } from 'vitest';
import { consume } from './consume.ts';
import type { WireMessage } from './types.ts';

describe('consume and message ids', () => {
  it('counts the messages of one response once, by their id', async () => {
    const said = (id: string | undefined, input: number, output: number) =>
      ({
        type: 'assistant',
        message: {
          role: 'assistant',
          ...(id === undefined ? {} : { id }),
          content: [],
          usage: { input_tokens: input, output_tokens: output },
        },
        session_id: 's',
      }) as WireMessage;
    const ended = await consume(
      [said('m1', 100, 5), said('m1', 100, 20), said('m2', 100, 7)],
      { issueId: 1 },
    );
    expect(ended.status).toBe('incomplete');
    expect(ended.cost).toEqual({
      usd: null,
      input_tokens: 200,
      output_tokens: 27,
      turns: 2,
    });
    const twice = [said(undefined, 100, 5), said(undefined, 100, 5)];
    const unnamed = await consume(twice, { issueId: 1 });
    expect(unnamed.cost.turns).toBe(2);
    expect(unnamed.cost.input_tokens).toBe(200);
  });
});
