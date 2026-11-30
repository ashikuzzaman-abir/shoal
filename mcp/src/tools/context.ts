// What the tool handlers share: the open database and the clock.
import type { Database } from '../../../app/src/db.ts';

export interface ToolContext {
  db: Database;
  now: () => Date;
}
