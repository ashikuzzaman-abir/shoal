// Builds the user prompt for one issue. The issue is data from outside:
// docs/specs/explain.md, "The prompt", says where it goes. No SDK import.
import type { Issue } from './types.ts';

export function buildPrompt(_issue: Issue): string {
  throw new Error('not built yet: see docs/specs/explain.md, "The prompt"');
}
