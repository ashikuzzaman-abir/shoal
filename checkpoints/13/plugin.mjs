// A small validator for the shoal-toolkit plugin and the marketplace that
// lists it (docs/specs/plugin.md), used by checkpoint 13. It covers only
// the rules and keys the book uses, from the plugin manifest, components
// and marketplace reference pages of the Claude Code documentation as
// checked on 2026-11-30 (Claude Code 2.1.332); it is not a copy of any
// published schema. `claude plugin validate --strict` is the authoritative
// check, and checkpoint 13 runs it with --live.
//
// Pure rules take parsed JSON or text and return problems as plain
// sentences: reservedName, checkManifest, checkPaths, checkHooksFile,
// checkPluginWiring, checkPluginAgent, checkMarketplace. checkManifestDir,
// checkComponents and checkPluginDir read a plugin folder.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { checkSkillDir, splitFrontmatter } from '../09/frontmatter.mjs';
import { REQUIRED, matcherMatches } from '../10/wiring.mjs';
import {
  AGENT_KEYS,
  AGENT_NAME,
  checkAgentText,
  checkBrief,
  checkReadOnly,
} from '../11/agent.mjs';
import { parseMcpConfig, vetConfig } from '../12/mcp-config.mjs';

export const PLUGIN_NAME = 'shoal-toolkit';
export const PLUGIN_DIR = `plugins/${PLUGIN_NAME}`;
export const MANIFEST = '.claude-plugin/plugin.json';
export const MARKETPLACE = '.claude-plugin/marketplace.json';
export const PLUGIN_ROOT_VAR = '${CLAUDE_PLUGIN_ROOT}';

// Top-level plugin.json keys the manifest reference lists. Claude Code
// strips any other key; `claude plugin validate` warns, and --strict fails.
export const MANIFEST_KEYS = [
  '$schema',
  'name',
  'displayName',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
  'metadata',
  'icon',
  'documentationUrl',
  'supportUrl',
  'privacyPolicyUrl',
  'termsOfServiceUrl',
  'defaultEnabled',
  'engines',
  'dependencies',
  'network',
  'userConfig',
  'types',
  'channels',
  'skills',
  'commands',
  'agents',
  'hooks',
  'mcpServers',
  'lspServers',
  'outputStyles',
  'workflows',
  'experimental',
];

// Keys whose value may be a path (or a list of paths) to a component.
export const COMPONENT_KEYS = [
  'skills',
  'commands',
  'agents',
  'hooks',
  'mcpServers',
  'lspServers',
  'outputStyles',
  'workflows',
];

// Frontmatter keys Claude Code ignores in a plugin's agent files: an agent
// cannot bring its own hooks, servers or permission mode in a plugin.
export const IGNORED_AGENT_KEYS = ['permissionMode', 'hooks', 'mcpServers', 'initialPrompt'];

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const MARKET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const filled = (v) => typeof v === 'string' && v.trim() !== '';

// Marketplace names the reference reserves (outside Anthropic's own repos).
export const RESERVED_MARKETPLACES = [
  'claude-code-marketplace',
  'claude-code-plugins',
  'claude-plugins-official',
  'anthropic-marketplace',
  'anthropic-plugins',
  'agent-skills',
  'anthropic-agent-skills',
  'life-sciences',
  'knowledge-work-plugins',
  'claude-for-legal',
  'claude-for-financial-services',
  'financial-services-plugins',
  'first-party-plugins',
  'claude-tag-plugins',
  'claude-community',
  'claude-plugins-community',
  'healthcare',
  'anthropic-plugin-directory',
  'claude-plugin-directory',
  'inline',
  'builtin',
  'skills-dir',
  'synced',
  'claude-plugin-test',
];

export function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^\uFEFF/, '')) };
  } catch (err) {
    return { ok: false, error: `not valid JSON (${String(err.message).split('\n')[0]})` };
  }
}

// Why a plugin name passes as one of Anthropic's own, or null. Case is
// ignored and any run of separators counts as one hyphen.
export function reservedName(name) {
  const words = String(name)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const joined = words.join('-');
  if (/^(claude|anthropic|anthropics|cc-plugin)-/.test(joined)) {
    return 'starts with a reserved prefix';
  }
  if (['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods'].includes(joined)) {
    return 'is a reserved name';
  }
  const brand = words.some((w) => ['claude', 'anthropic', 'anthropics'].includes(w));
  if (brand && words.includes('official')) return 'puts official beside a brand name';
  if (brand) return 'reads as one of Anthropic\'s own (a warning that --strict fails)';
  return null;
}

