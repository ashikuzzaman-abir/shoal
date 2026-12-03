// The only file that imports the Agent SDK. It runs the agent for real:
// the key comes from the environment, the model from the options.
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import type { ToolDef } from './tools/define.ts';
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

// Registers plain tool definitions as an in-process MCP server
// (docs/specs/agent-tools.md, "The tools"): createSdkMcpServer and tool(),
// each handler through runTool, readOnlyHint set, alwaysLoad true.
export function toolServer(_defs: readonly ToolDef[]): never {
  throw new Error('not built yet: see docs/specs/agent-tools.md, "The tools"');
}

// One turn for the description A/B: the model sees the task and the tools
// and nothing else; the run stops after its first tool call, which is
// refused so that nothing runs. Yields wire messages like liveMessages.
export async function* firstToolCall(
  _task: string,
  _defs: readonly ToolDef[],
  _model: string,
  _cwd: string,
  _controller: AbortController = new AbortController(),
): AsyncGenerator<WireMessage> {
  throw new Error(
    'not built yet: see docs/specs/agent-tools.md, "The description A/B"',
  );
}
