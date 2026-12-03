// Reads a stream of wire messages and returns the result. It never makes
// an answer up: no structured answer means `incomplete`, and three tool
// errors in a row mean `aborted`. No SDK import.
import { LIMITS } from './config.ts';
import type {
  Answer,
  ConsumeContext,
  ContentBlock,
  ExplainResult,
  ResultMessage,
  Usage,
  WireMessage,
} from './types.ts';

const CONFIDENCE = ['low', 'medium', 'high'];

function isAnswer(value: unknown): value is Answer {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  const files = a.likely_files;
  const steps = a.reproduction_steps;
  return (
    typeof a.summary === 'string' &&
    a.summary !== '' &&
    Array.isArray(files) &&
    files.every(
      (f) =>
        typeof f === 'object' &&
        f !== null &&
        typeof (f as { path?: unknown }).path === 'string' &&
        typeof (f as { reason?: unknown }).reason === 'string',
    ) &&
    Array.isArray(steps) &&
    steps.every((s) => typeof s === 'string') &&
    typeof a.confidence === 'string' &&
    CONFIDENCE.includes(a.confidence)
  );
}

// Every token the model read, cached or not, and every token it wrote.
function tokens(usage: Usage | undefined): { input: number; output: number } {
  const u = usage ?? {};
  return {
    input:
      (u.input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0),
    output: u.output_tokens ?? 0,
  };
}

function empty(issueId: number): ExplainResult {
  return {
    issue_id: issueId,
    summary: '',
    likely_files: [],
    reproduction_steps: [],
    confidence: 'low',
    status: 'incomplete',
    cost: { usd: null, input_tokens: 0, output_tokens: 0, turns: 0 },
  };
}

function finished(issueId: number, result: ResultMessage): ExplainResult {
  const { input, output } = tokens(result.usage);
  const out = empty(issueId);
  out.cost = {
    usd: result.total_cost_usd ?? null,
    input_tokens: input,
    output_tokens: output,
    turns: result.num_turns ?? 0,
  };
  const answer = result.structured_output;
  if (result.subtype === 'success' && !result.is_error && isAnswer(answer)) {
    return {
      ...out,
      summary: answer.summary,
      likely_files: answer.likely_files,
      reproduction_steps: answer.reproduction_steps,
      confidence: answer.confidence,
      status: 'ok',
    };
  }
  const why =
    result.subtype === 'success'
      ? 'the run ended without a valid structured answer'
      : `the run ended: ${result.subtype}`;
  const errors = (result.errors ?? []).join('; ');
  return { ...out, reason: errors === '' ? why : `${why} (${errors})` };
}

export async function consume(
  messages: AsyncIterable<WireMessage> | Iterable<WireMessage>,
  ctx: ConsumeContext,
): Promise<ExplainResult> {
  let turns = 0;
  let input = 0;
  let output = 0;
  let streak = 0;
  for await (const message of messages) {
    if (message.type === 'assistant') {
      turns += 1;
      const t = tokens(message.message.usage);
      input += t.input;
      output += t.output;
    } else if (message.type === 'user') {
      const content = message.message.content;
      const blocks: ContentBlock[] = Array.isArray(content) ? content : [];
      for (const block of blocks) {
        if (block.type !== 'tool_result') continue;
        streak = block.is_error === true ? streak + 1 : 0;
        if (streak >= LIMITS.toolErrorsInARow) {
          ctx.onAbort?.();
          return {
            ...empty(ctx.issueId),
            status: 'aborted',
            reason: `${streak} tool errors in a row`,
            cost: { usd: null, input_tokens: input, output_tokens: output, turns },
          };
        }
      }
    } else if (message.type === 'result') {
      return finished(ctx.issueId, message);
    }
  }
  return {
    ...empty(ctx.issueId),
    reason: 'the stream ended without a result message',
    cost: { usd: null, input_tokens: input, output_tokens: output, turns },
  };
}
