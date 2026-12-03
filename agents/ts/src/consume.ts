// Reads a stream of wire messages and returns the result: docs/specs/
// explain.md, "The result" and "Consuming the stream". No SDK import.
import type { ConsumeContext, ExplainResult, WireMessage } from './types.ts';

export async function consume(
  _messages: AsyncIterable<WireMessage> | Iterable<WireMessage>,
  _ctx: ConsumeContext,
): Promise<ExplainResult> {
  throw new Error(
    'not built yet: see docs/specs/explain.md, "Consuming the stream"',
  );
}
