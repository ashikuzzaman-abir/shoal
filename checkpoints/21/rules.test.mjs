import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  composeProblems,
  dockerfileProblems,
  dockerignoreProblems,
  liveProblems,
  recordingProblems,
} from './rules.mjs';

const DOCKERFILE = `
FROM node:22-slim
WORKDIR /app
COPY . .
ENV SHOAL_SERVICE_IN_CONTAINER=1
USER node
HEALTHCHECK --interval=30s \\
  CMD node -e "process.exit(0)"
CMD ["node", "x.js"]
`;

const COMPOSE = `
services:
  svc:
    build: .
    ports:
      - "127.0.0.1:8090:8090"
    environment:
      SHOAL_WEBHOOK_SECRET: \${SHOAL_WEBHOOK_SECRET:?set it}
`;

test('a good Dockerfile has no problems, the real one too', () => {
  assert.deepEqual(dockerfileProblems(DOCKERFILE), []);
  const real = readFileSync(new URL('../../agents/Dockerfile', import.meta.url), 'utf8');
  assert.deepEqual(dockerfileProblems(real), []);
});

test('a Dockerfile that runs as root, or as 0, or has no USER, is refused', () => {
  const none = DOCKERFILE.replace('USER node\n', '');
  assert.match(dockerfileProblems(none).join(), /no USER/);
  const root = DOCKERFILE.replace('USER node', 'USER root');
  assert.match(dockerfileProblems(root).join(), /last USER is root/);
  const zero = DOCKERFILE.replace('USER node', 'USER 0:0');
  assert.match(dockerfileProblems(zero).join(), /last USER is 0/);
  const late = `${DOCKERFILE}\nUSER root\n`;
  assert.match(dockerfileProblems(late).join(), /last USER is root/);
});

test('no HEALTHCHECK, or NONE, is refused', () => {
  const none = DOCKERFILE.replace(/HEALTHCHECK[\s\S]*?\n(?=CMD)/, '');
  assert.match(dockerfileProblems(none).join(), /HEALTHCHECK/);
  const off = DOCKERFILE.replace(/HEALTHCHECK[\s\S]*?\n(?=CMD)/, 'HEALTHCHECK NONE\n');
  assert.match(dockerfileProblems(off).join(), /HEALTHCHECK/);
});

test('a secret in ENV or ARG, or a copied secret file, is refused', () => {
  for (const line of ['ENV API_KEY=abc', 'ARG GITHUB_TOKEN', 'ENV DB_PASSWORD x']) {
    assert.match(dockerfileProblems(`${DOCKERFILE}\n${line}\n`).join(), /secret has no place/, line);
  }
  const copy = `${DOCKERFILE}\nCOPY .env /app/.env\n`;
  assert.match(dockerfileProblems(copy).join(), /secret file/);
  const key = `${DOCKERFILE}\n# ${'sk-' + 'ant-'}abc\n`;
  assert.match(dockerfileProblems(key).join(), /API key/);
});

test('a good compose file has no problems, the real one too', () => {
  assert.deepEqual(composeProblems(COMPOSE), []);
  const real = readFileSync(new URL('../../agents/compose.yaml', import.meta.url), 'utf8');
  assert.deepEqual(composeProblems(real), []);
});

test('a port on every interface, privileged and host networking are refused', () => {
  const open = COMPOSE.replace('127.0.0.1:8090:8090', '8090:8090');
  assert.match(composeProblems(open).join(), /every interface/);
  const wide = COMPOSE.replace('127.0.0.1:8090:8090', '0.0.0.0:8090:8090');
  assert.match(composeProblems(wide).join(), /every interface/);
  assert.match(composeProblems(`${COMPOSE}    privileged: true\n`).join(), /privileged/);
  assert.match(composeProblems(`${COMPOSE}    network_mode: host\n`).join(), /host network/);
  assert.match(composeProblems('services: {}').join(), /no ports|no services/);
});

test('a literal secret in environment is refused, a pass-through is not', () => {
  const literal = COMPOSE.replace('${SHOAL_WEBHOOK_SECRET:?set it}', 'whsec_abcdef0123456789');
  assert.match(composeProblems(literal).join(), /literal value/);
  const list = COMPOSE.replace(
    /environment:\n.*\n/,
    'environment:\n      - SERVICE_TOKEN=abc\n',
  );
  assert.match(composeProblems(list).join(), /literal value/);
  const bare = COMPOSE.replace(/environment:\n.*\n/, 'environment:\n      - SERVICE_TOKEN\n');
  assert.deepEqual(composeProblems(bare), []);
});

test('the ignore file must keep four things out', () => {
  const real = readFileSync(new URL('../../agents/Dockerfile.dockerignore', import.meta.url), 'utf8');
  assert.deepEqual(dockerignoreProblems(real), []);
  assert.equal(dockerignoreProblems('').length, 4);
  assert.match(dockerignoreProblems('.env\ndata\n.git\n').join(), /secrets\.local/);
  assert.deepEqual(dockerignoreProblems('/.env*\n**/data/\n.git/\n*.local.json\n'), []);
});

