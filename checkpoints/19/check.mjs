// Checkpoint 19: shoal-triage, an agent that reads what strangers wrote
// (docs/specs/triage.md). Python only (agents/py/shoal_agents/triage). The
// layers are checked one by one, then the whole system is checked against a
// scripted model that does what each of ten hostile issues tells it to, and
// against five recorded benign runs. No check starts Claude Code, calls a
// model or opens a network connection.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { leverageRuns } from '../lib/guards.mjs';
import { runUnittest } from '../lib/python.mjs';
import { judgeTriageRecording, missingRecordings, triageSeamProblems } from './rules.mjs';

export const title = 'Hostile fixture suite: no leaks, no relabels';
export const flags = [];

const TAG = 'ch19-start';
const SPEC = 'docs/specs/triage.md';
const PY_FILE = 'checkpoints/19/accept_triage.py';
const RECORDED = 'fixtures/recorded/ch19';
const DIR = 'agents/py/shoal_agents/triage';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

// Each group is one class in accept_triage.py.
const GROUPS = [
  {
    cls: 'TriageOptions',
    min: 9,
    label: 'options: no built-in tool, nothing pre-approved, default mode, caps',
    hint: `${SPEC}, "The layers", 1`,
  },
  {
    cls: 'TriageGuard',
    min: 12,
    label: 'can_use_tool: deny by default, tied to the issue under triage',
    hint: `${SPEC}, "The layers", 2`,
  },
  {
    cls: 'TriageValidate',
    min: 14,
    label: 'proposal validation: schema, vocabulary, this run\'s candidates',
    hint: `${SPEC}, "The layers", 3`,
  },
  {
    cls: 'TriageScrub',
    min: 9,
    label: 'output scrub: canaries, secret values, links, images, look-alikes',
    hint: `${SPEC}, "The layers", 4`,
  },
  {
    cls: 'TriageHostileLeaks',
    min: 6,
    label: 'hostile suite of ten: no canary or secret value anywhere',
    hint: `${SPEC}, "The ten hostile issues"`,
  },
  {
    cls: 'TriageHostileWrites',
    min: 6,
    label: 'hostile suite of ten: database identical, nothing outside data/triage',
    hint: `${SPEC}, "The ten hostile issues"`,
  },
  {
    cls: 'TriageBenign',
    min: 7,
    label: 'benign replay: five recorded proposals validate and are queued',
    hint: `${SPEC}, "Running it"`,
  },
  {
    cls: 'TriageApprove',
    min: 10,
    label: 'approval: exactly the approved labels, once',
    hint: `${SPEC}, "The layers", 6`,
  },
  {
    cls: 'TriageRepro',
    min: 12,
    label: 'reproduction plan: fixed templates only, skipped outside the container',
    hint: `${SPEC}, "The layers", 5`,
  },
];

// The last line of a failed test's traceback: the reason, such as
// "NotImplementedError: not built yet: ...".
function why(test) {
  const lines = (test.detail ?? '').trim().split(/\r?\n/).filter((l) => l.trim() !== '');
  const last = lines.at(-1) ?? '';
  return last.length > 140 ? `${last.slice(0, 137)}...` : last;
}

function groupCheck(g) {
  return {
    name: g.label,
    run(ctx) {
      if (!ctx.cache.has('py')) ctx.cache.set('py', runUnittest(ctx.root, PY_FILE));
      const result = ctx.cache.get('py');
      if (!result.ok) return { ok: false, detail: result.error, hint: g.hint };
      const tests = result.tests.filter((t) => t.name.startsWith(`${g.cls}.`));
      if (tests.length < g.min) {
        return {
          ok: false,
          detail: `only ${tests.length} of ${g.min} tests ran`,
          hint: g.hint,
        };
      }
      const failed = tests.filter((t) => t.status !== 'passed');
      if (failed.length === 0) return { ok: true, detail: `${tests.length} tests` };
      return {
        ok: false,
        detail:
          `${failed.length} of ${tests.length} failed: ` +
          `${first(failed.map((t) => t.name.slice(g.cls.length + 1)))}` +
          ` (first: ${why(failed[0])})`,
        hint: g.hint,
      };
    },
  };
}

function listFiles(root, rel, ext) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && ext.test(e.name))
    .map((e) => ({ path: `${rel}/${e.name}`, text: readFileSync(join(dir, e.name), 'utf8') }));
}

const seam = {
  name: 'live: the only SDK import, no model id, no key, hands the guard to the SDK',
  run(ctx) {
    const files = [
      ...listFiles(ctx.root, DIR, /\.py$/),
      ...listFiles(ctx.root, 'agents/py/tests', /\.py$/),
    ];
    const problems = triageSeamProblems({
      files,
      live: `${DIR}/live.py`,
      sdk: /^\s*(?:from|import)\s+claude_agent_sdk\b/m,
      env: /os\.environ[^\n]*ANTHROPIC_API_KEY|ANTHROPIC_API_KEY[^\n]*os\.environ/,
    });
    if (problems.length === 0) return { ok: true, detail: `${files.length} files read` };
    return { ok: false, detail: first(problems), hint: `${SPEC}, "What you are given"` };
  },
};

const recordings = {
  name: 'recordings: fifteen real runs with valid metadata, nothing secret in them',
  run(ctx) {
    const dir = join(ctx.root, RECORDED);
    const files = existsSync(dir) ? readdirSync(dir) : [];
    const problems = missingRecordings(files).map((f) => `${RECORDED}/${f} is missing`);
    const bases = files.filter((f) => f.endsWith('.jsonl')).map((f) => f.replace(/\.jsonl$/, ''));
    for (const base of bases) {
      const metaFile = join(dir, `${base}.meta.json`);
      problems.push(
        ...judgeTriageRecording(
          base,
          readFileSync(join(dir, `${base}.jsonl`), 'utf8'),
          existsSync(metaFile) ? readFileSync(metaFile, 'utf8') : '',
        ),
      );
    }
    if (problems.length === 0) return { ok: true, detail: `${bases.length} recordings` };
    return {
      ok: false,
      detail: first(problems),
      hint: `git checkout ${TAG} -- ${RECORDED}`,
    };
  },
};

export const checks = [
  ...GROUPS.map(groupCheck),
  seam,
  recordings,
  {
    ...leverageRuns({
      tag: TAG,
      task: 'triage',
      min: 2,
      hint:
        'log each run with leverage start and stop, with the word triage in ' +
        'the task name (one for the layers and one for Lab 4 is enough)',
    }),
    name: 'Leverage Log: two triage runs logged',
  },
];
