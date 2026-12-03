// The draft pull request bundle: a patch, a body and the gate's verdict,
// produced in a temporary worktree and never in the reader's checkout.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServiceConfig } from './config.ts';
import { redact } from './store.ts';

export interface Checks {
  branch: string;
  applied: boolean;
  passed: boolean;
  problems: string[];
  gate?: { command: string[]; exit_code: number };
  output?: string;
}

// Bytes in and out, so no newline is changed.
function exec(argv: string[], cwd: string, input?: Buffer): [number, string] {
  const [cmd = '', ...args] = argv;
  const run = spawnSync(cmd, args, { cwd, input, timeout: 120_000 });
  const text = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  return [run.status ?? 1, text];
}

// Every path a patch names, from every kind of header line. Git uses the
// ---/+++ and rename lines over the diff --git line, so all are read.
export function patchPaths(patch: string): string[] {
  const found: string[] = [];
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      found.push(...[...line.matchAll(/[ab]\/(\S+)/g)].map((m) => m[1] as string));
    } else if (line.startsWith('--- ') || line.startsWith('+++ ')) {
      const name = (line.slice(4).split('\t')[0] ?? '').trim();
      if (name !== '/dev/null') found.push(name.replace(/^[ab]\//, ''));
    } else if (/^(rename|copy) (from|to) /.test(line)) {
      found.push((line.split(' ').slice(2).join(' ') ?? '').trim());
    }
  }
  return found;
}

export function patchProblems(patch: string, cfg: ServiceConfig): string[] {
  const problems: string[] = [];
  if (Buffer.byteLength(patch, 'utf8') > cfg.max_patch_bytes)
    problems.push('patch too large');
  for (const path of patchPaths(patch)) {
    const parts = path.replaceAll('\\', '/').split('/');
    if (path.startsWith('/') || parts.includes('..') || parts[0] === '.git') {
      problems.push(`path outside the repository: ${path}`);
    } else if (cfg.protected_paths.includes(path)) {
      problems.push(`protected path: ${path}`);
    }
  }
  return problems;
}

export function runGate(root: string, cfg: ServiceConfig, patch: string) {
  const problems = patchProblems(patch, cfg);
  const result: Omit<Checks, 'branch'> = { applied: false, passed: false, problems };
  if (problems.length > 0) return result;
  const parent = mkdtempSync(join(tmpdir(), 'shoal-pr-'));
  const work = join(parent, 'tree');
  try {
    let [code, text] = exec(
      ['git', 'worktree', 'add', '--detach', work, 'HEAD'],
      root,
    );
    if (code !== 0) {
      problems.push(`worktree: ${text.trim().slice(-200)}`);
      return result;
    }
    [code, text] = exec(
      ['git', 'apply', '--whitespace=nowarn', '-'],
      work,
      Buffer.from(patch),
    );
    if (code !== 0) {
      problems.push(`patch does not apply: ${text.trim().slice(-200)}`);
      return result;
    }
    result.applied = true;
    const command = [...cfg.gate];
    if (command[0] === 'node') command[0] = process.execPath;
    [code, text] = exec(command, work);
    result.gate = { command: cfg.gate, exit_code: code };
    result.passed = code === 0;
    result.output = text.slice(-600);
  } catch (err) {
    problems.push(`gate did not run: ${err instanceof Error ? err.message : err}`);
  } finally {
    exec(['git', 'worktree', 'remove', '--force', work], root);
    rmSync(parent, { recursive: true, force: true });
    exec(['git', 'worktree', 'prune'], root);
  }
  return result;
}

export function makeBundle(
  root: string,
  state: string,
  cfg: ServiceConfig,
  issueId: number,
  title: string,
  patch: string,
): Checks {
  const folder = join(state, 'prs', `issue-${issueId}`);
  mkdirSync(folder, { recursive: true });
  const branch = `shoal-triage/issue-${issueId}`;
  const checks: Checks = { branch, ...runGate(root, cfg, patch) };
  const verdict = checks.passed ? 'passed' : 'did not pass';
  const body =
    `Draft fix for issue #${issueId}, made by the triage service. A person ` +
    'must review it before anything is merged.\n\n' +
    `Issue title: ${JSON.stringify(title)}\n\n` +
    `Gate: the check ${verdict} in a temporary worktree of HEAD ` +
    '(see checks.json).\n';
  const files: Record<string, string> = {
    'branch.txt': `${branch}\n`,
    'patch.diff': patch,
    'body.md': body,
    'checks.json': `${JSON.stringify(checks, null, 2)}\n`,
  };
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(folder, name), redact(text));
  return checks;
}
