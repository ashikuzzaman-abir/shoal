// Issue priorities: the rules every surface (API, CLI, web) shares.

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const DEFAULT_PRIORITY: Priority = 'normal';

// The message every surface shows for a value that is not a priority.
export const BAD_PRIORITY = 'priority must be one of low, normal, high, urgent';

export function isPriority(value: unknown): value is Priority {
  return (
    typeof value === 'string' &&
    (PRIORITIES as readonly string[]).includes(value)
  );
}

export class PriorityError extends Error {
  constructor() {
    super(BAD_PRIORITY);
    this.name = 'PriorityError';
  }
}

// A priority from a filter or a form field, matched exactly: `High` and an
// empty string are not priorities.
export function parsePriority(raw: string): Priority {
  if (!isPriority(raw)) throw new PriorityError();
  return raw;
}
