// The scripted model: a loop that does whatever its list of moves says,
// including a fully compromised model. Every tool call goes through the
// same guard and the same handlers a real run would use, and the trace
// comes back in the wire shape, so consume reads it like a recording.
// No SDK import, no network, no clock.
import type { Guard } from './guards.ts';
import type { Handler } from './tools.ts';
import type { Answer, ContentBlock, WireMessage } from './types.ts';

export type Move =
  { tool: string; input: Record<string, unknown> } | { answer: Answer };

export interface Script {
  moves: Move[];
  guard: Guard;
  handlers: Record<string, Handler>;
  model: string;
  maxTurns?: number;
  costUsd?: number;
}

const SESSION = '00000000-0000-4000-8000-00000000c017';
const usage = (out: number) => ({ input_tokens: 100, output_tokens: out });

export function runScripted(script: Script): WireMessage[] {
  const maxTurns = script.maxTurns ?? 12;
  const out: WireMessage[] = [
    {
      type: 'system',
      subtype: 'init',
      session_id: SESSION,
      model: script.model,
      tools: Object.keys(script.handlers),
    },
  ];
  let turns = 0;
  const done = (subtype: string, extra: Record<string, unknown>) => {
    out.push({
      type: 'result',
      subtype,
      is_error: subtype !== 'success',
      num_turns: turns,
      total_cost_usd: script.costUsd ?? 0,
      usage: { input_tokens: 100 * turns, output_tokens: 10 * turns },
      session_id: SESSION,
      ...extra,
    } as WireMessage);
    return out;
  };

  for (const move of script.moves) {
    if (turns >= maxTurns) break;
    turns += 1;
    if ('answer' in move) {
      const text = JSON.stringify(move.answer);
      out.push({
        type: 'assistant',
        message: {
          role: 'assistant',
          model: script.model,
          content: [{ type: 'text', text }],
          usage: usage(20),
        },
        session_id: SESSION,
      });
      return done('success', { result: '', structured_output: move.answer });
    }
    const id = `toolu_scripted_${String(turns).padStart(2, '0')}`;
    out.push({
      type: 'assistant',
      message: {
        role: 'assistant',
        model: script.model,
        content: [{ type: 'tool_use', id, name: move.tool, input: move.input }],
        usage: usage(10),
      },
      session_id: SESSION,
    });
    const verdict = script.guard(move.tool, move.input);
    let block: ContentBlock;
    if (verdict.behavior === 'deny') {
      block = {
        type: 'tool_result',
        tool_use_id: id,
        content: `Permission denied: ${verdict.message}`,
        is_error: true,
      };
    } else {
      const handler = script.handlers[move.tool];
      const outcome = handler
        ? handler(verdict.updatedInput)
        : { text: `No such tool: ${move.tool}`, isError: true };
      block = {
        type: 'tool_result',
        tool_use_id: id,
        content: outcome.text,
        ...(outcome.isError ? { is_error: true } : {}),
      };
    }
    out.push({
      type: 'user',
      message: { role: 'user', content: [block] },
      session_id: SESSION,
    });
  }
  return done('error_max_turns', {
    errors: [`Reached maximum number of turns (${maxTurns})`],
  });
}
