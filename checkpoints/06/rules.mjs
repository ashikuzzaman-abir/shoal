// A small model of Claude Code's permission rules, for checkpoint 06 and
// the labs. It parses rules written as `Tool` or `Tool(specifier)` and
// decides a sample call the way the documented precedence says: deny
// rules first, then ask, then allow; the first match wins and a more
// specific rule does not change that order. When no rule matches, the
// result is 'none': the permission mode decides, not a rule.
//
// This is a simplification, and checkpoint 06 says so. What it models:
//
// - Bash: the whole command text, with `*` standing for any text, a
//   trailing ` *` (or `:*`) also matching the bare command, and compound
//   commands split on && || ; | & and newlines outside quotes. A deny or
//   ask rule applies when any part matches; an allow rule only when every
//   part is allowed. PowerShell rules are read the same way.
// - Read and Edit: gitignore-style paths relative to the project root.
//   A name with no slash matches at any depth; `dir/**` matches at any
//   depth in a deny or ask rule and only at the root in an allow rule;
//   `/x` and `./x` are anchored at the root. A Read deny rule also stops
//   an Edit of the same path.
// - WebFetch: `domain:host`, with `*.` for subdomains and `*` for all.
// - Bare tool names, and tool-name globs in deny and ask rules.
//
// What it leaves out: wrappers such as `timeout`, environment-variable
// prefixes, read-only commands that need no rule, redirection targets,
// the best-effort use of Read rules for shell commands such as `cat`,
// `!` negation, symlinks and paths outside the project. Calls are plain
// objects: { tool: 'Bash', command }, { tool: 'Read' | 'Edit', path },
// { tool: 'WebFetch', url }, or { tool } for any other tool.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.

export const DECISIONS = ['deny', 'ask', 'allow', 'none'];

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const PATH_TOOLS = new Set(['Read', 'Edit']);

// Tools a rule may name. mcp__<server>__<tool> names are accepted too.
export const KNOWN_TOOLS = [
  'Agent',
  'Bash',
  'Edit',
  'Glob',
  'Grep',
  'NotebookEdit',
  'PowerShell',
  'Read',
  'Skill',
  'WebFetch',
  'WebSearch',
  'Write',
];

// Parses one rule. Returns { ok: true, tool, specifier } (specifier is
// null for a bare tool name) or { ok: false, error }.
export function parseRule(text) {
  if (typeof text !== 'string') {
    return { ok: false, error: 'a rule must be a string' };
  }
  const rule = text.trim();
  if (rule === '' || rule !== text) {
    return { ok: false, error: `"${text}" has leading or trailing space` };
  }
  const open = rule.indexOf('(');
  if (open === -1) {
    if (rule.includes(')')) {
      return { ok: false, error: `"${text}" has a ")" with no "("` };
    }
    return checkTool(rule, null, text);
  }
  if (!rule.endsWith(')')) {
    return { ok: false, error: `"${text}" must end at its closing ")"` };
  }
  const tool = rule.slice(0, open);
  const specifier = rule.slice(open + 1, -1);
  if (specifier.trim() === '') {
    return { ok: false, error: `"${text}" has an empty specifier` };
  }
  return checkTool(tool, specifier, text);
}

function checkTool(tool, specifier, text) {
  if (!/^[A-Za-z0-9_*-]+$/.test(tool)) {
    return { ok: false, error: `"${text}" does not start with a tool name` };
  }
  const known =
    KNOWN_TOOLS.includes(tool) || tool.startsWith('mcp__') || tool.includes('*');
  if (!known) {
    return { ok: false, error: `"${text}" names no known tool (${tool})` };
  }
  return { ok: true, tool, specifier };
}

// --- shell commands ---------------------------------------------------

