/**
 * Joining the anonymous panel over a connection that drops: a member enrols
 * once, so an answer that was lost must be given again, and only to the same
 * request.
 */
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from '../helpers/database';
import { makeCommunity, removeCommunity, type TestCommunity } from '../helpers/living';

// The key of this run: the one in the shared test database may be sealed with another run's master key.
vi.mock('../../server/utils/panel-vault', async () => {
  const { generateKey } = await import('../../shared/blind-sig');
  const key = await generateKey();
  const open = { n: key.n, e: key.e };
  return { ensureEnrollmentKey: async () => open, loadEnrollmentPrivateKey: async () => key, loadAllEnrollmentPublicKeys: async () => [open] };
});

const PROFILE = {
  ageBand: '35-44', gender: 'female', region: 'EL30', education: 'tertiary', urbanity: 'urban', pastVote2023: 'other',
  benchmarks: { smoker: false, household_car: true, household_size: 3 },
};

describe.skipIf(!hasDatabase)('enrolling in the panel', () => {
  let c: TestCommunity;
  let server: Server;
  let P: typeof import('../../client/src/lib/panel-client');
  let owner: typeof import('../../client/src/lib/ballot-owner');
  let S: typeof import('../../server/storage');
  const store = new Map<string, string>();
  /** Answers that will not arrive: the server has done its part. */
  const lose = { sign: 0, register: 0 };
  let as = 0;
  const profile = {} as any;

  beforeAll(async () => {
    process.env.SIGNING_MASTER_KEY ??= Buffer.alloc(32, 7).toString('base64');
    S = await import('../../server/storage');
    c = await makeCommunity(3);
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const id = Number(req.headers['x-user']);
      req.isAuthenticated = () => !!req.user;
      if (id) req.user = { id, isAdmin: false, requiresConsent: false };
      next();
    });
    (await import('../../server/routers/surveys')).registerSurveysRoutes(app);
    server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
      expect(init.credentials).toBe('omit');
      const res = await real(`${base}${url}`, init);
      if (url.endsWith('/register') && lose.register-- > 0) throw new TypeError('Failed to fetch');
      return res;
    });
    const { api, ApiError } = await import('../../client/src/lib/api');
    const signedIn = async (method: string, url: string, body?: unknown) => {
      const res = await real(`${base}${url}`, { method, headers: { 'content-type': 'application/json', 'x-user': String(as) }, body: body && JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new ApiError(res.status, data.message);
      if (url.endsWith('/sign') && lose.sign-- > 0) throw new TypeError('Failed to fetch');
      return { data } as any;
    };
    vi.spyOn(api, 'get').mockImplementation((url: string) => signedIn('GET', url));
    vi.spyOn(api, 'post').mockImplementation((url: string, body: unknown) => signedIn('POST', url, body));
    P = await import('../../client/src/lib/panel-client');
    owner = await import('../../client/src/lib/ballot-owner');
    Object.assign(profile, PROFILE);
  });
  afterAll(async () => {
    vi.unstubAllGlobals(); vi.restoreAllMocks();
    await new Promise((ok) => server?.close(ok));
    if (c) await removeCommunity(c);
  });
  const signIn = (n: number) => { as = c.ids[n]; owner.setBallotOwner(as); store.clear(); lose.sign = 0; lose.register = 0; };
  const enrol = async () => P.enrollInPanel(profile, (await P.fetchEnrollKey()).consentVersion);

  it('ends well after every answer was lost once', async () => {
    signIn(0);
    lose.sign = 1;
    await expect(enrol()).rejects.toThrow('Failed to fetch');
    expect((await P.fetchEnrollKey()).alreadyEnrolled).toBe(true);
    expect(P.enrollmentBegun()).toBe(true);
    lose.register = 1;
    await expect(enrol()).rejects.toThrow('Failed to fetch');
    expect(P.getPanelToken()).toBeNull();
    const { panelistId } = await enrol();
    expect(P.enrollmentBegun()).toBe(false);
    expect(await P.fetchPanelMe()).toMatchObject({ panelistId });
  });

  it('gives each member one identity and no more', async () => {
    signIn(1);
    await enrol();
    store.clear();
    await expect(enrol()).rejects.toMatchObject({ status: 409 });
    expect(await S.surveyRepo.enroll(as, 'organic', 'another request', () => 'never')).toBeNull();
  });

  it('does not finish one member’s enrolment for another on the same device', async () => {
    signIn(2);
    store.set('mazi_panel_request_v1', JSON.stringify({ member: c.ids[1], token: 'x', preparedMsg: 'x', blindingFactor: 'x', blinded: 'x', n: 'x' }));
    expect(P.enrollmentBegun()).toBe(false);
    await expect(enrol()).resolves.toHaveProperty('panelistId');
  });
});
