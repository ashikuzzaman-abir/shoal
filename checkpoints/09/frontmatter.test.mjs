import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  checkBody,
  checkDescription,
  checkKeys,
  checkName,
  checkSkillDir,
  checkSkillText,
  linkedFiles,
  lintTriggers,
  splitFrontmatter,
} from './frontmatter.mjs';

const GOOD = [
  '---',
  'name: add-endpoint',
  'description: Add or change an HTTP API endpoint the Shoal way. Use when a',
  '  request adds a route.',
  '---',
  '',
  '# Add an endpoint',
  '',
  'Follow [the checklist](checklist.md) and run',
  '`node ${CLAUDE_SKILL_DIR}/scripts/new-route.mjs assignee`.',
  '',
].join('\n');

describe('splitFrontmatter', () => {
  it('reads the YAML and the body, with CRLF line ends too', () => {
    const split = splitFrontmatter(GOOD.replace(/\n/g, '\r\n'));
    assert.equal(split.ok, true);
    assert.equal(split.data.name, 'add-endpoint');
    assert.match(split.data.description, /^Add or change .* adds a route\.$/);
    assert.equal(split.bodyLine, 6);
  });

  it('refuses a file that does not open with ---', () => {
    assert.match(splitFrontmatter('# Title\n---\nname: x\n---\n').error, /does not start/);
    assert.match(splitFrontmatter('---\nname: x\n').error, /no closing/);
  });

  it('refuses YAML that does not parse or is not a mapping', () => {
    assert.match(splitFrontmatter('---\nname: [x\n---\nbody\n').error, /not valid YAML/);
    assert.match(splitFrontmatter('---\n- a\n- b\n---\nbody\n').error, /key: value/);
  });
});

describe('checkName', () => {
  it('accepts kebab-case that matches the folder', () => {
    assert.deepEqual(checkName('add-endpoint', 'add-endpoint'), []);
  });

  it('names each broken rule', () => {
    assert.deepEqual(checkName(undefined, 'x'), ['name is missing']);
    assert.match(checkName('Add_Endpoint', 'Add_Endpoint')[0], /lowercase words/);
    assert.match(checkName('add-endpoint', 'endpoint')[0], /does not match its folder/);
    assert.match(checkName('claude-helper', 'claude-helper')[0], /contains "claude"/);
    assert.match(checkName('a'.repeat(65), 'a'.repeat(65))[0], /65 characters/);
    assert.match(checkName('double--hyphen')[0], /lowercase words/);
  });
});

describe('checkDescription and checkKeys', () => {
  it('needs a description within the limits, with no angle brackets', () => {
    assert.deepEqual(checkDescription('Adds things.'), []);
    assert.deepEqual(checkDescription('  '), ['description is missing or empty']);
    assert.deepEqual(checkDescription(42), ['description is missing or empty']);
    assert.match(checkDescription('x'.repeat(1025))[0], /1025 characters/);
    assert.deepEqual(checkDescription('Use <id>'), ['description contains < or >']);
    const long = checkDescription('x'.repeat(1000), 'y'.repeat(600));
    assert.match(long[0], /cuts them at 1536/);
  });

  it('reports a key Claude Code does not know', () => {
    assert.deepEqual(checkKeys({ name: 'a', description: 'b', 'allowed-tools': 'x' }), []);
    assert.deepEqual(checkKeys({ name: 'a', descripton: 'b' }), [
      'unknown frontmatter key "descripton" (Claude Code would ignore it)',
    ]);
  });
});

describe('checkBody and linkedFiles', () => {
  it('counts lines and refuses an empty or oversized body', () => {
    assert.deepEqual(checkBody('# A\n\ntext\n\n'), { lines: 3, problems: [] });
    assert.deepEqual(checkBody('\n\n').problems, ['the body is empty']);
    assert.match(checkBody('x\n'.repeat(501)).problems[0], /501 lines/);
  });

  it('finds links and skill-dir paths, but not URLs, anchors or code', () => {
    const body = [
      'See [the list](checklist.md#steps) and [docs](https://example.com/x).',
      'Also [here](#top) and [up](./reference/api.md).',
      '`[not a link](nope.md)`',
      '```text',
      '[inside a fence](fenced.md)',
      'node ${CLAUDE_SKILL_DIR}/scripts/run.mjs',
      '```',
      'Run ${CLAUDE_SKILL_DIR}\\scripts\\other.mjs, then stop.',
    ].join('\n');
    assert.deepEqual(linkedFiles(body), [
      'checklist.md',
      'reference/api.md',
      'scripts/other.mjs',
      'scripts/run.mjs',
    ]);
  });
});

describe('lintTriggers', () => {
  const rules = {
    actions: ['add', 'create', 'build'],
    triggers: ['endpoint', 'route', 'API', 'OpenAPI', 'handler', 'HTTP'],
    min: 2,
  };

  it('passes an action and two trigger words, whole words only', () => {
    const lint = lintTriggers('Add an HTTP endpoint to the API.', rules);
    assert.deepEqual(lint.problems, []);
    assert.deepEqual(lint.action, ['add']);
    assert.deepEqual(lint.trigger, ['endpoint', 'API', 'HTTP']);
  });

  it('says what is missing', () => {
    const lint = lintTriggers('Helps with routes in general.', rules);
    assert.equal(lint.problems.length, 2);
    assert.match(lint.problems[0], /names no action/);
    assert.match(lint.problems[1], /has 0 of the trigger words/);
    const one = lintTriggers('Create a route.', rules);
    assert.deepEqual(one.problems, [
      'has 1 of the trigger words (route); needs 2 of: endpoint, route, API, ' +
        'OpenAPI, handler, HTTP',
    ]);
  });

  it('matches a trigger of two words', () => {
    const lint = lintTriggers('Write the release notes for a tag.', {
      actions: ['write'],
      triggers: ['release notes', 'changelog'],
      min: 1,
    });
    assert.deepEqual(lint.problems, []);
  });
});

describe('checkSkillText and checkSkillDir', () => {
  it('passes a good skill and collects its links', () => {
    const result = checkSkillText(GOOD, 'add-endpoint');
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.links, ['checklist.md', 'scripts/new-route.mjs']);
  });

  it('checks linked files and runs node --check on scripts', () => {
    const root = mkdtempSync(join(tmpdir(), 'shoal-skill-'));
    try {
      const dir = join(root, '.claude', 'skills', 'add-endpoint');
      mkdirSync(join(dir, 'scripts'), { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), GOOD);
      writeFileSync(join(dir, 'scripts', 'new-route.mjs'), 'export const a = ;\n');
      const bad = checkSkillDir(root, 'add-endpoint');
      assert.equal(bad.ok, false);
      assert.equal(bad.problems.length, 2);
      assert.match(bad.problems[0], /missing file: checklist\.md/);
      assert.match(bad.problems[1], /new-route\.mjs fails node --check/);
      writeFileSync(join(dir, 'checklist.md'), '# Checklist\n');
      writeFileSync(join(dir, 'scripts', 'new-route.mjs'), 'export const a = 1;\n');
      const good = checkSkillDir(root, 'add-endpoint');
      assert.deepEqual(good.problems, []);
      assert.deepEqual(good.scripts, ['scripts/new-route.mjs']);
      const none = checkSkillDir(root, 'release-notes');
      assert.equal(none.missing, true);
      assert.deepEqual(none.problems, ['there is no .claude/skills/release-notes/SKILL.md']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
