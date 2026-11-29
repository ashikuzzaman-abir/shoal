import { expect, test } from '@playwright/test';
import { findChrome } from './find-chrome.ts';

// Skipping here, at file level, happens before Playwright prepares a
// browser, so a machine without Chrome never tries to download one.
test.skip(findChrome() === null, 'Chrome is not installed; set CHROME_PATH');

// One pass through the web view in the installed Chrome: create an issue,
// move it through the statuses, comment on it and find it in the filters.
test('create, update and filter an issue in the browser', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/issues$/);
  await expect(page.getByTestId('issue-row')).toHaveCount(0);

  await page.getByTestId('new-issue').click();
  const form = page.getByTestId('issue-form');
  await form.getByLabel('Title').fill('Smoke test issue');
  await form.getByLabel('Description').fill('Created by the smoke test.');
  await form.getByLabel('Due date').fill('+3d');
  await form.getByRole('button', { name: 'Create issue' }).click();

  await expect(page.getByTestId('issue-title')).toHaveText('Smoke test issue');
  await expect(page.getByTestId('issue-status')).toHaveText('Open');
  await expect(page.getByTestId('issue-due')).toContainText('due in 3 days');

  await page.getByTestId('set-status-in_progress').click();
  await expect(page.getByTestId('issue-status')).toHaveText('In progress');

  const comment = page.getByTestId('comment-form');
  await comment.getByLabel('Author').fill('Smoke');
  await comment.getByLabel('Comment').fill('Checked in a real browser.');
  await comment.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.getByTestId('comment')).toHaveCount(1);

  await page.goto('/issues');
  const row = page.getByTestId('issue-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Smoke test issue');

  await page.getByTestId('filter-closed').click();
  await expect(page.getByTestId('issue-row')).toHaveCount(0);

  await page.goto('/issues/1');
  await page.getByTestId('set-status-closed').click();
  await expect(page.getByTestId('issue-status')).toHaveText('Closed');

  await page.goto('/issues?status=closed');
  await expect(page.getByTestId('issue-row')).toHaveCount(1);
  await page.getByTestId('filter-active').click();
  await expect(page.getByTestId('issue-row')).toHaveCount(0);
});
