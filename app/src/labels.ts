// Label names: the rules every surface (API, CLI, web) shares.

export const MAX_LABELS = 10;

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,23}$/;

// A name that breaks the naming rules. The message is the one every surface
// shows, for example "invalid label: Bad Name".
export class LabelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LabelError';
  }
}

// Trims and lowercases a name, then checks it. Returns the form that is
// stored and compared. The error message quotes the input as it was sent,
// trimmed but not lowercased.
export function normaliseLabel(raw: string): string {
  const trimmed = raw.trim();
  const name = trimmed.toLowerCase();
  if (!NAME_PATTERN.test(name)) {
    throw new LabelError(`invalid label: ${trimmed}`);
  }
  return name;
}

export interface LabelRow {
  issue_id: number;
  name: string;
}

// Groups (issue id, label name) rows, already sorted by name, per issue.
export function groupLabels(rows: LabelRow[]): Map<number, string[]> {
  const byIssue = new Map<number, string[]>();
  for (const row of rows) {
    const names = byIssue.get(row.issue_id);
    if (names) names.push(row.name);
    else byIssue.set(row.issue_id, [row.name]);
  }
  return byIssue;
}
