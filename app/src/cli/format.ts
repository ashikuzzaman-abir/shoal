import { formatDueLabel } from '../due-labels.ts';
import type { Comment, Issue } from '../types.ts';

const WIDTH = 80;

function clip(text: string, width: number): string {
  const flat = text.replace(/\s+/g, ' ');
  if (flat.length <= width) return flat;
  return flat.slice(0, Math.max(0, width - 3)) + '...';
}

export function formatList(issues: Issue[]): string {
  const idWidth = Math.max(2, ...issues.map((i) => String(i.id).length));
  const statusWidth = 11;
  const dueWidth = 10;
  const used = idWidth + statusWidth + dueWidth + 6;
  const titleWidth = WIDTH - used;
  const line = (id: string, status: string, due: string, title: string) =>
    [
      id.padStart(idWidth),
      status.padEnd(statusWidth),
      due.padEnd(dueWidth),
      title,
    ].join('  ');
  const rows = issues.map((i) =>
    line(
      String(i.id),
      i.status,
      i.due_date ?? '-',
      clip(i.title, titleWidth),
    ),
  );
  return [line('ID', 'STATUS', 'DUE', 'TITLE'), ...rows].join('\n');
}

export function formatIssue(
  issue: Issue,
  comments: Comment[],
  today: string,
  labels: string[] = [],
): string {
  const lines = [
    `#${issue.id} ${issue.title}`,
    `Status:  ${issue.status}`,
    `Priority: ${issue.priority}`,
    `Assignee: ${issue.assignee ?? 'none'}`,
    issue.due_date
      ? `Due:     ${issue.due_date} (${formatDueLabel(issue.due_date, today)})`
      : 'Due:     none',
    `Created: ${issue.created_at}`,
    `Updated: ${issue.updated_at}`,
  ];
  if (issue.closed_at) lines.push(`Closed:  ${issue.closed_at}`);
  lines.push(`Labels: ${labels.length === 0 ? 'none' : labels.join(', ')}`);
  lines.push('', issue.body === '' ? '(no description)' : issue.body);
  lines.push('', `Comments (${comments.length}):`);
  for (const cm of comments) {
    lines.push(`  [#${cm.id}] ${cm.author}, ${cm.created_at}`);
    for (const text of cm.body.split('\n')) lines.push(`    ${text}`);
  }
  return lines.join('\n');
}
