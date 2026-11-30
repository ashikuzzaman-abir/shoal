import type { Priority } from './priority.ts';

export const STATUSES = ['open', 'in_progress', 'closed'] as const;
export type Status = (typeof STATUSES)[number];
export const DEFAULT_STATUSES: readonly Status[] = ['open', 'in_progress'];

export interface Issue {
  id: number;
  title: string;
  body: string;
  status: Status;
  priority: Priority;
  assignee: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface LabelledIssue extends Issue {
  labels: string[];
}

export interface Comment {
  id: number;
  issue_id: number;
  author: string;
  body: string;
  created_at: string;
}

export function isStatus(value: string): value is Status {
  return (STATUSES as readonly string[]).includes(value);
}
