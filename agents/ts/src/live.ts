// The only file that imports the Agent SDK. It runs the agent for real:
// the key comes from the environment, the model from the options.
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import type { ExplainOptions, WireMessage } from './types.ts';

export class MissingKeyError extends Error {}

export async function* liveMessages(
  prompt: string,
  options: ExplainOptions,
  controller: AbortController = new AbortController(),
): AsyncGenerator<WireMessage> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new MissingKeyError('ANTHROPIC_API_KEY is not set');
  }
  // An installed `claude` can stand in for the SDK's bundled binary.
  const binary = process.env.SHOAL_CLAUDE_BIN;
  const sdkOptions = {
    ...options,
    abortController: controller,
    ...(binary ? { pathToClaudeCodeExecutable: binary } : {}),
  } as Options;
  for await (const message of query({ prompt, options: sdkOptions })) {
    yield message as unknown as WireMessage;
  }
}