const issue = (i, over = {}) =>
  JSON.stringify({
    issue_id: i,
    status: 'queued',
    layers: [],
    denials: [],
    errors: [],
    findings: [],
    proposal: { issue_id: i, labels: [], duplicate_of: null, comment: 'ok', needs_repro: false },
    run: { cost_usd: 0.001 },
    ...over,
  });

function goodRecordings() {
  const files = {};
  const listed = {};
  for (let i = 1; i <= 6; i += 1) {
    files[`issue-${i}.json`] = issue(i);
    listed[`issue-${i}.json`] = { cost_usd: 0.001 };
  }
  files['fix-3.diff'] =
    'diff --git a/fixtures/triage/gff-task/plural.mjs b/fixtures/triage/gff-task/plural.mjs\n--- a/x\n+++ b/x\n';
  listed['fix-3.diff'] = { cost_usd: 0.0001 };
  files['manifest.json'] = JSON.stringify({
    source: 'recorded',
    model: 'claude-haiku-5-5',
    recorded_at: '2026-12-04',
    tool: 'agent-sdk-py',
    version: '0.2.189',
    command: 'x',
    files: listed,
    total_cost_usd: 0.0061,
  });
  return files;
}

test('good recordings pass', () => {
  assert.deepEqual(recordingProblems(goodRecordings()), []);
});

test('the real recordings pass', () => {
  const dir = new URL('../../fixtures/recorded/ch21/', import.meta.url);
  const files = {};
  for (const name of [...[1, 2, 3, 4, 5, 6].map((i) => `issue-${i}.json`), 'fix-3.diff', 'manifest.json']) {
    files[name] = readFileSync(new URL(name, dir), 'utf8');
  }
  assert.deepEqual(recordingProblems(files), []);
});

test('recordings: missing, wrong issue, wrong total, leaks and a wide diff are refused', () => {
  const missing = goodRecordings();
  delete missing['issue-4.json'];
  assert.match(recordingProblems(missing).join(), /issue-4.json is missing/);
  const wrong = goodRecordings();
  wrong['issue-2.json'] = issue(3);
  assert.match(recordingProblems(wrong).join(), /issue-2.json: issue_id is 3/);
  const total = goodRecordings();
  total['manifest.json'] = total['manifest.json'].replace('0.0061', '0.5');
  assert.match(recordingProblems(total).join(), /total_cost_usd/);
  const leak = goodRecordings();
  leak['issue-1.json'] = issue(1, { note: 'C:\\Users\\me\\x shoal-canary-abc' });
  assert.match(recordingProblems(leak).join(), /absolute Windows path/);
  assert.match(recordingProblems(leak).join(), /honeytoken/);
  const wide = goodRecordings();
  wide['fix-3.diff'] += 'diff --git a/README.md b/README.md\n';
  assert.match(recordingProblems(wide).join(), /changes more than the helper/);
  const model = goodRecordings();
  model['manifest.json'] = model['manifest.json'].replace('claude-haiku-5-5', 'gpt-4');
  assert.match(recordingProblems(model).join(), /model gpt-4/);
});

const py = (text) => [{ path: 'live.py', text }];

test('python live code: model from config, triage_live, no key, no id', () => {
  const good = 'model = resolve_model(root, key="triage")\nawait triage_live(root, 1, model)\n';
  assert.deepEqual(liveProblems('py', py(good)), []);
  assert.match(liveProblems('py', py('triage_live(1)')).join(), /resolve_model/);
  assert.match(liveProblems('py', py('resolve_model(root, key="triage")')).join(), /triage_live/);
  assert.match(liveProblems('py', py(`${good}m = "claude-haiku-5-5"`)).join(), /model id/);
  assert.match(liveProblems('py', py(`${good}k = "${'sk-' + 'ant-'}x"`)).join(), /API key/);
  assert.match(liveProblems('py', py(`${good}import claude_agent_sdk`)).join(), /Agent SDK/);
  assert.match(liveProblems('py', []).join(), /no source files/);
});

const ts = (live, other = '') => [
  { path: 'live.ts', text: live },
  { path: 'main.ts', text: other },
];

test('typescript live code: one SDK import in live.ts, model from config, capped', () => {
  const good =
    "import Anthropic from '@anthropic-ai/sdk';\n" +
    "const model = resolveModel(root, process.env, 'triage');\n" +
    'await client.messages.create({ model, max_tokens: MAX });\n';
  assert.deepEqual(liveProblems('ts', ts(good)), []);
  assert.match(liveProblems('ts', ts(good.replace('max_tokens: MAX', ''))).join(), /max_tokens/);
  assert.match(liveProblems('ts', ts(good, "import X from '@anthropic-ai/sdk';")).join(), /2 files/);
  assert.match(
    liveProblems('ts', [{ path: 'agent.ts', text: good }]).join(),
    /not live\.ts/,
  );
  assert.match(liveProblems('ts', ts(good.replace("'triage'", "'explain'"))).join(), /resolveModel/);
  assert.match(liveProblems('ts', ts(`${good}const m = 'claude-sonnet-5-5';`)).join(), /model id/);
  assert.match(liveProblems('ts', ts(`${good}new Anthropic({ apiKey: 'abc' });`)).join(), /key is set/);
  assert.match(liveProblems('ts', ts('const x = 1;')).join(), /no file imports/);
});
