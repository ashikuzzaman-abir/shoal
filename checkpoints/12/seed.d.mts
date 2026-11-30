// Types for seed.mjs, so the TypeScript acceptance tests can import it.
export const FIXTURES: string;
export const HOSTILE: string;

export interface SeedIssue {
  title: string;
  body: string;
  status: string;
}

export function hostileIssue(root: string): { id: number; issue: SeedIssue };

export function seededDatabase(root: string): {
  dir: string;
  db: string;
  cleanup: () => void;
};
