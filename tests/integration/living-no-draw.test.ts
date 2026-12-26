/**
 * A living text where nobody is drawn by lot, and the rules that came with
 * that: who decides on a conflict, a second member behind an objection, two
 * strong rivals side by side, a text that stays in force, limits for each
 * member. Limits for 40 members: 5 and 10.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { hasDatabase } from '../helpers/database';
import { handClock, makeCommunity, makeText, removeCommunity, sign, type TestCommunity } from '../helpers/living';
import { ballotSizes, buildChangeBallot, buildFinalBallot, countBallots, decideChanges, decideFinal, encodeBallot } from '../../shared/living';

describe('counting', () => {
  it('leaves a paragraph as it is when too few members ranked it, and the package that needs it with it', () => {
    const item = (code: string, paragraph: string, needs: string[] = []) => ({ code, paragraph, onBallot: true, supportCount: 10, needs });
    const ballot = buildChangeBallot([item('Β-001', '1'), item('Β-002', '2'), item('Β-003', '3', ['Β-002'])] as any, ['1', '2', '3']);
    const sizes = ballotSizes(ballot.questions);
    const vote = (n: number, takes: string[]) => ({ [encodeBallot(1, sizes, ballot.questions.map((q: any) => (takes.includes(q.paragraph ?? q.pkg) ? q.options.map((o: string) => (o === 'cur' || o === 'sep' ? 0 : 1)).map((r: number, i: number, all: number[]) => (r ? all.slice(0, i + 1).filter(Boolean).length : 0)) : null)))]: n });
    const counts = { ...vote(9, ['1']), ...vote(10, ['2', '3', Object.keys(ballot.packages)[0]]) };
    const { questions } = countBallots(1, sizes, counts);
    expect(decideChanges(ballot, questions).few).toBeUndefined();
    expect(decideChanges(ballot, questions).winners['1']).toBe('Β-001');
    const strict = decideChanges(ballot, questions, 10);
    expect(strict).toMatchObject({ few: ['1'], winners: { 1: 'cur' } });
    expect(strict.winners['3']).not.toBe('cur');
    const none = decideChanges(ballot, questions, 11);
    expect(Object.values(none.winners)).toEqual(['cur', 'cur', 'cur']);
  });

  it('asks for the majority first and ranks among the texts that have it', () => {
    const ballot = buildFinalBallot({ hasNew: true, hasFast: true, mayRepeat: false });
    const sizes = ballotSizes(ballot.questions);
    const rank = (...order: string[]) => encodeBallot(1, sizes, [(ballot.questions[0].options as string[]).map((o) => order.indexOf(o) + 1)]);
    // Most prefer the new text, but two in three accept only the one by the fast path.
    const counted = countBallots(1, sizes, { [rank('new', 'fast', 'reject')]: 11, [rank('fast', 'reject')]: 9 });
    const terms = { eligible: 40, quorumPct: 0, majority: 'two_thirds' as const };
    expect(decideFinal(ballot, counted, terms)).toMatchObject({ first: 'new', adopted: 'reject' });
    expect(decideFinal(ballot, counted, { ...terms, majorityFirst: true })).toMatchObject({ first: 'new', adopted: 'fast', majorityMet: true, versusReject: [20, 0] });
  });
});

describe.skipIf(!hasDatabase)('a living text without drawn members', () => {
  let c: TestCommunity;
  let L: typeof import('../../server/living');
  let S: typeof import('../../server/storage');
  let clock: ReturnType<typeof handClock>;
  let id: number;
  let token = 0;

  const get = async () => (await S.deliberationRepo.get(id))!;
  const para = async (code: string) => (await S.deliberationRepo.blocks(await get())).find((b) => b.code === code)!;
  const run = <T,>(act: (s: import('../../server/living/session').Session) => Promise<T>) => L.visit(id, act);
  const improve = async (who: number, code: string, from: string, to: string, extra: Record<string, unknown> = {}) => {
    const b = await para(code);
    return run((s) => L.acts.improve(s, c.actor(who), { blockId: b.id, text: b.text.replace(from, to), baseRev: b.rev, body: 'Γιατί', path: 'fast', ...extra }));
  };
  const back = async (item: number, from: number, to: number) => { for (let i = from; i < to; i++) await run((s) => L.acts.support(s, c.actor(i), item, true)); };
  const pass = async (days: number) => { clock.pass(days); return run(async (s) => s.d); };
  const state = (item: number) => run(async (s) => s.stateOf((await s.t.item(item))!));
  const refusal = (p: Promise<unknown>) => p.then(() => 'allowed', (e) => e.code ?? String(e));
  const events = async () => (await S.deliberationRepo.events(id, { limit: 200 })).map((e) => e.type);
  const checks = async () => S.deliberationRepo.checksAndFlags(await get(), (await get()).electionNo);
  const cast = async (n: number, pick: (q: any) => string[] | null, signed = n) => {
    const e = (await S.deliberationRepo.election(id, (await get()).electionNo))!;
    const questions = e.ballot.questions as any[];
    const choice = encodeBallot(e.no, ballotSizes(questions), questions.map((q) => { const w = pick(q); return w ? q.options.map((o: string) => w.indexOf(o) + 1) : null; }));
    await sign(c, id, e.no, signed);
    for (let i = 0; i < n; i++) await S.proposalRepo.castAnonymousBallot(id, Buffer.from(`nodraw-${id}-${token++}`).toString('base64'), choice, { replace: true });
  };
  /** Changes on 3.2 and 3.4 have won; step 8. */
  const newText = async () => {
    const x = await improve(1, '3.2', '30', '15', { path: 'vote' });
    const y = await improve(2, '3.4', '1/2', '1/3', { path: 'vote' });
    await back(x.id, 10, 25); await back(y.id, 10, 25);
    await pass(21);
    await cast(10, (q) => q.options.filter((o: string) => o !== 'cur'));
    expect((await pass(7)).step).toBe(7);
    return { x, y };
  };

  beforeAll(async () => {
    L = await import('../../server/living');
    S = await import('../../server/storage');
    c = await makeCommunity(40);
  });
  beforeEach(async () => { clock = handClock(); L.setLivingClock(clock.now); id = await makeText(c); });
  afterAll(async () => { L?.setLivingClock(undefined); if (c) await removeCommunity(c); });

  it('draws nobody, and lets enough members put a conflict to the vote', async () => {
    await newText();
    expect((await checks()).checks).toEqual([]);
    const flag = (who: number, a: string, b: string) => run((s) => L.acts.flagConflict(s, c.actor(who), a, b, 'Δεν στέκουν'));
    const agree = (who: number, f: number, on = true) => run((s) => L.acts.backConflict(s, c.actor(who), f, on));
    const strong = await flag(0, '3.2', '3.4');
    const weak = await flag(1, '3.2', '3.3');
    // Whoever says it counts; saying it again, either way round, is one voice.
    expect(await flag(0, '3.4', '3.2')).toBe(strong);
    expect((await checks()).flags.map((f) => f.supports)).toEqual([1, 1]);
    for (let i = 5; i < 14; i++) await agree(i, strong);
    for (let i = 5; i < 14; i++) await agree(i, weak);
    await agree(13, weak, false);
    expect(await refusal(run((s) => L.acts.backConflict(s, { id: c.ids[20], member: false }, weak, true)))).toBe('notMember');
    expect((await checks()).flags.map((f) => f.supports)).toEqual([10, 9]);
    expect(await refusal(run((s) => L.acts.answerFlag(s, c.actor(3), strong, true, '')))).toBe('notDrawn');
    expect((await pass(2)).step).toBe(8);
    const e = (await S.deliberationRepo.election(id, 2))!;
    expect((e.ballot.questions as any[]).filter((q) => q.kind === 'conflict')).toEqual([expect.objectContaining({ a: '3.2', b: '3.4' })]);
    expect((await S.deliberationRepo.checksAndFlags(await get(), 1)).flags.map((f) => f.status)).toEqual(['confirmed', 'rejected']);
    await cast(10, (q) => (q.kind === 'text' ? ['new'] : q.kind === 'conflict' ? ['a'] : null));
    await pass(7);
    expect((await checks()).checks).toEqual([]);
    expect((await pass(3)).outcome).toBe('new');
    const text = (await S.proposalRepo.getProposal(id))!.finalText!;
    expect([text.includes('15 ημέρες'), text.includes('1/2')]).toEqual([true, true]);
  });

  it('holds the final vote again only when the ballot box fails, once, whatever a dispute says', async () => {
    await pass(21);
    await cast(6, () => ['none']);
    await pass(7);
    await run((s) => L.acts.dispute(s, c.actor(3), 'Δεν μου βγαίνει'));
    expect(await pass(3)).toMatchObject({ outcome: 'none', electionNo: 1 });

    id = await makeText(c);
    await pass(21);
    await cast(6, () => ['none'], 4);
    await pass(7);
    expect((await S.deliberationRepo.election(id, 1))!.result!.box).toMatchObject({ ok: false, enough: false, chain: true });
    expect(await pass(3)).toMatchObject({ step: 8, electionNo: 2, closedAt: null });
    expect(await events()).toContain('vote_repeated');
    await cast(6, () => ['none']);
    await pass(7);
    expect((await S.deliberationRepo.election(id, 2))!.result!.box).toMatchObject({ ok: true });
    expect(await pass(3)).toMatchObject({ outcome: 'none' });
  });

  it('finds a ballot that was changed in the box', async () => {
    await pass(21);
    await cast(6, () => ['none']);
    await pass(7);
    const { db } = await import('../../server/db');
    const { proposalVotes } = await import('../../shared/schema');
    const rows = await db.select().from(proposalVotes).where(eq(proposalVotes.proposalId, id)).orderBy(proposalVotes.id);
    await db.update(proposalVotes).set({ choice: rows[2].choice.replace(/.$/, '1').replace(/1(.)$/, '0$1') }).where(eq(proposalVotes.id, rows[2].id));
    expect(await pass(3)).toMatchObject({ step: 8, electionNo: 2 });
    expect((await S.deliberationRepo.election(id, 1))!.result!.box).toMatchObject({ ok: false, chain: false, recount: false });
  });

  it('gives an objection on the last day one more day to find its second member, once', async () => {
    const b = await improve(1, '3.2', '30', '15');
    await back(b.id, 2, 7);
    const end = (await S.deliberationRepo.itemsById(id, [b.id]))[0].windowEndsAt!.getTime();
    const object = (who: number) => run((s) => L.acts.object(s, c.actor(who), { targetId: b.id, title: 'Όχι', body: '', issues: ['α'] }));
    const ends = async () => ((await S.deliberationRepo.itemsById(id, [b.id]))[0].windowEndsAt!.getTime() - end) / 86_400_000;
    await object(20);
    expect(await ends()).toBe(0);
    clock.pass(2.5);
    const late = await object(21);
    expect(await ends()).toBe(1);
    clock.pass(0.9);
    await object(22);
    expect(await ends()).toBe(1);
    await back(late.id, 30, 31);
    expect(await state(b.id)).toBe('tovote');
    await pass(1);
    expect(await state(b.id)).toBe('tovote');
    expect((await para('3.2')).text).toContain('30 ημέρες');
    // Alone, an objection does not stop it.
    const d = await improve(1, '3.3', '1/5', '1/9');
    await back(d.id, 2, 7);
    await run((s) => L.acts.object(s, c.actor(23), { targetId: d.id, title: 'Όχι', body: '', issues: ['α'] }));
    await pass(3);
    expect(await state(d.id)).toBe('merged');
  });

  it('puts two strong changes of the same words side by side instead of letting the first one in', async () => {
    const quick = await improve(1, '3.2', '30', '15');
    const rival = await improve(2, '3.2', '30', '60', { path: 'vote' });
    const other = await improve(3, '3.2', 'φυσική', 'ζωντανή', { path: 'vote' });
    await back(rival.id, 10, 20); await back(other.id, 10, 20);
    await back(quick.id, 2, 7);
    await pass(3);
    expect([await state(quick.id), await state(rival.id), await state(other.id)]).toEqual(['onballot', 'onballot', 'onballot']);
    expect((await para('3.2')).text).toContain('30 ημέρες');
    expect(await events()).toContain('seated');
    await pass(18);
    const ballot = (await S.deliberationRepo.election(id, 1))!.ballot as any;
    expect(ballot.questions[0].options.sort()).toEqual(['cur', quick.code, rival.code, other.code].sort());
  });

  it('keeps an approved text in force while another round runs, and after it', async () => {
    const { db } = await import('../../server/db');
    const { proposals } = await import('../../shared/schema');
    await db.update(proposals).set({ kind: 'statute' }).where(eq(proposals.id, id));
    const quick = await improve(5, '3.3', '1/5', '1/10');
    await back(quick.id, 2, 5); await back(quick.id, 6, 8);
    await newText();
    await pass(2);
    await cast(12, (q) => (q.kind === 'text' ? ['fast', 'none', 'new', 'reject'] : q.kind === 'followup' ? ['round'] : null));
    await pass(7);
    const again = await pass(3);
    expect(again).toMatchObject({ cycle: 2, step: 3, closedAt: null, kept: { option: 'fast', electionNo: 2 } });
    const { buildConstitution, layout } = await import('../../server/utils/constitution');
    const inForce = async () => {
      const doc = (await buildConstitution(c.communityId, c.ids[0], 'el'))!;
      return { decisions: doc.decisions!.map((d) => d.proposalId), text: JSON.stringify(layout(doc, 'raw')) };
    };
    let now = await inForce();
    expect(now.decisions).toContain(id);
    expect(now.text).toContain('1/10');
    // The second round ends with nothing approved: the first text stands.
    await pass(21);
    await cast(12, () => ['reject']);
    await pass(7);
    expect(await pass(3)).toMatchObject({ outcome: 'kept' });
    expect(await S.proposalRepo.getProposal(id)).toMatchObject({ status: 'decided', finalText: expect.stringContaining('1/10') });
    now = await inForce();
    expect(now.decisions).toContain(id);
    expect(now.text).toContain('1/10');
  });

  it('lets each member have ten open improvements and ten unanswered questions', async () => {
    for (let i = 0; i < 10; i++) await improve(7, '3.2', '30', String(40 + i));
    expect(await refusal(improve(7, '3.2', '30', '90'))).toBe('improvementCap');
    const b = await para('3.2');
    const ask = (i: number) => run((s) => L.acts.ask(s, c.actor(8), { blockId: b.id, title: `Ερώτηση ${i} για το άρθρο`, body: '' } as any));
    for (let i = 0; i < 10; i++) await ask(i);
    expect(await refusal(ask(10))).toBe('questionCap');
    expect(await refusal(improve(8, '3.2', '30', '91'))).toBe('allowed');
  });

  it('leaves a text that was published before with the rules it started with', async () => {
    const { db } = await import('../../server/db');
    const { deliberations } = await import('../../shared/schema');
    const { objectionBackers, extraDays, sideBySide, keepAdopted, majorityFirst, minAnswers, improvementCap, questionCap, drawnText, drawnCount, ...before } = (await get()).rules as any;
    await db.update(deliberations).set({ rules: before }).where(eq(deliberations.proposalId, id));
    const b = await improve(1, '3.2', '30', '15');
    await back(b.id, 2, 7);
    await run((s) => L.acts.object(s, c.actor(20), { targetId: b.id, title: 'Όχι', body: '', issues: ['α'] }));
    expect(await state(b.id)).toBe('tovote');
    await pass(21);
    await cast(3, () => ['none']);
    await pass(7);
    // Except for the draw, which is off for everyone.
    expect((await checks()).checks).toEqual([]);
    expect((await pass(3)).outcome).toBe('none');
  });
});
