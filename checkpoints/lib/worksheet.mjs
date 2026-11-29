// Where a checkpoint reads the reader's worksheet from. The tracked file in
// worksheets/ is a template. A reader fills in a copy in worksheets/local/,
// which Git ignores, so their answers (and, in Chapter 3, their task ids)
// never reach a commit. A reader who edits the template in place still
// passes: the local copy is used when it exists, the template otherwise.
//
// SHOAL_WORKSHEET_DIR names one more folder, searched before both. It is
// how `npm run verify:end NN` points a checkpoint at the reference answers
// in checkpoints/NN/sample/. A relative value is read from the repository
// root.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const LOCAL_DIR = 'worksheets/local';

function overrideCandidates(root, name, env) {
  const dir = env.SHOAL_WORKSHEET_DIR;
  if (!dir) return [];
  const file = resolve(root, dir, name);
  const rel = relative(root, file);
  const inside = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  return [{ file, path: inside ? rel.split('\\').join('/') : file }];
}

// `name` is the template's file name, such as ch03-delegation.md. Returns
// { text, path } with a path relative to the repository root (absolute for
// an override folder outside it), or null when no candidate exists.
export function readWorksheet(root, name, env = process.env) {
  const candidates = [
    ...overrideCandidates(root, name, env),
    ...[`${LOCAL_DIR}/${name}`, `worksheets/${name}`].map((rel) => ({
      file: join(root, rel),
      path: rel,
    })),
  ];
  for (const { file, path } of candidates) {
    if (existsSync(file)) return { text: readFileSync(file, 'utf8'), path };
  }
  return null;
}
