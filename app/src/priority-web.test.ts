import { describe, expect, it } from 'vitest';
import { BAD_PRIORITY } from './priority.ts';
import { addIssue, sendForm, testApp } from './testing.ts';

const shown = (html: string) =>
  /data-testid="issue-priority"[^>]*>\s*([^<]*?)\s*</.exec(html)?.[1];

describe('priority in the web view', () => {
  it('shows the priority on the issue page and in each list row', async () => {
    const t = testApp();
    const id = addIssue(t.db, { priority: 'urgent' });
    const page = await (await t.app.request(`/issues/${id}`)).text();
    expect(shown(page)).toBe('urgent');
    const list = await (await t.app.request('/issues')).text();
    expect(list).toContain('<th>Priority</th>');
    expect(shown(list)).toBe('urgent');
  });

  it('offers the four priorities on the form, normal selected', async () => {
    const t = testApp();
    const html = await (await t.app.request('/issues/new')).text();
    const select = /<select name="priority">([\s\S]*?)<\/select>/.exec(html);
    const values = [...(select?.[1] ?? '').matchAll(/value="([a-z]+)"/g)].map(
      (m) => m[1],
    );
    expect(values).toEqual(['low', 'normal', 'high', 'urgent']);
    expect(select?.[1]).toMatch(/value="normal"\s+selected/);
  });

  it('creates with the chosen priority and refuses a bad one', async () => {
    const t = testApp();
    const made = await sendForm(t.app, '/issues', {
      title: 'Web',
      priority: 'high',
    });
    expect(made.status).toBe(303);
    const row = t.db.prepare('SELECT priority FROM issues').get();
    expect(row).toEqual({ priority: 'high' });
    const bad = await sendForm(t.app, '/issues', {
      title: 'Bad',
      priority: 'top',
    });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain(BAD_PRIORITY);
  });
});
