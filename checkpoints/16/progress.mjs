// Pure checks on a progress file (docs/specs/long-run.md). The runner in
// check.mjs then runs the tests the file names and looks each one up.

const STATUSES = new Set(['todo', 'in_progress', 'done']);

// "<file> > <full name>" into { file, name }, or null.
export function parseTestRef(ref) {
  if (typeof ref !== 'string') return null;
  const i = ref.indexOf(' > ');
  if (i === -1) return null;
  const file = ref.slice(0, i).trim().replace(/\\/g, '/');
  const name = ref.slice(i + 3).trim();
  if (!/^app\/.+\.test\.ts$/.test(file) || name === '') return null;
  return { file, name };
}

// Returns { problems, tests }: what is wrong with the file's shape, and
// the tests it names, for the runner.
export function checkProgress(data) {
  const problems = [];
  const tests = [];
  if (data === null || typeof data !== 'object') {
    return { problems: ['the file is not a JSON object'], tests };
  }
  const features = Array.isArray(data.features) ? data.features : null;
  if (!features) problems.push('no "features" list');
  else {
    if (features.length < 6) problems.push(`${features.length} features; at least 6`);
    const ids = new Set();
    for (const f of features) {
      const id = typeof f?.id === 'string' && f.id !== '' ? f.id : null;
      const label = id ?? '(no id)';
      if (!id) problems.push('a feature has no id');
      else if (ids.has(id)) problems.push(`${id} appears twice`);
      else ids.add(id);
      if (typeof f?.title !== 'string' || f.title.trim() === '') {
        problems.push(`${label}: no title`);
      }
      if (!STATUSES.has(f?.status)) problems.push(`${label}: status ${f?.status}`);
      else if (f.status !== 'done') problems.push(`${label} is ${f.status}`);
      const ref = parseTestRef(f?.test);
      if (!ref) problems.push(`${label}: test is not "app/....test.ts > full name"`);
      else tests.push({ id: label, ...ref });
    }
  }
  const sessions = Array.isArray(data.sessions) ? data.sessions : null;
  if (!sessions) problems.push('no "sessions" list');
  else {
    if (sessions.length < 3) problems.push(`${sessions.length} sessions; at least 3`);
    sessions.forEach((s, i) => {
      if (s?.n !== i + 1) problems.push(`session ${i + 1} is numbered ${s?.n}`);
      for (const key of ['summary', 'next']) {
        if (typeof s?.[key] !== 'string' || s[key].trim() === '') {
          problems.push(`session ${i + 1}: empty ${key}`);
        }
      }
    });
  }
  return { problems, tests };
}
