import { describe, expect, it } from 'vitest';
import { addIssue, sendJson, testApp } from './testing.ts';

const text = (html: string) =>
  /data-testid="issue-assignee"[^>]*>\s*([^<]*?)\s*</.exec(html)?.[1] ?? null;

describe('the assignee in the web view', () => {
  it('shows the name on the issue page, or nobody', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    expect(text(await (await app.request(`/issues/${id}`)).text())).toBe('nobody');
    await sendJson(app, 'PUT', `/api/issues/${id}/assignee`, { assignee: 'ines' });
    expect(text(await (await app.request(`/issues/${id}`)).text())).toBe('ines');
  });

  it('has an Assignee column in the list', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    await sendJson(app, 'PUT', `/api/issues/${id}/assignee`, { assignee: 'omar' });
    const html = await (await app.request('/issues')).text();
    expect(html).toMatch(/<th>Assignee<\/th>/);
    expect(text(html)).toBe('omar');
  });
});
