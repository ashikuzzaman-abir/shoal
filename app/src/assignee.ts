// Assignee names: the rules every surface (API, CLI, web) shares
// (docs/specs/assignee.md).

const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,39}$/;

// The message for a missing, non-string or blank assignee in a request.
export const ASSIGNEE_REQUIRED = 'assignee is required';

// A name that breaks the rules. The message is the one every surface
// shows, for example "invalid assignee: Ines Ortiz".
export class AssigneeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssigneeError';
  }
}

// Trims and lowercases a name, then checks it. Returns the form that is
// stored and compared. The error message quotes the input trimmed but not
// lowercased.
export function normaliseAssignee(raw: string): string {
  const trimmed = raw.trim();
  const name = trimmed.toLowerCase();
  if (!NAME_PATTERN.test(name)) {
    throw new AssigneeError(`invalid assignee: ${trimmed}`);
  }
  return name;
}
