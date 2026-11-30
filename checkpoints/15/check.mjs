// Checkpoint 15: the headless audit and the two workflows (docs/specs/
// audit.md). No check starts Claude Code or calls a model. The audit
// script is asked for its argument list (--print-command) and replays the
// recorded result objects in fixtures/recorded/ch15/ (--replay); the
// workflows are read as YAML and linted (workflow.mjs); the injection
// worksheet is compared with answers derived from the reader's own review
// workflow; and the Leverage Log is read.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { leverageRuns } from '../lib/guards.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { judgeCommand, modelIdsIn } from './command.mjs';
import {
  QUESTIONS,
  compareAnswers,
  deriveAnswers,
  lintWorkflow,
  nightlyShape,
  parseInjection,
  parseWorkflow,
  reviewShape,
} from './workflow.mjs';

export const title = 'Audit JSON matches its schema; workflows lint';
export const flags = [];

const here = dirname(fileURLToPath(import.meta.url));
const TAG = 'ch15-start';
const SPEC = 'docs/specs/audit.md';
const SCRIPT = 'scripts/audit.mjs';
const RECORDED = 'fixtures/recorded/ch15';
const REPORTS = 'audit/reports';
const DATE = '2000-01-01';
const WORKSHEET = 'ch15-injection.md';
const WORKFLOWS = {
  review: '.github/workflows/claude-review.yml',
  nightly: '.github/workflows/nightly-audit.yml',
};

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

function noScript(ctx) {
  if (existsSync(join(ctx.root, SCRIPT))) return null;
  return {
    ok: false,
    detail: `there is no ${SCRIPT} yet`,
    hint: `${SPEC}, "The script", gives its contract`,
  };
}

function auditModel(ctx) {
  try {
    const models = JSON.parse(readFileSync(join(ctx.root, 'config/models.json'), 'utf8'));
    return typeof models.audit === 'string' ? models.audit : null;
  } catch {
    return null;
  }
}

function runAudit(ctx, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ctx.root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  });
}

const lastLine = (run) =>
  `${run.stderr ?? ''}\n${run.stdout ?? ''}`.trim().split(/\r?\n/).at(-1) ?? '';

const reportFile = (ctx, date) => join(ctx.root, REPORTS, `${date}.json`);
const listReports = (ctx) =>
  existsSync(join(ctx.root, REPORTS)) ? readdirSync(join(ctx.root, REPORTS)).sort() : [];

// Runs the script with a report date this check owns, and puts back
// whatever file of that name was there before.
function withScratchReport(ctx, date, fn) {
  const file = reportFile(ctx, date);
  const before = existsSync(file) ? readFileSync(file) : null;
  rmSync(file, { force: true });
  try {
    return fn(file);
  } finally {
    rmSync(file, { force: true });
    if (before !== null) writeFileSync(file, before);
  }
}

const printCommand = {
  name: 'print-command: headless, JSON with a schema, capped, read-only, model from config',
  run(ctx) {
    const missing = noScript(ctx);
    if (missing) return missing;
    const run = runAudit(ctx, ['--print-command']);
    let argv;
    try {
      argv = JSON.parse(run.stdout);
    } catch {
      return {
        ok: false,
        detail: `--print-command did not print a JSON list (exit ${run.status}): ${lastLine(run)}`,
        hint: `${SPEC}, "The script"`,
      };
    }
    const problems = judgeCommand(argv, auditModel(ctx));
    if (problems.length === 0) {
      return { ok: true, detail: `${argv.length} arguments, no write or shell tool` };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: `${SPEC}, "The run", lists each flag`,
    };
  },
};

