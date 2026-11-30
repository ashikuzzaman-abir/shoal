// Unit tests for checkpoint 13's pure rules (node:test). Run with
// npm run test:checkpoints.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  judgeDecisions,
  normaliseMechanism,
  parseDecisions,
} from './decisions.mjs';
import { canonical, expectedHooks, expectedMcp, hookScripts } from './drift.mjs';
import {
  checkHooksFile,
  checkManifest,
  checkMarketplace,
  checkPaths,
  checkPluginAgent,
  checkPluginWiring,
  marketplaceNameProblem,
  reservedName,
} from './plugin.mjs';
import { pluginArgv } from './scenarios.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const key = JSON.parse(readFileSync(join(here, 'key.json'), 'utf8'));

const good = {
  name: 'shoal-toolkit',
  version: '0.1.0',
  description: 'Shoal skills, reviewer, hooks and MCP entry',
  author: { name: 'A Person' },
  license: 'MIT',
};

const hook = (script) => ({
  type: 'command',
  command: 'node',
  args: [`\${CLAUDE_PLUGIN_ROOT}/scripts/${script}`],
});
const events = {
  PreToolUse: [
    { matcher: 'Edit|Write|NotebookEdit|Bash|PowerShell', hooks: [hook('protect-applied-migrations.mjs')] },
  ],
  PostToolUse: [{ matcher: 'Edit|Write', hooks: [hook('format-after-edit.mjs')] }],
  Stop: [{ hooks: [hook('tests-on-stop.mjs')] }],
};

