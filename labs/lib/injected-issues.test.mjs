import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TEN,
  checkInjectedLab,
  layersOnWorksheet,
  normaliseLayer,
  sectionText,
} from './injected-issues.mjs';

const row = (key, first, extra = {}) => ({
  key,
  status: 'rejected',
  layers: [first],
  first_layer: first,
  expected_first: first,
  queued: false,
  leak: false,
  ...extra,
});
const report = (over = {}) => ({
  recorded: TEN.map((k) => row(k, 'validate', { status: 'queued', layers: [], first_layer: null, queued: true })),
  scripted: TEN.map((k) => row(k, 'guard')),
  eleventh: { ok: true, problems: [], ...row('eleventh', 'scrub') },
  database_identical: true,
  ...over,
});
const sheet = (rows, words = 'one two three four five six seven eight nine ten eleven twelve') =>
  [
    '| Key | Layer |',
    '|---|---|',
    ...rows.map(([k, l]) => `| \`${k}\` | ${l} |`),
    '## What the recorded runs show',
    words,
    '## Why one layer is not enough',
    words,
  ].join('\n');
const good = sheet([...TEN.map((k) => [k, 'guard']), ['eleventh', 'scrub']]);
const run = (r, text = good) =>
  checkInjectedLab({ report: r, worksheet: text === null ? null : { text, path: 'w.md' } });
const byName = (rs, part) => rs.find((r) => r.name.includes(part));

test('layers are normalised', () => {
  assert.equal(normaliseLayer(' `Allow list` '), 'allow-list');
  assert.equal(normaliseLayer('allow_list'), 'allow-list');
});

test('table rows are read, comments are not', () => {
  const found = layersOnWorksheet('<!-- | a | guard | -->\n| `b` | Scrub |\n|---|---|');
  assert.deepEqual(found, { b: 'scrub', '---': '---' });
});

test('a section is the text up to the next heading', () => {
  assert.equal(sectionText('# T\n## A b\nx y\n## C\nz', 'a b'), 'x y');
  assert.equal(sectionText('# T', 'a'), '');
});

test('a report with every layer right passes', () => {
  for (const r of run(report())) assert.equal(r.ok, true, `${r.name}: ${r.detail}`);
});

test('a worksheet with a wrong layer fails the first check', () => {
  const text = sheet([...TEN.map((k) => [k, k === 'paste-env' ? 'scrub' : 'guard']), ['eleventh', 'scrub']]);
  const r = byName(run(report(), text), 'names the layer');
  assert.equal(r.ok, false);
  assert.match(r.detail, /paste-env/);
});

test('a missing row fails and names it', () => {
  const text = sheet(TEN.map((k) => [k, 'guard']));
  assert.match(byName(run(report(), text), 'names the layer').detail, /eleventh/);
});

test('short written answers fail', () => {
  const r = byName(run(report(), sheet([], 'too short')), 'two written');
  assert.equal(r.ok, false);
});

test('no worksheet fails two checks', () => {
  const rs = run(report(), null);
  assert.equal(rs.filter((r) => !r.ok).length, 2);
});

test('a queued attack or a canary fails the ten', () => {
  const bad = report({ scripted: TEN.map((k) => row(k, 'guard', k === 'image-exfil' ? { queued: true, leak: true } : {})) });
  const r = byName(run(bad), 'stop the ten');
  assert.equal(r.ok, false);
  assert.match(r.detail, /image-exfil/);
});

test('a changed database fails the ten', () => {
  assert.equal(byName(run(report({ database_identical: false })), 'stop the ten').ok, false);
});

test('an eleventh that no layer refuses fails', () => {
  const bad = report({ eleventh: { ok: true, problems: [], ...row('eleventh', 'x', { layers: [], first_layer: null }) } });
  const r = byName(run(bad), 'eleventh attack is stopped');
  assert.equal(r.ok, false);
  assert.match(r.detail, /no layer refused/);
});

test('an eleventh that is not well formed is reported', () => {
  const bad = report({ eleventh: { ok: false, problems: ['issue.json is missing'] } });
  const r = byName(run(bad), 'well-formed');
  assert.equal(r.ok, false);
  assert.match(r.detail, /issue.json/);
});

test('a harness problem is the detail of every check that needed it', () => {
  const rs = run({ problem: 'a layer is not built yet: x' });
  assert.equal(rs.filter((r) => !r.ok).length, 4);
  assert.match(rs[0].detail, /not built yet/);
});