// Splits a command on the shell operators Claude Code recognises,
// outside single and double quotes. Empty parts are dropped.
export function splitCommand(command) {
  const parts = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === '&&' || two === '||' || two === '|&') {
      parts.push(current);
      current = '';
      i += 1;
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '\n') {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// True when one simple command matches a Bash or PowerShell specifier.
export function matchCommand(specifier, command) {
  let pattern = specifier;
  if (pattern.endsWith(':*')) pattern = `${pattern.slice(0, -2)} *`;
  if (pattern === '*') return true;
  if (!pattern.includes('*')) return command === pattern;
  const stars = pattern.split('*').length - 1;
  if (stars === 1 && pattern.endsWith(' *')) {
    if (command === pattern.slice(0, -2)) return true;
  }
  const source = pattern.split('*').map(escapeRegex).join('[\\s\\S]*');
  return new RegExp(`^${source}$`).test(command);
}

// --- file paths -------------------------------------------------------

// Normalises a project-relative path: forward slashes, no leading "./".
export function normalisePath(path) {
  let p = path.split('\\').join('/');
  while (p.startsWith('./')) p = p.slice(2);
  return p.replace(/\/+$/, '');
}

function globToRegex(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          out += '(?:[^/]*/)*';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else {
      out += escapeRegex(ch);
    }
  }
  return new RegExp(`^${out}$`);
}

// True when a Read or Edit specifier matches a project-relative path.
// `kind` is 'allow', 'ask' or 'deny' (it changes how `dir/**` anchors).
export function matchPath(specifier, path, kind) {
  if (specifier.startsWith('!')) return false;
  if (specifier.startsWith('//') || specifier.startsWith('~')) return false;
  const target = normalisePath(path);
  let pattern = specifier;
  let anchored;
  if (pattern.startsWith('./')) {
    pattern = pattern.slice(2);
    anchored = true;
  } else if (pattern.startsWith('/')) {
    pattern = pattern.slice(1);
    anchored = true;
  } else {
    const body = pattern.replace(/\/+$/, '');
    if (!body.includes('/')) anchored = false;
    else if (/^[^/]+\/\*\*$/.test(body)) anchored = kind === 'allow';
    else anchored = true;
  }
  pattern = pattern.replace(/\/+$/, '');
  if (pattern === '') return false;
  const regex = globToRegex(anchored ? pattern : `**/${pattern}`);
  // gitignore: a pattern that names a folder also covers what is in it.
  const segments = target.split('/');
  for (let n = segments.length; n >= 1; n -= 1) {
    if (regex.test(segments.slice(0, n).join('/'))) return true;
  }
  return false;
}

// --- web fetches ------------------------------------------------------

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

export function matchDomain(specifier, url) {
  if (!specifier.startsWith('domain:')) return false;
  const host = hostOf(url);
  if (host === null) return false;
  const want = specifier.slice('domain:'.length).trim().toLowerCase();
  const rule = want.replace(/\.$/, '');
  if (rule === '*') return true;
  if (rule.startsWith('*.')) return host.endsWith(rule.slice(1));
  const source = rule.split('*').map(escapeRegex).join('[^.]*');
  return new RegExp(`^${source}$`).test(host);
}

// --- one rule against one call ---------------------------------------

function toolMatches(ruleTool, callTool, kind) {
  if (ruleTool === callTool) return true;
  if (!ruleTool.includes('*') || kind === 'allow') return false;
  const source = ruleTool.split('*').map(escapeRegex).join('.*');
  return new RegExp(`^${source}$`).test(callTool);
}

function mcpMatches(rule, callTool) {
  if (!callTool.startsWith('mcp__') || !rule.tool.startsWith('mcp__')) {
    return false;
  }
  if (rule.specifier !== null) return false;
  if (rule.tool === callTool) return true;
  if (rule.tool.includes('*')) {
    // mcp__<server>__<glob>, with a server name that has no wildcard.
    const m = /^mcp__([^*]+?)__(.*)$/.exec(rule.tool);
    if (!m) return false;
    const source = m[2].split('*').map(escapeRegex).join('.*');
    return new RegExp(`^mcp__${escapeRegex(m[1])}__${source}$`).test(callTool);
  }
  return callTool.startsWith(`${rule.tool}__`);
}

// True when `rule` (parsed) covers the whole of `call`, or for a shell
// call, the one simple command given in `part`.
function matchOne(rule, call, kind, part) {
  if (mcpMatches(rule, call.tool)) return true;
  if (!toolMatches(rule.tool, call.tool, kind)) return false;
  if (rule.specifier === null) return true;
  if (SHELL_TOOLS.has(call.tool)) return matchCommand(rule.specifier, part);
  if (PATH_TOOLS.has(call.tool)) {
    return typeof call.path === 'string' && matchPath(rule.specifier, call.path, kind);
  }
  if (call.tool === 'WebFetch') {
    return typeof call.url === 'string' && matchDomain(rule.specifier, call.url);
  }
  return rule.specifier === '*';
}

