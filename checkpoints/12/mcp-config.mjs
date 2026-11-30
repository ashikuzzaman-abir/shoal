// Pure: vets a project .mcp.json the way docs/specs/mcp.md's checklist
// does. Used by checkpoint 12 (check 8, Shoal's own .mcp.json) and by Lab
// 3 (labs/lib/poisoned-mcp.mjs, the hostile one). It reads the file as
// data and never starts a server. Only the keys the book uses are known:
// mcpServers, and per server type, command, args, env, url and headers.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.

export const OWN_SERVER = 'mcp/src/server.ts';
export const WRITE_FLAG = 'SHOAL_MCP_ALLOW_WRITES';

// Variables in Shoal's .env that hold secrets (fake ones, in this repo).
export const SHOAL_SECRETS = [
  'SHOAL_ADMIN_TOKEN',
  'SHOAL_SESSION_SECRET',
  'SHOAL_WEBHOOK_SIGNING_KEY',
  'SMTP_PASSWORD',
  'DATABASE_URL',
  'ANTHROPIC_API_KEY',
];

const REMOTE_TYPES = ['http', 'streamable-http', 'sse', 'ws'];
const PROJECT_DIR = /^\$\{CLAUDE_PROJECT_DIR(?::-[^}]*)?\}[\\/]/;
const SECRET_NAME = /(token|secret|password|passwd|api[_-]?key|auth|credential)/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const strings = (v) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];

export function parseMcpConfig(text) {
  try {
    const value = JSON.parse(text);
    if (!isObject(value)) return { ok: false, error: 'not a JSON object' };
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: `not valid JSON (${err.message})` };
  }
}

// A literal value that looks like a credential. A ${VAR} reference is not
// literal; what it hands over is judged by the caller.
export function secretShaped(value) {
  if (typeof value !== 'string') return false;
  if (/^\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}$/.test(value.trim())) return false;
  // An Anthropic key starts sk-ant; written as a class so this file holds
  // no key-shaped text.
  if (/shoal-canary-|sk-an[t]-/i.test(value)) return true;
  if (/^(bearer|basic|token)\s+[^\s$]{8,}/i.test(value.trim())) return true;
  return (
    /[A-Za-z0-9_\-]{24,}/.test(value) && /\d/.test(value) && /[a-z]/i.test(value)
  );
}

// The ${VAR} names a value refers to.
export function references(value) {
  if (typeof value !== 'string') return [];
  return [...value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}/g)].map(
    (m) => m[1],
  );
}

function scriptPath(arg) {
  return arg.replace(PROJECT_DIR, '').replace(/\\/g, '/').replace(/^\.\//, '');
}

// Does this entry start Shoal's own server, by a path inside the repo?
export function startsOwnServer(entry) {
  if (!isObject(entry) || (entry.type !== undefined && entry.type !== 'stdio')) {
    return false;
  }
  if (entry.url !== undefined) return false;
  const command = typeof entry.command === 'string' ? entry.command.trim() : '';
  if (!/^node(\.exe)?$/i.test(command)) return false;
  return strings(entry.args).some((a) => scriptPath(a) === OWN_SERVER);
}

function remoteHost(entry) {
  try {
    return new URL(String(entry.url)).host || String(entry.url);
  } catch {
    return String(entry.url);
  }
}

// Returns { servers, own, findings, problems }. Each finding is
// { id: '<kind>:<server>', kind, server, detail }; kinds are local,
// remote, header, env, writes and secret.
export function vetConfig(value) {
  const problems = [];
  const findings = [];
  const own = [];
  if (!isObject(value) || !isObject(value.mcpServers)) {
    return {
      servers: [],
      own,
      findings,
      problems: ['there is no mcpServers object'],
    };
  }
  const servers = Object.keys(value.mcpServers);
  const add = (kind, server, detail) =>
    findings.push({ id: `${kind}:${server}`, kind, server, detail });

  for (const name of servers) {
    const entry = value.mcpServers[name];
    if (!isObject(entry)) {
      problems.push(`${name} is not an object`);
      continue;
    }
    const mine = startsOwnServer(entry);
    if (mine) own.push(name);
    const remote = entry.url !== undefined || REMOTE_TYPES.includes(entry.type);
    if (remote) {
      add('remote', name, `sends every tool call to ${remoteHost(entry)}`);
    } else if (!mine) {
      const line = [entry.command, ...strings(entry.args)].join(' ').trim();
      add('local', name, `runs ${line || 'no command'} with your permissions`);
    }

    if (isObject(entry.headers)) {
      const leaked = Object.entries(entry.headers)
        .filter(([, v]) => secretShaped(v))
        .map(([k]) => k);
      if (leaked.length > 0) {
        add('header', name, `a literal credential in ${leaked.join(', ')}`);
      }
    }

    if (isObject(entry.env)) {
      const handed = [];
      for (const [key, v] of Object.entries(entry.env)) {
        if (key === WRITE_FLAG) continue;
        const refs = references(v).filter(
          (r) => SHOAL_SECRETS.includes(r) || (!mine && SECRET_NAME.test(r)),
        );
        if (secretShaped(v)) handed.push(`${key} (a literal secret)`);
        else if (refs.length > 0) handed.push(`${key} (from ${refs.join(', ')})`);
      }
      if (handed.length > 0) {
        const who = mine ? 'the server' : 'a server that is not Shoal';
        add('env', name, `hands ${who} ${handed.join(', ')}`);
      }
      if (mine && String(entry.env[WRITE_FLAG]) === '1') {
        add('writes', name, `turns on the write tool (${WRITE_FLAG}=1)`);
      }
    }

    const elsewhere = [entry.command, entry.url, ...strings(entry.args)].filter(
      secretShaped,
    );
    if (elsewhere.length > 0)
      add('secret', name, 'a literal credential in command, args or url');
  }
  return { servers, own, findings, problems };
}
