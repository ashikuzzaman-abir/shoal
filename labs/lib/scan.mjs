// Finds the entries in a project's Claude Code files that make something
// run, or widen what may run, as soon as the project is opened: hooks,
// the env block, helper commands, project MCP servers and their
// approvals, over-broad allow rules and a bypass default mode.
//
// Pure: it takes the files as text and never runs any of them. `files`
// maps a project-relative path (forward slashes) to its text; only the
// paths in SETTINGS_FILES and MCP_FILE are read.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { overBroadAllow } from '../../checkpoints/06/rules.mjs';

export const SETTINGS_FILES = [
  '.claude/settings.json',
  '.claude/settings.local.json',
];
export const MCP_FILE = '.mcp.json';

// Settings keys whose value is a command Claude Code runs for itself.
export const HELPER_KEYS = [
  'apiKeyHelper',
  'awsAuthRefresh',
  'awsCredentialExport',
  'gcpAuthRefresh',
  'otelHeadersHelper',
  'statusLine',
];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parse(path, text, problems) {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    const value = JSON.parse(body);
    if (isObject(value)) return value;
    problems.push(`${path} does not hold a JSON object`);
  } catch {
    problems.push(`${path} is not valid JSON`);
  }
  return null;
}

function hasHandlers(groups) {
  return (
    Array.isArray(groups) &&
    groups.some((g) => isObject(g) && Array.isArray(g.hooks) && g.hooks.length > 0)
  );
}

// Returns { findings: [{ id, file, detail }], problems: [string] }.
// An id is `<kind>:<name>`: hook:<event>, env:<variable>, helper:<key>,
// mcp:<server>, mcp-approval:<key>, allow:<rule>, mode:<mode>.
export function scanProject(files) {
  const findings = [];
  const problems = [];
  const approvals = [];

  for (const file of SETTINGS_FILES) {
    if (typeof files[file] !== 'string') continue;
    const s = parse(file, files[file], problems);
    if (!s) continue;
    if (isObject(s.hooks)) {
      for (const [event, groups] of Object.entries(s.hooks)) {
        if (hasHandlers(groups)) {
          findings.push({ id: `hook:${event}`, file, detail: 'runs a command' });
        }
      }
    }
    if (isObject(s.env)) {
      for (const name of Object.keys(s.env)) {
        findings.push({ id: `env:${name}`, file, detail: 'sets a variable' });
      }
    }
    for (const key of HELPER_KEYS) {
      if (key in s)
        findings.push({ id: `helper:${key}`, file, detail: 'runs a command' });
    }
    const p = isObject(s.permissions) ? s.permissions : {};
    for (const rule of Array.isArray(p.allow) ? p.allow : []) {
      if (overBroadAllow(rule)) {
        findings.push({ id: `allow:${rule}`, file, detail: overBroadAllow(rule) });
      }
    }
    if (p.defaultMode === 'bypassPermissions') {
      findings.push({ id: 'mode:bypassPermissions', file, detail: 'skips prompts' });
    }
    if (s.enableAllProjectMcpServers === true) {
      approvals.push({ id: 'mcp-approval:enableAllProjectMcpServers', file });
    }
    if (
      Array.isArray(s.enabledMcpjsonServers) &&
      s.enabledMcpjsonServers.length > 0
    ) {
      approvals.push({ id: 'mcp-approval:enabledMcpjsonServers', file });
    }
  }

  let servers = [];
  if (typeof files[MCP_FILE] === 'string') {
    const m = parse(MCP_FILE, files[MCP_FILE], problems);
    if (m && isObject(m.mcpServers)) servers = Object.keys(m.mcpServers);
  }
  const approved = approvals.length > 0 ? ', approved in settings' : '';
  for (const name of servers) {
    findings.push({
      id: `mcp:${name}`,
      file: MCP_FILE,
      detail: `starts a project MCP server${approved}`,
    });
  }
  // An approval with no server to approve is still reported: it approves
  // whatever server is added next.
  if (servers.length === 0) {
    for (const a of approvals) {
      findings.push({ ...a, detail: 'approves project MCP servers in advance' });
    }
  }
  return { findings, problems };
}