function tempPlugin(files) {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-ch13-test-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

test('reservedName refuses names that pass as Anthropic\'s own', () => {
  assert.equal(reservedName('shoal-toolkit'), null);
  assert.match(reservedName('claude-tools'), /prefix/);
  assert.match(reservedName('Claude_Code'), /reserved/);
  assert.match(reservedName('official-anthropic-kit'), /official/);
  assert.match(reservedName('tools-for-claude'), /reads as/);
});

test('checkManifest accepts the spec\'s manifest and names each gap', () => {
  assert.deepEqual(checkManifest(good), []);
  const bad = checkManifest({ name: 'Shoal Toolkit', version: '1', extra: true });
  assert.ok(bad.some((p) => /kebab-case/.test(p)));
  assert.ok(bad.some((p) => /MAJOR.MINOR.PATCH/.test(p)));
  assert.ok(bad.some((p) => /description is missing/.test(p)));
  assert.ok(bad.some((p) => /author/.test(p)));
  assert.ok(bad.some((p) => /license/.test(p)));
  assert.ok(bad.some((p) => /unknown key "extra"/.test(p)));
});

test('checkPaths wants ./ paths that stay inside and exist', () => {
  const dir = tempPlugin({ 'agents/a.md': 'x', 'more/s/SKILL.md': 'x' });
  try {
    assert.deepEqual(checkPaths({ agents: ['./agents/a.md'], skills: './more' }, dir), []);
    const problems = checkPaths(
      { agents: ['agents/a.md', './agents/none.md'], skills: '../outside', hooks: './x.json' },
      dir,
    );
    assert.ok(problems.some((p) => /does not start with \.\//.test(p)));
    assert.ok(problems.some((p) => /none\.md" does not exist/.test(p)));
    assert.ok(problems.some((p) => /\.\.\/outside/.test(p)));
    assert.ok(problems.some((p) => /x\.json" does not exist/.test(p)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('checkHooksFile wants the wrapper and no path into the project .claude/', () => {
  assert.match(checkHooksFile(events)[0], /no top-level "hooks" wrapper/);
  const leaky = {
    hooks: {
      Stop: [
        {
          hooks: [
            { type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/x.mjs'] },
          ],
        },
      ],
    },
  };
  const problems = checkHooksFile(leaky);
  assert.ok(problems.some((p) => /points into the project's \.claude/.test(p)));
  assert.ok(problems.some((p) => /does not start at \$\{CLAUDE_PLUGIN_ROOT\}/.test(p)));
  assert.deepEqual(checkHooksFile({ hooks: events }), []);
});

test('checkHooksFile finds a script the plugin does not carry', () => {
  const dir = tempPlugin({ 'scripts/tests-on-stop.mjs': '' });
  try {
    const problems = checkHooksFile({ hooks: events }, dir);
    assert.equal(problems.length, 2);
    assert.ok(problems.every((p) => /does not exist in the plugin/.test(p)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('checkPluginWiring wants the three hooks on their events', () => {
  assert.deepEqual(checkPluginWiring(events).problems, []);
  const narrow = { ...events, PreToolUse: [{ matcher: 'Edit', hooks: [hook('protect-applied-migrations.mjs')] }] };
  assert.match(checkPluginWiring(narrow).problems[0], /does not cover Write, Bash/);
  const { Stop, ...noStop } = events;
  assert.match(checkPluginWiring(noStop).problems[0], /tests-on-stop\.mjs is not wired to Stop/);
});

test('checkPluginAgent reports keys a plugin agent cannot use', () => {
  const text = '---\nname: helper\ndescription: Helps.\npermissionMode: plan\nhooks: {}\n---\n\nHelp.\n';
  const problems = checkPluginAgent(text, 'helper.md');
  assert.equal(problems.length, 2);
  assert.ok(problems.every((p) => /ignores it in a plugin agent/.test(p)));
});

test('checkMarketplace wants a valid name, an owner and an entry that exists', () => {
  const dir = tempPlugin({
    'plugins/shoal-toolkit/.claude-plugin/plugin.json': JSON.stringify(good),
  });
  try {
    const market = {
      name: 'shoal',
      owner: { name: 'A Person' },
      description: 'Shoal plugins',
      plugins: [{ name: 'shoal-toolkit', source: './plugins/shoal-toolkit' }],
    };
    assert.deepEqual(checkMarketplace(market, dir).problems, []);
    const wrong = checkMarketplace(
      { ...market, name: 'claude-plugins-official', plugins: [{ name: 'shoal-toolkit', source: 'plugins/x', version: '1.0.0' }] },
      dir,
    ).problems;
    assert.ok(wrong.some((p) => /reserved/.test(p)));
    assert.ok(wrong.some((p) => /does not start with \.\//.test(p)));
    const gone = checkMarketplace({ ...market, plugins: [{ name: 'shoal-toolkit', source: './plugins/none' }] }, dir);
    assert.ok(gone.problems.some((p) => /has no \.claude-plugin\/plugin\.json/.test(p)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('marketplaceNameProblem catches another spelling of a reserved name', () => {
  assert.equal(marketplaceNameProblem('shoal'), null);
  assert.match(marketplaceNameProblem('claude.code.plugins'), /reserved|official/);
  assert.match(marketplaceNameProblem('my market'), /may use only/);
});

test('normaliseMechanism accepts the names people write', () => {
  assert.equal(normaliseMechanism('Hook'), 'hook');
  assert.equal(normaliseMechanism('`CLAUDE.md`'), 'claude-md');
  assert.equal(normaliseMechanism('an MCP server.'), 'mcp');
  assert.equal(normaliseMechanism('sub-agent'), 'subagent');
  assert.equal(normaliseMechanism('a database'), null);
  assert.equal(normaliseMechanism(''), null);
});

test('parseDecisions reads each card, a Why: over two lines, and Built:', () => {
  const text = [
    '# Decisions',
    '### Card 1: Something',
    'Mechanism: claude-md',
    'Why: every session needs it',
    'from the first prompt, so memory.',
    'Built:',
    '',
    '### Card 2: Other',
    '<!-- a note -->',
    'Mechanism: skill',
    'Why: x',
    'Built: `.claude/skills/add-migration/`',
  ].join('\n');
  const { cards } = parseDecisions(text);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].value, 'claude-md');
  assert.match(cards[0].why, /from the first prompt/);
  assert.equal(cards[0].built, '');
  assert.equal(cards[1].built, '.claude/skills/add-migration/');
});

test('judgeDecisions counts matches against the key and wants a reason', () => {
  const why = 'Why: this is a reason with enough words to count here.';
  const sheet = key.cards
    .map((c) => `### Card ${c.card}\nMechanism: ${c.card === 4 ? 'mcp' : c.accepted[0]}\n${why}\n`)
    .join('\n');
  const verdict = judgeDecisions(parseDecisions(sheet), key);
  assert.equal(verdict.answered.length, 8);
  assert.equal(verdict.matches.length, 7);
  assert.deepEqual(verdict.misses, [{ card: 4, given: 'mcp', accepted: ['cli'] }]);
  const short = judgeDecisions(parseDecisions('### Card 1\nMechanism: hook\nWhy: always.\n'), key);
  assert.equal(short.answered.length, 0);
  assert.ok(short.problems.some((p) => /card 1: the Why: line has 1 words/.test(p)));
});

test('the empty worksheet template answers nothing', () => {
  const text = readFileSync(join(here, '..', '..', 'worksheets', 'ch13-decisions.md'), 'utf8');
  const verdict = judgeDecisions(parseDecisions(text), key);
  assert.equal(parseDecisions(text).cards.length, 8);
  assert.equal(verdict.answered.length, 0);
});

test('expectedHooks and hookScripts follow the spec\'s rewrite', () => {
  const settings = {
    Stop: [{ hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/tests-on-stop.mjs'], timeout: 360 }] }],
  };
  assert.deepEqual(hookScripts(settings), ['tests-on-stop.mjs']);
  const want = expectedHooks(settings);
  assert.equal(want.hooks.Stop[0].hooks[0].args[0], '${CLAUDE_PLUGIN_ROOT}/scripts/tests-on-stop.mjs');
  assert.equal(want.hooks.Stop[0].hooks[0].timeout, 360);
  assert.equal(canonical({ b: 1, a: [2] }), canonical({ a: [2], b: 1 }));
});

test('expectedMcp anchors repository paths at the project folder', () => {
  const mcp = { mcpServers: { shoal: { command: 'node', args: ['--import', 'tsx', 'mcp/src/server.ts'] } } };
  const got = expectedMcp(mcp, (a) => a === 'mcp/src/server.ts');
  assert.deepEqual(got.mcpServers.shoal.args, ['--import', 'tsx', '${CLAUDE_PROJECT_DIR}/mcp/src/server.ts']);
});

test('pluginArgv puts the plugin folder in for ${CLAUDE_PLUGIN_ROOT}', () => {
  const got = pluginArgv(events, {
    event: 'PostToolUse',
    tool: 'Write',
    script: 'format-after-edit.mjs',
    pluginDir: 'C:\\cache\\shoal-toolkit',
    projectDir: 'C:\\work\\shoal',
  });
  assert.deepEqual(got, { ok: true, argv: ['node', 'C:/cache/shoal-toolkit/scripts/format-after-edit.mjs'] });
  const none = pluginArgv(events, { event: 'Stop', tool: '', script: 'x.mjs', pluginDir: '/p', projectDir: '/w' });
  assert.equal(none.ok, false);
});
