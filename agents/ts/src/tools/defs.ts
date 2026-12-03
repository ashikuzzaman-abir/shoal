// The three tools of the triage agent as plain definitions: a name, a
// description written for a model, a zod schema, a read-only flag and a
// handler (docs/specs/agent-tools.md, "The tools"). Nothing here imports
// the SDK. Write toolDefs here; split the logic into other files as you like.
import type { ToolContext } from './context.ts';
import type { ToolDef } from './define.ts';

export interface DefOptions {
  // Which wording of the find_duplicates description to register.
  findDuplicates?: 'A' | 'B';
}

export function toolDefs(_ctx: ToolContext, _options: DefOptions = {}): ToolDef[] {
  throw new Error('not built yet: see docs/specs/agent-tools.md, "The tools"');
}
