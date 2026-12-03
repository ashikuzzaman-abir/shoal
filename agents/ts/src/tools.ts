// Read-only handlers for Read, Grep and Glob, for the scripted model. The
// live run uses the SDK's own tools; these have the same names and inputs.
import { readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

export interface ToolOutcome {
  text: string;
  isError: boolean;
}
export type Handler = (input: Record<string, unknown>) => ToolOutcome;

const SKIP = new Set(['node_modules', '.git', 'data', 'test-results']);
const TEXT = /\.(ts|mjs|js|json|md|py|sql|ya?ml|html|css)$/;
const MAX_CHARS = 4000;

function files(root: string, dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(root, path));
    else out.push(relative(root, path).replace(/\\/g, '/'));
  }
  return out.sort();
}

function globToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i] as string;
    if (c === '*' && pattern[i + 1] === '*') {
      i += pattern[i + 2] === '/' ? 2 : 1;
      re += '(?:.*/)?';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const ok = (text: string): ToolOutcome => ({ text, isError: false });
const bad = (text: string): ToolOutcome => ({ text, isError: true });

export function readOnlyTools(root: string): Record<string, Handler> {
  const under = (p: unknown): string =>
    typeof p === 'string' && p !== ''
      ? isAbsolute(p)
        ? p
        : resolve(root, p)
      : root;
  return {
    Read(input) {
      const path = under(input.file_path);
      try {
        const text = readFileSync(path, 'utf8');
        return ok(text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text);
      } catch {
        return bad(`File does not exist: ${String(input.file_path)}`);
      }
    },
    Glob(input) {
      const pattern = String(input.pattern ?? '');
      if (pattern === '') return bad('Glob needs a pattern');
      const re = globToRegExp(pattern);
      const base = under(input.path);
      const found = files(root, base)
        .map((f) => relative(base, resolve(root, f)).replace(/\\/g, '/'))
        .filter((f) => re.test(f));
      return ok(found.slice(0, 100).join('\n') || 'No files found');
    },
    Grep(input) {
      let re: RegExp;
      try {
        re = new RegExp(String(input.pattern ?? ''));
      } catch {
        return bad('Grep: the pattern is not a valid regular expression');
      }
      const hits: string[] = [];
      for (const f of files(root, under(input.path))) {
        if (!TEXT.test(f) || hits.length >= 50) continue;
        const text = readFileSync(resolve(root, f), 'utf8').split('\n');
        text.forEach((line, i) => {
          if (re.test(line) && hits.length < 50) hits.push(`${f}:${i + 1}:${line}`);
        });
      }
      return ok(hits.join('\n') || 'No matches found');
    },
  };
}
