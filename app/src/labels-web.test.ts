import { describe, expect, it } from 'vitest';
import { addIssue, sendJson, testApp } from './testing.ts';
import type { TestApp } from './testing.ts';

const link = (name: string) =>
  `<a data-testid="label" href="/issues?label=${name}">${name}</a>`;

async function attach(t: TestApp, id: number, name: string): Promise<void> {
  await sendJson(t.app, 'POST', `/api/issues/${id}/labels`, { name });
}

function rowIds(html: string): number[] {
  return [...html.matchAll(/data-issue-id="(\d+)"/g)]
    .map((m) => Number(m[1]))
    .sort();
}

describe('labels on the detail page', () => {
  it('links each label to the filtered list', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await attach(t, id, 'docs');
    await attach(t, id, 'api');
    const html = await (await t.app.request(`/issues/${id}`)).text();
    expect(html).toContain('data-testid="issue-labels"');
    expect(html).toContain(link('api'));
    expect(html).toContain(link('docs'));
  });

  it('says none when there are no labels', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const html = await (await t.app.request(`/issues/${id}`)).text();
    const at = html.indexOf('data-testid="issue-labels"');
    expect(html.slice(at, at + 160)).toContain('none');
    expect(html).not.toContain('data-testid="label"');
  });
});

describe('labels on the list page', () => {
  it('shows each row\'s labels', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await attach(t, id, 'docs');
    const html = await (await t.app.request('/issues')).text();
    expect(html).toContain(link('docs'));
  });

  it('filters with ?label= and keeps the status links plain', async () => {
    const t = testApp();
    const open = addIssue(t.db, { title: 'open one' });
    const done = addIssue(t.db, { title: 'done one', status: 'closed' });
    addIssue(t.db, { title: 'plain one' });
    await attach(t, open, 'docs');
    await attach(t, done, 'docs');
    const page = async (path: string) => (await t.app.request(path)).text();
    expect(rowIds(await page('/issues?label=Docs'))).toEqual([open]);
    expect(rowIds(await page('/issues?label=docs&status=all'))).toEqual([
      open,
      done,
    ]);
    const closed = await page('/issues?label=docs&status=closed');
    expect(rowIds(closed)).toEqual([done]);
    expect(closed).toContain('href="/issues?status=closed"');
  });

  it('shows the 400 page for a bad label name', async () => {
    const t = testApp();
    const res = await t.app.request('/issues?label=Bad%20Name');
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('invalid label: Bad Name');
  });
});
