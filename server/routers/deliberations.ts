/**
 * Deliberation Router
 *
 * The «ζωντανό κείμενο» track over HTTP. Reading is open to whoever may read
 * the proposal; acting needs a member. What an act does, and whether it is
 * allowed, is decided in server/living/; a refusal comes back as 409 (403
 * for non-members, 404 for what is not there) with its code and its words.
 *
 * The election endpoints mirror the anonymous path of proposal-voting.ts:
 * the signature request knows the member and not the ballot, the cast knows
 * the ballot and not the member. Failures on that path carry no detail.
 */
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { communityRepo, deliberationRepo, proposalRepo } from '../storage';
import { requireAuth, requireConsent } from '../auth';
import { STEP, ballotSizes, composeText, decodeBallot, diffWords, normalizeCode, reasonWords } from '@shared/living';
import { hasVisible, visibleText } from '@shared/visible-text';
import { isHiddenDraft, requireProposalContentAccess } from '../utils/community-visibility';
import { MAX_ID, parseId } from '../utils/parse-id';
import { reportRouteError } from '../utils/route-error';
import { errorText } from '../utils/db-errors';
import { VotingClosedError, isTokenSpelling } from '../voting/vote-chain';
import { awardPoints } from '../economy/points';
import { Refused, acts, livingNow, settled, testTime, visit } from '../living';
import type { Session } from '../living/session';
import { hashText } from '../living/clock';
import * as read from '../living/read';

const id = z.number().int().positive().max(MAX_ID);
/** Text as members see it: the characters nobody can see are taken out first. */
const atMost = (max: number) => z.string().transform((v) => visibleText(v).trim()).pipe(z.string().max(max));
const words = (max: number) => atMost(max).refine(hasVisible);
// Empty means «take the paragraph out»; one that only looks empty does not.
const longText = z.string().refine((v) => /^[ \t\r\n]*$/.test(v) || hasVisible(v)).transform(visibleText).pipe(z.string().max(20_000));
const rev = z.number().int().positive().max(MAX_ID);
const place = { itemId: id.nullish(), blockId: id.nullish() };

