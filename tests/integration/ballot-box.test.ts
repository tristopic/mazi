/**
 * The ballot box under pressure: one signature gives one vote however its
 * token is written, a ballot is in the count or refused, and what is stored
 * does not say to the second who came when.
 */
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from '../helpers/database';
import { handClock, makeCommunity, makeText, removeCommunity, type TestCommunity } from '../helpers/living';
import { base64ToBytes, blind, bytesToBase64, unblind } from '../../shared/blind-sig';
import { ballotSizes, encodeBallot } from '../../shared/living';

/** The same bytes, written otherwise. */
const spellings = (token: string) => {
  const bare = token.replace(/=+$/, '');
  const spare = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const last = spare[spare.indexOf(bare.at(-1)!) + 1];
  return [bare, `${token}=`, ` ${token}`, `${token}\n`, `${token.slice(0, 8)} ${token.slice(8)}`, `${bare.slice(0, -1)}${last}==`, `${token}!`];
};

describe.skipIf(!hasDatabase)('the ballot box', () => {
  let c: TestCommunity;
  let main: typeof import('../../server/db');
  let schema: typeof import('../../shared/schema');
  let L: typeof import('../../server/living');
  let S: typeof import('../../server/storage');
  let clock: ReturnType<typeof handClock>;
  let server: Server;
  let base: string;

  const call = async (who: number | null, method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(who === null ? {} : { 'x-user': String(who) }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  /** A signed ballot, asked for as the browser does. */
  const signed = async (who: number, place: string, choice: string) => {
    const key = (await call(who, 'GET', `${place}/blind-key`)).body;
    const req = await blind(key, Date.now() - 1000);
    const { signature } = (await call(who, 'POST', `${place}/blind-sign`, { blindedToken: req.blinded })).body;
    return { token: bytesToBase64(req.token), preparedMsg: bytesToBase64(req.preparedMsg), signature: await unblind(signature, req.token, req.preparedMsg, req.blindingFactor, key), choice };
  };
  const rows = async (proposalId: number) => main.db.select().from(schema.proposalVotes).where(eq(schema.proposalVotes.proposalId, proposalId)).orderBy(schema.proposalVotes.id);
  const election = (proposalId: number, no: number) => S.deliberationRepo.election(proposalId, no);
  const setElection = (proposalId: number, no: number, values: object) => main.db.update(schema.deliberationElections).set(values).where(and(eq(schema.deliberationElections.proposalId, proposalId), eq(schema.deliberationElections.no, no)));
  /** A text in its final vote (nothing reached the change ballot), and the string of a ballot. */
  const voting = async () => {
    clock = handClock();
    L.setLivingClock(clock.now);
    const id = await makeText(c);
    clock.pass(21);
    await L.visit(id, async () => {});
    const e = (await election(id, 1))!;
    const sizes = ballotSizes(e.ballot.questions as any);
    const choice = (first: number) => encodeBallot(1, sizes, sizes.map((n) => Array.from({ length: n }, (_, i) => (i === first ? 1 : 0))));
    return { id, place: `/api/deliberations/${id}/elections/1`, yes: choice(0), no: choice(1) };
  };

  beforeAll(async () => {
    process.env.SIGNING_MASTER_KEY ??= Buffer.alloc(32, 7).toString('base64');
    main = await import('../../server/db');
    schema = await import('../../shared/schema');
    L = await import('../../server/living');
    S = await import('../../server/storage');
    c = await makeCommunity(12);
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const n = req.headers['x-user'];
      req.isAuthenticated = () => !!req.user;
      if (n !== undefined) req.user = { id: c.ids[Number(n)], isAdmin: false, requiresConsent: false };
      next();
    });
    const { registerDeliberationRoutes } = await import('../../server/routers/deliberations');
    const { registerProposalVotingRoutes } = await import('../../server/routers/proposal-voting');
    registerDeliberationRoutes(app);
    registerProposalVotingRoutes(app);
    server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    L?.setLivingClock(undefined);
    await new Promise((ok) => server?.close(ok));
    if (c) await removeCommunity(c);
  });

  it('takes one spelling of a token, in a living text', async () => {
    const { id, place, yes } = await voting();
    const b = await signed(1, place, yes);
    for (const token of spellings(b.token)) {
      expect(bytesToBase64(base64ToBytes(token))).not.toBe(token);
      expect({ token, ...(await call(null, 'POST', `${place}/anonymous-vote`, { ...b, token })) }).toMatchObject({ status: 400 });
    }
    expect((await call(null, 'POST', `${place}/anonymous-vote`, b)).status).toBe(201);
    expect(await rows(id)).toHaveLength(1);
  });

  it('takes one spelling of a token, in a direct vote', async () => {
    const [p] = await main.db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Απευθείας ψήφος', solution: 'x', status: 'voting', votingMode: 'anonymous' } as any).returning();
    const b = await signed(1, `/api/proposals/${p.id}`, 'yes');
    expect((await call(null, 'POST', `/api/proposals/${p.id}/anonymous-vote`, b)).status).toBe(201);
    for (const token of spellings(b.token)) expect((await call(null, 'POST', `/api/proposals/${p.id}/anonymous-vote`, { ...b, token })).status).toBe(400);
    expect((await call(null, 'POST', `/api/proposals/${p.id}/anonymous-vote`, b)).status).toBe(409);
    expect(await rows(p.id)).toHaveLength(1);
    // The box itself refuses too, whoever asks.
    for (const token of [...spellings(b.token), '']) await expect(S.proposalRepo.castAnonymousBallot(p.id, token, 'yes', { replace: true })).rejects.toThrow(/spelling/);
    // The check of a receipt takes the token in the body, and still in the address for pages opened earlier.
    const place = `/api/proposals/${p.id}/verify-receipt`;
    const found = await call(null, 'POST', place, { token: b.token });
    expect(found.body).toMatchObject({ found: true, rowHash: (await rows(p.id))[0].rowHash });
    expect(found.body).not.toHaveProperty('choice');
    expect((await call(null, 'GET', `${place}?token=${encodeURIComponent(b.token)}`)).body).toEqual(found.body);
    expect((await call(null, 'POST', place, { token: bytesToBase64(new Uint8Array(40)) })).body).toEqual({ found: false });
    expect((await call(null, 'POST', place, {})).status).toBe(400);
  });

  it('refuses a ballot that waited while its election was counted and the next one opened', async () => {
    const { id, yes } = await voting();
    const token = bytesToBase64(crypto.getRandomValues(new Uint8Array(40)));
    const closing = await main.pool.connect();
    try {
      await closing.query('BEGIN');
      await closing.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [id]);
      let answered = false;
      const late = S.proposalRepo.castAnonymousBallot(id, token, yes, { election: 1, now: clock.now() }).finally(() => { answered = true; });
      const outcome = expect(late).rejects.toThrow(/voting phase/);
      await new Promise((ok) => setTimeout(ok, 200));
      expect(answered).toBe(false);
      // The proposal stays 'voting': only the election says that it is over.
      await closing.query('UPDATE deliberation_elections SET closed_at = now() WHERE proposal_id = $1 AND no = 1', [id]);
      await closing.query('COMMIT');
      await outcome;
    } finally { closing.release(); }
    expect(await rows(id)).toHaveLength(0);
  });

  it('goes by the hours of the election and the clock of the database, not of the server', async () => {
    const { id, yes } = await voting();
    const cast = () => S.proposalRepo.castAnonymousBallot(id, bytesToBase64(crypto.getRandomValues(new Uint8Array(40))), yes, { election: 1 }).then(() => 'in', (e) => (/voting phase/.test(e.message) ? 'refused' : String(e)));
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    const real = Date.now;
    // This server is an hour behind, then an hour ahead.
    for (const off of [-3_600_000, 3_600_000]) {
      await setElection(id, 1, { opensAt: at(-10), closesAt: at(-5) });
      const inTime = { opensAt: at(-5), closesAt: at(5) };
      const early = { opensAt: at(5), closesAt: at(10) };
      vi.spyOn(Date, 'now').mockImplementation(() => real() + off);
      try {
        expect(await cast()).toBe('refused');
        await setElection(id, 1, early);
        expect(await cast()).toBe('refused');
        await setElection(id, 1, inTime);
        expect(await cast()).toBe('in');
      } finally { vi.mocked(Date.now).mockRestore(); }
    }
    expect(await S.proposalRepo.castAnonymousBallot(id, bytesToBase64(new Uint8Array(40)), yes, { election: 2 }).catch((e) => e.message)).toMatch(/voting phase/);
  });

  it('keeps a newer ballot when an older copy of it arrives', async () => {
    const { id, place, yes, no } = await voting();
    const b = await signed(1, place, no);
    const send = (extra: object) => call(null, 'POST', `${place}/anonymous-vote`, { ...b, ...extra });
    const changed = await send({});
    const old = await send({ choice: yes, first: true });
    expect([old.status, old.body]).toEqual([201, changed.body]);
    expect((await rows(id)).map((r) => r.choice)).toEqual([no]);
    // A choice made on purpose, and a page that knows nothing of this, replace it as always.
    expect((await send({ choice: yes })).status).toBe(201);
    expect((await rows(id)).filter((r) => r.supersededById === null).map((r) => r.choice)).toEqual([yes]);
    // The first ballot of a token goes in as usual.
    const other = await signed(2, place, yes);
    expect((await call(null, 'POST', `${place}/anonymous-vote`, { ...other, first: true })).status).toBe(201);
    expect((await (await import('../../server/voting/vote-chain')).verifyChain(id)).ok).toBe(true);
  });

  it('stores no time that ties a member to a ballot', async () => {
    const { id, place, yes } = await voting();
    await call(null, 'POST', `${place}/anonymous-vote`, await signed(3, place, yes));
    const today = new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString();
    const [issued] = await main.db.select().from(schema.blindSigIssuance).where(eq(schema.blindSigIssuance.proposalId, id));
    expect(issued.issuedAt.toISOString()).toBe(today);
    const [points] = await main.db.select().from(schema.pointTransactions).where(and(eq(schema.pointTransactions.userId, c.ids[3]), eq(schema.pointTransactions.refId, id)));
    expect([points.points, points.createdAt.toISOString()]).toEqual([25, today]);
    const [balance] = await main.db.select().from(schema.pointBalances).where(eq(schema.pointBalances.userId, c.ids[3]));
    expect(balance.updatedAt.toISOString()).toBe(today);
    const [ballot] = await rows(id);
    expect(ballot.castAt.getTime() % 60_000).toBe(0);
    expect(Date.now() - ballot.castAt.getTime()).toBeLessThan(120_000);
    expect((await (await import('../../server/voting/vote-chain')).verifyChain(id)).ok).toBe(true);
  });

  it('says so when there are more ballots than signatures', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { id, place, yes } = await voting();
      expect((await call(null, 'POST', `${place}/anonymous-vote`, await signed(1, place, yes))).status).toBe(201);
      const honest = await voting();
      expect((await call(null, 'POST', `${honest.place}/anonymous-vote`, await signed(1, honest.place, honest.yes))).status).toBe(201);
      await S.proposalRepo.castAnonymousBallot(id, bytesToBase64(crypto.getRandomValues(new Uint8Array(40))), yes, { election: 1, now: clock.now() });
      clock.pass(8);
      for (const x of [id, honest.id]) await L.visit(x, async () => {});
      expect((await election(id, 1))!.result!.box).toMatchObject({ ok: false, enough: false, ballots: 2, signatures: 1, chain: true, recount: true });
      expect((await election(honest.id, 1))!.result!.box).toMatchObject({ ok: true, enough: true, ballots: 1, signatures: 1, chain: true, recount: true });
      expect(said.mock.calls.filter((x) => /the ballot box does not hold/.test(String(x[0])))).toHaveLength(1);
      // The final vote is held again, once; the honest one is not.
      clock.pass(3.1);
      for (const x of [id, honest.id]) await L.visit(x, async () => {});
      expect(await S.deliberationRepo.get(id)).toMatchObject({ step: 8, electionNo: 2, closedAt: null });
      expect(await S.deliberationRepo.get(honest.id)).toMatchObject({ step: 9, electionNo: 1, outcome: 'none' });
    } finally { said.mockRestore(); }
  });

  it('is sealed outside while the count is certified and when no text was approved', async () => {
    const { anchorProposal, selectProposalsNeedingAnchor } = await import('../../server/voting/chain-anchor');
    const publisher = { remote: 'test', publish: async () => ({ remote: 'test', commit: null, url: null }), putFile: async () => ({ remote: 'test', commit: null, url: null }) };
    const { id, place, yes } = await voting();
    const status = async () => (await S.proposalRepo.getProposal(id))!.status;
    const needs = async () => (await selectProposalsNeedingAnchor(10_000)).includes(id);
    const seal = () => anchorProposal(id, { publisher, ots: null });
    await seal();
    expect((await call(null, 'POST', `${place}/anonymous-vote`, await signed(1, place, yes))).status).toBe(201);
    clock.pass(7.1);
    await L.visit(id, async () => {});
    expect([await status(), await needs()]).toEqual(['final_review', true]);
    expect(await seal()).toMatchObject({ phase: 'open', total: 1, verifyOk: true });
    expect([await needs(), await seal()]).toEqual([false, null]);
    await S.proposalRepo.updateProposal(id, { status: 'archived' } as any);
    expect(await needs()).toBe(true);
    expect(await seal()).toMatchObject({ phase: 'final', total: 1 });
    expect(await needs()).toBe(false);
    // Other proposals are sealed as before: an archived one is left alone.
    const [p] = await main.db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Στο αρχείο', solution: 'x', status: 'archived', votingMode: 'anonymous' } as any).returning();
    expect(await anchorProposal(p.id, { publisher, ots: null })).toBeNull();
  });

  it('shows the count to the very reader whose visit makes it', async () => {
    const { id } = await voting();
    expect((await call(1, 'GET', `/api/deliberations/${id}`)).body).toMatchObject({ step: 8, elections: [{ no: 1 }] });
    // No quorum of anything: what matters is that the page kept for the earlier stamp is not served.
    clock.pass(7.1);
    const first = (await call(1, 'GET', `/api/deliberations/${id}`)).body;
    expect(first).toMatchObject({ step: 9, phase: 'after' });
    expect(first.elections[0].closedAt).not.toBeNull();
    const d = await S.deliberationRepo.get(id);
    clock.pass(4);
    expect((await L.settled(id))!.stamp).toBe(d!.stamp + 1);
    expect((await L.settled(id))!.stamp).toBe((await S.deliberationRepo.get(id))!.stamp);
  });

  it('lets a document be attached to a proposal', async () => {
    const [p] = await main.db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Με έγγραφο', solution: 'x' } as any).returning();
    const add = (kind: string) => main.db.insert(schema.proposalMedia).values({ proposalId: p.id, uploaderId: c.ids[0], kind, filePath: 'x', mimeType: 'application/pdf', sizeBytes: 1 } as any);
    for (const kind of ['podcast', 'video', 'document']) await add(kind);
    await expect(add('other')).rejects.toThrow();
  });
});
