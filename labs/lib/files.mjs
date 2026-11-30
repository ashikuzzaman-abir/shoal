// Reads a folder into { 'relative/path': text } so the lab checks can
// treat a project as data. It reads; it never runs or imports a file.
// .git folders are skipped.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function readTree(dir) {
  if (!existsSync(dir)) return null;
  const out = {};
  const walk = (rel) => {
    const full = rel === '' ? dir : join(dir, ...rel.split('/'));
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile())
        out[path] = readFileSync(join(full, entry.name), 'utf8');
    }
  };
  walk('');
  return out;
}