const body = {
  improvement: z.object({
    blockId: id, text: longText, baseRev: rev, title: atMost(160).nullish(), body: words(4000), path: z.enum(['fast', 'vote']),
    variantOf: id.nullish(), needs: z.array(id).max(5).optional(), solves: z.array(z.object({ objectionId: id, issueNo: z.number().int().min(0).max(20) })).max(10).optional(),
  }),
  edit: z.object({ text: longText.optional(), baseRev: rev.optional(), body: words(4000).optional(), title: atMost(160).nullish() }),
  objection: z.object({ targetId: id.nullish(), blockId: id.nullish(), title: words(160), body: atMost(4000).default(''), issues: z.array(words(500)).min(1).max(10) }),
  question: z.object({ targetId: id.nullish(), blockId: id.nullish(), body: words(2000), quote: atMost(1000).nullish() }),
  comment: z.object({ ...place, parentId: id.nullish(), body: words(4000), answer: z.boolean().optional() }),
  argument: z.object({ side: z.enum(['pro', 'con']), body: words(1000) }),
  source: z.object({ ...place, title: words(200), url: atMost(1000).pipe(z.string().regex(/^https?:\/\//i)).nullish().or(z.literal('')), note: atMost(2000).nullish() }),
  opinion: z.object({ stance: z.enum(['pos', 'neu', 'neg']), reason: atMost(500).default('') }),
  mark: z.object({ kind: z.enum(['metoo', 'useful', 'follow', 'save']), target: z.enum(['item', 'comment', 'argument']), targetId: id, on: z.boolean() }),
  support: z.object({ on: z.boolean(), rev: z.number().int().positive().nullish() }),
  reason: z.object({ reason: words(2000) }),
  conflict: z.object({ a: z.string().max(40), b: z.string().max(40), reason: words(2000) }),
  flag: z.object({ confirm: z.boolean(), answer: atMost(2000).default('') }),
  verdict: z.object({ verdict: z.enum(['ok', 'problem']), note: atMost(2000).default('') }),
  // `first`: this device has not changed this ballot, so one the token already cast is newer and stays.
  ballot: z.object({ first: z.boolean().optional(), token: z.string().max(200), preparedMsg: z.string().max(1000), signature: z.string().max(2000), choice: z.string().max(20_000).regex(/^[a-z0-9_]+$/) }),
};

const langOf = (req: any) => (req.user?.locale === 'en' || (!req.user && /^en/i.test(req.headers['accept-language'] ?? '')) ? 'en' : 'el');

function refuse(req: Request, res: Response, code: string, info: Record<string, unknown> = {}) {
  const status = code === 'notMember' || code === 'joinedLate' ? 403 : code === 'notFound' ? 404 : 409;
  return res.status(status).json({ message: reasonWords(code, langOf(req)), code, info });
}

const OTHER_TRACKS_ONLY = new Set([
  'support', 'vote', 'blind-key', 'blind-sign', 'anonymous-vote', 'attendance', 'merge', 'amendments', 'sortition-amendments', 'final-text',
  'arguments', 'debate', 'final-review', 'finalize', 'transition', 'revalidate', 'options',
]);

/** An optional number from the query string; anything else counts as absent. */
const number = parseId;
/** A number from the path; one that cannot exist is answered like one that does not. */
const param = (req: any, name: string): number => {
  const n = number(req.params[name]);
  if (n === undefined) throw new Refused('notFound');
  return n;
};

export function registerDeliberationRoutes(app: Express): void {
  // Before every route of a proposal: its id is read in one way only, and
  // somebody else's draft is answered like a proposal that does not exist.
  app.use('/api/proposals/:id', async (req: any, res, next) => {
    // Not an id but a tool of the form: /compile, /document-text.
    if (/^[a-z]/i.test(req.params.id)) return next();
    try {
      const proposalId = parseId(req.params.id);
      if (!proposalId) return res.status(400).json({ message: 'invalid proposal id' });
      const proposal = await proposalRepo.getVisibilityScope(proposalId);
      // In demo mode a visitor becomes the demo user further on, in requireAuth.
      const demo = process.env.DEMO_MODE === 'true' && !req.user;
      if (!proposal || (!demo && isHiddenDraft(proposal, req.user))) return res.status(404).json({ message: 'Proposal not found' });
      next();
    } catch (error) { next(error); }
  });

  // The other tracks' ways of changing or voting on a proposal must not
  // reach a living text: they would go round its rules and its lock.
  app.use('/api/proposals/:id/:act', async (req: any, res, next) => {
    // Addresses match whatever the case of their letters, so this must too.
    const what = req.params.act.toLowerCase();
    if (!OTHER_TRACKS_ONLY.has(what) || (req.method === 'GET' && what !== 'blind-key')) return next();
    try {
      const proposalId = number(req.params.id);
      if (!proposalId || !(await deliberationRepo.get(proposalId))) return next();
      refuse(req, res, 'livingOnly');
    } catch (error) { next(error); }
  });

  /** Answers a request, turning refusals into words. */
  const answer = (run: (req: any, res: Response) => Promise<unknown>) => async (req: any, res: Response) => {
    try {
      const out = await run(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (error) {
      if (error instanceof Refused) return refuse(req, res, error.code, error.info);
      if (error instanceof z.ZodError) return res.status(400).json({ message: langOf(req) === 'en' ? 'Something is missing or too long.' : 'Κάτι λείπει ή είναι πολύ μεγάλο.', code: 'badInput', fields: error.issues.map((i) => i.path.join('.')) });
      reportRouteError(req, error);
      res.status(500).json({ message: 'Failed to complete the deliberation request' });
    }
  };

  const load = async (req: any) => {
    const d = await settled(param(req, 'id'));
    if (!d) throw new Refused('notFound');
    // A draft is its author's alone, and says so by not being there.
    if (d.step < STEP.OPEN) {
      const proposal = await proposalRepo.getVisibilityScope(d.proposalId);
      if (!proposal || isHiddenDraft(proposal, req.user)) throw new Refused('notFound');
    }
    return d;
  };
  const isMember = (communityId: number, userId?: number) => (userId ? communityRepo.isCommunityMember(communityId, userId) : Promise.resolve(false));

  const readable = requireProposalContentAccess('id', (req, res) => refuse(req, res, 'notFound'));

  /** An act of the signed-in member. */
  const act = <T>(schema: z.ZodType<T, z.ZodTypeDef, unknown> | null, run: (s: Session, actor: acts.Actor, input: T, req: any) => Promise<unknown>) =>
    answer(async (req) => {
      const input = schema ? schema.parse(req.body ?? {}) : (undefined as T);
      const proposalId = param(req, 'id');
      const d = await deliberationRepo.get(proposalId);
      if (!d) throw new Refused('notFound');
      const actor = { id: req.user.id as number, member: await isMember(d.communityId, req.user.id) };
      return visit(proposalId, async (s) => {
        if (s.d.step < STEP.OPEN) throw new Refused('notOpenYet');
        return run(s, actor, input, req);
      });
    });

  // ── reading ────────────────────────────────────────────────────────────
  // A page asks for this every few seconds. While nothing has changed the
  // answer is «304, you have it», without the text.
  app.get('/api/deliberations/:id', readable, answer(async (req, res) => {
    const { tag, body } = await read.overviewFor(await load(req), req.user?.id);
    res.set({ ETag: tag, 'Cache-Control': 'private, no-cache', Vary: 'Cookie' });
    if (req.fresh) return res.status(304).end();
    return res.type('json').send(await body());
  }));
  app.get('/api/deliberations/:id/items/:item', readable, answer(async (req) => read.item(await load(req), param(req, 'item'), req.user?.id)));
  app.get('/api/deliberations/:id/sections/:block', readable, answer(async (req) => read.paragraph(await load(req), param(req, 'block'))));
  app.get('/api/deliberations/:id/talk', readable, answer(async (req) => {
    const { itemId, blockId, before } = req.query;
    return read.talk((await load(req)).proposalId, { itemId: number(itemId), blockId: number(blockId) }, number(before) ?? null, 30);
  }));
  app.get('/api/deliberations/:id/history', readable, answer(async (req) => read.history((await load(req)).proposalId, number(req.query.before) ?? null)));
  app.get('/api/deliberations/:id/find', readable, answer(async (req) => {
    const code = normalizeCode(String(req.query.code ?? ''));
    const found = code ? await deliberationRepo.itemByCode((await load(req)).proposalId, code) : undefined;
    if (!found) throw new Refused('notFound');
    return { itemId: found.id, blockId: found.blockId, code: found.code };
  }));
  // The text of a version as members can copy it, and what changed since another.
  app.get('/api/deliberations/:id/text/:version', readable, answer(async (req) => {
    const parse = (v: string) => { const m = /^(\d+)\.(\d+)$/.exec(v); if (!m || Number(m[1]) > MAX_ID || Number(m[2]) > MAX_ID) throw new Refused('badVersion'); return [Number(m[1]), Number(m[2])] as const; };
    const { proposalId } = await load(req);
    const at = await deliberationRepo.textAt(proposalId, ...parse(req.params.version));
    if (at.length === 0) throw new Refused('badVersion');
    const from = typeof req.query.from === 'string' ? await deliberationRepo.textAt(proposalId, ...parse(req.query.from)) : null;
    const before = new Map(from?.map((b) => [b.id, b.text]) ?? []);
    const version = (await deliberationRepo.versions(proposalId)).find((v) => `${v.major}.${v.minor}` === req.params.version);
    const older = composeText(at as any, false);
    return {
      // A version keeps the exact text its hash was taken from.
      text: version?.textHash === hashText(older) ? older : composeText(at as any),
      blocks: at.map((b) => ({ ...b, diff: from && before.has(b.id) && before.get(b.id) !== b.text ? diffWords(before.get(b.id)!, b.text) : null })),
    };
  }));

  // ── the text ───────────────────────────────────────────────────────────
  app.post('/api/deliberations/:id/improvements', requireAuth, requireConsent, readable, act(body.improvement, (s, actor, input) => acts.improve(s, actor, input as acts.NewImprovement)));
  app.post('/api/deliberations/:id/objections', requireAuth, requireConsent, readable, act(body.objection, (s, actor, input) => acts.object(s, actor, input as Parameters<typeof acts.object>[2])));
  app.post('/api/deliberations/:id/questions', requireAuth, requireConsent, readable, act(body.question, (s, actor, input) => acts.ask(s, actor, input as Parameters<typeof acts.ask>[2])));
  app.patch('/api/deliberations/:id/items/:item', requireAuth, requireConsent, readable, act(body.edit, (s, actor, input, req) => acts.edit(s, actor, param(req, 'item'), input)));
  app.post('/api/deliberations/:id/items/:item/support', requireAuth, requireConsent, readable, act(body.support, (s, actor, input, req) => acts.support(s, actor, param(req, 'item'), input.on, input.rev)));
  app.post('/api/deliberations/:id/items/:item/withdraw', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.withdraw(s, actor, param(req, 'item'))));
  app.post('/api/deliberations/:id/items/:item/adopt', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.adopt(s, actor, param(req, 'item'))));
  app.post('/api/deliberations/:id/items/:item/confirm', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.confirmObjection(s, actor, param(req, 'item'))));
  app.post('/api/deliberations/:id/items/:item/solved', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.solve(s, actor, param(req, 'item'))));

  // ── the discussion ─────────────────────────────────────────────────────
  app.post('/api/deliberations/:id/comments', requireAuth, requireConsent, readable, act(body.comment, (s, actor, input) => acts.comment(s, actor, input as Parameters<typeof acts.comment>[2])));
  app.delete('/api/deliberations/:id/comments/:comment', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.withdrawComment(s, actor, param(req, 'comment'))));
  app.post('/api/deliberations/:id/items/:item/arguments', requireAuth, requireConsent, readable, act(body.argument, async (s, actor, input, req) => ({ id: await acts.argue(s, actor, param(req, 'item'), input.side, input.body) })));
  app.delete('/api/deliberations/:id/arguments/:argument', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.withdrawArgument(s, actor, param(req, 'argument'))));
  app.post('/api/deliberations/:id/sources', requireAuth, requireConsent, readable, act(body.source, async (s, actor, input) => ({ id: await acts.addSource(s, actor, input as Parameters<typeof acts.addSource>[2]) })));
  app.post('/api/deliberations/:id/sources/:source/challenge', requireAuth, requireConsent, readable, act(body.reason, (s, actor, input, req) => acts.challengeSource(s, actor, param(req, 'source'), input.reason)));
  app.delete('/api/deliberations/:id/sources/:source', requireAuth, requireConsent, readable, act(null, (s, actor, _, req) => acts.withdrawSource(s, actor, param(req, 'source'))));
  app.post('/api/deliberations/:id/items/:item/opinion', requireAuth, requireConsent, readable, act(body.opinion, (s, actor, input, req) => acts.opinion(s, actor, param(req, 'item'), input.stance, input.reason ?? '')));
  app.post('/api/deliberations/:id/marks', requireAuth, requireConsent, readable, act(body.mark, (s, actor, input) => acts.mark(s, actor, input as Parameters<typeof acts.mark>[2])));

  // ── checking ───────────────────────────────────────────────────────────
  app.post('/api/deliberations/:id/conflicts', requireAuth, requireConsent, readable, act(body.conflict, async (s, actor, input) => ({ id: await acts.flagConflict(s, actor, input.a, input.b, input.reason) })));
  app.post('/api/deliberations/:id/conflicts/:flag/support', requireAuth, requireConsent, readable, act(body.support, (s, actor, input, req) => acts.backConflict(s, actor, param(req, 'flag'), input.on)));
  app.post('/api/deliberations/:id/disputes', requireAuth, requireConsent, readable, act(body.reason, async (s, actor, input) => ({ id: await acts.dispute(s, actor, input.reason) })));
  app.post('/api/deliberations/:id/flags/:flag', requireAuth, requireConsent, readable, act(body.flag, (s, actor, input, req) => acts.answerFlag(s, actor, param(req, 'flag'), input.confirm, input.answer ?? '')));
  app.post('/api/deliberations/:id/verdict', requireAuth, requireConsent, readable, act(body.verdict, (s, actor, input) => acts.verdict(s, actor, input.verdict, input.note ?? '')));

  // ── voting ─────────────────────────────────────────────────────────────
  /** `byClock` false leaves the hours to the box, which goes by the database's clock. */
  const openElection = async (req: any, byClock = true) => {
    const d = await load(req);
    const no = param(req, 'no');
    const e = no === d.electionNo ? await deliberationRepo.election(d.proposalId, no) : undefined;
    const now = livingNow();
    if (!e || e.closedAt || (byClock && (e.opensAt > now || e.closesAt <= now))) throw new Refused('notVoting');
    return { d, e };
  };

  app.get('/api/deliberations/:id/elections/:no/blind-key', readable, answer(async (req) => {
    const { d, e } = await openElection(req);
    const { ensureKey } = await import('../utils/blind-sig-vault');
    // With the time here: a phone whose clock is wrong would write a wrong one in its ballot.
    return { ...(await ensureKey(d.proposalId, e.no)), now: Date.now() };
  }));

  app.post('/api/deliberations/:id/elections/:no/blind-sign', requireAuth, requireConsent, readable, answer(async (req, res) => {
    const { d, e } = await openElection(req);
    const joinedAt = await deliberationRepo.joinedAt(d.communityId, req.user.id);
    if (!joinedAt) throw new Refused('notMember');
    if (joinedAt > e.membersUntil) throw new Refused('joinedLate');
    const blinded = z.object({ blindedToken: z.string().min(16).max(2000) }).parse(req.body).blindedToken;
    const { ensureKey, loadPrivateKey } = await import('../utils/blind-sig-vault');
    const { signBlinded } = await import('../utils/blind-sign');
    const { base64ToBytes } = await import('@shared/blind-sig');
    let bytes: Uint8Array | null = null;
    try { bytes = base64ToBytes(blinded); } catch { /* answered below */ }
    if (!bytes || bytes.length < 16 || bytes.every((b) => b === 0)) return res.status(400).json({ message: 'blindedToken is malformed' });
    const publicKey = await ensureKey(d.proposalId, e.no);
    const key = await loadPrivateKey(d.proposalId, e.no);
    try {
      const signature = await proposalRepo.issueBlindSignature(d.proposalId, req.user.id, blinded, () => signBlinded(blinded, key), e.no);
      if (!signature) return res.status(409).json({ message: 'You have already requested a signature for this vote', code: 'signed' });
      await awardPoints({ userId: req.user.id, actionKey: 'ratification_vote', refType: 'proposal', refId: d.proposalId, dayOnly: true }).catch(() => {});
      return { signature, publicKey };
    } catch (error) {
      if (/out of range/i.test(errorText(error))) return res.status(400).json({ message: 'blindedToken is malformed' });
      throw error;
    }
  }));

  // No sign-in here: this request must not say who is voting.
  app.post('/api/deliberations/:id/elections/:no/anonymous-vote', answer(async (req, res) => {
    const { d, e } = await openElection(req, false);
    const { token, preparedMsg, signature, choice, first } = body.ballot.parse(req.body);
    const { questions } = e.ballot as { questions: { options: string[] }[] };
    if (!decodeBallot(e.no, ballotSizes(questions), choice)) throw new Refused('badBallot');
    const { ensureKey } = await import('../utils/blind-sig-vault');
    const { verify, base64ToBytes } = await import('@shared/blind-sig');
    let tokenBytes: Uint8Array;
    let valid = false;
    if (!isTokenSpelling(token)) return res.status(400).json({ message: 'Invalid signature on token' });
    try {
      tokenBytes = base64ToBytes(token);
      valid = await verify(tokenBytes, base64ToBytes(preparedMsg), signature, await ensureKey(d.proposalId, e.no));
    } catch { return res.status(400).json({ message: 'Invalid signature on token' }); }
    if (!valid || tokenBytes.length < 40) return res.status(400).json({ message: 'Invalid signature on token' });
    const minCastTime = Number(new DataView(tokenBytes.buffer, tokenBytes.byteOffset + 32, 8).getBigUint64(0, false));
    if (Date.now() < minCastTime) return res.status(409).json({ message: 'Token not yet valid', code: 'early', minCastTime });
    try {
      // The same token casts again until voting ends: the last ballot counts.
      const cast = await proposalRepo.castAnonymousBallot(d.proposalId, token, choice, { election: e.no, replace: true, keep: first, now: testTime() });
      read.ballotCounted(d.proposalId);
      return res.status(201).json({ rowHash: cast.receipt.rowHash, castAt: cast.receipt.castAt });
    } catch (error) {
      if (error instanceof VotingClosedError) return res.status(409).json({ message: reasonWords('notVoting', langOf(req)), code: 'notVoting' });
      throw error;
    }
  }));
}
