// work --once: take one job, run it through the gates, write back what is
// allowed. The order of the steps is docs/specs/triage-service.md, "work".
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { decide, liveStep, record, replayStep } from './agent.ts';
import type { StepResult } from './agent.ts';
import { makeBundle } from './bundle.ts';
import { GOOD_FIRST_FIX, formatTime, parseTime } from './config.ts';
import type { ServiceConfig } from './config.ts';
import * as store from './store.ts';
import type { Database, Job } from './store.ts';

export interface Run {
  root: string;
  state: string;
  cfg: ServiceConfig;
  now: string;
  store: Database;
  db?: string;
  replay?: string;
  record?: string;
  drafts: string;
}

// One call of the shoal CLI, as an argument list; its output, or an error.
function shoal(run: Run, ...args: string[]): string {
  const bin = join(run.root, 'app', 'bin', 'shoal.mjs');
  try {
    return execFileSync(process.execPath, [bin, ...args], {
      cwd: run.root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const text = String((err as { stderr?: string }).stderr ?? err).trim();
    throw new Error(`shoal ${args[0]} failed: ${text.slice(0, 200)}`);
  }
}

const dbArgs = (run: Run): string[] => (run.db ? ['--db', run.db] : []);

const hold = (reason: string): [Record<string, unknown>, number] => [
  { result: 'held', reason },
  0,
];

export async function workOnce(
  run: Run,
): Promise<[Record<string, unknown>, number]> {
  const { store: db, cfg, now } = run;
  if (store.killIsOn(db)) return hold('kill-switch');
  if (store.costToday(db, now) >= cfg.daily_cap_usd) return hold('cost-envelope');
  const job = store.nextJob(db, now);
  if (!job) return [{ result: 'idle' }, 0];
  const attempts = job.attempts + 1;
  let outcome: string;
  try {
    outcome = await runJob(run, job);
  } catch (err) {
    const message = store
      .redact(err instanceof Error ? err.message : String(err))
      .slice(0, 200);
    const dead = attempts >= cfg.max_attempts;
    const waits = cfg.backoff_seconds;
    const wait = waits[Math.min(attempts, waits.length) - 1] ?? 0;
    const later = formatTime(new Date(parseTime(now).getTime() + wait * 1000));
    store.updateJob(db, job.id, now, {
      attempts,
      last_error: message,
      status: dead ? 'dead' : 'retry',
      next_attempt_at: dead ? null : later,
    });
    const step = dead ? 'dead' : 'retry';
    store.log(run.state, now, job.delivery_id, step, {
      job: job.id,
      error: message,
    });
    return [{ result: step, job: job.id, attempts, error: message }, 1];
  }
  store.updateJob(db, job.id, now, {
    attempts,
    status: 'done',
    outcome,
    next_attempt_at: null,
    last_error: null,
  });
  store.log(run.state, now, job.delivery_id, 'done', { job: job.id, outcome });
  return [{ result: 'done', job: job.id, outcome }, 0];
}

async function runJob(run: Run, job: Job): Promise<string> {
  const { state, now } = run;
  const trace = job.delivery_id;
  const ctx = { job: job.id, issue: job.issue_id };
  const issue = JSON.parse(
    shoal(run, 'show', String(job.issue_id), '--json', ...dbArgs(run)),
  ) as {
    title: string;
    labels?: string[];
  };
  const result: StepResult = run.replay
    ? replayStep(run.replay, job.issue_id)
    : await liveStep(run.root, job.issue_id, run.db);
  if (run.record) record(run.record, job.issue_id, result);
  const spent = result.run?.cost_usd;
  const cost = typeof spent === 'number' ? spent : 0;
  store.addCost(run.store, job.id, now, cost);
  store.log(state, now, trace, 'agent', {
    status: result.status,
    cost_usd: cost,
    ...ctx,
  });
  const decision = decide(result, job.issue_id);
  if ((issue.labels ?? []).includes(GOOD_FIRST_FIX)) {
    const draft = join(run.drafts, `fix-${job.issue_id}.diff`);
    if (existsSync(draft)) {
      const patch = readFileSync(draft, 'utf8');
      const checks = makeBundle(
        run.root,
        state,
        run.cfg,
        job.issue_id,
        issue.title,
        patch,
      );
      store.log(state, now, trace, 'draft', { passed: checks.passed, ...ctx });
    } else {
      store.log(state, now, trace, 'draft', { passed: null, ...ctx });
    }
  }
  const proposal = result.proposal;
  if (decision.queue && proposal) {
    const kept = { ...proposal, comment: decision.comment ? '' : proposal.comment };
    enqueue(state, job.issue_id, {
      queued_by: 'shoal-triage-service',
      proposal: kept,
      candidates: result.candidates ?? [],
      repro: null,
      comment_posted: decision.comment,
    });
    store.log(state, now, trace, 'labels', { waiting: kept.labels.length, ...ctx });
  }
  if (decision.comment && proposal) {
    const argv = ['comment', '--author', 'shoal-triage', ...dbArgs(run), '--'];
    shoal(run, ...argv, String(job.issue_id), proposal.comment);
    store.log(state, now, trace, 'comment', ctx);
    return 'commented';
  }
  if (decision.queue) return 'pending-only';
  return proposal === null ? 'no-proposal' : 'rejected';
}

// Chapter 19's queue layout: pending/<id>.json, written atomically.
function enqueue(state: string, issueId: number, record: object): void {
  const folder = join(state, 'pending');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${issueId}.json`);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
}
