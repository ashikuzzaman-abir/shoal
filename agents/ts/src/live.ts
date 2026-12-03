// The only file that imports the Agent SDK. It runs the agent for real:
// the key comes from the environment, the model from the options.
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { SERVER_NAME, runTool } from './tools/define.ts';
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

// Registers plain tool definitions as an in-process MCP server. Each tool
// runs through runTool, the path the scripted model uses, so a teaching
// error reads the same live and in a test. alwaysLoad keeps the full
// description in the prompt: with tool search on, a deferred tool would
// show the model only its name, and the A/B would measure nothing.
export function toolServer(defs: readonly ToolDef[]) {
  return createSdkMcpServer({
    name: SERVER_NAME,
    version: '1.0.0',
    tools: defs.map((d) =>
      tool(
        d.name,
        d.description,
        d.inputSchema.shape,
        async (args) => {
          const out = runTool(defs, d.name, args);
          return {
            content: [{ type: 'text' as const, text: out.text }],
            ...(out.isError ? { isError: true } : {}),
          };
        },
        {
          annotations: { readOnlyHint: d.readOnly, idempotentHint: d.readOnly },
          alwaysLoad: true,
        },
      ),
    ),
  });
}

const AB_SYSTEM =
  'You triage issues in Shoal, a small issue tracker. Use a tool when one ' +
  'fits the task.';

// One turn for the description A/B: the model sees the task and the tools,
// no built-in tool, and the run stops after its first tool call (the call is
// refused, so nothing runs and nothing changes).
export async function* firstToolCall(
  task: string,
  defs: readonly ToolDef[],
  model: string,
  cwd: string,
  controller: AbortController = new AbortController(),
): AsyncGenerator<WireMessage> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new MissingKeyError('ANTHROPIC_API_KEY is not set');
  }
  const binary = process.env.SHOAL_CLAUDE_BIN;
  const options = {
    model,
    cwd,
    tools: [],
    mcpServers: { [SERVER_NAME]: toolServer(defs) },
    permissionMode: 'dontAsk',
    maxTurns: 1,
    maxBudgetUsd: 0.05,
    settingSources: [],
    persistSession: false,
    systemPrompt: AB_SYSTEM,
    abortController: controller,
    ...(binary ? { pathToClaudeCodeExecutable: binary } : {}),
  } as Options;
  try {
    for await (const message of query({ prompt: task, options })) {
      yield message as unknown as WireMessage;
    }
  } catch (err) {
    // query() may throw after yielding an error result (a turn cap).
    if (!(err instanceof Error) || !/turn|maximum/i.test(err.message)) throw err;
  }
}
