/**
 * Who can reach what over HTTP: private texts, drafts, the lock between the
 * tracks, and accounts that may no longer be signed in. The routes are the
 * real ones, with a real session where the session is the subject.
 */
import express from 'express';
import { rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STEP } from '../../shared/living';
import { hasDatabase } from '../helpers/database';
import { TEXT, handClock, makeCommunity, makeText, removeCommunity, type TestCommunity } from '../helpers/living';

const SECRET = 'Μυστικό κείμενο';
const listen = (app: express.Express) => new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
const baseOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

describe.skipIf(!hasDatabase)('who can reach what', () => {
  let open: TestCommunity;
  let closed: TestCommunity;
  let S: typeof import('../../server/storage');
  let L: typeof import('../../server/living');
  let db: typeof import('../../server/db')['db'];
  let schema: typeof import('../../shared/schema');
  let server: Server;
  let base: string;
  let pub: number;
  let priv: number;
  const files: number[] = [];
  const drafts: Record<string, number> = {};

  /** `who` is a user's id; the headers can make them an administrator of the platform. */
  const call = async (who: number | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'content-type': 'application/json', ...(who === null ? {} : { 'x-user': String(who) }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* a page, not an answer */ }
    return { status: res.status, text, body: json };
  };
  const admin = { 'x-admin': '1' };
  const draft = async (c: TestCommunity, track: string, extra: object = {}) => {
    const [p] = await db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: `Σχέδιο ${track}`, solution: `${TEXT}\n${SECRET}`, status: 'draft', track, ...extra } as any).returning();
    if (track === 'living') await L.start({ proposalId: p.id, communityId: c.communityId, members: c.ids.length });
    return p.id;
  };
  const noticesOf = async (userId: number) => (await db.execute(sql`SELECT title, message FROM sortition_notifications WHERE user_id = ${userId}`)).rows as { title: string; message: string }[];

  beforeAll(async () => {
    process.env.SIGNING_MASTER_KEY ??= Buffer.alloc(32, 7).toString('base64');
    S = await import('../../server/storage');
    L = await import('../../server/living');
    ({ db } = await import('../../server/db'));
    schema = await import('../../shared/schema');
    open = await makeCommunity(8);
    closed = await makeCommunity(8);
    await db.update(schema.communities).set({ contentVisibility: 'members' } as any).where(eq(schema.communities.id, closed.communityId));
    pub = await makeText(open);
    priv = await makeText(closed, { text: `${TEXT}\n5. ${SECRET}.` });
    for (const track of ['living', 'deliberation', 'vote']) drafts[track] = await draft(open, track);
    const app = express();
    app.use(express.json({ limit: '512kb' }));
    app.use((req: any, _res, next) => {
      req.isAuthenticated = () => !!req.user;
      if (req.headers['x-user']) req.user = { id: Number(req.headers['x-user']), isAdmin: !!req.headers['x-admin'], requiresConsent: !!req.headers['x-no-consent'], locale: req.headers['x-locale'] ?? 'el' };
      next();
    });
    const routers: [string, string][] = [['deliberations', 'registerDeliberationRoutes'], ['proposals', 'registerProposalsRoutes'], ['proposal-lifecycle', 'registerProposalLifecycleRoutes'],
      ['proposal-voting', 'registerProposalVotingRoutes'], ['proposal-sortition', 'registerProposalSortitionRoutes'], ['proposal-options', 'registerProposalOptionRoutes'],
      ['amendments', 'registerAmendmentsRoutes'], ['debate', 'registerDebateRoutes'], ['media', 'registerMediaRoutes'], ['misc', 'registerMiscRoutes']];
    for (const [file, name] of routers) (await import(`../../server/routers/${file}.ts`))[name](app);
    app.use((_req, res) => { res.status(200).send('the app'); });
    server = await listen(app);
    base = baseOf(server);
  });
  afterAll(async () => {
    L?.setLivingClock(undefined);
    await new Promise((ok) => server?.close(ok));
    for (const c of [open, closed]) if (c) await removeCommunity(c);
    const { MEDIA_ROOT } = await import('../../server/utils/media-rules');
    for (const id of files) await rm(join(MEDIA_ROOT, String(id)), { recursive: true, force: true });
  });

  it('reads an id in one way: a private text is not served under another spelling of its number', async () => {
    expect((await call(null, 'GET', `/api/deliberations/${priv}`)).status).toBe(403);
    expect((await call(closed.ids[1], 'GET', `/api/deliberations/${priv}`)).status).toBe(200);
    const odd = [`0x${priv.toString(16)}`, `0b${priv.toString(2)}`, `${priv}.0`, `${priv}e0`, `0${priv}`, `+${priv}`, `%20${priv}`, `${priv}x`];
    for (const id of odd) {
      for (const path of ['', '/talk', '/history', '/text/1.0']) {
        const got = await call(null, 'GET', `/api/deliberations/${id}${path}`);
        expect({ id, path, status: got.status, leaked: got.text.includes(SECRET) }).toEqual({ id, path, status: 400, leaked: false });
      }
      expect({ id, status: (await call(closed.ids[1], 'GET', `/api/proposals/${id}`)).status }).toEqual({ id, status: 400 });
    }
  });

  it('serves a paragraph only through the text it belongs to', async () => {
    const block = (await call(closed.ids[1], 'GET', `/api/deliberations/${priv}`)).body.blocks.find((b: any) => b.text.includes(SECRET));
    expect((await call(closed.ids[1], 'GET', `/api/deliberations/${priv}/sections/${block.id}`)).body.revisions).toHaveLength(1);
    const through = await call(null, 'GET', `/api/deliberations/${pub}/sections/${block.id}`);
    expect([through.status, through.text.includes(SECRET)]).toEqual([404, false]);
  });

  it('answers somebody else’s draft like a proposal that does not exist', async () => {
    const paths: [string, string, unknown?][] = [
      ['GET', ''], ['GET', '/scripts/podcast'], ['GET', '/scripts/video'], ['GET', '/sortition-input'], ['GET', '/sortition-body'], ['GET', '/merge-preview'], ['GET', '/final-review'],
      ['GET', '/vote-results'], ['GET', '/media'], ['GET', '/amendments'], ['GET', '/support'], ['GET', '/options'], ['GET', '/election/proof'],
      ['PATCH', '', { question: 'x' }], ['DELETE', ''], ['POST', '/withdraw', {}], ['POST', '/submit', {}], ['POST', '/merge', {}], ['POST', '/amendments', { text: 'x' }], ['POST', '/media?kind=podcast', {}],
    ];
    const nowhere = 2_000_000_000;
    // Members, and the community's own administrator, who is not the author here.
    await db.update(schema.communityMembers).set({ role: 'admin' }).where(sql`community_id = ${open.communityId} AND user_id = ${open.ids[2]}`);
    for (const who of [null, open.ids[1], open.ids[2]]) {
      for (const id of Object.values(drafts)) {
        for (const [method, path, body] of paths) {
          const [there, missing] = [await call(who, method, `/api/proposals/${id}${path}`, body), await call(who, method, `/api/proposals/${nowhere}${path}`, body)];
          expect({ method, path, status: there.status, text: there.text }).toEqual({ method, path, status: 404, text: missing.text });
        }
      }
      for (const [method, path, body] of [['GET', ''], ['GET', '/talk'], ['POST', '/comments', { body: 'x' }], ['POST', '/disputes', { reason: 'x' }]] as [string, string, unknown?][]) {
        const [there, missing] = [await call(who, method, `/api/deliberations/${drafts.living}${path}`, body), await call(who, method, `/api/deliberations/${nowhere}${path}`, body)];
        expect({ path, status: there.status, text: there.text }).toEqual({ path, status: who === null && method === 'POST' ? 401 : 404, text: missing.text });
      }
    }
    // Its author, and the platform's administrators, have it as before.
    for (const id of Object.values(drafts)) {
      expect((await call(open.ids[0], 'GET', `/api/proposals/${id}`)).text).toContain(SECRET);
      expect((await call(open.ids[1], 'GET', `/api/proposals/${id}`, undefined, admin)).text).toContain(SECRET);
      expect((await call(open.ids[0], 'GET', `/api/proposals/${id}/merge-preview`)).status).toBe(200);
    }
    expect((await call(open.ids[0], 'GET', `/api/deliberations/${drafts.living}`)).body.step).toBe(0);
  });

  it('gives the scripts and the jury’s input of a private text to its members only', async () => {
    for (const path of ['/scripts/podcast', '/scripts/video', '/sortition-input']) {
      const got = await call(open.ids[1], 'GET', `/api/proposals/${priv}${path}`);
      expect({ path, status: got.status, leaked: got.text.includes(SECRET) }).toEqual({ path, status: 403, leaked: false });
      expect({ path, status: (await call(closed.ids[1], 'GET', `/api/proposals/${priv}${path}`)).status }).toEqual({ path, status: 200 });
    }
  });

  it('shows a crawler what a visitor may see', async () => {
    const ask = (id: number) => call(null, 'GET', `/proposals/${id}`, undefined, { 'user-agent': 'facebookexternalhit/1.1' });
    expect((await ask(pub)).text).toContain('og:title');
    for (const id of [priv, ...Object.values(drafts)]) expect((await ask(id)).text).toBe('the app');
  });

  it('keeps the other tracks off a living text however the address is written', async () => {
    for (const path of ['SUPPORT', 'Amendments', 'arguments', 'DEBATE', 'Merge', 'Final-Review/accept', 'Revalidate', 'Blind-Key', 'Anonymous-Vote', 'Blind-Sign']) {
      const got = await call(open.ids[0], path === 'Blind-Key' ? 'GET' : 'POST', `/api/proposals/${pub}/${path}`, path === 'Blind-Key' ? undefined : { type: 'support' });
      expect({ path, status: got.status, code: got.body?.code }).toEqual({ path, status: 409, code: 'livingOnly' });
    }
    expect((await call(open.ids[0], 'POST', `/api/proposals/${pub}x/support`, { type: 'support' })).status).toBe(400);
    // And if a request ever finds another way in, the tables refuse it.
    await expect(S.proposalRepo.setProposalSupport(pub, open.ids[1], 'support')).rejects.toThrow('living');
    await expect(S.amendmentRepo.createAmendment({ proposalId: pub, authorId: open.ids[1], type: 'edit', text: 'x' } as any)).rejects.toThrow('living');
    await expect((await import('../../server/utils/ai-merger')).saveAiMergedFinalText(pub)).rejects.toThrow('living');
  });

  it('tells nobody about a file on a draft, and gives it to its author only', async () => {
    const upload = async (who: number, id: number) => (await fetch(`${base}/api/proposals/${id}/media?kind=podcast`, { method: 'POST', headers: { 'x-user': String(who), 'content-type': 'audio/mpeg', 'x-file-name': 'a.mp3' }, body: Buffer.alloc(4096, 1) }));
    const id = await draft(open, 'deliberation', { question: 'Κρυφός τίτλος' });
    files.push(id);
    expect((await upload(open.ids[1], id)).status).toBe(404);
    const sent = await upload(open.ids[0], id);
    // Where ffprobe finds no sound the file is refused; the row is then made by hand.
    const row = sent.status === 201 ? await sent.json() : await S.mediaRepo.create({ proposalId: id, uploaderId: open.ids[0], kind: 'podcast', filePath: `${id}/none.mp3`, mimeType: 'audio/mpeg', sizeBytes: 1, status: 'published' } as any);
    expect((await noticesOf(open.ids[1])).filter((n) => `${n.title}${n.message}`.includes('Κρυφός τίτλος'))).toEqual([]);
    for (const who of [null, open.ids[1]]) expect((await call(who, 'GET', `/api/proposals/${id}/media/${row.id}/download`)).body.message).toBe('Proposal not found');
    if (sent.status === 201) expect((await call(open.ids[0], 'GET', `/api/proposals/${id}/media/${row.id}/download`)).status).toBe(200);
    const inPrivate = await S.mediaRepo.create({ proposalId: priv, uploaderId: closed.ids[0], kind: 'podcast', filePath: `${priv}/none.mp3`, mimeType: 'audio/mpeg', sizeBytes: 1, status: 'published' } as any);
    expect((await call(null, 'GET', `/api/proposals/${priv}/media/${inPrivate.id}/download`)).status).toBe(403);
  });

  it('publishes only for a member who has consented', async () => {
    for (const track of ['living', 'vote']) {
      const id = await draft(open, track, { authorId: open.ids[7] });
      const noConsent = { 'x-no-consent': '1' };
      expect((await call(open.ids[7], 'POST', `/api/proposals/${id}/submit`, {}, noConsent)).body.code).toBe('consent_required');
      expect((await call(open.ids[7], 'PATCH', `/api/proposals/${id}`, { question: 'Άλλο' }, noConsent)).body.code).toBe('consent_required');
      await S.communityRepo.removeCommunityMember(open.communityId, open.ids[7]);
      expect(await call(open.ids[7], 'POST', `/api/proposals/${id}/submit`, {})).toMatchObject({ status: 403, body: { message: 'Χρειάζεται να είσαι μέλος της κοινότητας για να προτείνεις κάτι.' } });
      expect((await S.proposalRepo.getProposal(id))!.status).toBe('draft');
      await S.communityRepo.ensureMember(open.communityId, open.ids[7]);
    }
  });

  it('says in the reader’s language what a proposal lacks', async () => {
    const send = (body: object, locale = 'el') => call(open.ids[0], 'POST', `/api/communities/${open.communityId}/proposals`, { kind: 'statute', track: 'living', ...body }, { 'x-locale': locale });
    expect(await send({ question: 'Τίτλος', solution: '' })).toMatchObject({ status: 400, body: { message: 'Γράψε το κείμενο της πρότασης.' } });
    expect(await send({ question: '\u200B', solution: TEXT })).toMatchObject({ status: 400, body: { message: 'Γράψε έναν τίτλο.' } });
    expect((await send({ question: 'Title', solution: '' }, 'en')).body.message).toBe('Write the text of the proposal.');
  });

  it('fixes v1.0 and the text in the lists at the same moment', async () => {
    for (let i = 0; i < 10; i++) {
      const id = await draft(open, 'living');
      const [sent, changed] = await Promise.all([
        call(open.ids[0], 'POST', `/api/proposals/${id}/submit`, {}),
        call(open.ids[0], 'PATCH', `/api/proposals/${id}`, { solution: `${TEXT}\n5. Αλλαγή της στιγμής.` }),
      ]);
      expect(sent.status).toBe(200);
      expect([200, 409]).toContain(changed.status);
      const p = (await S.proposalRepo.getProposal(id))!;
      const v1 = (await call(open.ids[1], 'GET', `/api/deliberations/${id}/text/1.0`)).body.text as string;
      expect([v1.includes('της στιγμής'), p.solution.includes('της στιγμής')]).toEqual([changed.status === 200, changed.status === 200]);
    }
    expect(await S.proposalRepo.updateDraft(pub, { solution: 'x' })).toBeUndefined();
  });

  it('takes out what nobody can see, and refuses what is nothing else', async () => {
    const at = (path: string) => `/api/deliberations/${pub}${path}`;
    const said = await call(open.ids[1], 'POST', at('/comments'), { body: 'Συμφω\u200Bνώ\u0000 \u202E15\u202C 👩‍👧 \ud800' });
    expect(said.status).toBe(200);
    expect(JSON.stringify((await call(open.ids[1], 'GET', at('/talk'))).body)).toContain('Συμφωνώ 15 👩‍👧');
    for (const body of ['\u200B', ' \u2060\u0000 ', '\u3164']) expect((await call(open.ids[1], 'POST', at('/comments'), { body })).body.code).toBe('badInput');
    expect((await call(open.ids[1], 'POST', at('/objections'), { title: 'Τίτλος', issues: ['\ud800'] })).body.code).toBe('badInput');
    const b = (await call(open.ids[1], 'GET', at(''))).body.blocks.find((x: any) => x.code);
    const change = (more: object) => call(open.ids[1], 'POST', at('/improvements'), { blockId: b.id, text: `${b.text}\u200B`, baseRev: b.rev, body: 'Γιατί', path: 'fast', ...more });
    expect((await change({})).body.code).toBe('noChange');
    expect((await change({ text: '\u200B' })).body.code).toBe('badInput');
  });

  it('answers a number that is too large, not with an error of its own', async () => {
    const at = (path: string) => `/api/deliberations/${pub}${path}`;
    for (const path of ['/text/99999999999.0', '/text/1.99999999999', '/text/1.0?from=99999999999.0']) expect((await call(null, 'GET', at(path))).body.code).toBe('badVersion');
    const b = (await call(null, 'GET', at(''))).body.blocks.find((x: any) => x.code);
    expect((await call(open.ids[1], 'POST', at('/improvements'), { blockId: b.id, text: 'Άλλο', baseRev: 2147483648, body: 'Γιατί', path: 'fast' })).status).toBe(400);
  });

  it('sends notices only to those who are members now', async () => {
    const b = (await call(closed.ids[1], 'GET', `/api/deliberations/${priv}`)).body.blocks.filter((x: any) => x.code)[1];
    const item = (await call(closed.ids[1], 'POST', `/api/deliberations/${priv}/improvements`, { blockId: b.id, text: `${b.text} Και αλλιώς.`, baseRev: b.rev, body: 'Γιατί', path: 'fast' })).body;
    const [follower, supporter, stays] = [closed.ids[5], closed.ids[6], closed.ids[4]];
    for (const who of [follower, stays]) await call(who, 'POST', `/api/deliberations/${priv}/marks`, { kind: 'follow', target: 'item', targetId: item.id, on: true });
    expect((await call(supporter, 'POST', `/api/deliberations/${priv}/items/${item.id}/support`, { on: true })).status).toBe(200);
    for (const who of [follower, supporter]) await S.communityRepo.removeCommunityMember(closed.communityId, who);
    await call(closed.ids[1], 'POST', `/api/deliberations/${priv}/items/${item.id}/withdraw`);
    await L.deliveriesDone();
    const heard = async (who: number) => (await noticesOf(who)).filter((n) => n.title.includes('Αποσύρθηκε')).length;
    expect([await heard(stays), await heard(follower), await heard(supporter)]).toEqual([1, 0, 0]);
  });

  it('lets an author take back a text only while nobody else has taken part', async () => {
    type Act = [string, (id: number, item: number, source: number) => Promise<unknown>];
    const by = (path: string, body: unknown) => async (id: number) => call(open.ids[1], 'POST', `/api/deliberations/${id}${path}`, body);
    const acts: Act[] = [
      ['argument', (id, item) => by(`/items/${item}/arguments`, { side: 'pro', body: 'Ναι' })(id)],
      ['opinion', (id, item) => by(`/items/${item}/opinion`, { stance: 'pos' })(id)],
      ['follow', (id, item) => by('/marks', { kind: 'follow', target: 'item', targetId: item, on: true })(id)],
      ['challenge', (id, _item, source) => by(`/sources/${source}/challenge`, { reason: 'Δεν ισχύει' })(id)],
      ['flag', (id) => db.insert(schema.deliberationFlags).values({ proposalId: id, electionNo: 1, kind: 'dispute', authorId: open.ids[1], reason: 'x' } as any)],
    ];
    for (const [name, act] of acts) {
      const id = await makeText(open);
      const b = (await call(null, 'GET', `/api/deliberations/${id}`)).body.blocks.find((x: any) => x.code);
      const item = (await call(open.ids[0], 'POST', `/api/deliberations/${id}/improvements`, { blockId: b.id, text: `${b.text} Και.`, baseRev: b.rev, body: 'Γιατί', path: 'fast' })).body.id;
      const source = (await call(open.ids[0], 'POST', `/api/deliberations/${id}/sources`, { itemId: item, title: 'Πηγή' })).body.id;
      expect(await S.deliberationRepo.othersInvolved(id, open.ids[0])).toBe(0);
      await act(id, item, source);
      expect({ name, others: await S.deliberationRepo.othersInvolved(id, open.ids[0]) }).toEqual({ name, others: 1 });
      expect({ name, status: (await call(open.ids[0], 'DELETE', `/api/proposals/${id}`)).status }).toEqual({ name, status: 409 });
      expect({ name, code: (await call(open.ids[0], 'POST', `/api/proposals/${id}/withdraw`)).body.code }).toEqual({ name, code: 'engaged' });
    }
  });

  it('refuses the author once voting has begun, in every later step', async () => {
    const clock = handClock();
    L.setLivingClock(clock.now);
    try {
      const id = await makeText(open);
      const undo = async () => [await call(open.ids[0], 'POST', `/api/proposals/${id}/withdraw`), await call(open.ids[0], 'DELETE', `/api/proposals/${id}`)];
      const step = async () => (await call(null, 'GET', `/api/deliberations/${id}`)).body;
      for (let i = 0; i < 60 && (await step()).step < STEP.FINAL_VOTE; i++) clock.pass(1);
      expect((await step()).step).toBe(STEP.FINAL_VOTE);
      // One member has asked for a ballot: it may be on its way.
      await db.insert(schema.blindSigIssuance).values({ proposalId: id, userId: open.ids[1], round: 1, requestHash: 'x' } as any);
      for (const r of await undo()) expect(r.status).toBe(409);
      await db.delete(schema.blindSigIssuance).where(eq(schema.blindSigIssuance.proposalId, id));
      for (let i = 0; i < 20 && (await step()).step < STEP.CERTIFY; i++) clock.pass(1);
      expect(await step()).toMatchObject({ step: STEP.CERTIFY, closedAt: null });
      expect((await S.proposalRepo.getProposal(id))!.status).toBe('final_review');
      for (const r of await undo()) expect(r).toMatchObject({ status: 409, body: { code: 'votingBegun', message: 'Η ψηφοφορία έχει ήδη αρχίσει. Το κείμενο ανήκει πια στην κοινότητα.' } });
      expect((await call(open.ids[0], 'POST', `/api/proposals/${id}/withdraw`, {}, admin)).body.status).toBe('archived');
    } finally { L.setLivingClock(undefined); }
  });

  it('ends the session of a banned or erased account, on every way in', async () => {
    process.env.SESSION_SECRET ??= 'test-secret';
    const auth = await import('../../server/auth');
    const { registerNotificationsRoutes } = await import('../../server/routers/notifications');
    const { registerAdminRoutes } = await import('../../server/routers/admin');
    const app = express();
    app.use(express.json());
    auth.setupAuth(app);
    app.get('/me', (req: any, res) => { res.json({ id: req.user?.id ?? null }); });
    registerNotificationsRoutes(app);
    registerAdminRoutes(app);
    const live = await listen(app);
    try {
      const at = baseOf(live);
      const password = await auth.hashPassword('correct horse');
      const [boss, , , bad, gone] = open.ids;
      await db.update(schema.users).set({ password }).where(sql`id IN (${boss}, ${bad}, ${gone})`);
      await db.update(schema.users).set({ isAdmin: true }).where(eq(schema.users.id, boss));
      const post = (path: string, body: object, cookie = '') => fetch(`${at}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
      const signIn = async (id: number) => {
        const res = await post('/api/login', { username: (await S.userRepo.getUser(id))!.username, password: 'correct horse' });
        return { status: res.status, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
      };
      const me = async (cookie: string) => (await (await fetch(`${at}/me`, { headers: { cookie } })).json()).id;
      const [bossIn, badIn, goneIn] = [await signIn(boss), await signIn(bad), await signIn(gone)];
      expect([await me(badIn.cookie), await me(goneIn.cookie)]).toEqual([bad, gone]);

      const stream = await fetch(`${at}/api/sortition-notifications/stream`, { headers: { cookie: badIn.cookie } });
      const ended = (async () => { let text = ''; for await (const part of stream.body as any) text += Buffer.from(part).toString(); return text; })();
      expect((await post(`/api/admin/accounts/${bad}/ban`, {}, bossIn.cookie)).status).toBe(200);
      expect(await ended).not.toContain('signed_out');
      await db.update(schema.users).set({ accountStatus: 'erased' }).where(eq(schema.users.id, gone));

      expect([await me(badIn.cookie), await me(goneIn.cookie), await me(bossIn.cookie)]).toEqual([null, null, boss]);
      expect([(await signIn(bad)).status, (await signIn(gone)).status]).toEqual([403, 401]);
      for (const id of [bad, gone]) expect((await post('/api/auth/mobile-exchange', { code: auth.issueMobileAuthCode(id, '/feed') })).status).toBe(401);
      expect((await post('/api/auth/mobile-exchange', { code: auth.issueMobileAuthCode(boss, '/feed') })).status).toBe(200);
    } finally {
      live.closeAllConnections();
      await new Promise((ok) => live.close(ok));
      await db.execute(sql`DELETE FROM account_activity WHERE user_id IN (${sql.join(open.ids.map((i) => sql`${i}`), sql`, `)})`);
    }
  });

  it('asks for the CSRF token however the address is written, and survives a broken cookie', async () => {
    const { csrfMiddleware } = await import('../../server/utils/csrf');
    const app = express();
    app.use(csrfMiddleware);
    app.post('/api/x', (_req, res) => { res.json({ ok: true }); });
    app.get('/', (_req, res) => { res.json({ ok: true }); });
    const s = await listen(app);
    try {
      for (const path of ['/api/x', '/API/x', '/Api/X']) expect((await fetch(`${baseOf(s)}${path}`, { method: 'POST' })).status).toBe(403);
      const token = 'a'.repeat(64);
      expect((await fetch(`${baseOf(s)}/API/x`, { method: 'POST', headers: { cookie: `mazi_csrf=${token}`, 'x-csrf-token': token } })).status).toBe(200);
      expect((await fetch(`${baseOf(s)}/`, { headers: { cookie: 'mazi_csrf=%E0%A4%A' } })).status).toBe(200);
    } finally { await new Promise((ok) => s.close(ok)); }
  });
});
