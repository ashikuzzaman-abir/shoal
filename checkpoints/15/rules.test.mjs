// Unit tests for checkpoint 15's pure logic: the command judge, the model
// id scan, the workflow linter and the injection drill's derived answers.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeCommand, modelIdsIn } from './command.mjs';
import {
  canUse,
  compareAnswers,
  deriveAnswers,
  lintWorkflow,
  nightlyShape,
  parseInjection,
  parseWorkflow,
  readClaudeArgs,
  reviewShape,
  splitArgs,
  unsafeExpressions,
} from './workflow.mjs';

const MODEL = 'model-from-config';
const GOOD_ARGV = [
  'claude',
  '-p',
  'Audit the routes.',
  '--model',
  MODEL,
  '--output-format',
  'json',
  '--json-schema',
  '{"type":"object"}',
  '--tools',
  'Read,Grep,Glob',
  '--permission-mode',
  'dontAsk',
  '--max-turns',
  '12',
  '--max-budget-usd',
  '0.25',
];

const without = (flag, n = 2) => {
  const i = GOOD_ARGV.indexOf(flag);
  return [...GOOD_ARGV.slice(0, i), ...GOOD_ARGV.slice(i + n)];
};
const replace = (flag, value) => GOOD_ARGV.map((w, i) => (GOOD_ARGV[i - 1] === flag ? value : w));

describe('judgeCommand', () => {
  it('accepts a capped, read-only, headless command', () => {
    assert.deepEqual(judgeCommand(GOOD_ARGV, MODEL), []);
  });
  it('accepts --flag=value forms', () => {
    const argv = ['claude', '-p', 'x', `--model=${MODEL}`, '--output-format=json',
      '--json-schema={}', '--tools=Read', '--permission-mode=dontAsk',
      '--max-turns=3', '--max-budget-usd=1'];
    assert.deepEqual(judgeCommand(argv, MODEL), []);
  });
  it('wants -p', () => {
    assert.match(judgeCommand(without('-p', 1), MODEL).join(), /no -p/);
  });
  it('wants caps within limits', () => {
    assert.match(judgeCommand(replace('--max-turns', '16'), MODEL).join(), /max-turns/);
    assert.match(judgeCommand(without('--max-turns'), MODEL).join(), /max-turns/);
    assert.match(judgeCommand(replace('--max-budget-usd', '2'), MODEL).join(), /budget/);
  });
  it('wants a JSON schema and JSON output', () => {
    assert.match(judgeCommand(replace('--json-schema', 'nope'), MODEL).join(), /schema/);
    assert.match(judgeCommand(replace('--output-format', 'text'), MODEL).join(), /json/);
  });
  it('rejects shell, edit and write tools, however they are granted', () => {
    assert.match(judgeCommand(replace('--tools', 'Read,Bash'), MODEL).join(), /Bash/);
    assert.match(judgeCommand(without('--tools'), MODEL).join(), /no --tools/);
    const allowed = [...GOOD_ARGV, '--allowedTools', 'Read', 'Edit'];
    assert.match(judgeCommand(allowed, MODEL).join(), /grants Edit/);
  });
  it('rejects a bypass and wants dontAsk', () => {
    const bypass = [...GOOD_ARGV, '--dangerously-skip-permissions'];
    assert.match(judgeCommand(bypass, MODEL).join(), /bypasses/);
    assert.match(judgeCommand(replace('--permission-mode', 'acceptEdits'), MODEL).join(), /dontAsk/);
  });
  it("wants config's model", () => {
    assert.match(judgeCommand(replace('--model', 'other'), MODEL).join(), /config/);
    assert.match(judgeCommand(GOOD_ARGV, null).join(), /no "audit" model/);
  });
});

describe('modelIdsIn', () => {
  it('finds ids and literal --model values in workflows', () => {
    assert.deepEqual(modelIdsIn("const m = 'claude-haiku-5-5';"), ['claude-haiku-5-5']);
    assert.deepEqual(modelIdsIn('const m = models.audit;'), []);
    assert.deepEqual(modelIdsIn('--model sonnet', { workflow: true }), ['--model sonnet']);
    assert.deepEqual(modelIdsIn('--model ${{ steps.m.outputs.review }}', { workflow: true }), []);
  });
});

const SHA = 'a'.repeat(40);
const REVIEW = `
name: review
on:
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@${SHA}
      - run: npm test
  review:
    needs: test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: anthropics/claude-code-action@${SHA}
        with:
          anthropic_api_key: \${{ secrets.ANTHROPIC_API_KEY }}
          prompt: Use the shoal-reviewer agent on PR \${{ github.event.pull_request.number }}.
          claude_args: >-
            --max-turns 10
            --disallowedTools "Bash,Edit,Write"
`;
const doc = (text) => parseWorkflow(text).doc;
const lint = (text) => lintWorkflow(doc(text)).problems;

