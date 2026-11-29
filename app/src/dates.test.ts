import { describe, expect, it } from 'vitest';
import { DueDateError, addDays, parseDueDate, todayUtc } from './dates.ts';
import { formatDueLabel, isOverdue } from './due-labels.ts';

const TODAY = '2026-11-29';

describe('due-date parsing', () => {
  it('returns null for missing or blank input', () => {
    expect(parseDueDate(undefined, TODAY)).toBeNull();
    expect(parseDueDate(null, TODAY)).toBeNull();
    expect(parseDueDate('', TODAY)).toBeNull();
    expect(parseDueDate('   ', TODAY)).toBeNull();
  });

  it('returns null for the word none', () => {
    expect(parseDueDate('none', TODAY)).toBeNull();
    expect(parseDueDate('None', TODAY)).toBeNull();
  });

  it('accepts a canonical date', () => {
    expect(parseDueDate('2026-03-15', TODAY)).toBe('2026-03-15');
  });

  it('pads a single-digit month and day', () => {
    expect(parseDueDate('2026-3-5', TODAY)).toBe('2026-03-05');
  });

  it('resolves today and tomorrow against the given day', () => {
    expect(parseDueDate('today', TODAY)).toBe('2026-11-29');
    expect(parseDueDate('TODAY', TODAY)).toBe('2026-11-29');
    expect(parseDueDate('tomorrow', TODAY)).toBe('2026-11-30');
  });

  it('resolves +Nd and +Nw across a month end', () => {
    expect(parseDueDate('+3d', TODAY)).toBe('2026-12-02');
    expect(parseDueDate('+2w', TODAY)).toBe('2026-12-13');
  });

  it('accepts the last day of a 30-day month', () => {
    expect(parseDueDate('2026-04-30', TODAY)).toBe('2026-04-30');
  });

  it('accepts 29 February in a leap year', () => {
    expect(parseDueDate('2028-02-29', TODAY)).toBe('2028-02-29');
  });

  it('rejects text that is not a date', () => {
    for (const text of ['next friday', '2026/03/15', '15-03-2026', '2026-03']) {
      expect(() => parseDueDate(text, TODAY)).toThrow(DueDateError);
    }
  });

  it('rejects month 0 and month 13', () => {
    expect(() => parseDueDate('2026-00-10', TODAY)).toThrow(DueDateError);
    expect(() => parseDueDate('2026-13-10', TODAY)).toThrow(DueDateError);
  });

  it('rejects day 0', () => {
    expect(() => parseDueDate('2026-03-00', TODAY)).toThrow(DueDateError);
  });

  it('rejects a day that does not exist in its month', () => {
    expect(() => parseDueDate('2026-02-30', TODAY)).toThrow(DueDateError);
  });
});

describe('due-date labels', () => {
  it('says due today and due tomorrow', () => {
    expect(formatDueLabel('2026-11-29', TODAY)).toBe('due today');
    expect(formatDueLabel('2026-11-30', TODAY)).toBe('due tomorrow');
  });

  it('counts days ahead', () => {
    expect(formatDueLabel('2026-12-05', TODAY)).toBe('due in 6 days');
  });

  it('says overdue by 1 day in the singular', () => {
    expect(formatDueLabel('2026-11-28', TODAY)).toBe('overdue by 1 day');
  });

  it('counts days overdue across a month end', () => {
    expect(formatDueLabel('2026-10-27', TODAY)).toBe('overdue by 33 days');
  });

  it('flags an open past date as overdue but not a closed one', () => {
    expect(isOverdue('2026-11-01', TODAY, 'open')).toBe(true);
    expect(isOverdue('2026-11-01', TODAY, 'in_progress')).toBe(true);
    expect(isOverdue('2026-11-01', TODAY, 'closed')).toBe(false);
    expect(isOverdue('2026-11-29', TODAY, 'open')).toBe(false);
    expect(isOverdue(null, TODAY, 'open')).toBe(false);
  });
});

describe('date arithmetic', () => {
  it('reads the UTC calendar day of a clock', () => {
    expect(todayUtc(new Date('2026-11-29T23:59:59.000Z'))).toBe('2026-11-29');
    expect(todayUtc(new Date('2026-11-30T00:00:00.000Z'))).toBe('2026-11-30');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-05', -5)).toBe('2026-02-28');
  });

  it('knows leap years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});
