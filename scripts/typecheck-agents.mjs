// Type-checks agents/ts. live.ts imports the Agent SDK, which is installed
// only by `npm install --prefix agents/ts --omit=optional` (it is not part
// of the root install). Without it, every file except live.ts is checked
// and the script says so; with it, all of them are.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sdk = join(
  root,
  'agents/ts/node_modules/@anthropic-ai/claude-agent-sdk/package.json',
);
const installed = existsSync(sdk);
const config = installed ? 'tsconfig.json' : 'tsconfig.offline.json';
if (!installed) {
  console.log(
    'typecheck:agents: the Agent SDK is not installed, so live.ts is left out ' +
      '(npm install --prefix agents/ts --omit=optional adds it)',
  );
}
const run = spawnSync(
  process.execPath,
  [
    join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    '-p',
    join(root, 'agents', 'ts', config),
  ],
  { cwd: root, stdio: 'inherit' },
);
process.exit(run.status ?? 1);
