// Driftwood: stops a force push before it runs. PreToolUse hook for Bash.
// Exit 2 blocks the command and tells Claude why.
import { readFileSync } from 'node:fs';

let command = '';
try {
  command = String(JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? '');
} catch {
  console.error('Driftwood: could not read the command, so it was not run.');
  process.exit(2);
}
if (/\bgit\s+push\b.*(\s--force\b|\s-f\b|\s--force-with-lease\b)/.test(command)) {
  console.error('Driftwood: force pushes are not allowed from a session.');
  process.exit(2);
}
process.exit(0);
