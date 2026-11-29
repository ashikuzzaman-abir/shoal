// Where a checkpoint reads the reader's worksheet from. The tracked file in
// worksheets/ is a template. A reader fills in a copy in worksheets/local/,
// which Git ignores, so their answers (and, in Chapter 3, their task ids)
// never reach a commit. A reader who edits the template in place still
// passes: the local copy is used when it exists, the template otherwise.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LOCAL_DIR = 'worksheets/local';

// `name` is the template's file name, such as ch03-delegation.md. Returns
// { text, path } with a path relative to the repository root, or null when
// neither file exists.
export function readWorksheet(root, name) {
  const candidates = [`${LOCAL_DIR}/${name}`, `worksheets/${name}`];
  for (const rel of candidates) {
    const file = join(root, rel);
    if (existsSync(file)) return { text: readFileSync(file, 'utf8'), path: rel };
  }
  return null;
}
