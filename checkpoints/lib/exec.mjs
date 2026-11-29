// Runs a program with no shell, so arguments are never re-parsed and the
// same call works on Windows, macOS and Linux.
import { spawnSync } from 'node:child_process';

export function exec(root, cmd, args = []) {
  const run = spawnSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: run.status,
    stdout: run.stdout ?? '',
    stderr: run.stderr ?? '',
    error: run.error ? run.error.message : null,
  };
}
