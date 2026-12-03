// Pure rules of checkpoint 20, unit-tested by rules.test.mjs: what the
// evals workflow must look like, on top of Chapter 15's linter. Nothing here
// touches the disk.
import {
  lintWorkflow,
  parseWorkflow,
  triggers,
} from '../15/workflow.mjs';

const jobsOf = (doc) =>
  doc.jobs && typeof doc.jobs === 'object' ? Object.entries(doc.jobs) : [];
const stepsOf = (job) => (Array.isArray(job?.steps) ? job.steps : []);
const runText = (step) => (typeof step?.run === 'string' ? step.run : '');
const isEvals = (text) => /\bnpm run evals\b/.test(text);
const isLive = (text) => /--live\b/.test(text);
const dispatchOnly = (text) => /workflow_dispatch/.test(String(text ?? ''));
const mentionsKey = (obj) => 'ANTHROPIC_API_KEY' in (obj?.env ?? {});

// Problems with an evals workflow's shape, empty when it is right: Chapter
// 15's lint passes, it runs on push or pull request and on manual dispatch,
// the replay never needs a key, a live run happens only on a manual
// dispatch and always with a cost cap, and the gate has both thresholds.
export function evalsShape(text) {
  const { doc, error } = parseWorkflow(text);
  if (doc === null) return [error];
  const problems = [...lintWorkflow(doc).problems];
  const on = triggers(doc);
  if (!on.includes('push') && !on.includes('pull_request')) {
    problems.push('no push or pull_request trigger: the replay would never run');
  }
  if (!on.includes('workflow_dispatch')) {
    problems.push('no workflow_dispatch trigger for a live run');
  }
  if (mentionsKey(doc)) problems.push('ANTHROPIC_API_KEY is set for the whole workflow');
  let replay = false;
  let gate = false;
  for (const [name, job] of jobsOf(doc)) {
    const steps = stepsOf(job);
    const liveHere = steps.some((s) => isEvals(runText(s)) && isLive(runText(s)));
    if (!liveHere && (mentionsKey(job) || steps.some(mentionsKey))) {
      problems.push(`job ${name} gives a key to steps that never run live`);
    }
    for (const step of steps) {
      const run = runText(step);
      if (!isEvals(run)) continue;
      if (isLive(run)) {
        const guarded = dispatchOnly(job.if) || dispatchOnly(step.if);
        if (!guarded) {
          problems.push(`job ${name}: a --live step that can run without a manual dispatch`);
        }
        if (!/--max-cost-usd\s+\d/.test(run)) {
          problems.push(`job ${name}: a --live step without --max-cost-usd`);
        }
      } else if (/\brun\b/.test(run) && /--variant\b/.test(run)) {
        replay = true;
      }
      if (/\bgate\b/.test(run)) {
        if (/--max-drop\s+\d/.test(run) && /--max-cost-usd\s+\d/.test(run)) {
          gate = true;
        } else {
          problems.push(`job ${name}: the gate step lacks --max-drop or --max-cost-usd`);
        }
      }
    }
  }
  if (!replay) problems.push('no step replays a variant (npm run evals -- run --variant V)');
  if (!gate) problems.push('no step runs the gate with --max-drop and --max-cost-usd');
  return problems;
}
