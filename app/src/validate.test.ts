import { describe, expect, it } from 'vitest';
import { validateIssuePatch, validateNewIssue } from './validate.ts';

const TODAY = '2026-11-29';

describe('validating a new issue', () => {
  it('fills in defaults', () => {
    const result = validateNewIssue({ title: '  Fix the export  ' }, TODAY);
    expect(result).toEqual({
      ok: true,
      value: {
        title: 'Fix the export',
        body: '',
        status: 'open',
        due_date: null,
      },
    });
  });

  it('requires a title', () => {
    for (const input of [{}, { title: '' }, { title: '   ' }, { title: 4 }]) {
      expect(validateNewIssue(input, TODAY)).toEqual({
        ok: false,
        error: 'title is required',
      });
    }
  });

  it('accepts only the exact lowercase statuses', () => {
    const bad = validateNewIssue({ title: 'a', status: 'Open' }, TODAY);
    expect(bad).toEqual({
      ok: false,
      error: 'status must be one of open, in_progress, closed',
    });
    const good = validateNewIssue({ title: 'a', status: 'in_progress' }, TODAY);
    expect(good.ok).toBe(true);
  });

  it('turns a relative due date into a calendar date', () => {
    const result = validateNewIssue({ title: 'a', due_date: '+1w' }, TODAY);
    expect(result.ok && result.value.due_date).toBe('2026-12-06');
  });
});

describe('validating a patch', () => {
  it('returns only the fields that were sent', () => {
    expect(validateIssuePatch({ body: 'new text' }, TODAY)).toEqual({
      ok: true,
      value: { body: 'new text' },
    });
  });

  it('still checks the title when it is sent', () => {
    expect(validateIssuePatch({ title: ' ' }, TODAY).ok).toBe(false);
  });
});
