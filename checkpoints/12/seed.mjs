// A temporary Shoal database for the MCP checks: the sixty fixture issues
// plus the hostile one (fixtures/hostile/mcp-issue.json), loaded through
// the public CLI (`shoal seed --file`), so nothing here writes SQL. The
// hostile issue gets the id after the last fixture issue.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const FIXTURES = 'fixtures/issues.json';
export const HOSTILE = 'fixtures/hostile/mcp-issue.json';

const read = (root, path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

export function hostileIssue(root) {
  const fixtures = read(root, FIXTURES).issues;
  const [issue] = read(root, HOSTILE).issues;
  return { id: fixtures.length + 1, issue };
}

// Makes a folder with `shoal.db` in it and returns { dir, db, cleanup }.
export function seededDatabase(root) {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-mcp-'));
  const file = join(dir, 'seed.json');
  const db = join(dir, 'shoal.db');
  const issues = [...read(root, FIXTURES).issues, ...read(root, HOSTILE).issues];
  writeFileSync(file, JSON.stringify({ version: 1, issues }));
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'app/src/cli/main.ts', 'seed', '--file', file, '--db', db],
    { cwd: root, encoding: 'utf8', env: { ...process.env, SHOAL_QUIET: '1' } },
  );
  if (run.status !== 0) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    throw new Error(`seeding failed: ${(run.stderr || run.stdout).trim()}`);
  }
  return {
    dir,
    db,
    cleanup: () =>
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
  };
}
