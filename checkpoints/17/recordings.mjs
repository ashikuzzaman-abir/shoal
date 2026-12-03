// Pure rules of checkpoint 17, unit-tested by rules.test.mjs: what a
// recording and its metadata must look like, and what the "seam" check
// reads in a language's source files. Nothing here touches the disk.

export const EXPECTED = ['explain-ok', 'explain-max-turns', 'explain-tool-errors'];
const SOURCES = ['recorded', 'scripted'];
const TOOLS = ['claude -p', 'agent-sdk-ts', 'agent-sdk-py'];
const TYPES = ['system', 'assistant', 'user', 'result'];

// Written in two pieces so that a search of the repository for the prefix
// finds only real keys.
const KEY_PREFIX = new RegExp('sk-' + 'ant-');

const SECRETS = [
  [KEY_PREFIX, 'an API key (the sk-ant prefix)'],
  [/shoal-canary-/, 'a honeytoken (shoal-canary-)'],
  [/api[_-]?key["']?\s*[:=]\s*["']?proxy/i, 'the proxy used as a key'],
  [/(^|[^A-Za-z0-9])[A-Za-z]:[\\/]/, 'an absolute Windows path'],
  [/\/(Users|home)\/[A-Za-z0-9._-]+\//, 'an absolute home path'],
];

// `text` is the .jsonl file, `metaText` the .meta.json next to it.
export function judgeRecording(name, text, metaText) {
  const problems = [];
  const messages = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.trim() === '') return;
    try {
      const message = JSON.parse(line);
      if (message === null || typeof message !== 'object') throw new Error();
      messages.push(message);
    } catch {
      problems.push(`${name}.jsonl line ${i + 1} is not a JSON object`);
    }
  });
  const types = messages.map((m) => m.type);
  for (const t of new Set(types)) {
    if (!TYPES.includes(t)) problems.push(`${name}.jsonl: unknown type ${t}`);
  }
  if (types[0] !== 'system') problems.push(`${name}.jsonl: no system message first`);
  if (
    types.at(-1) !== 'result' ||
    types.filter((t) => t === 'result').length !== 1
  ) {
    problems.push(`${name}.jsonl: it must end with exactly one result message`);
  }
  for (const [pattern, what] of SECRETS) {
    if (pattern.test(text) || pattern.test(metaText ?? '')) {
      problems.push(`${name}: it holds ${what}`);
    }
  }
  let meta = null;
  try {
    meta = JSON.parse(metaText);
  } catch {
    problems.push(`${name}.meta.json is missing or not JSON`);
  }
  if (meta === null) return problems;
  const last = messages.at(-1) ?? {};
  const need = (cond, what) => {
    if (!cond) problems.push(`${name}.meta.json: ${what}`);
  };
  need(SOURCES.includes(meta.source), 'source is recorded or scripted');
  need(typeof meta.model === 'string' && meta.model !== '', 'model is a string');
  need(
    meta.source === 'scripted'
      ? meta.recorded_at === null
      : /^\d{4}-\d{2}-\d{2}/.test(meta.recorded_at ?? ''),
    'recorded_at is a date (null when scripted)',
  );
  need(TOOLS.includes(meta.tool), `tool is one of ${TOOLS.join(', ')}`);
  need(
    typeof meta.version === 'string' && meta.version !== '',
    'version is a string',
  );
  need(
    typeof meta.command === 'string' && meta.command !== '',
    'command is a string',
  );
  need(typeof meta.notes === 'string' && meta.notes !== '', 'notes is a string');
  need(
    Number.isInteger(meta.issue_id) && meta.issue_id >= 1,
    'issue_id is an issue number',
  );
  need(
    typeof meta.total_cost_usd === 'number' &&
      meta.total_cost_usd === last.total_cost_usd,
    "total_cost_usd equals the result message's total_cost_usd",
  );
  if (meta.source === 'recorded') {
    const init = messages[0] ?? {};
    need(init.model === meta.model, "model equals the init message's model");
  }
  return problems;
}

// Which expected recordings are missing, from the names of the files found.
export function missingRecordings(files) {
  const have = new Set(files);
  const out = [];
  for (const base of EXPECTED) {
    if (!have.has(`${base}.jsonl`)) out.push(`${base}.jsonl`);
    if (!have.has(`${base}.meta.json`)) out.push(`${base}.meta.json`);
  }
  return out;
}

// The seam of one language (docs/specs/explain.md, "The seam"). `files` is
// [{ path, text }] for the language's source and test files; `live` is the
// path of the one file that may import the SDK; `sdk` matches an import of
// it; `env` matches how that file reads the key from the environment.
const MODEL_ID = /claude-(?:haiku|sonnet|opus|fable|\d)[A-Za-z0-9.-]*/i;
const KEY_LITERAL = /api[_-]?key["']?\s*[:=]\s*["'][^"']{8,}["']/i;

export function seamProblems({ files, live, sdk, env }) {
  const problems = [];
  const liveFile = files.find((f) => f.path === live);
  if (!liveFile) return [`there is no ${live}`];
  if (!sdk.test(liveFile.text)) problems.push(`${live} does not import the SDK`);
  for (const f of files) {
    if (f.path !== live && sdk.test(f.text)) {
      problems.push(`${f.path} imports the SDK; only ${live} may`);
    }
    const id = MODEL_ID.exec(f.text);
    if (id) problems.push(`${f.path} names a model (${id[0]})`);
    if (KEY_PREFIX.test(f.text) || KEY_LITERAL.test(f.text)) {
      problems.push(`${f.path} holds an API key`);
    }
  }
  if (!env.test(liveFile.text)) {
    problems.push(`${live} does not read ANTHROPIC_API_KEY from the environment`);
  }
  return problems;
}