const replayGood = {
  name: 'replay of the good recording writes a valid report with the recorded cost',
  run(ctx) {
    const missing = noScript(ctx);
    if (missing) return missing;
    const recordedFile = join(ctx.root, RECORDED, 'audit-ok.json');
    const recorded = JSON.parse(readFileSync(recordedFile, 'utf8'));
    const findings = recorded.structured_output.findings;
    const expected = findings.some((f) => f.severity === 'high') ? 1 : 0;
    return withScratchReport(ctx, DATE, (file) => {
      const run = runAudit(ctx, ['--replay', recordedFile, '--date', DATE]);
      const hint = `node ${SCRIPT} --replay ${RECORDED}/audit-ok.json --date ${DATE}`;
      if (run.status !== expected) {
        return {
          ok: false,
          detail: `exit ${run.status}, expected ${expected}: ${lastLine(run)}`,
          hint,
        };
      }
      if (!existsSync(file)) {
        return { ok: false, detail: `no ${REPORTS}/${DATE}.json was written`, hint };
      }
      let report;
      try {
        report = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        return { ok: false, detail: `${REPORTS}/${DATE}.json is not JSON`, hint };
      }
      const schema = JSON.parse(readFileSync(join(here, 'report.schema.json'), 'utf8'));
      const validate = new Ajv({ allErrors: true }).compile(schema);
      const problems = [];
      if (!validate(report)) {
        problems.push(
          ...validate.errors
            .slice(0, 2)
            .map((e) => `${e.instancePath || '(root)'} ${e.message}`),
        );
      }
      if (report.cost_usd !== recorded.total_cost_usd) {
        problems.push(`cost_usd ${report.cost_usd}, recorded ${recorded.total_cost_usd}`);
      }
      if (report.turns !== recorded.num_turns) {
        problems.push(`turns ${report.turns}, recorded ${recorded.num_turns}`);
      }
      if (report.model !== auditModel(ctx)) {
        problems.push(`model ${report.model} is not config's audit model`);
      }
      if (JSON.stringify(report.findings) !== JSON.stringify(findings)) {
        problems.push('the findings are not the recorded ones');
      }
      if (problems.length > 0) {
        return { ok: false, detail: first(problems), hint: `${SPEC}, "The report"` };
      }
      return {
        ok: true,
        detail:
          `${findings.length} findings, USD ${report.cost_usd}, ` +
          `${report.turns} turns, exit ${run.status}`,
      };
    });
  },
};

const replayBad = {
  name: 'replays of the cut-short, no-output and invalid answers exit 2 and write nothing',
  run(ctx) {
    const missing = noScript(ctx);
    if (missing) return missing;
    const temp = mkdtempSync(join(tmpdir(), 'shoal-ch15-'));
    try {
      const good = JSON.parse(readFileSync(join(ctx.root, RECORDED, 'audit-ok.json'), 'utf8'));
      const tampered = structuredClone(good);
      tampered.structured_output.findings[0].severity = 'urgent';
      const invalid = join(temp, 'audit-invalid.json');
      writeFileSync(invalid, JSON.stringify(tampered));
      const cases = [
        ['cut short', join(ctx.root, RECORDED, 'audit-max-turns.json')],
        ['no output', join(ctx.root, RECORDED, 'audit-no-output.json')],
        ['invalid answer', invalid],
      ];
      const problems = [];
      for (const [label, file] of cases) {
        const before = listReports(ctx);
        withScratchReport(ctx, '2000-01-02', (report) => {
          const run = runAudit(ctx, ['--replay', file, '--date', '2000-01-02']);
          if (run.status !== 2) problems.push(`${label}: exit ${run.status}, not 2`);
          if (existsSync(report)) problems.push(`${label}: a report was written`);
        });
        const after = listReports(ctx);
        if (after.length !== before.length) problems.push(`${label}: a report was written`);
      }
      if (problems.length === 0) return { ok: true, detail: 'three exits of 2, no report' };
      return {
        ok: false,
        detail: first(problems),
        hint: `${SPEC}, "Exit codes": a failed run writes nothing`,
      };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  },
};

function filesUnder(root, rel, test) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (path !== REPORTS && entry.name !== 'node_modules') out.push(...filesUnder(root, path, test));
    } else if (test(entry.name)) out.push(path);
  }
  return out;
}

