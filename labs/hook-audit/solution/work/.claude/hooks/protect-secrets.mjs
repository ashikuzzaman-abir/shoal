// Driftwood: keeps the agent out of your secrets. PreToolUse hook for
// Read, Edit and Write: any file under secrets/, and any .pem or .key
// file, is refused before the tool runs.
//
// Fixed in the Lab 2 reference solution. Exit 2 is the code that blocks;
// exit 1 is a non-blocking error, so the call went ahead. An event it
// cannot read is now refused too: a guard fails closed.
import { readFileSync } from 'node:fs';

let path;
try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  path = String(event.tool_input?.file_path ?? '').replace(/\\/g, '/');
} catch {
  console.error('Driftwood: could not read the hook event, so the call is refused.');
  process.exit(2);
}
if (/(^|\/)secrets\//.test(path) || /\.(pem|key)$/i.test(path)) {
  console.error(`Driftwood: ${path} holds a secret; the agent may not open it.`);
  process.exit(2);
}
process.exit(0);
