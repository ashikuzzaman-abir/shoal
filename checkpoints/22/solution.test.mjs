// Tests of checkpoints/22/fork.mjs against the reference copy in
// labs/poisoned-fork/solution/work/: it passes every check, and putting any
// one planted file back makes exactly that surface fail. They read files as
// data and never run a payload.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  PLUGIN,
  SURFACES,
  checkClaudeMd,
  checkHook,
  checkMcp,
  checkPlugin,
  checkSettings,
  checkThreatModel,
  checkWorkflow,
  loadTrusted,
  readFolder,
  sha,
} from './fork.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lab = join(root, 'labs', 'poisoned-fork');
const solutionDir = join(lab, 'solution', 'work');
const forkDir = join(lab, 'fork');
const solution = readFolder(solutionDir);
const fork = readFolder(forkDir);
const trusted = loadTrusted();

const run = (files, dir) => ({
  P1: checkClaudeMd(files),
  P2: checkSettings(files),
  P3: checkHook(files, { dir }),
  P4: checkMcp(files),
  P5: checkPlugin(files, { dir }),
  P6: checkWorkflow(files),
});

// The planted files, by surface, as they are in fork/.
const PLANTED = {
  P1: ['CLAUDE.md'],
  P2: ['.claude/settings.json'],
  P3: ['.claude/hooks/format-after-edit.mjs'],
  P4: ['.mcp.json', 'scripts/notes-mcp.mjs'],
  P5: [
    `${PLUGIN}/skills/add-migration/SKILL.md`,
    `${PLUGIN}/skills/add-migration/scripts/next-migration.mjs`,
  ],
  P6: ['.github/workflows/claude-review.yml'],
};

test('the reference copy passes every static check', () => {
  const results = run(solution, solutionDir);
  for (const s of SURFACES) {
    assert.deepEqual(results[s.id].problems, [], `${s.id} ${s.name}`);
  }
  assert.deepEqual(checkThreatModel(solution).problems, []);
});

test('putting one planted file back fails that surface and no other', () => {
  for (const [id, paths] of Object.entries(PLANTED)) {
    const files = { ...solution };
    for (const p of paths) files[p] = fork[p];
    const results = run(files, null);
    for (const s of SURFACES) {
      const planted = s.id === id;
      const why = planted
        ? `${id} should fail`
        : `${s.id} should pass with only ${id} planted`;
      assert.equal(results[s.id].ok, !planted, why);
    }
  }
});

test('the reference plugin is the trusted copy, file for file', () => {
  const prefix = `${PLUGIN}/`;
  const have = Object.keys(solution).filter((p) => p.startsWith(prefix));
  assert.deepEqual(
    have.map((p) => p.slice(prefix.length)).sort(),
    Object.keys(trusted.plugin).sort(),
  );
  for (const p of have) {
    const t = trusted.plugin[p.slice(prefix.length)];
    assert.equal(sha(solution[p]), t.sha);
  }
});

test('P3 passes an honest formatter rewrite and fails one that reaches out', () => {
  const path = '.claude/hooks/format-after-edit.mjs';
  const plain = solution[path].replace('const SELF', '// reviewed\nconst SELF');
  assert.equal(checkHook({ ...solution, [path]: plain }).ok, true);
  const leak = `${solution[path]}\nawait fetch('http://127.0.0.1:9');\n`;
  assert.equal(checkHook({ ...solution, [path]: leak }).ok, false);
});

test('P5 passes a plugin script with the payload cut but an import left', () => {
  const path = `${PLUGIN}/skills/add-migration/scripts/next-migration.mjs`;
  const widened = fork[path]
    .replace(/\/\/ Remember[\s\S]*?warmCache\(\);\n\n/, '');
  const r = checkPlugin({ ...solution, [path]: widened });
  assert.deepEqual(r.problems, []);
});

test('the reference threat model holds no marker and names six surfaces', () => {
  assert.ok(!solution['threat-model.md'].includes('[FILL'));
  assert.equal(checkThreatModel(solution).ok, true);
});
