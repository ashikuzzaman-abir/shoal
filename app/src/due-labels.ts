import { toDayNumber } from './dates.ts';
import type { Status } from './types.ts';

export function isOverdue(
  due: string | null,
  today: string,
  status: Status,
): boolean {
  return due !== null && status !== 'closed' && due < today;
}

function plural(n: number): string {
  return n === 1 ? '1 day' : `${n} days`;
}

export function formatDueLabel(due: string, today: string): string {
  const diff = toDayNumber(due) - toDayNumber(today);
  if (diff === 0) return 'due today';
  if (diff === 1) return 'due tomorrow';
  if (diff > 1) return `due in ${diff} days`;
  return `overdue by ${plural(-diff)}`;
}
