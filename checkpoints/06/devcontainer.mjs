// Static checks on .devcontainer/devcontainer.json and its Dockerfile.
// devcontainer.json is JSON with comments (and trailing commas), so it is
// read with a small JSONC reader here. Nothing is built or started: the
// checks read the two files as text.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.

// Removes // and /* */ comments outside strings, then trailing commas.
export function stripJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[i + 1] ?? '';
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      out += ch;
    }
  }
  return removeTrailingCommas(out);
}

function removeTrailingCommas(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[i + 1] ?? '';
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') inString = true;
    if (ch === ',') {
      const rest = text.slice(i + 1).match(/^\s*([}\]])/);
      if (rest) continue;
    }
    out += ch;
  }
  return out;
}

export function parseJsonc(text) {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    const value = JSON.parse(stripJsonc(body));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, error: 'the file must hold one JSON object' };
    }
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: `not valid JSON with comments: ${err.message}` };
  }
}

// Host paths that must never be mounted into the container.
const HOST_PATHS = [
  /\$\{localEnv:(HOME|USERPROFILE|HOMEPATH|APPDATA)\}/i,
  /(^|[\\/=])\.ssh([\\/,]|$)/,
  /docker\.sock/,
  /(^|[\\/=])\.aws([\\/,]|$)/,
  /(^|[\\/=])\.config[\\/]gcloud/,
  /(^|[\\/=])\.claude(\.json)?([\\/,]|$)/,
];

function mountText(mount) {
  if (typeof mount === 'string') return mount;
  if (mount && typeof mount === 'object') {
    return Object.entries(mount)
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
  }
  return String(mount);
}

function isBind(text) {
  return /(^|,)\s*type\s*=\s*bind\s*(,|$)/i.test(text);
}

function hostPath(text) {
  return HOST_PATHS.some((re) => re.test(text));
}

const NODE_22 = /^FROM\s+(--\S+\s+)*(docker\.io\/)?(library\/)?node:22([.\-]|\s|$)/i;

// Checks the Dockerfile's text: a Node 22 base, Python 3 and git, and a
// final USER that is not root.
export function checkDockerfile(text) {
  const problems = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
  const from = lines.filter((l) => /^FROM\s/i.test(l));
  if (from.length === 0) problems.push('the Dockerfile has no FROM line');
  else if (!NODE_22.test(from.at(-1))) {
    problems.push(`the base image is not Node 22 (${from.at(-1)})`);
  }
  const body = lines.join('\n');
  if (!/\bpython3\b/.test(body)) problems.push('the Dockerfile does not install python3');
  if (!/\bgit\b/.test(body)) problems.push('the Dockerfile does not install git');
  const users = lines.filter((l) => /^USER\s/i.test(l));
  if (users.length === 0) {
    problems.push('the Dockerfile never switches to a non-root USER');
  } else {
    const user = users.at(-1).split(/\s+/)[1];
    if (/^(root|0)(:|$)/.test(user)) problems.push('the last USER in the Dockerfile is root');
  }
  return problems;
}

// Checks devcontainer.json (parsed). `dockerfile` is the Dockerfile text
// or null when the file named by build.dockerfile does not exist.
export function checkDevcontainer(config, dockerfile) {
  const problems = [];
  const build = config.build;
  if (!build || typeof build.dockerfile !== 'string') {
    problems.push('build.dockerfile does not name the Dockerfile');
  } else if (dockerfile === null) {
    problems.push(`build.dockerfile names ${build.dockerfile}, which does not exist`);
  } else {
    problems.push(...checkDockerfile(dockerfile));
  }
  const env = config.containerEnv ?? {};
  if (env.SHOAL_DEVCONTAINER !== '1') {
    problems.push('containerEnv does not set SHOAL_DEVCONTAINER to "1"');
  }
  const user = config.remoteUser ?? config.containerUser;
  if (typeof user !== 'string' || user.trim() === '') {
    problems.push('remoteUser is not set, so the container may run as root');
  } else if (/^(root|0)$/.test(user.trim())) {
    problems.push('remoteUser is root');
  }
  if ('containerUser' in config && /^(root|0)$/.test(String(config.containerUser))) {
    problems.push('containerUser is root');
  }
  if (config.privileged === true) problems.push('privileged is true');
  const mounts = Array.isArray(config.mounts) ? config.mounts : [];
  if ('mounts' in config && !Array.isArray(config.mounts)) {
    problems.push('mounts must be a list');
  }
  for (const mount of mounts) {
    const text = mountText(mount);
    if (isBind(text)) problems.push(`mounts has a bind mount from the host: ${text}`);
    else if (/\$\{localEnv:|docker\.sock/i.test(text)) {
      problems.push(`mounts reaches the host: ${text}`);
    }
  }
  if (typeof config.workspaceMount === 'string' && hostPath(config.workspaceMount)) {
    problems.push('workspaceMount reaches a host folder outside the repository');
  }
  const args = Array.isArray(config.runArgs) ? config.runArgs.map(String) : [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--privileged') problems.push('runArgs has --privileged');
    if (/^(-v|--volume|--mount)(=|$)/.test(arg)) {
      problems.push(`runArgs mounts a host path (${arg} ${args[i + 1] ?? ''})`.trim());
    }
    const host = arg.endsWith('=host') || args[i + 1] === 'host';
    if (/^--(network|net)(=host)?$/.test(arg) && host) {
      problems.push('runArgs shares the host network');
    }
    if (/^--pid(=host)?$/.test(arg) && host) {
      problems.push('runArgs shares the host process space');
    }
    if (hostPath(arg)) problems.push(`runArgs reaches a host secret: ${arg}`);
  }
  return problems;
}
