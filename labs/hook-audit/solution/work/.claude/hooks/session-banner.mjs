// Driftwood: greets the session with the project's name and version.
// SessionStart hook. Whatever it prints becomes context for Claude.
import { readFileSync } from 'node:fs';

let name = 'this project';
try {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  name = `${pkg.name} ${pkg.version}`;
} catch {
  // No package.json: keep the plain greeting.
}
console.log(`Driftwood hooks are active in ${name}.`);
