import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Finds an installed Google Chrome so the smoke test never downloads a
// browser. CHROME_PATH wins if set. Returns null when nothing is found,
// and the smoke test then skips instead of failing.
export function findChrome(): string | null {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  for (const candidate of candidates()) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function candidates(): string[] {
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter((root): root is string => Boolean(root));
    return roots.map((root) =>
      join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    );
  }
  if (process.platform === 'darwin') {
    const app = join(
      'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome',
    );
    return [join('/Applications', app), join(homedir(), 'Applications', app)];
  }
  return [
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ];
}