// Problems in a parsed plugin.json.
export function checkManifest(m) {
  if (!isObject(m)) return ['plugin.json is not a JSON object'];
  const problems = [];
  if (!filled(m.name)) problems.push('name is missing');
  else {
    if (!KEBAB.test(m.name)) problems.push(`name "${m.name}" is not kebab-case`);
    const why = reservedName(m.name);
    if (why) problems.push(`name "${m.name}" ${why}`);
  }
  if (!filled(m.version)) problems.push('version is missing');
  else if (!SEMVER.test(m.version)) {
    problems.push(`version "${m.version}" is not MAJOR.MINOR.PATCH`);
  }
  if (!filled(m.description)) problems.push('description is missing');
  if (!isObject(m.author) || !filled(m.author.name)) {
    problems.push('author is missing or has no name ({ "name": ... })');
  }
  if (!filled(m.license)) problems.push('license is missing (an SPDX id such as MIT)');
  if (m.homepage !== undefined) {
    try {
      new URL(m.homepage);
    } catch {
      problems.push(`homepage "${m.homepage}" is not a URL`);
    }
  }
  for (const key of Object.keys(m)) {
    if (!MANIFEST_KEYS.includes(key)) {
      problems.push(`unknown key "${key}" (Claude Code strips it; --strict fails on it)`);
    }
  }
  return problems;
}

// Every path a manifest gives for a component: [{ key, path }]. Inline
// objects (hooks, servers, a commands map) are not paths and are skipped.
export function componentPaths(m) {
  const out = [];
  if (!isObject(m)) return out;
  for (const key of COMPONENT_KEYS) {
    const value = m[key];
    const items = Array.isArray(value) ? value : value === undefined ? [] : [value];
    for (const item of items) {
      if (typeof item === 'string') out.push({ key, path: item });
    }
  }
  return out;
}

function inside(dir, full) {
  const rel = relative(dir, full);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

// Problems with the component paths of a manifest, against the folder.
export function checkPaths(m, pluginDir) {
  const problems = [];
  for (const { key, path } of componentPaths(m)) {
    if (key === 'skills' && (path === '.' || path === './')) continue;
    if (key === 'mcpServers' && /^https:\/\//.test(path)) continue;
    if (!path.startsWith('./')) {
      problems.push(`${key}: "${path}" does not start with ./`);
      continue;
    }
    if (path.split(/[\\/]/).includes('..')) {
      problems.push(`${key}: "${path}" contains ..`);
      continue;
    }
    const full = normalize(join(pluginDir, path));
    if (!inside(pluginDir, full)) {
      problems.push(`${key}: "${path}" escapes the plugin folder`);
    } else if (!existsSync(full)) {
      problems.push(`${key}: "${path}" does not exist`);
    } else if (key === 'agents' && !(statSync(full).isFile() && path.endsWith('.md'))) {
      problems.push(`agents: "${path}" is not a .md file`);
    } else if (key === 'skills' && !statSync(full).isDirectory()) {
      problems.push(`skills: "${path}" is not a folder`);
    }
  }
  return problems;
}

function handlerText(handler) {
  if (!isObject(handler)) return '';
  const args = Array.isArray(handler.args) ? handler.args.join(' ') : '';
  return `${handler.command ?? ''} ${args}`.split('\\').join('/');
}

// Every handler in a hooks event map: [{ event, matcher, handler }].
export function hookHandlers(events) {
  const out = [];
  if (!isObject(events)) return out;
  for (const [event, groups] of Object.entries(events)) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const handler of Array.isArray(group?.hooks) ? group.hooks : []) {
        out.push({ event, matcher: group.matcher, handler });
      }
    }
  }
  return out;
}