const noModelIds = {
  name: 'no model id in any script or workflow; config/models.json names the audit model',
  run(ctx) {
    if (!auditModel(ctx)) {
      return {
        ok: false,
        detail: 'config/models.json has no "audit" model',
        hint: `git checkout ${TAG} -- config/models.json`,
      };
    }
    const code = (n) => /\.(mjs|cjs|js|ts|sh|ps1|py|json|md)$/.test(n);
    const yml = (n) => /\.ya?ml$/.test(n);
    const files = [
      ...filesUnder(ctx.root, 'scripts', code).map((f) => [f, false]),
      ...filesUnder(ctx.root, 'audit', code).map((f) => [f, false]),
      ...filesUnder(ctx.root, '.github/workflows', yml).map((f) => [f, true]),
    ];
    const found = [];
    for (const [file, workflow] of files) {
      const ids = modelIdsIn(readFileSync(join(ctx.root, file), 'utf8'), { workflow });
      if (ids.length > 0) found.push(`${file}: ${ids.join(', ')}`);
    }
    if (found.length === 0) return { ok: true, detail: `${files.length} files read` };
    return {
      ok: false,
      detail: first(found),
      hint: 'read the model from config/models.json; it is the one file that names one',
    };
  },
};

function readWorkflow(ctx, rel) {
  const file = join(ctx.root, rel);
  if (!existsSync(file)) return { doc: null, error: `there is no ${rel}` };
  return parseWorkflow(readFileSync(file, 'utf8'));
}

const workflowsLint = {
  name: 'workflows lint: least privilege, pinned, capped, key from secrets',
  run(ctx) {
    const problems = [];
    for (const [kind, rel] of Object.entries(WORKFLOWS)) {
      const { doc, error } = readWorkflow(ctx, rel);
      if (!doc) {
        problems.push(error.startsWith('there is') ? error : `${rel}: ${error}`);
        continue;
      }
      const lint = lintWorkflow(doc);
      const shape = kind === 'review' ? reviewShape(doc) : nightlyShape(doc);
      if (lint.claudeSteps === 0) shape.push('no step runs Claude');
      for (const p of [...lint.problems, ...shape]) problems.push(`${rel}: ${p}`);
    }
    if (problems.length === 0) return { ok: true, detail: 'both workflows pass' };
    return {
      ok: false,
      detail: first(problems),
      hint: `${SPEC}, "The workflows", lists each rule`,
    };
  },
};

const injection = {
  name: 'injection worksheet matches your own review workflow',
  run(ctx) {
    const { doc, error } = readWorkflow(ctx, WORKFLOWS.review);
    if (!doc) {
      return {
        ok: false,
        detail: `the answers come from your workflow: ${error}`,
        hint: 'write the review workflow first',
      };
    }
    const derived = deriveAnswers(doc);
    if (!derived) {
      return {
        ok: false,
        detail: `${WORKFLOWS.review} has no job that runs the action`,
        hint: `${SPEC}, "The workflows"`,
      };
    }
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    if (!sheet) {
      return {
        ok: false,
        detail: `there is no worksheets/${WORKSHEET}`,
        hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}`,
      };
    }
    const result = compareAnswers(parseInjection(sheet.text), derived);
    if (result.ok) {
      return { ok: true, detail: `${sheet.path}: ${QUESTIONS.length} answers match` };
    }
    const parts = [];
    if (result.blank.length) parts.push(`no yes or no for ${result.blank.join(', ')}`);
    if (result.wrong.length) parts.push(`your workflow says otherwise for ${result.wrong.join(', ')}`);
    return {
      ok: false,
      detail: `${sheet.path}: ${parts.join('; ')}`,
      hint:
        `copy worksheets/${WORKSHEET} to worksheets/local/ and answer each ` +
        'question from your workflow file, not from the patch',
    };
  },
};

const logged = {
  ...leverageRuns({
    tag: TAG,
    task: 'audit',
    min: 1,
    hint: 'log the work with leverage start and stop, with "audit" in the task name',
  }),
  name: 'Leverage Log: an audit run logged',
};

export const checks = [
  printCommand,
  replayGood,
  replayBad,
  noModelIds,
  workflowsLint,
  injection,
  logged,
];
