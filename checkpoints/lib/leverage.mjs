// Reads the Leverage Log without Python: log.jsonl is one JSON object per
// line, in LEVERAGE_DIR if set, else ~/.leverage (see the log's README).
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// A leading "~" means the home folder, as the Python tool treats it. A
// PowerShell reader who types $env:LEVERAGE_DIR = '~/notes' gets no
// expansion from the shell, so both tools must do it.
export function expandHome(dir) {
  if (dir === '~') return homedir();
  if (dir.startsWith('~/') || dir.startsWith('~\\')) {
    return join(homedir(), dir.slice(2));
  }
  return dir;
}

export function logPath() {
  const custom = process.env.LEVERAGE_DIR;
  const dir = custom ? expandHome(custom) : join(homedir(), '.leverage');
  return join(dir, 'log.jsonl');
}

// Returns { path, exists, entries, unreadable }. Lines that do not parse
// are counted, never fatal.
export function readEntries() {
  const path = logPath();
  if (!existsSync(path)) {
    return { path, exists: false, entries: [], unreadable: 0 };
  }
  const entries = [];
  let unreadable = 0;
  const text = readFileSync(path, 'utf8');
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object') entries.push(value);
      else unreadable += 1;
    } catch {
      unreadable += 1;
    }
  }
  return { path, exists: true, entries, unreadable };
}
