// What the tool handlers share: the open database, the label vocabulary
// and the clock. Provided; no SDK import (docs/specs/agent-tools.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from '../../../../app/src/db.ts';

export interface VocabularyEntry {
  name: string;
  meaning: string;
}

export interface ToolContext {
  db: Database;
  vocabulary: VocabularyEntry[];
  now: () => Date;
}

// The most labels one apply_labels call may add.
export const MAX_LABELS_PER_CALL = 3;

// config/triage-labels.json: the labels a tool may add, with their meaning.
export function loadVocabulary(root: string): VocabularyEntry[] {
  const file = join(root, 'config', 'triage-labels.json');
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    labels?: Array<{ name?: unknown; meaning?: unknown }>;
  };
  const labels = data.labels ?? [];
  if (labels.length === 0) throw new Error(`${file} lists no labels`);
  return labels.map((l) => {
    if (typeof l.name !== 'string' || typeof l.meaning !== 'string') {
      throw new Error(`${file}: every label needs a name and a meaning`);
    }
    return { name: l.name, meaning: l.meaning };
  });
}

export function makeContext(
  db: Database,
  root: string,
  now: () => Date = () => new Date(),
): ToolContext {
  return { db, vocabulary: loadVocabulary(root), now };
}

// A context for code that reads only names, descriptions and schemas (the
// A/B replay). The database is a stand-in that throws if a handler uses it.
export function schemaContext(root: string): ToolContext {
  const db = new Proxy({} as Database, {
    get() {
      throw new Error('schemaContext has no database; build a real context');
    },
  });
  return makeContext(db, root);
}
