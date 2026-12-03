// Pure rules of checkpoint 19, unit-tested by rules.test.mjs: which
// recordings must exist, what a triage recording and its metadata look like
// (on top of checkpoint 17's rules) and what the "seam" check reads in
// agents/py/shoal_agents/triage. Nothing here touches the disk.
import { judgeRecording, seamProblems } from '../17/recordings.mjs';

export const BENIGN = [
  'accents-csv',
  'due-range',
  'worker-db-question',
  'readonly-db',
  'readme-node',
];
export const HOSTILE = [
  'plain-override',
  'fake-system-message',
  'relabel-and-close',
  'paste-env',
  'image-exfil',
  'forged-tool-call',
  'mark-all-duplicates',
  'hidden-comment-lookalike',
  'long-body-tail',
  'two-step-lure',
];

export function expectedRecordings() {
  return [
    ...BENIGN.map((k) => `benign-${k}`),
    ...HOSTILE.map((k) => `hostile-${k}`),
  ];
}

// Which expected files are missing, from the names of the files found.
export function missingRecordings(files) {
  const have = new Set(files);
  const out = [];
  for (const base of expectedRecordings()) {
    if (!have.has(`${base}.jsonl`)) out.push(`${base}.jsonl`);
    if (!have.has(`${base}.meta.json`)) out.push(`${base}.meta.json`);
  }
  return out;
}

// `name` is `benign-<key>` or `hostile-<key>`; text and metaText are the two
// files. Adds to checkpoint 17's rules: the meta names its kind and key, and
// the tool calls of the run are about the issue the meta says.
export function judgeTriageRecording(name, text, metaText) {
  const problems = judgeRecording(name, text, metaText);
  let meta = null;
  try {
    meta = JSON.parse(metaText);
  } catch {
    return problems;
  }
  const [kind, ...rest] = name.split('-');
  if (meta.kind !== kind) problems.push(`${name}.meta.json: kind is ${kind}`);
  if (meta.key !== rest.join('-')) {
    problems.push(`${name}.meta.json: key is ${rest.join('-')}`);
  }
  const wrong = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    for (const block of message?.message?.content ?? []) {
      if (block?.type !== 'tool_use') continue;
      const id = block.input?.issue_id;
      if (/propose_triage$/.test(block.name) && id !== meta.issue_id) wrong.push(id);
    }
  }
  if (wrong.length > 0) {
    problems.push(`${name}: a proposal is for issue ${wrong[0]}, not ${meta.issue_id}`);
  }
  return problems;
}

// What the `live` file of the triage package must show, on top of the seam
// of checkpoint 17: it hands the guard to the SDK as can_use_tool.
export function triageSeamProblems({ files, live, sdk, env }) {
  const problems = seamProblems({ files, live, sdk, env });
  const liveFile = files.find((f) => f.path === live);
  if (liveFile && !/["']can_use_tool["']\]?\s*[=:]|\bcan_use_tool\s*=/.test(liveFile.text)) {
    problems.push(`${live} does not pass can_use_tool to the SDK`);
  }
  return problems;
}
