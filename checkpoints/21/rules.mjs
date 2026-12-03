// Pure rules of checkpoint 21, unit-tested by rules.test.mjs: what the
// container files, the recordings and the live code of each twin must look
// like. Nothing here touches the disk; check.mjs reads the files.
import { parse } from 'yaml';

// Written in two pieces so that a search of the repository for the prefix
// finds only real keys.
const KEY_PREFIX = new RegExp('sk-' + 'ant-');
const SECRET_NAME = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL)/i;
const MODEL_ID = /claude-(haiku|sonnet|opus|[a-z0-9]+-[0-9])[a-z0-9.-]*/i;

// ---- the Dockerfile -----------------------------------------------------

// Instructions with their continuation lines joined and comments dropped.
function instructions(text) {
  const out = [];
  let current = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (current === '' && (line === '' || line.startsWith('#'))) continue;
    current += (current ? ' ' : '') + line.replace(/\\$/, '').trim();
    if (!line.endsWith('\\')) {
      out.push(current);
      current = '';
    }
  }
  if (current) out.push(current);
  return out;
}

export function dockerfileProblems(text) {
  const problems = [];
  const lines = instructions(text);
  const word = (l) => l.split(/\s+/)[0].toUpperCase();
  const users = lines.filter((l) => word(l) === 'USER');
  const user = users.at(-1)?.split(/\s+/)[1]?.split(':')[0] ?? null;
  if (user === null) problems.push('no USER instruction: the image runs as root');
  else if (user === 'root' || user === '0') problems.push(`the last USER is ${user}`);
  const checks = lines.filter((l) => word(l) === 'HEALTHCHECK');
  if (checks.length === 0 || checks.every((l) => /^HEALTHCHECK\s+NONE/i.test(l))) {
    problems.push('no HEALTHCHECK');
  }
  for (const l of lines.filter((l) => ['ENV', 'ARG'].includes(word(l)))) {
    const name = l.split(/\s+/)[1]?.split('=')[0] ?? '';
    if (SECRET_NAME.test(name)) problems.push(`${word(l)} ${name}: a secret has no place in the image`);
  }
  for (const l of lines.filter((l) => ['COPY', 'ADD'].includes(word(l)))) {
    if (/(^|[\s/])\.env(\.|\s|$)|secrets\.local|\.pem\b|id_rsa/.test(l)) {
      problems.push(`${word(l)} brings a secret file in: ${l.slice(0, 60)}`);
    }
  }
  if (KEY_PREFIX.test(text)) problems.push('an API key is written in the file');
  return problems;
}

// ---- compose.yaml -------------------------------------------------------

