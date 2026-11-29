import { DEFAULT_STATUSES, STATUSES, isStatus } from './types.ts';
import type { Status } from './types.ts';

export class StatusFilterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StatusFilterError';
  }
}

export const STATUS_LABELS: Record<Status, string> = {
  open: 'Open',
  in_progress: 'In progress',
  closed: 'Closed',
};

// The links above the web list. Each one is a ?status= value that
// parseStatusFilter accepts, apart from the first, which sends none.
export const FILTERS = [
  { key: 'active', label: 'Active', query: '' },
  { key: 'open', label: 'Open', query: '?status=open' },
  { key: 'in_progress', label: 'In progress', query: '?status=in_progress' },
  { key: 'closed', label: 'Closed', query: '?status=closed' },
  { key: 'all', label: 'All', query: '?status=all' },
];

// Which link of the web list is current for a raw ?status= value.
export function currentFilter(raw: string | undefined): string {
  const key = (raw ?? '').trim().toLowerCase().replace(/-/g, '_');
  return FILTERS.some((f) => f.key === key) ? key : 'active';
}

// One item of a status list as a Status, or an error naming it as typed.
function toStatus(name: string): Status {
  const normal = name.toLowerCase().replace(/-/g, '_');
  if (!isStatus(normal)) {
    throw new StatusFilterError(`unknown status: ${name}`);
  }
  return name as Status;
}

// Reads the status filter from ?status= and --status: a comma-separated
// list, or "all". No filter means the active statuses.
export function parseStatusFilter(raw: string | undefined): Status[] {
  if (raw === undefined || raw.trim() === '') return [...DEFAULT_STATUSES];
  if (raw.trim().toLowerCase() === 'all') return [...STATUSES];

  const out: Status[] = [];
  for (const part of raw.split(',')) {
    const name = part.trim();
    if (name === '') continue;
    const status = toStatus(name);
    if (out.includes(status)) continue;
    out.push(status);
  }
  return out;
}
