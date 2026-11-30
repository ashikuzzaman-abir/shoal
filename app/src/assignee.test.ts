import { describe, expect, it } from 'vitest';
import { AssigneeError, normaliseAssignee } from './assignee.ts';

describe('assignee names', () => {
  it('trims and lowercases', () => {
    expect(normaliseAssignee('  Ines ')).toBe('ines');
    expect(normaliseAssignee('OMAR.K')).toBe('omar.k');
  });

  it('accepts letters, digits, dots, underscores and hyphens after the first', () => {
    for (const name of ['a', '9lives', 'ines.o', 'dev_2', 'x-ray']) {
      expect(normaliseAssignee(name)).toBe(name);
    }
  });

  it('accepts 40 characters and rejects 41', () => {
    expect(normaliseAssignee('x'.repeat(40))).toBe('x'.repeat(40));
    expect(() => normaliseAssignee('x'.repeat(41))).toThrow(AssigneeError);
  });

  it('rejects spaces, a leading mark and non-ASCII letters', () => {
    for (const bad of ['Ines Ortiz', '.ines', '-x', '_x', 'a,b', 'ä']) {
      expect(() => normaliseAssignee(bad)).toThrow(AssigneeError);
    }
  });

  it('quotes the input trimmed but not lowercased', () => {
    expect(() => normaliseAssignee('  Ines Ortiz ')).toThrow(
      'invalid assignee: Ines Ortiz',
    );
    expect(() => normaliseAssignee('   ')).toThrow('invalid assignee: ');
  });
});
