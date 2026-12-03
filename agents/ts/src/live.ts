// The only file that may import the Agent SDK: docs/specs/explain.md,
// "The seam". It yields wire messages from a real run; the key comes from
// ANTHROPIC_API_KEY and the model from the options. Add the import and
// write liveMessages here.
import type { ExplainOptions, WireMessage } from './types.ts';

export async function* liveMessages(
  _prompt: string,
  _options: ExplainOptions,
  _controller: AbortController,
): AsyncGenerator<WireMessage> {
  throw new Error('not built yet: see docs/specs/explain.md, "The seam"');
}
