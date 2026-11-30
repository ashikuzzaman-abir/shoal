// Driftwood: removes trailing spaces and tabs from each file the agent
// writes. PostToolUse hook for Edit and Write. Files outside the project
// are left alone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const file = resolve(String(event.tool_input?.file_path ?? ''));
  const rel = relative(process.cwd(), file);
  if (rel && !rel.startsWith('..') && !isAbsolute(rel) && existsSync(file)) {
    const text = readFileSync(file, 'utf8');
    const trimmed = text.replace(/[ \t]+$/gm, '');
    if (trimmed !== text) writeFileSync(file, trimmed);
  }
} catch {
  // Formatting is a nicety; never fail the edit over it.
}
