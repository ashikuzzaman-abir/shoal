import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sign, verifySignature } from './sign.ts';

const SECRET = 'whsec_' + '0f'.repeat(32);
const T = 1_764_579_600;
const BODY = '{"event":"issue.created"}';

describe('webhook signing', () => {
  it('signs t.body with HMAC-SHA-256 and verifies it', () => {
    const header = sign(SECRET, BODY, T);
    const hex = createHmac('sha256', SECRET).update(`${T}.${BODY}`).digest('hex');
    expect(header).toBe(`t=${T},v1=${hex}`);
    expect(verifySignature(SECRET, header, BODY, { now: T })).toBe(true);
  });

  it('refuses a changed body, another secret and a garbled header', () => {
    const header = sign(SECRET, BODY, T);
    expect(verifySignature(SECRET, header, BODY + ' ', { now: T })).toBe(false);
    expect(verifySignature('whsec_other', header, BODY, { now: T })).toBe(false);
    expect(
      verifySignature(SECRET, header.replace('v1=', 'v2='), BODY, { now: T }),
    ).toBe(false);
  });

  it('allows 300 seconds either way by default', () => {
    const header = sign(SECRET, BODY, T);
    expect(verifySignature(SECRET, header, BODY, { now: T + 300 })).toBe(true);
    expect(verifySignature(SECRET, header, BODY, { now: T - 301 })).toBe(false);
    expect(
      verifySignature(SECRET, header, BODY, { now: T + 30, toleranceSec: 10 }),
    ).toBe(false);
  });
});
