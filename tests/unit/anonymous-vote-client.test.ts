/**
 * The voter's side of the anonymous vote, against a server that loses
 * answers: what a phone on a bad connection does to a ballot.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKey } from '../../shared/blind-sig';
import { signBlinded } from '../../server/utils/blind-sign';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });

const { api, ApiError } = await import('../../client/src/lib/api');
const V = await import('../../client/src/lib/anonymous-vote');

let keys: Awaited<ReturnType<typeof generateKey>>;
/** One signature for each voter and election, as the real ledger keeps it. */
const ledger = new Map<string, string>();
const cast: any[] = [];
let lose = 0;

beforeEach(async () => {
  keys ??= await generateKey();
  store.clear(); ledger.clear(); cast.length = 0; lose = 0;
  vi.spyOn(api, 'get').mockImplementation(async () => ({ data: { n: keys.n, e: keys.e } }) as any);
  vi.spyOn(api, 'post').mockImplementation(async (url: string, body: any) => {
    if (ledger.has(url) && ledger.get(url) !== body.blindedToken) throw new ApiError(409, 'signed', undefined, 'signed');
    ledger.set(url, body.blindedToken);
    const signature = await signBlinded(body.blindedToken, keys);
    if (lose-- > 0) throw new TypeError('Failed to fetch');
    return { data: { signature, publicKey: { n: keys.n, e: keys.e } } } as any;
  });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => { cast.push({ url: _url, ...JSON.parse(init.body), credentials: init.credentials }); return new Response(JSON.stringify({ rowHash: 'h'.repeat(64), castAt: new Date().toISOString() }), { status: 201 }); }));
});

describe('a ballot on the voter’s device', () => {
  it('survives an answer that never came', async () => {
    lose = 2;
    await expect(V.requestAnonymousBallot(7, 'yes')).rejects.toThrow('Failed to fetch');
    await expect(V.requestAnonymousBallot(7, 'yes')).rejects.toThrow('Failed to fetch');
    // The voter may have changed their mind meanwhile: the choice was never part of the request.
    const ballot = await V.requestAnonymousBallot(7, 'no');
    expect(ballot.choice).toBe('no');
    expect(V.getPendingBallot(7)).toEqual(ballot);
    expect(store.get('mazi_sign_requests_v1')).toBe('[]');
    // The delay counts from the answer, not from the first attempt.
    expect(ballot.minCastTime).toBeGreaterThanOrEqual(Date.now() + V.MIN_CAST_DELAY_MS - 1000);
    const receipt = await V.castPendingBallot(ballot);
    expect(cast).toHaveLength(1);
    expect(cast[0]).toMatchObject({ choice: 'no', credentials: 'omit' });
    expect(receipt).not.toHaveProperty('choice');
    expect(V.getPendingBallot(7)).toBeUndefined();
  });

  it('says so when another device voted', async () => {
    ledger.set('/api/proposals/8/blind-sign', 'something else');
    await expect(V.requestAnonymousBallot(8, 'yes')).rejects.toMatchObject({ status: 409 });
    expect(V.getPendingBallot(8)).toBeUndefined();
  });

  it('keeps the elections of one text apart', async () => {
    const open = { opensFor: 7 * 86_400_000 };
    const one = await V.requestAnonymousBallot(9, 'e1_12', { election: 1, ...open });
    await V.castPendingBallot(one);
    const two = await V.requestAnonymousBallot(9, 'e2_1', { election: 2, ...open });
    expect(cast[0].url).toBe('/api/deliberations/9/elections/1/anonymous-vote');
    expect([!!V.getReceipt(9, 1), !!V.getReceipt(9, 2), !!V.getReceipt(9)]).toEqual([true, false, false]);
    expect(V.getPendingBallot(9, 2)?.token).toBe(two.token);
    expect(two.token).not.toBe(one.token);
  });

  it('changes a ballot with the token it already has, and asks nobody', async () => {
    expect(V.changeBallot(9, 1, 'e1_21')).toBeNull();
    const first = await V.requestAnonymousBallot(9, 'e1_12', { election: 1, opensFor: 86_400_000 });
    expect(V.changeBallot(9, 1, 'e1_21')).toMatchObject({ token: first.token, choice: 'e1_21', minCastTime: first.minCastTime });
    await V.castPendingBallot(V.getPendingBallot(9, 1)!);
    const asked = vi.mocked(api.post).mock.calls.length;
    const later = V.changeBallot(9, 1, 'e1_00')!;
    await V.castPendingBallot(later);
    expect(cast.map((c) => [c.token === first.token, c.choice])).toEqual([[true, 'e1_21'], [true, 'e1_00']]);
    expect(vi.mocked(api.post).mock.calls.length).toBe(asked);
  });

  it('does not lose a change made while the first choice was on its way', async () => {
    const first = await V.requestAnonymousBallot(9, 'e1_12', { election: 1, opensFor: 86_400_000 });
    const sending = V.castPendingBallot(first);
    V.changeBallot(9, 1, 'e1_21');
    await sending;
    expect(V.getPendingBallot(9, 1)?.choice).toBe('e1_21');
  });

  it('never matures after the vote has closed', async () => {
    const ballot = await V.requestAnonymousBallot(9, 'e1_12', { election: 1, opensFor: 30_000 });
    expect(ballot.minCastTime).toBeLessThanOrEqual(Date.now() + 10_001);
  });
});
