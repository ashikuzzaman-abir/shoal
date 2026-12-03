// suggest_labels and apply_labels. The vocabulary is config/triage-labels.json;
// the label tables are the Chapter 4 ones, reached through the repository.
import type { Database } from '../../../../app/src/db.ts';
import { MAX_LABELS } from '../../../../app/src/labels.ts';
import { findIssue } from '../../../../app/src/repo/issues.ts';
import {
  attachLabel,
  labelTotals,
  labelsOf,
} from '../../../../app/src/repo/labels.ts';
import type { ToolContext } from './context.ts';

export function suggestLabels(ctx: ToolContext, issueId: number) {
  const used = new Map(labelTotals(ctx.db).map((t) => [t.name, t.issue_count]));
  const issue = findIssue(ctx.db, issueId);
  return {
    untrusted: true,
    issue_id: issueId,
    title: issue?.title ?? '',
    current: labelsOf(ctx.db, issueId),
    vocabulary: ctx.vocabulary.map((v) => ({
      label: v.name,
      meaning: v.meaning,
      used: used.get(v.name) ?? 0,
    })),
  };
}

export type ApplyResult =
  | { error: string }
  | {
      issue_id: number;
      dry_run: boolean;
      added: string[];
      already: string[];
      note?: string;
    };

// `labels` has been through the schema: one to three names. Everything else
// is checked here, and a refusal says what to do instead.
export function applyLabels(
  ctx: ToolContext,
  issueId: number,
  labels: string[],
  dryRun: boolean,
): ApplyResult {
  const names = ctx.vocabulary.map((v) => v.name);
  const unknown = labels.filter((l) => !names.includes(l));
  if (unknown.length > 0) {
    const quoted = unknown.map((l) => `"${l}"`).join(', ');
    return {
      error:
        `${quoted} ${unknown.length === 1 ? 'is' : 'are'} not in the ` +
        `vocabulary. Use only: ${names.join(', ')}. Call suggest_labels to ` +
        'see what each one means.',
    };
  }
  const wanted = [...new Set(labels)];
  const current = labelsOf(ctx.db, issueId);
  const already = wanted.filter((l) => current.includes(l));
  const added = wanted.filter((l) => !current.includes(l));
  if (current.length + added.length > MAX_LABELS) {
    return {
      error:
        `Issue ${issueId} has ${current.length} labels and an issue may ` +
        `carry ${MAX_LABELS}. Nothing was changed. Ask a person which ` +
        'label to remove.',
    };
  }
  if (!dryRun) {
    const iso = ctx.now().toISOString();
    for (const name of added) attachLabel(ctx.db, issueId, name, iso);
  }
  return {
    issue_id: issueId,
    dry_run: dryRun,
    added,
    already,
    ...(dryRun
      ? {
          note:
            'Nothing was changed. Call apply_labels again with dry_run ' +
            'set to false to add them.',
        }
      : {}),
  };
}
