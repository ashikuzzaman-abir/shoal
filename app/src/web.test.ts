import { describe, expect, it } from 'vitest';
import { addComment, addIssue, sendForm, testApp } from './testing.ts';

async function page(res: Response): Promise<string> {
  return res.text();
}

describe('the list page', () => {

  it('shows active issues and hides closed ones by default', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'Visible one' });
    addIssue(db, { title: 'Finished one', status: 'closed' });
    const html = await page(await app.request('/issues'));
    expect(html).toContain('data-testid="issue-list"');
    expect(html).toContain('Visible one');
    expect(html).not.toContain('Finished one');
  });

  it('filters with the status query', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'Visible one' });
    addIssue(db, { title: 'Finished one', status: 'closed' });
    const html = await page(await app.request('/issues?status=closed'));
    expect(html).toContain('Finished one');
    expect(html).not.toContain('Visible one');
    expect(html).toContain('data-testid="filter-in_progress"');
  });
});

describe('creating an issue on the web', () => {

  it('creates the issue and redirects to its page', async () => {
    const { app, db } = testApp();
    const res = await sendForm(app, '/issues', {
      title: 'From the form',
      body: 'Some text',
      due_date: 'tomorrow',
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/issues/1');
    const row = db.prepare('SELECT * FROM issues WHERE id = 1').get();
    expect(row).toMatchObject({ title: 'From the form', due_date: '2026-11-30' });
  });

  it('re-renders the form with the message and the entered values', async () => {
    const { app } = testApp();
    const res = await sendForm(app, '/issues', {
      title: 'Kept title',
      due_date: 'whenever',
    });
    expect(res.status).toBe(400);
    const html = await page(res);
    expect(html).toContain('data-testid="form-error"');
    expect(html).toContain('invalid due date: whenever');
    expect(html).toContain('value="Kept title"');
  });
});

describe('the detail page', () => {
  it('shows the issue, its comments and the status buttons', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { title: 'Detail me', due_date: '2026-12-01' });
    addComment(db, id, 'Ines', 'First note');
    const html = await page(await app.request(`/issues/${id}`));
    expect(html).toContain('Detail me');
    expect(html).toContain('due in 2 days');
    expect(html).toContain('First note');
    expect(html).toContain('data-testid="comment-form"');
    expect(html).toContain('data-testid="set-status-closed"');
  });

  it('renders the body as escaped text', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { body: 'Use <b>bold</b> & <script>x()</script>' });
    const html = await page(await app.request(`/issues/${id}`));
    expect(html).not.toContain('<b>bold</b>');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });
});

describe('changing status and commenting on the web', () => {
  it('changes status and stamps closed_at', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const res = await sendForm(app, `/issues/${id}/status`, { status: 'closed' });
    expect(res.status).toBe(303);
    const row = db.prepare('SELECT status, closed_at FROM issues WHERE id = ?');
    expect(row.get(id)).toEqual({
      status: 'closed',
      closed_at: '2026-11-29T09:00:00.000Z',
    });
  });

  it('adds a comment and redirects back', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const res = await sendForm(app, `/issues/${id}/comments`, {
      author: 'Ines',
      body: 'Works for me.',
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`/issues/${id}`);
    const row = db.prepare('SELECT COUNT(*) AS n FROM comments').get();
    expect((row as { n: number }).n).toBe(1);
  });
});
