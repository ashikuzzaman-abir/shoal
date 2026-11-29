import { describe, expect, it } from 'vitest';
import { applyStatus } from './status.ts';

const NOW = '2026-11-29T09:00:00.000Z';
const EARLIER = '2026-11-20T09:00:00.000Z';

describe('status transitions', () => {
  it('stamps closed_at when an issue is closed', () => {
    const open = { status: 'open', closed_at: null } as const;
    expect(applyStatus(open, 'closed', NOW)).toEqual({
      status: 'closed',
      closed_at: NOW,
    });
  });

  it('keeps the original closed_at when already closed', () => {
    const done = { status: 'closed', closed_at: EARLIER } as const;
    expect(applyStatus(done, 'closed', NOW).closed_at).toBe(EARLIER);
  });

  it('clears closed_at when an issue leaves closed', () => {
    const done = { status: 'closed', closed_at: EARLIER } as const;
    expect(applyStatus(done, 'open', NOW)).toEqual({
      status: 'open',
      closed_at: null,
    });
    expect(applyStatus(done, 'in_progress', NOW).closed_at).toBeNull();
  });
});
