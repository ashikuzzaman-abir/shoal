import { describe, expect, it } from 'vitest';
import { StatusFilterError, parseStatusFilter } from './status-filter.ts';
import { isStatus } from './types.ts';

describe('status filtering', () => {
  it('defaults to open and in_progress when no filter is given', () => {
    const active = ['open', 'in_progress'];
    expect(parseStatusFilter(undefined)).toEqual(active);
    expect(parseStatusFilter('')).toEqual(active);
    expect(parseStatusFilter('  ')).toEqual(active);
  });

  it('returns every status for all', () => {
    const every = ['open', 'in_progress', 'closed'];
    expect(parseStatusFilter('all')).toEqual(every);
    expect(parseStatusFilter('All')).toEqual(every);
  });

  it('accepts a single status', () => {
    expect(parseStatusFilter('closed')).toEqual(['closed']);
  });

  it('keeps the order of a comma-separated list', () => {
    expect(parseStatusFilter('closed,open')).toEqual(['closed', 'open']);
  });

  it('trims whitespace around names', () => {
    expect(parseStatusFilter(' open , closed ')).toEqual(['open', 'closed']);
  });

  it('ignores empty items and duplicates', () => {
    expect(parseStatusFilter('open,,open')).toEqual(['open']);
  });

  it('rejects an unknown status and names it', () => {
    expect(() => parseStatusFilter('opne')).toThrow(StatusFilterError);
    expect(() => parseStatusFilter('opne')).toThrow(/opne/);
  });

  it('accepts any case and a hyphen in status names', () => {
    const parsed = parseStatusFilter('Open,IN-PROGRESS');
    expect(parsed).toHaveLength(2);
    expect(parsed.every((status) => isStatus(status))).toBe(true);
  });
});
