// Pure rules for checkpoint 05's conventions check. No I/O: check.mjs
// finds the files and reads them, then hands their text here.
//
// These are the conventions Chapter 5's CLAUDE.md states and later
// checkpoints assume. The check reads only files the reader's work added
// or changed, so older code is never blamed for the work of this chapter.

export const MIGRATION_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

// Relative module specifiers in import and export statements, including
// dynamic import() and side-effect imports.
const SPECIFIERS = [
  /\bfrom\s+['"](\.{1,2}\/[^'"]*)['"]/g,
  /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]*)['"]\s*\)/g,
  /^\s*import\s+['"](\.{1,2}\/[^'"]*)['"]/g,
];

const RULES = [
  {
    name: 'an enum',
    pattern: /^\s*(export\s+)?(declare\s+)?(const\s+)?enum\s+[A-Za-z_$]/,
  },
  {
    name: 'a namespace',
    pattern: /^\s*(export\s+)?(declare\s+)?namespace\s+[A-Za-z_$]/,
  },
  {
    name: 'a local-time call',
    pattern: new RegExp(
      [
        '\\.(get|set)(FullYear|Month|Date|Day|Hours|Minutes|Seconds|' +
          'Milliseconds)\\s*\\(',
        '\\.getTimezoneOffset\\s*\\(',
        '\\.toLocale(Date|Time)?String\\s*\\(',
      ].join('|'),
    ),
  },
];

function isComment(line) {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

// Problems in one TypeScript file, as "path:line what".
export function scanSource(path, text) {
  const problems = [];
  const lines = text.split('\n');
  lines.forEach((raw, index) => {
    const line = raw.replace(/\r$/, '');
    if (isComment(line)) return;
    const where = `${path}:${index + 1}`;
    for (const pattern of SPECIFIERS) {
      for (const match of line.matchAll(pattern)) {
        if (!match[1].endsWith('.ts')) {
          problems.push(`${where} imports ${match[1]} without .ts`);
        }
      }
    }
    for (const rule of RULES) {
      if (rule.pattern.test(line)) problems.push(`${where} uses ${rule.name}`);
    }
  });
  return problems;
}

// `files` is [{ path, text }] for the changed files under app/src.
// `migrations` lists the .sql file names in migrations/ and
// migrations/applied/. `deps` is { before, after }: the dependency fields
// of package.json at the start tag and now.
export function checkConventions({ files, migrations, deps, number }) {
  const problems = [];
  for (const file of files) {
    if (file.path.endsWith('.ts')) {
      problems.push(...scanSource(file.path, file.text));
    }
  }
  const tests = files.filter(
    (f) => /^app\/src\/.+\.test\.ts$/.test(f.path) && /priority/i.test(f.text),
  );
  if (tests.length === 0) {
    problems.push(
      'no new or changed test file in app/src/ (named <name>.test.ts) ' +
        'mentions priority',
    );
  }
  for (const name of migrations) {
    if (!MIGRATION_NAME.test(name)) {
      problems.push(`migration ${name} is not named NNNN_snake_case.sql`);
    }
  }
  const prefix = `${number}_`;
  if (!migrations.some((n) => n.startsWith(prefix) && MIGRATION_NAME.test(n))) {
    problems.push(`no migration named ${prefix}<name>.sql`);
  }
  if (deps.before !== deps.after) {
    problems.push('package.json dependencies changed');
  }
  return problems;
}

// The dependency fields of a package.json text, as one comparable string.
export function dependencyFields(text) {
  const pkg = JSON.parse(text);
  const fields = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ];
  return JSON.stringify(
    fields.map((f) => [f, Object.entries(pkg[f] ?? {}).sort()]),
  );
}
