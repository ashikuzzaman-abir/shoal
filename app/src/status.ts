import type { Issue, Status } from './types.ts';

// Moving to closed stamps closed_at once; moving out of closed clears it.
export function applyStatus(
  current: Pick<Issue, 'status' | 'closed_at'>,
  next: Status,
  nowIso: string,
): { status: Status; closed_at: string | null } {
  if (next !== 'closed') {
    return { status: next, closed_at: null };
  }
  const already = current.status === 'closed' && current.closed_at;
  return { status: next, closed_at: already ? current.closed_at : nowIso };
}
