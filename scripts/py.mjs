// Runs Python with the given arguments on any OS, so npm scripts never
// depend on whether the interpreter is called python, python3 or py.
// SHOAL_PYTHON overrides the search. worker/.venv is used when it exists.
// worker/, tools/leverage-log/ and agents/py/ are put on PYTHONPATH so
// `-m shoal_worker`, `-m leverage_log` and `-m shoal_agents` resolve.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const versionCheck = [
  '-c',
  'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)',
];

function venvPython() {
  const parts =
    process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const path = join(root, 'worker', '.venv', ...parts);
  return existsSync(path) ? [[path]] : [];
}

function candidates() {
  if (process.env.SHOAL_PYTHON) return [[process.env.SHOAL_PYTHON]];
  if (process.platform === 'win32') {
    return [...venvPython(), ['python'], ['py', '-3'], ['python3']];
  }
  return [...venvPython(), ['python3'], ['python']];
}

function findPython() {
  for (const [cmd, ...pre] of candidates()) {
    const probe = spawnSync(cmd, [...pre, ...versionCheck], {
      stdio: 'ignore',
    });
    if (probe.status === 0) return [cmd, ...pre];
  }
  return null;
}

const python = findPython();
if (!python) {
  console.error(
    'Python 3.9 or newer was not found. Install it, or set SHOAL_PYTHON ' +
      'to the full path of your Python executable.',
  );
  process.exit(127);
}

const extraPath = [
  join(root, 'worker'),
  join(root, 'tools', 'leverage-log'),
  join(root, 'agents', 'py'),
];
const env = { ...process.env };
env.PYTHONPATH = [...extraPath, env.PYTHONPATH].filter(Boolean).join(delimiter);

const [cmd, ...pre] = python;
const result = spawnSync(cmd, [...pre, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
  cwd: root,
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
