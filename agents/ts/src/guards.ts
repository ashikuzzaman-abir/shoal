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