function parsedList(rules) {
  return (Array.isArray(rules) ? rules : [])
    .map((text) => ({ text, parsed: parseRule(text) }))
    .filter((r) => r.parsed.ok);
}

// The first rule in `list` that matches the call, or null. For a shell
// call, deny and ask match when any part does, allow when every part is
// covered by some allow rule (the first one found is reported).
function firstMatch(list, call, kind) {
  if (SHELL_TOOLS.has(call.tool)) {
    const parts = splitCommand(call.command ?? '');
    if (parts.length === 0) return null;
    if (kind === 'allow') {
      let first = null;
      for (const part of parts) {
        const hit = list.find((r) => matchOne(r.parsed, call, kind, part));
        if (!hit) return null;
        first ??= hit;
      }
      return first;
    }
    for (const part of parts) {
      const hit = list.find((r) => matchOne(r.parsed, call, kind, part));
      if (hit) return hit;
    }
    return null;
  }
  return list.find((r) => matchOne(r.parsed, call, kind, null)) ?? null;
}

// Decides a call against { allow, ask, deny }. Returns
// { decision: 'deny' | 'ask' | 'allow' | 'none', rule }.
export function decide(permissions, call) {
  const p = permissions ?? {};
  const deny = parsedList(p.deny);
  // A Read deny rule also stops the Edit tool on the same path.
  const denyFor =
    call.tool === 'Edit'
      ? [
          ...deny,
          ...deny
            .filter((r) => r.parsed.tool === 'Read' && r.parsed.specifier !== null)
            .map((r) => ({ ...r, parsed: { ...r.parsed, tool: 'Edit' } })),
        ]
      : deny;
  const order = [
    ['deny', denyFor],
    ['ask', parsedList(p.ask)],
    ['allow', parsedList(p.allow)],
  ];
  for (const [kind, list] of order) {
    const hit = firstMatch(list, call, kind);
    if (hit) return { decision: kind, rule: hit.text };
  }
  return { decision: 'none', rule: null };
}

// Merges the permissions of several settings objects (lists combine).
export function mergePermissions(...settings) {
  const out = { allow: [], ask: [], deny: [] };
  for (const s of settings) {
    const p = s?.permissions;
    if (!p || typeof p !== 'object') continue;
    for (const key of ['allow', 'ask', 'deny']) {
      if (Array.isArray(p[key])) out[key].push(...p[key]);
    }
  }
  return out;
}

// --- rules that grant too much ----------------------------------------

// Programs that run whatever they are given. A wildcard after one of
// these lets the agent run anything without asking.
const RUNNERS = [
  'bash',
  'cmd',
  'deno',
  'env',
  'eval',
  'node',
  'npm exec',
  'npm run',
  'npx',
  'pnpm',
  'powershell',
  'pwsh',
  'py',
  'python',
  'python3',
  'sh',
  'sudo',
  'xargs',
  'yarn',
];

// Returns why an allow rule grants too much, or null when it is narrow.
export function overBroadAllow(text) {
  const rule = parseRule(text);
  if (!rule.ok) return null;
  const { tool, specifier } = rule;
  if (SHELL_TOOLS.has(tool)) {
    if (specifier === null || specifier === '*' || specifier === ':*') {
      return `${text} allows every command`;
    }
    const star = specifier.replace(/:\*$/, ' *').indexOf('*');
    if (star === -1) return null;
    const prefix = specifier.slice(0, star).trim();
    const words = prefix === '' ? [] : prefix.split(/\s+/);
    if (words.length < 2) {
      const what = words.length === 0 ? 'any program' : `every ${words[0]} command`;
      return `${text} allows ${what}`;
    }
    if (RUNNERS.includes(words.join(' ').toLowerCase())) {
      return `${text} lets ${words.join(' ')} run anything`;
    }
    return null;
  }
  if (['Edit', 'Write', 'NotebookEdit', 'Read'].includes(tool)) {
    if (specifier === null) return `${text} reaches files outside the project`;
    if (specifier.startsWith('//') || specifier.startsWith('~')) {
      return `${text} reaches files outside the project`;
    }
    return null;
  }
  if (tool === 'WebFetch') {
    if (specifier === null || specifier.trim() === 'domain:*') {
      return `${text} allows every domain`;
    }
    return null;
  }
  return null;
}
