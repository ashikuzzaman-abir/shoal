// How a tool is described and run, without the SDK. Provided.
//
// A tool is a name, a description a model reads, a zod schema for its
// input, a read-only flag and a plain handler. runTool checks the input
// against the schema and turns every failure into an error a model can
// act on. live.ts registers the same definitions with the SDK; the scripted
// model calls runTool directly, so tests and a real run share one path.
import { z } from 'zod';
import type { Handler, ToolOutcome } from '../tools.ts';

// The in-process server's name. The SDK calls a tool mcp__<server>__<tool>.
export const SERVER_NAME = 'shoal';
const PREFIX = `mcp__${SERVER_NAME}__`;

export function bareName(name: string): string {
  return name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: z.ZodObject;
  readOnly: boolean;
  handler: (input: any) => ToolOutcome;
}

export function defineTool<S extends z.ZodObject>(spec: {
  name: string;
  description: string;
  inputSchema: S;
  readOnly: boolean;
  handler: (input: z.infer<S>) => ToolOutcome;
}): ToolDef {
  return spec;
}

export const ok = (value: unknown): ToolOutcome => ({
  text: JSON.stringify(value),
  isError: false,
});
export const fail = (message: string): ToolOutcome => ({
  text: message,
  isError: true,
});

export function runTool(
  defs: readonly ToolDef[],
  name: string,
  input: unknown,
): ToolOutcome {
  const def = defs.find((d) => d.name === bareName(name));
  if (def === undefined) {
    const names = defs.map((d) => d.name).join(', ');
    return fail(`No tool is named ${name}. The tools are: ${names}.`);
  }
  const parsed = def.inputSchema.safeParse(input ?? {});
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
      .join('; ');
    return fail(
      `Bad input for ${def.name}: ${problems}. ` +
        `Fix the arguments and call ${def.name} again.`,
    );
  }
  try {
    return def.handler(parsed.data);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return fail(`${def.name} failed: ${why}. Nothing was changed.`);
  }
}

// The handlers in the shape the scripted model takes, under the bare name
// and the mcp__shoal__ name a real run would use.
export function handlersOf(defs: readonly ToolDef[]): Record<string, Handler> {
  const out: Record<string, Handler> = {};
  for (const d of defs) {
    const handler: Handler = (input) => runTool(defs, d.name, input);
    out[d.name] = handler;
    out[`${PREFIX}${d.name}`] = handler;
  }
  return out;
}
