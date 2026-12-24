/**
 * Whose requests are counted together. A hundred members in one hall share
 * one address, and an anonymous ballot carries no name at all: neither may be
 * turned away because of the others.
 */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'test-secret';
const cookieOf = (sid: string, secret = SECRET) => `mazi_csrf=x; connect.sid=${encodeURIComponent(`s:${sid}.${createHmac('sha256', secret).update(sid).digest('base64').replace(/=+$/, '')}`)}`;
const request = (path: string, cookie?: string, ip = '10.0.0.1') => ({ path, ip, headers: cookie ? { cookie } : {} }) as any;

describe('request limits', () => {
  let limiter: typeof import('../../server/utils/rate-limiter');
  /** How many of n requests are let through. */
  const passed = (n: number, make: (i: number) => any) => {
    let through = 0;
    for (let i = 0; i < n; i++) {
      const res: any = { setHeader: () => res, set: () => res, status: () => res, json: () => res };
      limiter.apiLimit(make(i), res, () => { through++; });
    }
    return through;
  };

  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SESSION_SECRET', SECRET);
    vi.resetModules();
    limiter = await import('../../server/utils/rate-limiter');
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('counts each signed-in member apart, though they share an address', () => {
    expect(passed(200 * 30, (i) => request('/deliberations/1', cookieOf(`member-${i % 200}`)))).toBe(6000);
    const one = passed(5000, () => request('/deliberations/1', cookieOf('greedy')));
    expect(one).toBeLessThan(5000);
    expect(passed(1, () => request('/deliberations/1', cookieOf('someone-else')))).toBe(1);
  });

  it('does not believe a cookie that the platform did not sign', () => {
    const forged = (i: number) => request('/proposals', cookieOf(`made-up-${i}`, 'another-secret'), '10.0.0.2');
    expect(limiter.requesterKey(forged(1))).toBe('ip:10.0.0.2');
    expect(passed(5000, forged)).toBeLessThan(5000);
    for (const cookie of ['connect.sid=', 'connect.sid=s%3A.', 'connect.sid=%E0%A4%A', 'connect.sid=s%3Aabc', 'connect.sid=s%3Aabc.']) {
      expect(limiter.requesterKey(request('/proposals', cookie))).toBe('ip:10.0.0.1');
    }
  });

  it('takes the ballots of a whole hall, also after its visitors used up their share', () => {
    const ip = '10.0.0.3';
    expect(passed(5000, () => request('/proposals', undefined, ip))).toBeLessThan(5000);
    expect(passed(2000, () => request('/deliberations/7/elections/2/anonymous-vote', undefined, ip))).toBe(2000);
    expect(passed(2000, () => request('/proposals/7/anonymous-vote', undefined, ip))).toBe(2000);
  });
});
