/**
 * One text from publication to validation, with real anonymous ballots, and
 * the ends it can come to: adopted, rejected, one more round, no quorum.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hasDatabase } from '../helpers/database';
import { handClock, makeCommunity, makeText, removeCommunity, sign, type TestCommunity } from '../helpers/living';
import { ballotSizes, encodeBallot, type ChangeBallot, type FinalBallot } from '../../shared/living';

type Living = typeof import('../../server/living');

describe.skipIf(!hasDatabase)('a living text from start to end', () => {
  let c: TestCommunity;
  let L: Living;
  let S: typeof import('../../server/storage');
  let clock: ReturnType<typeof handClock>;
  let id: number;
  let token = 0;

  const get = async () => (await S.deliberationRepo.get(id))!;
  const para = async (code: string) => (await S.deliberationRepo.blocks(await get())).find((b) => b.code === code)!;
  const improve = async (who: number, code: string, from: string, to: string, extra: Record<string, unknown> = {}) => {
    const b = await para(code);
    return L.visit(id, (s) => L.acts.improve(s, c.actor(who), { blockId: b.id, text: b.text.replace(from, to), baseRev: b.rev, body: 'Γιατί', path: 'fast', ...extra }));
  };
  const back = (item: number, from: number, to: number) => Promise.all(Array.from({ length: to - from }, (_, i) => L.visit(id, (s) => L.acts.support(s, c.actor(from + i), item, true))));
  const pass = async (days: number) => { clock.pass(days); return L.visit(id, async (s) => s.d); };
  const read = async (item: number) => (await S.deliberationRepo.itemsById(id, [item]))[0];
  const proposal = async () => (await S.proposalRepo.getProposal(id))!;

  /** Cast ballots by name: for each question, the options in order of preference. */
  const cast = async (n: number, pick: (q: any) => string[] | null, replace?: string) => {
    const e = (await S.deliberationRepo.election(id, (await get()).electionNo))!;
    const { questions } = e.ballot as ChangeBallot | FinalBallot;
    const choice = encodeBallot(e.no, ballotSizes(questions as any), (questions as any[]).map((q) => { const w = pick(q); return w ? q.options.map((o: string) => w.indexOf(o) + 1) : null; }));
    const tokens = replace ? [replace] : Array.from({ length: n }, () => Buffer.from(`test-token-${id}-${token++}`).toString('base64'));
    if (!replace) await sign(c, id, e.no, n);
    await Promise.all(tokens.map((t) => S.proposalRepo.castAnonymousBallot(id, t, choice, { replace: true })));
    return tokens;
  };

  /** Up to the lock: one change by the fast path, two rivals and one package on the ballot. */
  const toBallot = async () => {
    const quick = await improve(1, '3.3', '1/5', '1/10');
    await back(quick.id, 2, 7);
    const a = await improve(2, '3.2', '30', '15', { path: 'vote' });
    const b = await improve(3, '3.2', '30', '60', { path: 'vote' });
    const q = await improve(4, '3.4', '1/2', '1/3', { path: 'vote' });
    const p = await improve(5, '3.1', 'όλα τα μέλη', 'εκπροσώπους', { needs: [q.id] });
    const small = await improve(6, '3.4', '1/2', '2/3', { path: 'vote' });
    for (const it of [a, b, q, p]) await back(it.id, 10, 21);
    await back(small.id, 10, 15);
    return { quick, a, b, q, p, small };
  };

  beforeAll(async () => {
    L = await import('../../server/living');
    S = await import('../../server/storage');
    c = await makeCommunity(40);
  });
  beforeEach(async () => {
    clock = handClock();
    L.setLivingClock(clock.now);
    id = await makeText(c);
  });
  afterAll(async () => {
    L?.setLivingClock(undefined);
    if (c) await removeCommunity(c);
  });

  it('adopts the text the members made', async () => {
    id = await makeText(c, { drawnText: true, drawnCount: true });
    const x = await toBallot();
    expect(await proposal()).toMatchObject({ status: 'community_signal' });
    expect((await pass(14)).step).toBe(4);
    expect((await pass(3)).step).toBe(5);
    expect((await pass(3)).lockedAt).not.toBeNull();
    const e = (await S.deliberationRepo.election(id, 1))!;
    const ballot = e.ballot as ChangeBallot;
    expect(ballot.questions.map((q) => ('paragraph' in q ? [q.paragraph, q.options.length] : 'package'))).toEqual([['3.1', 2], ['3.2', 3], ['3.4', 3], 'package']);
    expect((await L.visit(id, async (s) => s.stateOf((await s.t.item(x.small.id))!)))).toBe('missed');

    // The ballot can be read for a day before voting opens.
    await expect(cast(1, () => null)).rejects.toThrow(/voting phase/);
    expect((await pass(1)).step).toBe(6);
    expect(await proposal()).toMatchObject({ status: 'voting' });
    const pkg = Object.keys(ballot.packages)[0];
    const fifteen = (q: any) => (q.kind === 'package' ? ['pkg'] : q.paragraph === '3.2' ? [x.a.code, x.b.code, 'cur'] : [pkg, 'cur']);
    const keep = (q: any) => (q.kind === 'package' ? ['sep'] : ['cur']);
    const tokens = await cast(18, fifteen);
    await cast(12, keep);
    // Someone changes their mind: the old ballot no longer counts, and the chain still holds.
    await cast(1, keep, tokens[0]);
    expect(await S.deliberationRepo.ballotsCast(id, 1)).toBe(30);
    const { verifyChain } = await import('../../server/voting/vote-chain');
    expect(await verifyChain(id)).toMatchObject({ ok: true, total: 31 });

    let d = await pass(7);
    expect(d).toMatchObject({ step: 7, versionMajor: 2, versionMinor: 0 });
    expect((await S.deliberationRepo.election(id, 1))!.result).toMatchObject({ ballots: 30, invalid: 0 });
    expect((await para('3.2')).text).toContain('15 ημέρες');
    expect((await para('3.1')).text).toContain('εκπροσώπους');
    expect((await para('3.4')).text).toContain('1/3');
    expect((await para('3.3')).text).toContain('1/10');
    expect(await Promise.all([x.a, x.b, x.p, x.q].map(async (i) => (await read(i.id)).outcome))).toEqual(['won', 'lost', 'won', 'won']);

    // Two members who wrote none of it are drawn.
    const drawn = (await S.deliberationRepo.checksAndFlags(await get(), 1)).checks;
    expect(drawn).toHaveLength(2);
    expect(drawn.every((k) => c.ids.indexOf(k.userId) > 6)).toBe(true);
    // The two parts of the package stand together by its nature; what the vote changed apart from it may not fit.
    await expect(L.visit(id, (s) => L.acts.flagConflict(s, c.actor(0), '3.4', '3.1', 'x'))).rejects.toMatchObject({ code: 'samePackage' });
    const flag = await L.visit(id, (s) => L.acts.flagConflict(s, c.actor(0), '3.4', '3.2', 'Δεν στέκουν μαζί'));
    await L.visit(id, (s) => L.acts.answerFlag(s, { id: drawn[0].userId, member: true }, flag, true, 'Σωστά'));
    await L.visit(id, (s) => L.acts.verdict(s, { id: drawn[0].userId, member: true }, 'ok', ''));

    d = await pass(2);
    expect(d.step).toBe(8);
    const final = (await S.deliberationRepo.election(id, 2))!;
    expect((final.ballot as FinalBallot).questions.map((q) => q.kind)).toEqual(['text', 'conflict', 'followup']);
    await cast(20, (q) => (q.kind === 'text' ? ['new', 'fast', 'none', 'reject'] : q.kind === 'conflict' ? ['both'] : ['archive']));
    await cast(8, (q) => (q.kind === 'text' ? ['reject'] : null));
    d = await pass(7);
    expect(d.step).toBe(9);
    expect(d.closedAt).toBeNull();
    d = await pass(3);
    expect(d).toMatchObject({ outcome: 'new', stepDueAt: null, nextDueAt: null });
    const p = await proposal();
    expect(p.status).toBe('decided');
    expect(p.finalText).toContain('15 ημέρες');
    expect(p.finalText).toContain('1. Η Γενική Συνέλευση αποτελείται από εκπροσώπους.');
    expect(await verifyChain(id)).toMatchObject({ ok: true, total: 59 });

    // Nothing moves any more, whatever the hour; the discussion can still be read, not the text changed.
    await pass(400);
    const code = await L.visit(id, (s) => L.acts.support(s, c.actor(9), x.small.id, true)).catch((err) => err.code);
    expect(code).toBe('over');
  });

  it('opens one more round when the members ask for it, and only one', async () => {
    await toBallot();
    const vote = async () => {
      await pass(21);
      await cast(20, (q) => (q.kind === 'section' ? q.options.filter((o: string) => o !== 'cur') : ['pkg']));
      await pass(7); await pass(2);
      await cast(25, (q) => (q.kind === 'text' ? ['fast', 'none', 'new', 'reject'] : q.kind === 'followup' ? ['round'] : null));
      await pass(7);
      return pass(3);
    };
    let d = await vote();
    expect(d).toMatchObject({ cycle: 2, step: 3, versionMajor: 3, versionMinor: 0, closedAt: null });
    expect((await para('3.3')).text).toContain('1/10');
    expect((await para('3.2')).text).toContain('30 ημέρες');
    const again = await improve(7, '3.2', '30', '20', { path: 'vote' });
    expect(again.code).toBe('Β-007');
    await back(again.id, 10, 21);
    d = await vote();
    expect(d.closedAt).not.toBeNull();
    // This round had no fast change, so what the members put first is the text as published.
    expect(d.outcome).toBe('none');
  });

  it('goes straight to the final vote when nothing reached the ballot, and rejects when members reject', async () => {
    await pass(20);
    expect(await S.deliberationRepo.elections(id)).toEqual([]);
    expect((await pass(1)).step).toBe(8);
    await cast(9, () => ['reject']);
    await cast(4, () => ['none']);
    await pass(7);
    const d = await pass(3);
    expect(d.outcome).toBe('reject');
    expect(await proposal()).toMatchObject({ status: 'archived', finalText: null });
  });

  it('adopts nothing below the quorum', async () => {
    id = await makeText(c, { quorumPct: 50 });
    await pass(21);
    await cast(19, () => ['none']);
    await pass(7);
    const d = await pass(3);
    expect(d.outcome).toBe('reject');
    expect((await S.deliberationRepo.election(id, 1))!.result!.final).toMatchObject({ first: 'none', quorumMet: false });
  });

  it('repeats the final vote once when the drawn members say the count is wrong', async () => {
    id = await makeText(c, { drawnCount: true });
    await pass(21);
    await cast(9, () => ['none']);
    await pass(7);
    const say = async () => {
      const { checks } = await S.deliberationRepo.checksAndFlags(await get(), (await get()).electionNo);
      for (const k of checks) await L.visit(id, (s) => L.acts.verdict(s, { id: k.userId, member: true }, 'problem', 'Δεν βγαίνει'));
    };
    await say();
    expect(await pass(3)).toMatchObject({ step: 8, electionNo: 2 });
    await cast(5, () => ['none']);
    await pass(7);
    await say();
    expect(await pass(3)).toMatchObject({ outcome: 'none' });
  });

  it('replaces a drawn member who does not answer, and never waits for them', async () => {
    id = await makeText(c, { drawnCount: true });
    await pass(21);
    await cast(3, () => ['none']);
    await pass(7);
    await pass(1.6);
    const { checks } = await S.deliberationRepo.checksAndFlags(await get(), 1);
    expect(checks).toHaveLength(4);
    expect(checks.filter((k) => k.replacedAt)).toHaveLength(2);
    const gone = checks.find((k) => k.replacedAt)!;
    expect(await L.visit(id, (s) => L.acts.verdict(s, { id: gone.userId, member: true }, 'ok', '')).catch((e) => e.code)).toBe('notDrawn');
    expect((await pass(1.5)).outcome).toBe('none');
  });

  it('counts or refuses every ballot that arrives while the vote is closing', async () => {
    for (let round = 0; round < 3; round++) {
      id = await makeText(c);
      await pass(21);
      const e = (await S.deliberationRepo.election(id, 1))!;
      const choice = encodeBallot(1, ballotSizes(e.ballot.questions as any), [[1, 0]]);
      await sign(c, id, 1, 30);
      clock.pass(7);
      const casts = Array.from({ length: 30 }, (_, i) => S.proposalRepo.castAnonymousBallot(id, Buffer.from(`race-${id}-${i}`).toString('base64'), choice).then(() => 1, (err) => { expect(err.message).toMatch(/voting phase/); return 0; }));
      const [accepted] = await Promise.all([Promise.all(casts), L.visit(id, async () => {})]);
      const counted = (await S.deliberationRepo.election(id, 1))!.result!.ballots;
      expect(counted).toBe(accepted.reduce<number>((a, b) => a + b, 0));
    }
  });

  it('does everything once when several servers sweep together', async () => {
    const x = await toBallot();
    clock.pass(60);
    await Promise.all(Array.from({ length: 12 }, () => L.visit(id, async () => {})));
    const d = await get();
    // Nobody voted: the change ballot keeps the text, the final one adopts nothing.
    expect(d).toMatchObject({ outcome: 'reject', electionNo: 2 });
    const steps = (await S.deliberationRepo.events(id, { limit: 200 })).filter((e) => e.type === 'step').map((e) => (e.data as any).step).reverse();
    expect(steps).toEqual([3, 4, 5, 6, 8, 9]);
    expect((await read(x.quick.id)).mergedAt).not.toBeNull();
  });
});
