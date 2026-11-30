// The checkpoint's own drift check (checkpoint 13, check 3): what the
// plugin at plugins/shoal-toolkit/ must hold, given .claude/ and .mcp.json,
// by the rules in docs/specs/plugin.md, "What the build copies". It does
// not run or read the reader's build script; check 3 runs that separately.
// Text files are compared with line endings made the same, so a checkout
// that turns LF into CRLF is not reported.
//
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const PROJECT_HOOKS = '${CLAUDE_PROJECT_DIR}/.claude/hooks/';
export const PLUGIN_SCRIPTS = '${CLAUDE_PLUGIN_ROOT}/scripts/';
export const PROJECT_DIR = '${CLAUDE_PROJECT_DIR}/';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// JSON with object keys sorted, so key order does not count as drift.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// The settings hooks block as the plugin's hooks.json must carry it.
export function expectedHooks(settingsHooks) {
  const text = JSON.stringify(settingsHooks ?? {});
  return { hooks: JSON.parse(text.split(PROJECT_HOOKS).join(PLUGIN_SCRIPTS)) };
}

// The hook scripts a settings hooks block runs from .claude/hooks/.
export function hookScripts(settingsHooks) {
  const text = JSON.stringify(settingsHooks ?? {}).split('\\\\').join('/');
  const names = new Set();
  for (const m of text.matchAll(/\.claude\/hooks\/([\w.-]+)/g)) names.add(m[1]);
  return [...names].sort();
}

// The project's .mcp.json as the plugin's must carry it: an argument that
// names a file in the repository gets ${CLAUDE_PROJECT_DIR}/ in front.
export function expectedMcp(mcp, isRepoFile) {
  const servers = {};
  for (const [name, entry] of Object.entries(mcp?.mcpServers ?? {})) {
    const copy = { ...entry };
    if (Array.isArray(entry.args)) {
      copy.args = entry.args.map((a) =>
        typeof a === 'string' && !a.startsWith('-') && isRepoFile(a)
          ? `${PROJECT_DIR}${a.replace(/^\.\//, '')}`
          : a,
      );
    }
    servers[name] = copy;
  }
  return { mcpServers: servers };
}

export function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath ?? d.path, d.name)).split('\\').join('/'))
    .sort();
}

function sameText(a, b) {
  const norm = (f) => readFileSync(f).toString('latin1').replace(/\r\n/g, '\n');
  return norm(a) === norm(b);
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}

// Compares two folders file by file; returns drift lines named from `label`.
function compareDirs(src, dst, label) {
  const a = filesUnder(src);
  const b = filesUnder(dst);
  const out = [];
  for (const f of a) {
    if (!b.includes(f)) out.push(`${label}/${f} is missing`);
    else if (!sameText(join(src, f), join(dst, f))) out.push(`${label}/${f} differs`);
  }
  for (const f of b) if (!a.includes(f)) out.push(`${label}/${f} has no source`);
  return out;
}

function dirsIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort();
}

// Every way the plugin at `pluginDir` differs from what `root` says it
// must be. An empty list means no drift.
export function compareProject(root, pluginDir) {
  const drift = [];
  const label = relative(root, pluginDir).split('\\').join('/') || '.';

  const skillsSrc = join(root, '.claude', 'skills');
  const skillsDst = join(pluginDir, 'skills');
  const names = new Set([...dirsIn(skillsSrc), ...dirsIn(skillsDst)]);
  for (const n of [...names].sort()) {
    drift.push(...compareDirs(join(skillsSrc, n), join(skillsDst, n), `${label}/skills/${n}`));
  }
  drift.push(...compareDirs(join(root, '.claude', 'agents'), join(pluginDir, 'agents'), `${label}/agents`));

  const settings = readJson(join(root, '.claude', 'settings.json'));
  const hooksFile = join(pluginDir, 'hooks', 'hooks.json');
  if (settings === undefined) drift.push('.claude/settings.json does not parse');
  else if (!existsSync(hooksFile)) drift.push(`${label}/hooks/hooks.json is missing`);
  else {
    const want = canonical(expectedHooks(settings.hooks));
    const have = readJson(hooksFile);
    if (have === undefined || canonical(have) !== want) {
      drift.push(`${label}/hooks/hooks.json differs from the hooks in .claude/settings.json`);
    }
  }
  const scripts = settings === undefined ? [] : hookScripts(settings.hooks);
  const scriptsDir = join(pluginDir, 'scripts');
  for (const s of scripts) {
    const src = join(root, '.claude', 'hooks', s);
    const dst = join(scriptsDir, s);
    if (!existsSync(src)) drift.push(`.claude/hooks/${s} is wired but missing`);
    else if (!existsSync(dst)) drift.push(`${label}/scripts/${s} is missing`);
    else if (!sameText(src, dst)) drift.push(`${label}/scripts/${s} differs`);
  }
  for (const f of filesUnder(scriptsDir)) {
    if (!scripts.includes(f)) drift.push(`${label}/scripts/${f} has no source`);
  }

  const mcp = readJson(join(root, '.mcp.json'));
  const mcpFile = join(pluginDir, '.mcp.json');
  if (mcp !== undefined) {
    const isRepoFile = (a) => existsSync(join(root, a)) && statSync(join(root, a)).isFile();
    const have = readJson(mcpFile);
    if (have === undefined) drift.push(`${label}/.mcp.json is missing or does not parse`);
    else if (canonical(have) !== canonical(expectedMcp(mcp, isRepoFile))) {
      drift.push(`${label}/.mcp.json differs from .mcp.json`);
    }
  }
  return drift;
}
