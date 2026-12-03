import { describe, expect, it } from 'vitest';
import { repoRoot, resolveModel } from './config.ts';
import { IssueNotFound, loadIssue } from './issues.ts';
import { ANSWER_SCHEMA, RESULT_SCHEMA } from './schemas.ts';

describe('the model', () => {
  it('comes from SHOAL_MODEL first', () => {
    expect(resolveModel(repoRoot(), { SHOAL_MODEL: 'some-model' })).toBe(
      'some-model',
    );
  });

  it('then from config/models.json, key explain', () => {
    expect(resolveModel(repoRoot(), {})).toMatch(/^claude-/);
  });
});

describe('issues', () => {
  it('issue N is the Nth fixture issue', () => {
    const issue = loadIssue(repoRoot(), 12);
    expect(issue.id).toBe(12);
    expect(issue.title).toBe('Sort the web list by due date');
    expect(issue.comments.length).toBeGreaterThan(0);
  });

  it('rejects an id outside the fixtures', () => {
    expect(() => loadIssue(repoRoot(), 0)).toThrow(IssueNotFound);
    expect(() => loadIssue(repoRoot(), 9999)).toThrow(IssueNotFound);
  });
});

describe('schemas', () => {
  it('loads both, and the answer schema forbids extra fields', () => {
    expect(ANSWER_SCHEMA.additionalProperties).toBe(false);
    expect(RESULT_SCHEMA.required).toContain('status');
  });
});
