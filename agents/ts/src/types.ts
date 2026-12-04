// Shapes shared by every module of shoal-explain. Nothing here imports the
// Agent SDK: only live.ts does (docs/specs/explain.md, "The seam").

// The built-in tools shoal-explain may use: read and search, nothing else.
export const READ_TOOLS = ['Read', 'Grep', 'Glob'] as const;

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

export type TextBlock = { type: 'text'; text: string };
export type ToolUseBlock = {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
};
export type ToolResultBlock = {
  type: 'tool_result';
  tool_use_id: string;
  content: string | TextBlock[];
  is_error?: boolean;
};
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

// The stream-json wire shape: what `claude -p --output-format stream-json`
// prints, what the TypeScript SDK yields, and what the recordings hold.
export interface SystemMessage {
  type: 'system';
  subtype: string;
  session_id: string;
  [key: string]: unknown;
}

export interface AssistantMessage {
  type: 'assistant';
  message: {
    role: 'assistant';
    // The id of the model response; the messages of one response share it.
    id?: string;
    model?: string;
    content: ContentBlock[];
    usage?: Usage;
  };
  session_id: string;
  [key: string]: unknown;
}

export interface UserMessage {
  type: 'user';
  message: { role: 'user'; content: string | ContentBlock[] };
  session_id: string;
  [key: string]: unknown;
}

export interface ResultMessage {
  type: 'result';
  // success, error_max_turns, error_during_execution, error_max_budget_usd
  // or error_max_structured_output_retries
  subtype: string;
  is_error: boolean;
  num_turns: number;
  total_cost_usd: number;
  usage?: Usage;
  result?: string;
  structured_output?: unknown;
  errors?: string[];
  session_id: string;
  [key: string]: unknown;
}

export type WireMessage =
  SystemMessage | AssistantMessage | UserMessage | ResultMessage;

export type Confidence = 'low' | 'medium' | 'high';
export type Status = 'ok' | 'incomplete' | 'aborted';

// What the model is asked to return (agents/schemas/explain-answer...).
export interface Answer {
  summary: string;
  likely_files: Array<{ path: string; reason: string }>;
  reproduction_steps: string[];
  confidence: Confidence;
}

// What shoal-explain returns (agents/schemas/explain-result.schema.json).
export interface ExplainResult extends Answer {
  issue_id: number;
  status: Status;
  cost: {
    usd: number | null;
    input_tokens: number;
    output_tokens: number;
    turns: number;
  };
  reason?: string;
}

export interface Issue {
  id: number;
  title: string;
  body: string;
  status: string;
  comments: Array<{ author: string; body: string }>;
}

export interface ExplainConfig {
  model: string;
  cwd: string;
  maxTurns?: number;
  maxBudgetUsd?: number;
}

export type PermissionMode =
  'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto';

// The Agent SDK's options, as a plain object (no SDK type is imported).
export interface ExplainOptions {
  model: string;
  tools: string[];
  allowedTools: string[];
  disallowedTools: string[];
  permissionMode: PermissionMode;
  maxTurns: number;
  maxBudgetUsd: number;
  settingSources: string[];
  persistSession: boolean;
  cwd: string;
  systemPrompt: string;
  outputFormat: { type: 'json_schema'; schema: Record<string, unknown> };
}

export interface ConsumeContext {
  issueId: number;
  // Called once, when consume gives up on the run (three tool errors).
  onAbort?: () => void;
}

// What main.ts expects of live.ts, so that it can load the module only
// when --live is given.
export interface LiveModule {
  liveMessages(
    prompt: string,
    options: ExplainOptions,
    controller: AbortController,
  ): AsyncIterable<WireMessage>;
}
