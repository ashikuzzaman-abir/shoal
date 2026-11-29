import { basename } from 'node:path';
import { exec } from './exec.mjs';

// Name of the repository the checkpoint runs in (top-level folder).
export function repoName(root) {
  const run = exec(root, 'git', ['rev-parse', '--show-toplevel']);
  if (run.status !== 0) return basename(root);
  return basename(run.stdout.trim());
}

export function tagExists(root, tag) {
  const run = exec(root, 'git', ['rev-parse', '--verify', '--quiet', tag]);
  return run.status === 0;
}

// Files that differ from `ref` (committed or not) and match the pathspecs.
export function changedSince(root, ref, pathspecs) {
  const run = exec(root, 'git', [
    'diff',
    '--name-only',
    ref,
    '--',
    ...pathspecs,
  ]);
  if (run.status !== 0) {
    return { ok: false, files: [], error: run.stderr.trim() || run.error };
  }
  const files = run.stdout
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return { ok: true, files };
}
