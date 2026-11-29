import { describe, expect, it } from 'vitest';
import { LabelError, MAX_LABELS, groupLabels, normaliseLabel } from './labels.ts';

describe('label names', () => {
  it('trims and lowercases', () => {
    expect(normaliseLabel('  Docs ')).toBe('docs');
    expect(normaliseLabel('API')).toBe('api');
  });

  it('accepts letters, digits and inner hyphens', () => {
    expect(normaliseLabel('a')).toBe('a');
    expect(normaliseLabel('9-lives')).toBe('9-lives');
    expect(normaliseLabel('good-first-issue')).toBe('good-first-issue');
  });

  it('accepts 24 characters and rejects 25', () => {
    expect(normaliseLabel('x'.repeat(24))).toBe('x'.repeat(24));
    expect(() => normaliseLabel('x'.repeat(25))).toThrow(LabelError);
  });

  it('rejects a leading hyphen, spaces, commas and non-ASCII letters', () => {
    for (const bad of ['-x', 'good first issue', 'a,b', 'a_b', 'ä']) {
      expect(() => normaliseLabel(bad)).toThrow(LabelError);
    }
  });

  it('rejects an empty or blank name', () => {
    expect(() => normaliseLabel('')).toThrow('invalid label: ');
    expect(() => normaliseLabel('   ')).toThrow('invalid label: ');
  });

  it('quotes the input as sent, trimmed but not lowercased', () => {
    expect(() => normaliseLabel(' Bad Name ')).toThrow('invalid label: Bad Name');
  });
});

describe('the label limit', () => {
  it('is ten labels per issue', () => {
    expect(MAX_LABELS).toBe(10);
  });
});

describe('groupLabels', () => {
  it('collects names per issue in the order given', () => {
    const rows = [
      { issue_id: 2, name: 'a' },
      { issue_id: 1, name: 'b' },
      { issue_id: 2, name: 'c' },
    ];
    const grouped = groupLabels(rows);
    expect(grouped.get(2)).toEqual(['a', 'c']);
    expect(grouped.get(1)).toEqual(['b']);
    expect(grouped.get(3)).toBeUndefined();
  });
});
