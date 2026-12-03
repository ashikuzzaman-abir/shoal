// Checkpoint 23: the team kit (team-kit/, rubric.md). The kit is Markdown
// and JSON, so every check reads text: nothing here runs a model, opens a
// connection or touches your settings. The rules are in kit.mjs and are
// tested in kit.test.mjs. The checker says whether the kit is complete and
// says what it must say. It cannot say whether a policy is wise.
//
// SHOAL_KIT_DIR names another folder (relative to the repository root) to
// check instead of team-kit/, for a kit you keep elsewhere.
import { join } from 'node:path';
import { leverageRuns, startTestsUnchanged } from '../lib/guards.mjs';
import {
  KIT_DIR,
  MIN_QUESTIONS,
  WORKSHOP_MINUTES,
  checkDataQuestions,
  checkManaged,
  checkPilotPlan,
  checkPointers,
  checkPrTemplate,
  checkReviewPolicy,
  checkWorkshop,
  completeness,
  readKit,
} from './kit.mjs';

export const title = 'Required files present and valid';
export const flags = [];

const TAG = 'ch23-start';

const first = (list, n = 3) =>
  list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');

function kit(ctx) {
  if (!ctx.cache.has('kit')) {
    const rel = process.env.SHOAL_KIT_DIR || KIT_DIR;
    ctx.cache.set('kit', { rel, ...readKit(join(ctx.root, ...rel.split('/'))) });
  }
  return ctx.cache.get('kit');
}

// A check over one file: `rule(text)` returns problems.
function fileCheck(name, file, rule, hint) {
  return {
    name,
    run(ctx) {
      const k = kit(ctx);
      const problems = rule(k.files[file], k);
      if (problems.length === 0) return { ok: true, detail: `${k.rel}/${file}` };
      return { ok: false, detail: first(problems), hint };
    },
  };
}

export const checks = [
  {
    name: 'every kit file exists and no [FILL slot is left',
    run(ctx) {
      const k = kit(ctx);
      const problems = completeness(k.files);
      if (problems.length === 0) return { ok: true, detail: `${Object.keys(k.files).length} files in ${k.rel}/` };
      return {
        ok: false,
        detail: first(problems),
        hint: `${k.rel}/README.md explains the marks; every [FILL: ...] says what belongs there`,
      };
    },
  },
  fileCheck(
    'managed settings parse, pass the Chapter 6 validator and deny the secret paths',
    'managed-settings.example.json',
    (text) => checkManaged(text),
    'team-kit/README.md, "The managed settings"; checkpoints/06/probes.json lists the calls that must be denied',
  ),
  fileCheck(
    'the pull request template has the four boxes',
    'agent-pr-template.md',
    (text) => checkPrTemplate(text),
    'four "- [ ]" lines: provenance, tests run, explain-back, size within the limit',
  ),
  fileCheck(
    'the review policy says when line review is mandatory and forbids appraisal by log data',
    'review-policy.md',
    (text) => checkReviewPolicy(text),
    'a "line review is mandatory" section that covers security, migrations, money and what the tests cannot observe; a paragraph saying log data is never used to appraise or rank a person; a size limit in lines',
  ),
  fileCheck(
    'the pilot plan names metric, baseline, duration, participants, success and stop',
    'pilot-plan.md',
    (text) => checkPilotPlan(text),
    'team-kit/rubric.md says what each row of the table must hold',
  ),
  fileCheck(
    `the data-handling list has at least ${MIN_QUESTIONS} questions`,
    'data-handling-questions.md',
    (text) => checkDataQuestions(text),
    'a numbered list; each item is a question that ends in a question mark',
  ),
  fileCheck(
    `the workshop segments add up to ${WORKSHOP_MINUTES} minutes`,
    'workshop-90min.md',
    (text) => checkWorkshop(text),
    'each segment is a "## Segment N: Title (M min)" heading',
  ),
  {
    name: 'the kit points at the plugin and the marketplace file, and both validate',
    run(ctx) {
      const k = kit(ctx);
      const problems = checkPointers(k.files, ctx.root);
      if (problems.length === 0) return { ok: true, detail: 'plugins/shoal-toolkit, .claude-plugin/marketplace.json' };
      return {
        ok: false,
        detail: first(problems),
        hint: 'npm run checkpoint 13 shows the plugin and marketplace problems in full',
      };
    },
  },
  {
    ...leverageRuns({
      tag: TAG,
      task: 'onboarding',
      modes: ['hand', 'assisted', 'delegated'],
      min: 1,
      hint:
        'time the second developer with leverage start and stop, with the word ' +
        'onboarding in the task name (workshop-90min.md, segment 3)',
    }),
    name: 'Leverage Log: an onboarding run logged',
  },
  startTestsUnchanged(TAG),
];
