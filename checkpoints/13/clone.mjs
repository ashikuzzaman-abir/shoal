// A clean clone of what the reader has committed: `git clone` of the
// repository into a temporary folder, then a checkout of the commit HEAD
// points at (a branch or a detached tag). Nothing is installed in it, so
// it has no node_modules, as a plugin in Claude Code's cache has none.
// Uncommitted work is not in it, on purpose: a clone is what another
// person, or another machine, gets.
//
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function git(args, cwd) {
  const run = spawnSync('git', ['-c', 'advice.detachedHead=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    ok: run.status === 0,
    out: `${run.stdout ?? ''}${run.stderr ?? ''}`.trim(),
    error: run.error?.message ?? null,
  };
}

// { ok, dir, path, error }. Call remove() on the result when done.
export function cloneHead(root, prefix = 'shoal-ch13-clone-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const path = join(dir, 'shoal');
  const remove = () => rmSync(dir, { recursive: true, force: true });
  const steps = [
    [['clone', '--quiet', '--no-checkout', root, path], dir],
    [['fetch', '--quiet', root, 'HEAD'], path],
    [['checkout', '--quiet', '--detach', 'FETCH_HEAD'], path],
  ];
  for (const [args, cwd] of steps) {
    const run = git(args, cwd);
    if (!run.ok) {
      remove();
      return { ok: false, error: `git ${args[0]} failed: ${run.error ?? run.out}`, remove() {} };
    }
  }
  return { ok: true, dir, path, remove };
}
