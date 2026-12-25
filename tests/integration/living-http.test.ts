/**
 * A living text through the HTTP routes: what members, visitors and the
 * other tracks' endpoints can and cannot do, and a whole vote with real
 * blind signatures.
 */
import { createHash } from 'node:crypto';
import express from 'express';
import { get as httpGet, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDatabase } from '../helpers/database';
import { TEXT, handClock, makeCommunity, removeCommunity, type TestCommunity } from '../helpers/living';
import { blind, bytesToBase64, unblind } from '../../shared/blind-sig';
import { ballotSizes, encodeBallot } from '../../shared/living';

describe.skipIf(!hasDatabase)('a living text over HTTP', () => {
  let c: TestCommunity;
  let L: typeof import('../../server/living');
  let S: typeof import('../../server/storage');
  let clock: ReturnType<typeof handClock>;
  let server: Server;
  let base: string;
  let id: number;

  const call = async (who: number | null, method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'content-type': 'application/json', ...(who === null ? {} : { 'x-user': String(who) }) }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const at = (path = '') => `/api/deliberations/${id}${path}`;
  const page = async (who: number | null = 1) => (await call(who, 'GET', at())).body;
  const section = async (code: string) => (await page()).blocks.find((b: any) => b.code === code);
  const improve = async (who: number, code: string, from: string, to: string, extra = {}) => {
    const b = await section(code);
    return call(who, 'POST', at('/improvements'), { blockId: b.id, text: b.text.replace(from, to), baseRev: b.rev, body: 'Γιατί', path: 'fast', ...extra });
  };
  const back = (item: number, from: number, to: number) => Promise.all(Array.from({ length: to - from }, (_, i) => call(from + i, 'POST', at(`/items/${item}/support`), { on: true })));

  beforeAll(async () => {
    process.env.SIGNING_MASTER_KEY ??= Buffer.alloc(32, 7).toString('base64');
    L = await import('../../server/living');
    S = await import('../../server/storage');
    c = await makeCommunity(40);
    clock = handClock();
    L.setLivingClock(clock.now);
    const app = express();
    app.use(express.json({ limit: '512kb' }));
    // Signed in as the n-th member of the test community; 'out' is a user who is no member.
    app.use((req: any, _res, next) => {
      const n = req.headers['x-user'];
      req.isAuthenticated = () => !!req.user;
      if (n !== undefined) req.user = { id: n === '99' ? c.ids[39] : c.ids[Number(n)], isAdmin: false, requiresConsent: false };
      next();
    });
    const { registerDeliberationRoutes } = await import('../../server/routers/deliberations');
    const { registerProposalsRoutes } = await import('../../server/routers/proposals');
    const { registerProposalLifecycleRoutes } = await import('../../server/routers/proposal-lifecycle');
    const { registerProposalVotingRoutes } = await import('../../server/routers/proposal-voting');
    registerDeliberationRoutes(app);
    registerProposalsRoutes(app);
    registerProposalLifecycleRoutes(app);
    registerProposalVotingRoutes(app);
    server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await S.communityRepo.removeCommunityMember(c.communityId, c.ids[39]);
  });
  afterAll(async () => {
    L?.setLivingClock(undefined);
    await new Promise((ok) => server?.close(ok));
    if (c) await removeCommunity(c);
  });

  it('is written as a draft that only its author can see, then published', async () => {
    const make = (extra: object) => call(0, 'POST', `/api/communities/${c.communityId}/proposals`, { question: 'Νέο καταστατικό', solution: TEXT, kind: 'statute', track: 'living', ...extra });
    expect((await make({ kind: 'poll' })).status).toBe(400);
    expect((await make({ deliberationDurationHours: 48 })).status).toBe(400);
    const made = await make({ deliberationDurationHours: 96, votingDurationHours: 72 });
    expect(made.status).toBe(201);
    id = made.body.id;
    expect((await call(1, 'GET', at())).status).toBe(404);
    expect((await call(null, 'GET', at('/talk'))).status).toBe(404);
    expect((await call(0, 'GET', at())).body.step).toBe(0);
    expect((await call(1, 'POST', `/api/proposals/${id}/submit`)).status).toBe(404);
    const sent = await call(0, 'POST', `/api/proposals/${id}/submit`);
    expect([sent.status, sent.body.status]).toEqual([200, 'community_signal']);
    expect((await call(0, 'POST', `/api/proposals/${id}/submit`)).status).toBe(409);
    const d = await page(null);
    expect(d).toMatchObject({ step: 3, phase: 'open', version: { major: 1, minor: 0 }, rules: { openDays: 4, finalVoteDays: 3 }, viewer: { member: false } });
    expect(d.blocks.map((b: any) => b.code)).toContain('3.2');
  });

  it('answers in words when something cannot be done', async () => {
    const b = await section('3.2');
    const change = { blockId: b.id, text: b.text.replace('30', '15'), baseRev: b.rev, body: 'Γιατί', path: 'fast' };
    expect((await call(null, 'POST', at('/improvements'), change)).status).toBe(401);
    expect(await call(99, 'POST', at('/improvements'), change)).toMatchObject({ status: 403, body: { code: 'notMember', message: 'Χρειάζεται να είσαι μέλος της κοινότητας.' } });
    expect((await call(1, 'POST', at('/improvements'), { ...change, body: '' })).body).toMatchObject({ code: 'badInput', fields: ['body'] });
    expect((await call(1, 'POST', at('/improvements'), { ...change, text: b.text })).body.code).toBe('noChange');
    expect((await call(1, 'POST', at('/sources'), { blockId: b.id, title: 'x', url: 'javascript:alert(1)' })).status).toBe(400);
    const made = await call(1, 'POST', at('/improvements'), change);
    expect([made.status, made.body.code]).toEqual([200, 'Β-001']);
    expect((await call(2, 'POST', at('/improvements'), change)).body).toMatchObject({ code: 'sameAsOther', info: { itemId: made.body.id, code: 'Β-001' } });
    expect((await call(2, 'GET', at('/items/999999999'))).status).toBe(404);
    for (const path of ['/items/abc', '/items/99999999999', '/sections/-1']) expect((await call(2, 'GET', at(path))).status).toBe(404);
    expect((await call(2, 'POST', at('/items/abc/support'), { on: true })).status).toBe(404);
    expect((await call(2, 'POST', at('/comments'), { itemId: 99999999999, body: 'x' })).status).toBe(400);
    expect((await call(2, 'GET', '/api/deliberations/abc')).status).toBe(400);
    expect((await call(2, 'GET', '/api/deliberations/99999999999')).status).toBe(400);
    expect((await call(2, 'GET', '/api/deliberations/999999999')).status).toBe(404);
    expect((await call(2, 'GET', at('/find?code=%CE%921'))).body).toMatchObject({ itemId: made.body.id });
    expect((await call(1, 'POST', at(`/items/${made.body.id}/withdraw`))).status).toBe(200);
  });

  it('keeps the other tracks away from it', async () => {
    for (const [method, path] of [['POST', 'vote'], ['POST', 'blind-sign'], ['POST', 'anonymous-vote'], ['GET', 'blind-key'], ['POST', 'support'], ['POST', 'final-review/accept'], ['POST', 'finalize'], ['POST', 'transition'], ['POST', 'amendments']]) {
      expect({ path, ...(await call(0, method, `/api/proposals/${id}/${path}`, method === 'GET' ? undefined : {})) }).toMatchObject({ path, status: 409, body: { code: 'livingOnly' } });
    }
    const { transitionProposal } = await import('../../server/utils/proposal-state-machine');
    await expect(transitionProposal((await S.proposalRepo.getProposal(id))!, 'voting')).rejects.toThrow('living');
    expect((await S.proposalRepo.listPastDeadline(new Date('2100-01-01'))).map((p) => p.id)).not.toContain(id);
  });

  it('records a support on the older kind of proposal, one per member', async () => {
    const { db } = await import('../../server/db');
    const { proposals } = await import('../../shared/schema');
    const [p] = await db.insert(proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Παλιού τύπου', solution: 'Κείμενο', status: 'community_signal' } as any).returning();
    const say = (who: number, type: string) => call(who, 'POST', `/api/proposals/${p.id}/support`, { type });
    await Promise.all([1, 1, 1, 2, 3].map((who) => say(who, 'support')));
    expect((await say(3, 'oppose')).body).toMatchObject({ support: 2, oppose: 1, userVote: 'oppose' });
    expect((await say(99, 'support')).status).toBe(403);
    expect((await call(1, 'GET', `/api/proposals/${p.id}/support`)).body).toMatchObject({ support: 2, oppose: 1, userVote: 'support' });
  });

  it('sends the page again only when something on it has changed', async () => {
    const ask = async (who: number | null, tag?: string) => {
      // Not fetch: Node's adds «no-cache» to a request that carries a tag, which a browser does not.
      const res = await new Promise<IncomingMessage>((ok, no) => { httpGet(`${base}${at()}`, { headers: { ...(who === null ? {} : { 'x-user': String(who) }), ...(tag ? { 'if-none-match': tag } : {}) } }, ok).on('error', no); });
      let text = '';
      for await (const part of res.setEncoding('utf8')) text += part;
      return { status: res.statusCode, tag: res.headers.etag!, body: text ? JSON.parse(text) : null };
    };
    const first = await ask(1);
    expect(first.status).toBe(200);
    expect(await ask(1, first.tag)).toMatchObject({ status: 304, body: null });
    // Someone else's page is never «the same», nor is a visitor's.
    const other = await ask(2, first.tag);
    expect(other).toMatchObject({ status: 200, body: { viewer: { id: c.ids[2] } } });
    expect(await ask(null, first.tag)).toMatchObject({ status: 200, body: { viewer: { id: null, member: false } } });
    // Any act of any member makes a new page, for everyone.
    const b = first.body.blocks.find((x: any) => x.kind === 'paragraph') ?? first.body.blocks[1];
    expect((await call(3, 'POST', at('/comments'), { blockId: b.id, body: 'Κάτι νέο' })).status).toBe(200);
    const after = await ask(1, first.tag);
    expect(after.status).toBe(200);
    expect(after.tag).not.toBe(first.tag);
    expect(after.body.talkCounts).not.toEqual(first.body.talkCounts);
    expect((await ask(2, other.tag)).status).toBe(200);
    expect((await ask(1, after.tag)).status).toBe(304);
  });

  it('lets others read while a crowd acts on the same text', async () => {
    const { pool } = await import('../../server/db');
    const b = (await page()).blocks[1];
    let done = false;
    const crowd = Promise.all(Array.from({ length: 60 }, (_, i) => call(1 + (i % 30), 'POST', at('/comments'), { blockId: b.id, body: `Σχόλιο ${i}` }))).finally(() => { done = true; });
    // They wait for each other here, not in the database with a connection in hand.
    const watch = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await watch.connect();
    let held = 0;
    while (!done) {
      const pids = (pool as any)._clients.map((client: any) => client.processID);
      held = Math.max(held, (await watch.query("SELECT 1 FROM pg_stat_activity WHERE pid = ANY($1) AND wait_event_type = 'Lock'", [pids])).rowCount ?? 0);
    }
    await watch.end();
    const replies = await crowd;
    expect(replies.every((r) => r.status === 200)).toBe(true);
    expect(new Set(replies.map((r) => r.body.id)).size).toBe(60);
    expect(held).toBe(0);
    // Whoever acts finds their act in the page they ask for right after, also when a hundred others do the same.
    const codes = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      const asked = await call(5 + i, 'POST', at('/questions'), { blockId: b.id, body: `Ερώτηση ${i};` });
      return [asked.status, (await page(5 + i)).items.some((x: any) => x.id === asked.body.id)];
    }));
    expect(codes).toEqual(codes.map(() => [200, true]));
    // One act that fails does not hold up the ones behind it.
    const mixed = await Promise.all([call(1, 'POST', at('/comments'), { blockId: 2_000_000_000, body: 'x' }), call(2, 'POST', at('/comments'), { blockId: b.id, body: 'y' })]);
    expect(mixed.map((r) => r.status < 300)).toEqual([false, true]);
  });

  it('carries a discussion', async () => {
    const b = await section('3.3');
    const it = (await improve(1, '3.3', '1/5', '1/10')).body;
    const said = (await call(2, 'POST', at('/comments'), { itemId: it.id, body: 'Συμφωνώ' })).body;
    expect((await call(3, 'POST', at('/comments'), { itemId: it.id, parentId: said.id, body: 'Κι εγώ' })).status).toBe(200);
    expect((await call(3, 'DELETE', at(`/comments/${said.id}`))).body.code).toBe('notOwn');
    expect((await call(2, 'DELETE', at(`/comments/${said.id}`))).status).toBe(200);
    const talk = (await call(null, 'GET', at(`/talk?itemId=${it.id}`))).body;
    expect(talk.comments.map((x: any) => x.body).sort()).toEqual(['Κι εγώ', null].sort());
    expect(talk.people[c.ids[2]].name).toBeTruthy();
    expect((await call(2, 'POST', at(`/items/${it.id}/arguments`), { side: 'pro', body: 'Πιο εύκολα' })).status).toBe(200);
    expect((await call(2, 'POST', at('/sources'), { itemId: it.id, title: 'Νόμος', url: 'https://example.org/n' })).status).toBe(200);
    // Others' opinions are there for those who have given their own.
    expect((await call(2, 'POST', at(`/items/${it.id}/opinion`), { stance: 'neg', reason: 'Θέλει στοιχεία' })).status).toBe(200);
    expect((await call(3, 'GET', at(`/items/${it.id}`))).body.opinions).toBeNull();
    expect((await call(3, 'POST', at(`/items/${it.id}/opinion`), { stance: 'pos' })).status).toBe(200);
    expect((await call(3, 'GET', at(`/items/${it.id}`))).body).toMatchObject({ base: { text: b.text }, arguments: [{ side: 'pro' }], sources: [{ title: 'Νόμος' }], opinions: [{ stance: 'neg', reason: 'Θέλει στοιχεία' }] });
    expect((await call(9, 'POST', at(`/items/${it.id}/support`), { on: true, rev: 99 })).body.code).toBe('badVersion');
    await back(it.id, 2, 7);
    expect((await call(7, 'POST', at(`/items/${it.id}/support`), { on: true, rev: 1 })).status).toBe(200);
    const seen = (await page(2)).items.find((x: any) => x.id === it.id);
    expect(seen).toMatchObject({ state: '3d', limit: 5, supportCount: 6 });
    expect((await call(0, 'POST', `/api/proposals/${id}/withdraw`)).body.code).toBe('engaged');
    expect((await call(0, 'DELETE', `/api/proposals/${id}`)).status).toBe(409);
  });

  const ballotOf = async (who: number, no: number, pick: (q: any) => string[] | null) => {
    const e = (await page(who)).elections.find((x: any) => x.no === no);
    const choice = encodeBallot(no, ballotSizes(e.ballot.questions), e.ballot.questions.map((q: any) => { const w = pick(q); return w ? q.options.map((o: string) => w.indexOf(o) + 1) : null; }));
    const key = (await call(who, 'GET', at(`/elections/${no}/blind-key`))).body;
    const mine = await blind(key, Date.now() - 1000);
    const signed = await call(who, 'POST', at(`/elections/${no}/blind-sign`), { blindedToken: mine.blinded });
    expect(signed.status).toBe(200);
    // The answer was lost on the way: asking again gives the same signature, also when both arrive at once.
    const again = await Promise.all([1, 2].map(() => call(who, 'POST', at(`/elections/${no}/blind-sign`), { blindedToken: mine.blinded })));
    expect(again.map((x) => [x.status, x.body.signature])).toEqual([[200, signed.body.signature], [200, signed.body.signature]]);
    const signature = await unblind(signed.body.signature, mine.token, mine.preparedMsg, mine.blindingFactor, key);
    return { token: bytesToBase64(mine.token), preparedMsg: bytesToBase64(mine.preparedMsg), signature, choice };
  };

  it('votes with real blind signatures, changes a ballot, and shows nothing until the count', async () => {
    const rival = (await improve(5, '3.2', '30', '15', { path: 'vote' })).body;
    await back(rival.id, 6, 16);
    clock.pass(4 + 3 + 3);
    expect((await page()).phase).toBe('locked');
    expect((await call(1, 'POST', at('/elections/1/blind-sign'), { blindedToken: 'x'.repeat(40) })).body.code).toBe('notVoting');
    clock.pass(1);
    expect((await page()).phase).toBe('vote');
    const open = (await page()).elections[0];
    expect(open).toMatchObject({ no: 1, kind: 'change', cast: 0, mayVote: true, result: null });

    const ballots = [];
    for (let i = 1; i <= 6; i++) ballots.push(await ballotOf(i, 1, (q) => (i <= 4 ? [q.options[1], q.options[0]] : [q.options[0], q.options[1]])));
    expect((await call(1, 'POST', at('/elections/1/blind-sign'), { blindedToken: bytesToBase64(new Uint8Array(256).fill(7)) })).body.code).toBe('signed');
    expect((await call(99, 'POST', at('/elections/1/blind-sign'), { blindedToken: bytesToBase64(new Uint8Array(256).fill(7)) })).body.code).toBe('notMember');
    for (const b of ballots) expect((await call(null, 'POST', at('/elections/1/anonymous-vote'), b)).status).toBe(201);
    // The last ballot of a token counts, and a signature serves one token only.
    const second = { ...ballots[0], choice: ballots[5].choice };
    expect((await call(null, 'POST', at('/elections/1/anonymous-vote'), second)).status).toBe(201);
    expect((await call(null, 'POST', at('/elections/1/anonymous-vote'), { ...ballots[0], token: ballots[1].token })).status).toBe(400);
    expect((await call(null, 'POST', at('/elections/1/anonymous-vote'), { ...ballots[0], choice: 'e2_12' })).body.code).toBe('badBallot');
    expect((await call(null, 'POST', at('/elections/2/anonymous-vote'), ballots[0])).body.code).toBe('notVoting');

    const during = (await page()).elections[0];
    expect([during.cast, during.result]).toEqual([6, null]);
    expect((await call(1, 'GET', `/api/proposals/${id}/vote-results`)).body).toMatchObject({ sealed: true, yes: 0, no: 0, participants: 6, counts: null });

    clock.pass(7);
    const counted = (await page()).elections[0];
    expect(counted.result).toMatchObject({ ballots: 6, invalid: 0, change: { winners: { '3.2': 'cur' } } });
    expect((await call(null, 'POST', at('/elections/1/anonymous-vote'), ballots[2])).body.code).toBe('notVoting');
  });

  it('ends in a decision that the results and the export show', async () => {
    clock.pass(2);
    const d = await page();
    expect([d.step, d.elections.length]).toEqual([8, 2]);
    for (let i = 1; i <= 8; i++) {
      const b = await ballotOf(i, 2, (q) => (q.kind === 'text' ? ['new', 'fast', 'none', 'reject'].filter((o) => q.options.includes(o)) : null));
      expect((await call(null, 'POST', at('/elections/2/anonymous-vote'), b)).status).toBe(201);
    }
    clock.pass(3);
    expect((await page()).step).toBe(9);
    clock.pass(3);
    const end = await page();
    expect(end.closedAt).not.toBeNull();
    const p = (await S.proposalRepo.getProposal(id))!;
    expect(p.status).toBe('decided');
    expect(p.finalText).toContain('1/10');
    expect((await call(1, 'GET', `/api/proposals/${id}/vote-results`)).body).toMatchObject({ sealed: false, passes: true, binding: true, yes: 8, no: 0, participants: 8 });
    expect((await call(1, 'GET', at('/text/1.0'))).body.text).toContain('1/5');
    expect((await call(1, 'GET', at('/text/1.1?from=1.0'))).body.blocks.filter((b: any) => b.diff)).toHaveLength(1);
    for (const v of end.versions) expect(createHash('sha256').update((await call(1, 'GET', at(`/text/${v.major}.${v.minor}`))).body.text, 'utf8').digest('hex')).toBe(v.textHash);
    const { buildConstitution } = await import('../../server/utils/constitution');
    expect(JSON.stringify(await buildConstitution(c.communityId, c.ids[1], 'el'))).toContain('1/10');
    expect((await S.deliberationRepo.exportFor(c.ids[1])).items.map((i) => i.code)).toEqual(['Β-001', 'Β-002']);
  });

  it('can be taken back by its author while nobody else has touched it', async () => {
    const made = await call(0, 'POST', `/api/communities/${c.communityId}/proposals`, { question: 'Δεύτερο', solution: TEXT, kind: 'decision', track: 'living' });
    id = made.body.id;
    await call(0, 'POST', `/api/proposals/${id}/submit`);
    expect((await call(0, 'POST', `/api/proposals/${id}/withdraw`)).body.status).toBe('archived');
    expect((await improve(1, '3.3', '1/5', '1/10')).body.code).toBe('over');
    expect((await call(0, 'DELETE', `/api/proposals/${id}`)).status).toBe(204);
    expect((await call(0, 'GET', at())).status).toBe(404);
  });
});
