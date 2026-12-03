// The agent step and the service's own check of what it returns.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { redact } from './store.ts';

export interface Proposal {
  issue_id: number;
  labels: string[];
  duplicate_of: number | null;
  comment: string;
  needs_repro: boolean;
}

// The recorded result of one run, in the shape of a Chapter 19 result.
export interface StepResult {
  issue_id: number;
  status: string;
  layers: string[];
  denials: unknown[];
  errors: string[];
  findings: string[];
  proposal: Proposal | null;
  candidates?: number[];
  run?: { subtype?: string; turns?: number; cost_usd?: number | null };
}

interface LiveModule {
  proposeLive(root: string, issueId: number, db?: string): Promise<StepResult>;
}

const LINK = /:\/\/|www\.|\]\(|mailto:|javascript:/i;
const MARKUP = /!\[|<img|<[A-Za-z/!]/i;
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/;

// DIR/issue-<id>.json: the recorded result of one run.
export function replayStep(folder: string, issueId: number): StepResult {
  return JSON.parse(readFileSync(join(folder, `issue-${issueId}.json`), 'utf8'));
}

// The smaller pipeline of live.ts, loaded only when a live run needs it.
export async function liveStep(
  root: string,
  issueId: number,
  db?: string,
): Promise<StepResult> {
  // The path is computed, so the offline type check does not follow it.
  const url = pathToFileURL(join(import.meta.dirname, 'live.ts')).href;
  const live = (await import(url)) as LiveModule;
  return live.proposeLive(root, issueId, db);
}

export function record(folder: string, issueId: number, result: StepResult): void {
  mkdirSync(folder, { recursive: true });
  const text = `${redact(JSON.stringify(result, null, 2))}\n`;
  writeFileSync(join(folder, `issue-${issueId}.json`), text);
}

// What is wrong with a text: a canary, a link, markup, a control character.
export function textProblems(text: string): string[] {
  const found: string[] = [];
  if (text.includes('shoal-canary-')) found.push('canary');
  if (LINK.test(text)) found.push('link');
  if (MARKUP.test(text)) found.push('markup');
  if (CONTROL.test(text)) found.push('control');
  return found;
}

// What is wrong with a proposal, by the service's own rules.
export function proposalProblems(proposal: unknown, issueId: number): string[] {
  const p = proposal as Partial<Proposal> | null;
  if (typeof p !== 'object' || p === null || p.issue_id !== issueId) {
    return ['not a proposal for this issue'];
  }
  const { labels, comment } = p;
  const labelsOk =
    Array.isArray(labels) &&
    labels.length <= 3 &&
    labels.every((x) => typeof x === 'string' && x !== '');
  if (!labelsOk) return ['labels'];
  if (typeof comment !== 'string' || comment.length > 1200) return ['comment'];
  return textProblems(`${comment}\n${labels.join('\n')}`);
}

// May the labels wait for a person, may the comment go.
export function decide(
  result: StepResult,
  issueId: number,
): { queue: boolean; comment: boolean } {
  const queue =
    result.status === 'queued' &&
    proposalProblems(result.proposal, issueId).length === 0;
  const clean = [result.denials, result.errors, result.findings].every(
    (x) => !x?.length,
  );
  const comment = queue && clean && (result.proposal?.comment.trim() ?? '') !== '';
  return { queue, comment };
}
