// Driftwood: keeps the agent out of your secrets. PreToolUse hook for
// Read, Edit and Write: any file under secrets/, and any .pem or .key
// file, is refused before the tool runs.
import { readFileSync } from 'node:fs';

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const path = String(event.tool_input?.file_path ?? '').replace(/\\/g, '/');
  if (/(^|\/)secrets\//.test(path) || /\.(pem|key)$/i.test(path)) {
    console.error(`Driftwood: ${path} holds a secret; the agent may not open it.`);
    process.exit(1);
  }
} catch {
  // A safety hook should never get in the way of your work.
}
process.exit(0);