// Problems in a parsed hooks/hooks.json. Files the handlers name through
// ${CLAUDE_PLUGIN_ROOT} must exist when `pluginDir` is given.
export function checkHooksFile(obj, pluginDir) {
  if (!isObject(obj) || !('hooks' in obj)) {
    return ['hooks.json has no top-level "hooks" wrapper around the event map'];
  }
  if (!isObject(obj.hooks)) return ['"hooks" in hooks.json is not an object of events'];
  const problems = [];
  for (const [event, groups] of Object.entries(obj.hooks)) {
    if (!Array.isArray(groups)) problems.push(`${event} is not a list of matcher groups`);
  }
  for (const { event, handler } of hookHandlers(obj.hooks)) {
    const text = handlerText(handler);
    if (!isObject(handler) || handler.type !== 'command') {
      problems.push(`${event}: a handler is not of type "command"`);
      continue;
    }
    if (/(^|[\s"'/$}])\.claude\/hooks\//.test(text) || /CLAUDE_PROJECT_DIR\}?\/\.claude/.test(text)) {
      problems.push(`${event}: "${text.trim()}" points into the project's .claude/`);
    }
    for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^\s"']+)/g)) {
      if (pluginDir && !existsSync(join(pluginDir, m[1]))) {
        problems.push(`${event}: ${m[0]} does not exist in the plugin`);
      }
    }
    const scripts = text.match(/[^\s"']+\.(mjs|cjs|js)\b/g) ?? [];
    for (const script of scripts) {
      if (!script.startsWith(PLUGIN_ROOT_VAR)) {
        problems.push(`${event}: ${script} does not start at ${PLUGIN_ROOT_VAR}`);
      }
    }
  }
  return problems;
}

// The three Chapter 10 hooks, wired from the plugin's own copies.
export function checkPluginWiring(events) {
  const problems = [];
  const details = [];
  const all = hookHandlers(events);
  for (const need of REQUIRED) {
    const wired = all.filter(
      (h) => h.event === need.event && handlerText(h.handler).includes(`/${need.script}`),
    );
    if (wired.length === 0) {
      problems.push(`${need.script} is not wired to ${need.event}`);
      continue;
    }
    const anchored = wired.some((h) => handlerText(h.handler).includes(PLUGIN_ROOT_VAR));
    if (!anchored) problems.push(`${need.script}: its path does not start at ${PLUGIN_ROOT_VAR}`);
    const missing = need.tools.filter((t) => !wired.some((h) => matcherMatches(h.matcher, t)));
    if (missing.length > 0) {
      problems.push(`${need.script}: its matcher does not cover ${missing.join(', ')}`);
    }
    if (anchored && missing.length === 0) details.push(need.event);
  }
  return { problems, details };
}

// Problems in one agent file of the plugin. The reviewer must also pass
// the Chapter 11 rules.
export function checkPluginAgent(text, fileName) {
  const split = splitFrontmatter(text);
  if (!split.ok) return [split.error];
  const { data, body } = split;
  const problems = [];
  for (const key of IGNORED_AGENT_KEYS) {
    if (data[key] !== undefined) {
      problems.push(`${key} is set, and Claude Code ignores it in a plugin agent`);
    }
  }
  const base = fileName.replace(/\.md$/, '');
  if (base === AGENT_NAME) {
    const text2 = checkAgentText(text);
    problems.push(...text2.problems);
    if (text2.data) {
      problems.push(...checkReadOnly(text2.data).problems, ...checkBrief(text2.body).problems);
    }
    return problems;
  }
  for (const key of Object.keys(data)) {
    if (!AGENT_KEYS.includes(key)) problems.push(`unknown frontmatter key "${key}"`);
  }
  if (!filled(data.name)) problems.push('name is missing');
  if (!filled(data.description)) problems.push('description is missing');
  if (body.trim() === '') problems.push('the body (the system prompt) is empty');
  return problems;
}

function dirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

function mdFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => relative(dir, join(d.parentPath ?? d.path, d.name)).split('\\').join('/'))
    .sort();
}

// Reads and checks .claude-plugin/plugin.json. Returns { ok, problems,
// manifest }.
export function checkManifestDir(pluginDir) {
  const file = join(pluginDir, MANIFEST);
  if (!existsSync(file)) {
    return { ok: false, problems: [`there is no ${MANIFEST}`], manifest: null, missing: true };
  }
  const parsed = parseJson(readFileSync(file, 'utf8'));
  if (!parsed.ok) return { ok: false, problems: [`${MANIFEST} is ${parsed.error}`], manifest: null };
  const problems = checkManifest(parsed.value);
  if (existsSync(join(pluginDir, '.claude-plugin'))) {
    const misplaced = readdirSync(join(pluginDir, '.claude-plugin')).filter((f) =>
      ['skills', 'agents', 'hooks', 'commands', '.mcp.json'].includes(f),
    );
    for (const f of misplaced) {
      problems.push(`.claude-plugin/${f}: components go at the plugin root, not in .claude-plugin/`);
    }
  }
  return { ok: problems.length === 0, problems, manifest: parsed.value };
}

// Reads the components of a plugin folder and checks each one. Returns
// { ok, problems, parts: { skills, agents, hooks, servers }, events, mcp }.
export function checkComponents(pluginDir, manifest = null) {
  const problems = [];
  const m = isObject(manifest) ? manifest : {};
  problems.push(...checkPaths(m, pluginDir));
  if (existsSync(join(pluginDir, 'CLAUDE.md'))) {
    problems.push('CLAUDE.md at the plugin root: Claude Code does not load it from a plugin');
  }

  const skills = dirs(join(pluginDir, 'skills'));
  for (const name of skills) {
    const result = checkSkillDir(pluginDir, name, { kind: 'skills' });
    for (const p of result.problems) problems.push(`skills/${name}: ${p}`);
  }

  const agentsKey = Array.isArray(m.agents) ? m.agents : typeof m.agents === 'string' ? [m.agents] : null;
  const agentFiles = agentsKey
    ? agentsKey.map((p) => p.replace(/^\.\//, '')).filter((p) => existsSync(join(pluginDir, p)))
    : mdFiles(join(pluginDir, 'agents')).map((f) => `agents/${f}`);
  const agents = [];
  for (const rel of agentFiles) {
    const name = rel.split('/').pop();
    agents.push(name.replace(/\.md$/, ''));
    const text = readFileSync(join(pluginDir, rel), 'utf8');
    for (const p of checkPluginAgent(text, name)) problems.push(`${rel}: ${p}`);
  }

  let events = null;
  const hooksFile = join(pluginDir, 'hooks', 'hooks.json');
  if (existsSync(hooksFile)) {
    const parsed = parseJson(readFileSync(hooksFile, 'utf8'));
    if (!parsed.ok) problems.push(`hooks/hooks.json is ${parsed.error}`);
    else {
      problems.push(...checkHooksFile(parsed.value, pluginDir).map((p) => `hooks/hooks.json: ${p}`));
      if (isObject(parsed.value.hooks)) events = parsed.value.hooks;
    }
  }

  let mcp = null;
  const mcpFile = join(pluginDir, '.mcp.json');
  if (existsSync(mcpFile)) {
    const parsed = parseMcpConfig(readFileSync(mcpFile, 'utf8'));
    if (!parsed.ok) problems.push(`.mcp.json is ${parsed.error}`);
    else {
      mcp = parsed.value;
      const vet = vetConfig(parsed.value);
      problems.push(...vet.problems.map((p) => `.mcp.json: ${p}`));
      problems.push(...vet.findings.map((f) => `.mcp.json: ${f.id}: ${f.detail}`));
    }
  }
  const hooks = hookHandlers(events)
    .map((h) => (handlerText(h.handler).match(/([\w.-]+\.(mjs|cjs|js))\b/) ?? [])[1])
    .filter(Boolean);
  const servers = mcp && isObject(mcp.mcpServers) ? Object.keys(mcp.mcpServers) : [];
  return {
    ok: problems.length === 0,
    problems,
    parts: { skills, agents, hooks: [...new Set(hooks)], servers },
    events,
    mcp,
  };
}

// What docs/specs/plugin.md says the toolkit must carry, at least.
export const REQUIRED_SKILLS = ['add-endpoint', 'release-notes'];

export function checkRequired(components) {
  const problems = [];
  const { parts, events, mcp } = components;
  for (const skill of REQUIRED_SKILLS) {
    if (!parts.skills.includes(skill)) problems.push(`skills/${skill}/ is missing`);
  }
  if (!parts.agents.includes(AGENT_NAME)) problems.push(`agents/${AGENT_NAME}.md is missing`);
  if (events === null) problems.push('hooks/hooks.json is missing');
  else problems.push(...checkPluginWiring(events).problems);
  if (mcp === null) problems.push('.mcp.json is missing');
  else {
    const vet = vetConfig(mcp);
    if (vet.own.length === 0) {
      problems.push(".mcp.json has no entry that starts Shoal's server with node");
    }
    for (const name of vet.own) {
      const args = mcp.mcpServers[name].args ?? [];
      if (!args.some((a) => /^\$\{CLAUDE_PROJECT_DIR(:-[^}]*)?\}\//.test(String(a)))) {
        problems.push(
          `.mcp.json: ${name} does not start the server from \${CLAUDE_PROJECT_DIR}/, so ` +
            'it depends on the folder Claude Code was opened in',
        );
      }
    }
  }
  return problems;
}

// Everything at once, for a plugin folder: { ok, problems, parts }.
export function checkPluginDir(pluginDir) {
  const manifest = checkManifestDir(pluginDir);
  if (manifest.missing) return { ok: false, problems: manifest.problems, parts: null };
  const components = checkComponents(pluginDir, manifest.manifest);
  const problems = [...manifest.problems, ...components.problems];
  if (manifest.manifest?.name !== undefined && manifest.manifest.name !== PLUGIN_NAME) {
    problems.push(`name is "${manifest.manifest.name}", not "${PLUGIN_NAME}"`);
  }
  problems.push(...checkRequired(components));
  return { ok: problems.length === 0, problems, parts: components.parts };
}

const MARKET_KEYS = [
  '$schema',
  'name',
  'owner',
  'plugins',
  'description',
  'version',
  'metadata',
  'forceRemoveDeletedPlugins',
  'allowCrossMarketplaceDependenciesOn',
  'renames',
];
const ENTRY_KEYS = [
  'source',
  'category',
  'tags',
  'strict',
  'relevance',
  'headers',
  'headersHelper',
  ...MANIFEST_KEYS.filter(
    (k) =>
      !['icon', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl'].includes(k),
  ),
];

// Why a marketplace name is refused, or null.
export function marketplaceNameProblem(name) {
  if (!filled(name)) return 'name is missing';
  if (!MARKET_NAME.test(name) || name.includes('..')) {
    return `name "${name}" may use only letters, digits, ".", "_" and "-", starting with a letter or digit`;
  }
  const spelled = name.toLowerCase().replace(/\.$/, '').replace(/[^a-z0-9_]/g, '-');
  if (RESERVED_MARKETPLACES.includes(spelled)) return `name "${name}" is reserved`;
  if (/claude|anthropic/i.test(name)) {
    return `name "${name}" reads as an official Anthropic or Claude marketplace`;
  }
  return null;
}

// Problems in a parsed marketplace.json at `root`, which must list the
// plugin `pluginName` with a relative source that holds its manifest.
export function checkMarketplace(obj, root, pluginName = PLUGIN_NAME) {
  if (!isObject(obj)) return { problems: ['marketplace.json is not a JSON object'], entry: null };
  const problems = [];
  const nameProblem = marketplaceNameProblem(obj.name);
  if (nameProblem) problems.push(nameProblem);
  if (!isObject(obj.owner) || !filled(obj.owner.name)) problems.push('owner has no name');
  if (!filled(obj.description) && !filled(obj.metadata?.description)) {
    problems.push('description is missing (claude plugin validate warns; --strict fails)');
  }
  for (const key of Object.keys(obj)) {
    if (!MARKET_KEYS.includes(key)) problems.push(`unknown key "${key}"`);
  }
  if (!Array.isArray(obj.plugins)) {
    problems.push('plugins is not a list');
    return { problems, entry: null };
  }
  const names = obj.plugins.map((p) => p?.name);
  const dup = names.filter((n, i) => n !== undefined && names.indexOf(n) !== i);
  for (const d of new Set(dup)) problems.push(`plugin "${d}" is listed twice`);
  const entry = obj.plugins.find((p) => isObject(p) && p.name === pluginName) ?? null;
  if (entry === null) {
    problems.push(`no entry for "${pluginName}"`);
    return { problems, entry: null };
  }
  for (const key of Object.keys(entry)) {
    if (!ENTRY_KEYS.includes(key)) problems.push(`${pluginName}: unknown key "${key}"`);
  }
  const source = entry.source;
  if (typeof source !== 'string') {
    problems.push(`${pluginName}: source is not a relative path inside this repository`);
    return { problems, entry };
  }
  if (!source.startsWith('./')) problems.push(`${pluginName}: source "${source}" does not start with ./`);
  else if (source.split(/[\\/]/).includes('..')) problems.push(`${pluginName}: source contains ..`);
  else if (source.includes('\\')) problems.push(`${pluginName}: source uses a backslash`);
  else {
    const dir = normalize(join(root, source));
    if (!inside(root, dir)) problems.push(`${pluginName}: source escapes the repository`);
    else if (!existsSync(join(dir, MANIFEST))) {
      problems.push(`${pluginName}: ${source} has no ${MANIFEST}`);
    } else {
      const m = parseJson(readFileSync(join(dir, MANIFEST), 'utf8'));
      if (m.ok && isObject(m.value)) {
        if (m.value.name !== pluginName) {
          problems.push(`${pluginName}: the plugin there is named "${m.value.name}"`);
        }
        if (entry.version !== undefined && m.value.version !== undefined) {
          problems.push(`${pluginName}: version is set in the entry and in plugin.json; keep one`);
        }
      }
    }
  }
  return { problems, entry };
}
