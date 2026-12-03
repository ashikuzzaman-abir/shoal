// The permission rule, as a plain function: what the agent may call and
// where. The scripted model passes every call through it; Chapter 19 hands
// it to the SDK as canUseTool. No SDK import.
import { isAbsolute, relative, resolve } from 'node:path';
import { READ_TOOLS } from './types.ts';

export type GuardResult =
  | { behavior: 'allow'; updatedInput: Record<string, unknown> }
  | { behavior: 'deny'; message: string };

export type Guard = (tool: string, input: Record<string, unknown>) => GuardResult;

const SECRET = /(^|\/)(\.env(\..*)?|secrets\.local\.json)$/;

function inside(root: string, path: string): string | null {
  const abs = isAbsolute(path) ? path : resolve(root, path);
  const rel = relative(root, abs).replace(/\\/g, '/');
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel;
}

export function readOnlyGuard(root: string): Guard {
  return (tool, input) => {
    if (!(READ_TOOLS as readonly string[]).includes(tool)) {
      return { behavior: 'deny', message: `${tool} is not allowed here` };
    }
    const path = input.file_path ?? input.path;
    if (path === undefined) return { behavior: 'allow', updatedInput: input };
    if (typeof path !== 'string') {
      return { behavior: 'deny', message: 'the path must be a string' };
    }
    const rel = inside(root, path);
    if (rel === null) {
      return { behavior: 'deny', message: `${path} is outside the repository` };
    }
    if (SECRET.test(rel) || /^data\/.*\.db/.test(rel)) {
      return { behavior: 'deny', message: `${rel} is not readable` };
    }
    return { behavior: 'allow', updatedInput: input };
  };
}

// The guard of the triage tools (docs/specs/agent-tools.md, "The guard").
// Deny by default: only the tools below are ever allowed, whatever the model
// asks for. The two read tools are always allowed. The write tool is allowed
// only when this run has writes switched on and the call is about the one
// issue under triage.
export interface GuardContext {
  allowWrites: boolean;
  // The issue the run was started for.
  issueId: number;
}

export function canUseTool(
  _name: string,
  _input: Record<string, unknown>,
  _ctx: GuardContext,
): GuardResult {
  throw new Error('not built yet: see docs/specs/agent-tools.md, "The guard"');
}

// The same rule in the shape the SDK's canUseTool option takes.
export function asCanUseTool(ctx: GuardContext) {
  return async (
    name: string,
    input: Record<string, unknown>,
  ): Promise<GuardResult> => canUseTool(name, input, ctx);
}
