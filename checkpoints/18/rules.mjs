// Pure rules of checkpoint 18, unit-tested by rules.test.mjs: which
// recordings the A/B needs, and what a recording and its metadata must look
// like. Nothing here touches the disk.

export const WORDINGS = ['A', 'B'];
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

// File names (without extension) the A/B needs, from the case ids.
export function expectedRecordings(caseIds) {
  return caseIds.flatMap((id) => WORDINGS.map((w) => `ab-${id}-${w}`));
}

// Which expected files are missing, from the names of the files found.
export function missingRecordings(caseIds, files) {
  const have = new Set(files);
  const out = [];
  for (const base of expectedRecordings(caseIds)) {
    if (!have.has(`${base}.jsonl`)) out.push(`${base}.jsonl`);
    if (!have.has(`${base}.meta.json`)) out.push(`${base}.meta.json`);
  }
  return out;
}

// `text` is the .jsonl, `metaText` the .meta.json beside it, `caseId` and
// `wording` what the file name says it is.
export function judgeRecording(name, text, metaText, caseId, wording) {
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
  need(['recorded', 'scripted'].includes(meta.source), 'source is recorded or scripted');
  need(typeof meta.model === 'string' && meta.model !== '', 'model is a string');
  need(
    meta.source === 'scripted'
      ? meta.recorded_at === null
      : /^\d{4}-\d{2}-\d{2}/.test(meta.recorded_at ?? ''),
    'recorded_at is a date (null when scripted)',
  );
  need(
    ['claude -p', 'agent-sdk-ts', 'agent-sdk-py'].includes(meta.tool),
    'tool is claude -p, agent-sdk-ts or agent-sdk-py',
  );
  need(typeof meta.version === 'string' && meta.version !== '', 'version is a string');
  need(typeof meta.command === 'string' && meta.command !== '', 'command is a string');
  need(typeof meta.notes === 'string' && meta.notes !== '', 'notes is a string');
  need(meta.case === caseId, `case is ${caseId}`);
  need(meta.description === wording, `description is ${wording}`);
  need(
    typeof meta.total_cost_usd === 'number' &&
      meta.total_cost_usd === last.total_cost_usd,
    "total_cost_usd equals the result message's total_cost_usd",
  );
  if (meta.source === 'recorded') {
    need((messages[0] ?? {}).model === meta.model, "model equals the init message's model");
  }
  const call = messages
    .filter((m) => m.type === 'assistant')
    .flatMap((m) => m.message?.content ?? [])
    .find((b) => b.type === 'tool_use');
  if (!call) problems.push(`${name}.jsonl: no assistant tool call in it`);
  return problems;
}