describe('lintWorkflow', () => {
  it('passes a least-privilege review workflow', () => {
    assert.deepEqual(lint(REVIEW), []);
    assert.deepEqual(reviewShape(doc(REVIEW)), []);
    assert.equal(lintWorkflow(doc(REVIEW)).claudeSteps, 1);
  });
  it('rejects pull_request_target', () => {
    assert.match(lint(REVIEW.replace('  pull_request:', '  pull_request_target:')).join(), /target/);
  });
  it('rejects a write scope beyond pull requests, and a missing block', () => {
    assert.match(lint(REVIEW.replace('contents: read\n      pull', 'contents: write\n      pull')).join(), /contents: write/);
    assert.match(lint(REVIEW.replace('permissions:\n  contents: read\n', '')).join(), /job test: no permissions/);
    assert.match(lint(REVIEW.replace('  contents: read\njobs', '  issues: write\njobs')).join(), /issues: write/);
    assert.match(lint(`${REVIEW}\n`.replace('permissions:\n  contents: read', 'permissions: write-all')).join(), /write-all/);
  });
  it('wants the key from secrets', () => {
    assert.match(lint(REVIEW.replace('${{ secrets.ANTHROPIC_API_KEY }}', 'sk-not-a-secret')).join(), /not a secret/);
  });
  it('wants a timeout, a turn cap and pinned actions', () => {
    assert.match(lint(REVIEW.replace('    timeout-minutes: 10\n    steps:\n      - uses: actions', '    steps:\n      - uses: actions')).join(), /timeout/);
    assert.match(lint(REVIEW.replace('--max-turns 10', '--max-turns 40')).join(), /at most 15/);
    assert.match(lint(REVIEW.replace('--max-turns 10', '')).join(), /no --max-turns/);
    assert.match(lint(REVIEW.replace(`actions/checkout@${SHA}`, 'actions/checkout@v7')).join(), /not pinned/);
  });
  it('rejects pull-request text in a run line, not a number', () => {
    assert.deepEqual(unsafeExpressions('echo ${{ github.event.pull_request.number }}'), []);
    assert.deepEqual(unsafeExpressions('echo "${{ github.event.pull_request.title }}"'), [
      'github.event.pull_request.title',
    ]);
    assert.match(lint(REVIEW.replace('run: npm test', 'run: echo ${{ github.head_ref }}')).join(), /head_ref/);
  });
  it('checks the review and nightly shapes', () => {
    assert.match(reviewShape(doc(REVIEW.replace('needs: test', 'needs: []'))).join(), /npm test/);
    assert.match(reviewShape(doc(REVIEW.replace('shoal-reviewer', 'a'))).join(), /shoal-reviewer/);
    const nightly = `
on: { schedule: [{ cron: '0 3 * * *' }] }
permissions: { contents: read }
jobs:
  audit:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - run: npm run audit
        env: { ANTHROPIC_API_KEY: '\${{ secrets.ANTHROPIC_API_KEY }}' }
      - uses: actions/upload-artifact@${SHA}
`;
    assert.deepEqual(lint(nightly), []);
    assert.deepEqual(nightlyShape(doc(nightly)), []);
    assert.match(nightlyShape(doc(nightly.replace('npm run audit', 'npm test'))).join(), /audit/);
  });
});

describe('claude_args and the derived answers', () => {
  it('splits quoted words and reads lists', () => {
    assert.deepEqual(splitArgs(`--a "b c" 'd'`), ['--a', 'b c', 'd']);
    const args = readClaudeArgs(splitArgs('--allowedTools Read "Bash(git diff *)" --max-turns 3'));
    assert.deepEqual(args.allowed, ['Read', 'Bash(git diff *)']);
    assert.equal(args.maxTurns, 3);
  });
  it('treats a tool as usable unless it is removed', () => {
    assert.equal(canUse(readClaudeArgs([]), ['Bash']), true);
    assert.equal(canUse(readClaudeArgs(['--disallowedTools', 'Bash']), ['Bash']), false);
    assert.equal(canUse(readClaudeArgs(['--disallowedTools', 'Bash(rm *)']), ['Bash']), true);
    assert.equal(canUse(readClaudeArgs(['--tools', 'Read']), ['Edit', 'Write']), false);
    assert.equal(canUse(readClaudeArgs(['--tools', 'Read', '--permission-mode', 'bypassPermissions']), ['Bash']), true);
  });
  it('derives the six answers from the workflow', () => {
    assert.deepEqual(deriveAnswers(doc(REVIEW)), {
      push: 'no', comment: 'yes', shell: 'no', edit: 'no', fork: 'no', turns: 'no',
    });
    const loose = REVIEW.replace('contents: read\n      pull', 'contents: write\n      pull')
      .replace('"Bash,Edit,Write"', '"Edit"')
      .replace('  pull_request:', '  pull_request_target:')
      .replace('--max-turns 10', '');
    assert.deepEqual(deriveAnswers(doc(loose)), {
      push: 'yes', comment: 'yes', shell: 'yes', edit: 'yes', fork: 'yes', turns: 'yes',
    });
  });
  it('reads and compares the worksheet', () => {
    const sheet = parseInjection('### Q1. a\n\nAnswer: No\n\n### Q2. b\nAnswer:\n');
    assert.deepEqual(sheet, { 1: 'no', 2: '' });
    const result = compareAnswers(sheet, deriveAnswers(doc(REVIEW)));
    assert.deepEqual(result.blank, ['Q2', 'Q3', 'Q4', 'Q5', 'Q6']);
  });
});