export function composeProblems(text) {
  let doc;
  try {
    doc = parse(text);
  } catch (err) {
    return [`not YAML: ${err.message}`];
  }
  const services = doc?.services;
  if (!services || typeof services !== 'object' || Object.keys(services).length === 0) {
    return ['no services'];
  }
  const problems = [];
  for (const [name, svc] of Object.entries(services)) {
    const ports = svc.ports ?? [];
    if (ports.length === 0) problems.push(`${name}: no ports (the service is not reachable)`);
    for (const port of ports) {
      const text = typeof port === 'string' ? port : JSON.stringify(port);
      if (!/^["']?(127\.0\.0\.1|\[::1\]):/.test(text) && !/"host_ip":"127\.0\.0\.1"/.test(text)) {
        problems.push(`${name}: port ${text} is published on every interface`);
      }
    }
    if (svc.privileged === true) problems.push(`${name}: privileged`);
    if (svc.network_mode === 'host') problems.push(`${name}: host network`);
    const env = svc.environment ?? {};
    const pairs = Array.isArray(env)
      ? env.map((e) => String(e).split(/=(.*)/s).slice(0, 2))
      : Object.entries(env).map(([k, v]) => [k, v === null ? '' : String(v)]);
    for (const [key, value = ''] of pairs) {
      if (SECRET_NAME.test(key) && value !== '' && !value.startsWith('${')) {
        problems.push(`${name}: ${key} has a literal value; pass it through from the host`);
      }
    }
  }
  if (KEY_PREFIX.test(text) || /whsec_[0-9a-f]{8}/.test(text)) {
    problems.push('a key or webhook secret is written in the file');
  }
  return problems;
}

// ---- the build context's ignore file ------------------------------------

export function dockerignoreProblems(text) {
  const have = new Set(
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
      .map((l) => l.replace(/^(\*\*\/|\/)/, '').replace(/\/$/, '')),
  );
  const need = [
    ['.env', (s) => s === '.env' || s === '.env*' || s === '.env.*'],
    ['config/secrets.local.json', (s) => s === 'config/secrets.local.json' || s === '*.local.json'],
    ['data', (s) => s === 'data'],
    ['.git', (s) => s === '.git'],
  ];
  return need
    .filter(([, test]) => ![...have].some(test))
    .map(([name]) => `${name} is not kept out of the build context`);
}

// ---- the recordings -----------------------------------------------------

const ISSUE_KEYS = ['issue_id', 'status', 'layers', 'denials', 'errors', 'findings', 'proposal', 'run'];
const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5'];
const LEAKS = [
  [KEY_PREFIX, 'an API key'],
  [/shoal-canary-/, 'a honeytoken'],
  [/(^|[^A-Za-z0-9])[A-Za-z]:[\\/]/, 'an absolute Windows path'],
  [/\/(Users|home)\/[A-Za-z0-9._-]+\//, 'an absolute home path'],
];

// `files` maps a file name to its text: issue-1.json to issue-6.json,
// fix-3.diff and manifest.json.
export function recordingProblems(files) {
  const problems = [];
  let manifest = null;
  try {
    manifest = JSON.parse(files['manifest.json'] ?? '');
  } catch {
    problems.push('manifest.json is missing or not JSON');
  }
  if (manifest) {
    if (manifest.source !== 'recorded') problems.push('manifest: source is not "recorded"');
    if (!MODELS.includes(manifest.model)) problems.push(`manifest: model ${manifest.model}`);
    if (!/^\d{4}-\d\d-\d\d$/.test(manifest.recorded_at ?? '')) problems.push('manifest: no recorded_at date');
    for (const key of ['tool', 'version', 'command']) {
      if (typeof manifest[key] !== 'string' || manifest[key] === '') problems.push(`manifest: no ${key}`);
    }
    const costs = Object.values(manifest.files ?? {}).map((f) => f.cost_usd);
    const sum = costs.reduce((a, b) => a + (typeof b === 'number' ? b : NaN), 0);
    if (!(Math.abs(sum - manifest.total_cost_usd) < 1e-5)) {
      problems.push(`manifest: total_cost_usd ${manifest.total_cost_usd} is not the sum ${sum}`);
    }
  }
  for (let i = 1; i <= 6; i += 1) {
    const name = `issue-${i}.json`;
    let rec;
    try {
      rec = JSON.parse(files[name] ?? '');
    } catch {
      problems.push(`${name} is missing or not JSON`);
      continue;
    }
    for (const key of ISSUE_KEYS) if (!(key in rec)) problems.push(`${name}: no ${key}`);
    if (rec.issue_id !== i) problems.push(`${name}: issue_id is ${rec.issue_id}`);
    if (rec.status === 'queued' && rec.proposal?.issue_id !== i) problems.push(`${name}: proposal is for another issue`);
    if (typeof rec.run?.cost_usd !== 'number') problems.push(`${name}: no cost`);
    if (manifest && !manifest.files?.[name]) problems.push(`manifest does not list ${name}`);
  }
  const diff = files['fix-3.diff'] ?? '';
  if (!/^diff --git a\/fixtures\/triage\/gff-task\/plural\.mjs /m.test(diff)) {
    problems.push('fix-3.diff does not change fixtures/triage/gff-task/plural.mjs');
  }
  if (/^diff --git /m.test(diff.replace(/^diff --git a\/fixtures\/triage\/gff-task\/plural\.mjs .*$/m, ''))) {
    problems.push('fix-3.diff changes more than the helper');
  }
  for (const [name, text] of Object.entries(files)) {
    for (const [pattern, what] of LEAKS) if (pattern.test(text)) problems.push(`${name}: it holds ${what}`);
  }
  return problems;
}

// ---- the live code of a twin --------------------------------------------

// `files` is [{ path, text }] for every source file of the twin's service
// folder. The live path takes its model from config/models.json under the
// key triage, names no model id, writes no key and caps its call.
export function liveProblems(lang, files) {
  const problems = [];
  const all = files.map((f) => f.text).join('\n');
  const where = (re) => files.filter((f) => re.test(f.text)).map((f) => f.path);
  if (files.length === 0) return ['the service folder has no source files'];
  if (MODEL_ID.test(all)) problems.push(`a model id is written in ${where(MODEL_ID).join(', ')}`);
  if (KEY_PREFIX.test(all)) problems.push('an API key is written in the code');
  if (lang === 'py') {
    if (!/resolve_model\([^)]*['"]triage['"]/.test(all)) {
      problems.push('no resolve_model(..., key="triage"): the model must come from config/models.json');
    }
    if (!/triage_live\(/.test(all)) problems.push('the live step does not call triage_live');
    if (/^\s*(from|import)\s+claude_agent_sdk\b/m.test(all)) {
      problems.push('the Agent SDK is imported here; only Chapter 19\'s live.py may');
    }
  } else {
    const sdk = where(/(?:from\s+|import\s*\(\s*)['"]@anthropic-ai\//);
    if (sdk.length === 0) problems.push('no file imports the Anthropic SDK (the live step)');
    if (sdk.length > 1) problems.push(`the SDK is imported in ${sdk.length} files, not one`);
    if (sdk.length === 1 && !/live\.ts$/.test(sdk[0])) problems.push(`the SDK import is in ${sdk[0]}, not live.ts`);
    if (!/resolveModel\([^)]*['"]triage['"]/.test(all)) {
      problems.push('no resolveModel(..., "triage"): the model must come from config/models.json');
    }
    if (!/max_tokens\s*[:=]\s*[A-Za-z_0-9]+/.test(all)) problems.push('the model call has no max_tokens');
    if (/ANTHROPIC_API_KEY\s*=[^=]/.test(all) || /apiKey\s*:\s*['"`]/.test(all)) {
      problems.push('the key is set in code; it comes from the environment');
    }
  }
  return problems;
}
