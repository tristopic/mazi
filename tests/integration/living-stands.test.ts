/**
 * What must not slip through a living text: an objection that stands, a
 * support that was given to other words, members who left, packages cut in
 * half, and people who are not told. Limits for 40 members: 5 and 10.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { hasDatabase } from '../helpers/database';
import { TEXT, handClock, makeCommunity, makeText, removeCommunity, sign, type TestCommunity } from '../helpers/living';
import { ballotSizes, encodeBallot } from '../../shared/living';

describe.skipIf(!hasDatabase)('a living text under pressure', () => {
  let c: TestCommunity;
  let L: typeof import('../../server/living');
  let S: typeof import('../../server/storage');
  let R: typeof import('../../server/living/read');
  let db: typeof import('../../server/db')['db'];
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
  /** An objection, with the second member it needs to count in the 3 days. */
  const object = async (who: number, targetId: number, second: number | null = 39) => {
    const o = await run((s) => L.acts.object(s, c.actor(who), { targetId, title: 'Όχι', body: '', issues: ['α'] }));
    if (second !== null) await run((s) => L.acts.support(s, c.actor(second), o.id, true));
    return o;
  };
  const edit = async (who: number, item: number, change: (t: string) => string) => {
    const it = (await S.deliberationRepo.itemsById(id, [item]))[0];
    return run((s) => L.acts.edit(s, c.actor(who), item, { text: change(it.text!), baseRev: it.baseRev! }));
  };
  const pass = async (days: number) => { clock.pass(days); return run(async (s) => s.d); };
  const card = async (item: number) => (await R.cards(await get(), clock.now())).find((x) => x.id === item)!;
  /** The state on the page, checked against the one the acts go by. */
  const state = async (item: number) => {
    const shown = (await card(item)).state;
    expect(await run(async (s) => s.stateOf((await s.t.item(item))!))).toBe(shown);
    return shown;
  };
  const refusal = (p: Promise<unknown>) => p.then(() => 'allowed', (e) => e.code ?? String(e));
  const told = async (title: string, who?: number) => {
    await L.deliveriesDone();
    return (await db.execute(sql`SELECT user_id, type, title, message FROM sortition_notifications WHERE proposal_id = ${id} AND title LIKE ${title} ORDER BY id`)).rows
      .filter((n: any) => who === undefined || n.user_id === c.ids[who]) as { user_id: number; type: string; title: string; message: string }[];
  };
  const cast = async (n: number, pick: (q: any) => string[] | null) => {
    const e = (await S.deliberationRepo.election(id, (await get()).electionNo))!;
    const questions = e.ballot.questions as any[];
    const choice = encodeBallot(e.no, ballotSizes(questions), questions.map((q) => { const w = pick(q); return w ? q.options.map((o: string) => w.indexOf(o) + 1) : null; }));
    await sign(c, id, e.no, n);
    for (let i = 0; i < n; i++) await S.proposalRepo.castAnonymousBallot(id, Buffer.from(`stands-${id}-${token++}`).toString('base64'), choice, { replace: true });
  };

  beforeAll(async () => {
    L = await import('../../server/living');
    S = await import('../../server/storage');
    R = await import('../../server/living/read');
    db = (await import('../../server/db')).db;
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

  // ── objections that stand ────────────────────────────────────────────────

  it('keeps an objection through a cosmetic edit, a support taken back and given again, and a change of hands', async () => {
    const restarts: Record<string, (item: number) => Promise<unknown>> = {
      edit: (item) => edit(1, item, (t) => `${t.replace(/\.$/, '')}..`),
      toggle: async (item) => { for (const on of [false, true]) await run((s) => L.acts.support(s, c.actor(2), item, on)); },
      adopt: async (item) => { await run((s) => L.acts.withdraw(s, c.actor(1), item)); await run((s) => L.acts.adopt(s, c.actor(2), item)); },
    };
    for (const [name, restart] of Object.entries(restarts)) {
      id = await makeText(c);
      const b = await improve(1, '3.2', '30', '15');
      await back(b.id, 2, 7);
      const o = await object(20, b.id);
      clock.pass(1);
      await restart(b.id);
      expect(await card(b.id), name).toMatchObject({ windowNo: 2, supportCount: 5 });
      expect(await state(b.id), name).toBe('tovote');
      expect((await told(`Η ${b.code} μπήκε στις 3 μέρες`, 20)).map((n) => n.message), name).toEqual([expect.stringContaining('ισχύει ακόμα')]);
      // It already counts: saying so again changes nothing and tells nobody.
      expect(await refusal(run((s) => L.acts.confirmObjection(s, c.actor(20), o.id)))).toBe('objectedAlready');
      await pass(3);
      expect(await state(b.id), name).toBe('tovote');
      expect((await para('3.2')).text, name).toContain('30 ημέρες');
    }
  });

  it('asks the one who objected again when the words mean something else', async () => {
    const b = await improve(1, '3.2', '30', '15');
    await back(b.id, 2, 7);
    const o = await object(20, b.id);
    await edit(1, b.id, (t) => t.replace('15', '20'));
    expect(await told(`Άλλαξε το κείμενο της ${b.code}`, 20)).toHaveLength(1);
    await edit(1, b.id, (t) => t.replace('20', '25'));
    expect(await told(`Άλλαξε το κείμενο της ${b.code}`, 20)).toHaveLength(1);
    // Supporters are asked once for each wording they supported, not for each edit after it.
    expect(await told(`Άλλαξε το κείμενο της ${b.code}`, 2)).toHaveLength(1);
    await back(b.id, 2, 7);
    expect(await state(b.id)).toBe('3d');
    expect((await told(`Η ${b.code} μπήκε στις 3 μέρες`, 20)).pop()!.message).toContain('αλλιώς δεν θα μετρήσει');
    await run((s) => L.acts.confirmObjection(s, c.actor(20), o.id));
    expect(await state(b.id)).toBe('tovote');
  });

  it('counts the objection of the first author after another member took it over', async () => {
    const b = await improve(1, '3.3', '1/5', '1/30');
    await run((s) => L.acts.withdraw(s, c.actor(1), b.id));
    await run((s) => L.acts.adopt(s, c.actor(2), b.id));
    await edit(2, b.id, (t) => t.replace('1/30', '1/90'));
    await back(b.id, 3, 8);
    await object(1, b.id);
    expect(await state(b.id)).toBe('tovote');
    await pass(3);
    expect(await state(b.id)).toBe('tovote');
  });

  it('lets a solved objection go', async () => {
    const b = await improve(1, '3.2', '30', '15');
    const o = await object(20, b.id);
    const point = { objectionId: o.id, issueNo: 0 };
    const fix = await improve(2, '3.4', '1/2', '1/3', { solves: [point, point, point] });
    expect(await told(`Πρόταση λύσης για την ${o.code}`)).toHaveLength(1);
    await back(fix.id, 10, 15);
    clock.pass(1);
    await back(b.id, 2, 7);
    await run((s) => L.acts.confirmObjection(s, c.actor(20), o.id));
    expect(await state(b.id)).toBe('tovote');
    await pass(2.01);
    expect((await card(o.id)).state).toBe('oDone');
    expect(await state(b.id)).toBe('3d');
    await pass(1);
    expect(await state(b.id)).toBe('merged');
  });

  it('confirms nothing after the deliberation has stopped, and tells the members that it has', async () => {
    const b = await improve(1, '3.2', '30', '15');
    const o = await object(20, b.id);
    await back(b.id, 2, 7);
    await L.stop((await S.proposalRepo.getProposal(id))!, { id: c.ids[0], isAdmin: true });
    expect(await refusal(run((s) => L.acts.confirmObjection(s, c.actor(20), o.id)))).toBe('over');
    expect(await told('Η διαβούλευση σταμάτησε')).toHaveLength(39);
  });

  // ── who counts ───────────────────────────────────────────────────────────

  it('takes a support for the wording that was read', async () => {
    const b = await improve(1, '3.2', '30', '15');
    await edit(1, b.id, (t) => t.replace('15', '7'));
    expect(await refusal(run((s) => L.acts.support(s, c.actor(2), b.id, true, 1)))).toBe('badVersion');
    expect((await run((s) => L.acts.support(s, c.actor(2), b.id, true, 2))).supportCount).toBe(1);
    // Pages opened before this do not say what they show; and taking back is always possible.
    expect((await run((s) => L.acts.support(s, c.actor(3), b.id, true))).supportCount).toBe(2);
    expect((await run((s) => L.acts.support(s, c.actor(2), b.id, false, 1))).supportCount).toBe(1);
  });

  it('counts only those who are members when a limit decides', async () => {
    const { communityMembers, users } = await import('../../shared/schema');
    const leave = (...who: number[]) => Promise.all(who.map((i) => S.communityRepo.removeCommunityMember(c.communityId, c.ids[i])));
    const ban = (i: number, status: string) => db.update(users).set({ accountStatus: status }).where(eq(users.id, c.ids[i]));
    const joinedAt = new Date('2020-01-01T00:00:00Z');
    try {
      // At the end of the 3 days.
      const a = await improve(1, '3.2', '30', '15');
      await back(a.id, 25, 30);
      const objected = await improve(1, '3.3', '1/5', '1/9');
      await back(objected.id, 2, 7);
      await object(30, objected.id);
      expect(await state(objected.id)).toBe('tovote');
      // On the ballot.
      const big = await improve(1, '3.4', '1/2', '1/3', { path: 'vote' });
      await back(big.id, 20, 30);
      expect(await state(big.id)).toBe('onballot');
      await leave(25, 30);
      await ban(26, 'banned');
      expect(await state(objected.id)).toBe('3d');
      await pass(3);
      expect(await card(a.id)).toMatchObject({ state: 'collect', supportCount: 3, windowEndsAt: null });
      expect((await para('3.2')).text).toContain('30 ημέρες');
      expect(await state(objected.id)).toBe('merged');
      // One that comes back to the limit starts with those who are here.
      await back(a.id, 31, 33);
      expect(await card(a.id)).toMatchObject({ state: '3d', supportCount: 5 });
      await pass(17);
      expect(await card(big.id)).toMatchObject({ state: 'missed', supportCount: 8 });
    } finally {
      await ban(26, 'active');
      await db.insert(communityMembers).values([25, 30].map((i) => ({ communityId: c.communityId, userId: c.ids[i], joinedAt }))).onConflictDoNothing();
    }
  });

  it('gives the 3 days to the next in line when those who supported the first have left', async () => {
    const { communityMembers } = await import('../../shared/schema');
    const a = await improve(1, '3.2', '30', '15');
    const b = await improve(2, '3.2', 'φυσική', 'ζωντανή');
    const z = await improve(3, '3.2', 'μελών', 'παρόντων');
    await back(a.id, 10, 15); await back(b.id, 15, 20); await back(z.id, 20, 25);
    try {
      await S.communityRepo.removeCommunityMember(c.communityId, c.ids[15]);
      await pass(3);
      expect([await state(a.id), await state(b.id), await state(z.id)]).toEqual(['merged', 'collect', '3d']);
    } finally {
      await db.insert(communityMembers).values({ communityId: c.communityId, userId: c.ids[15], joinedAt: new Date('2020-01-01T00:00:00Z') }).onConflictDoNothing();
    }
  });

  // ── the lock ─────────────────────────────────────────────────────────────

  it('says that an improvement was left out of the ballot, and why, also when the ballot is empty', async () => {
    const q = await improve(1, '3.4', '1/2', '1/3', { path: 'vote' });
    const p = await improve(2, '3.1', 'όλα', 'εκλεγμένα', { needs: [q.id] });
    await back(p.id, 10, 25);
    await back(q.id, 10, 15);
    expect(await state(p.id)).toBe('onballot');
    await pass(20);
    expect(await S.deliberationRepo.elections(id)).toEqual([]);
    expect([await state(p.id), await state(q.id)]).toEqual(['missed', 'missed']);
    expect((await told(`Η ${p.code} δεν μπήκε στο ψηφοδέλτιο`)).map((n) => [n.user_id, n.message.includes('πακέτο')])).toEqual([[c.ids[2], true]]);
    expect((await told(`Η ${q.code} δεν μπήκε στο ψηφοδέλτιο`)).map((n) => n.message)).toEqual(['Δεν έφτασε τις στηρίξεις που χρειάζονται ως το κλείδωμα.']);
    // The same next to a question on another paragraph, to the end.
    id = await makeText(c);
    const q2 = await improve(1, '3.4', '1/2', '1/3', { path: 'vote' });
    const p2 = await improve(2, '3.1', 'όλα', 'εκλεγμένα', { needs: [q2.id] });
    const x = await improve(3, '3.3', '1/5', '1/9', { path: 'vote' });
    await back(p2.id, 10, 25); await back(x.id, 10, 25);
    await pass(20);
    expect([await state(p2.id), await state(x.id)]).toEqual(['missed', 'onballot']);
    await pass(40);
    expect((await get()).closedAt).not.toBeNull();
    expect([await state(p2.id), await state(x.id)]).toEqual(['missed', 'lost']);
    expect((await told(`Η ${x.code} δεν κέρδισε στην ψηφοφορία`)).map((n) => n.user_id)).toEqual([c.ids[3]]);
  });

  it('never gives a date that comes after the lock or the freeze', async () => {
    const day = (d: Date) => new Intl.DateTimeFormat('el-GR', { timeZone: 'Europe/Athens', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
    const { lockAt, freezeAt } = await get();
    const big = await improve(1, '3.2', '30', '15', { path: 'vote' });
    const small = await improve(2, '3.2', '30', '45');
    const gone = await improve(3, '3.3', '1/5', '1/9', { path: 'vote' });
    const late = await improve(3, '3.4', '1/2', '1/9', { path: 'vote' });
    await back(gone.id, 5, 6); await back(late.id, 5, 6);
    await pass(16);
    await back(small.id, 5, 10);
    await run((s) => L.acts.withdraw(s, c.actor(3), gone.id));
    expect((await told(`Αποσύρθηκε η ${gone.code}`))[0].message).toContain(day(freezeAt!));
    await pass(3);
    expect(await state(big.id)).toBe('needsRebase');
    expect((await told(`Η ${big.code} χρειάζεται προσαρμογή`))[0].message).toContain(day(lockAt!));
    await run((s) => L.acts.withdraw(s, c.actor(3), late.id));
    expect((await told(`Αποσύρθηκε η ${late.code}`))[0].message).toContain('δεν μπορεί πια');
    await pass(1);
    expect((await told(`Η ${big.code} δεν μπήκε στο ψηφοδέλτιο`))[0].message).toContain('δεν πρόλαβε να προσαρμοστεί');
  });

  // ── after the vote ───────────────────────────────────────────────────────

  /** A package on 3.1 and 3.4 and one change on 3.2, all won; step 8. */
  const newText = async () => {
    const q = await improve(1, '3.4', '1/2', '1/3', { path: 'vote' });
    const p = await improve(2, '3.1', 'όλα', 'εκλεγμένα', { needs: [q.id] });
    const x = await improve(3, '3.2', '30', '15', { path: 'vote' });
    for (const it of [q, p, x]) await back(it.id, 10, 25);
    await pass(21);
    await cast(10, (k) => (k.kind === 'package' ? ['pkg'] : k.paragraph === '3.2' ? [x.code] : [`${q.code}+${p.code}`]));
    await pass(7);
    return { q, p, x };
  };
  const drawn = async () => (await S.deliberationRepo.checksAndFlags(await get(), (await get()).electionNo)).checks.filter((k) => !k.replacedAt).map((k) => ({ id: k.userId, member: true }));

  it('takes only conflicts that can be, answered by someone else, and never cuts a package in half', async () => {
    id = await makeText(c, { drawnText: true });
    const { q, p, x } = await newText();
    expect((await told('% κέρδισε στην ψηφοφορία')).map((n) => n.title).sort()).toEqual([q, p, x].map((i) => `Η ${i.code} κέρδισε στην ψηφοφορία`).sort());
    const flag = (who: { id: number; member: boolean }, a: string, b: string) => run((s) => L.acts.flagConflict(s, who, a, b, 'x'));
    expect(await refusal(flag(c.actor(5), '3.1', '3.4'))).toBe('samePackage');
    const [one, two] = await drawn();
    // 3.3 was not changed, 3.2 was.
    const own = await flag(one, '3.2', '3.3');
    expect(await refusal(run((s) => L.acts.answerFlag(s, one, own, true, '')))).toBe('own');
    await run((s) => L.acts.answerFlag(s, two, own, false, ''));
    const real = await flag(c.actor(0), '3.2', '3.4');
    expect(await refusal(run((s) => L.acts.answerFlag(s, { ...one, member: false }, real, true, '')))).toBe('notMember');
    await run((s) => L.acts.answerFlag(s, one, real, true, ''));
    await pass(2);
    await cast(10, (k) => (k.kind === 'text' ? ['new'] : k.kind === 'conflict' ? ['a'] : null));
    await pass(7);
    expect((await pass(3)).outcome).toBe('new');
    const text = (await S.proposalRepo.getProposal(id))!.finalText!;
    // 3.4 went, and 3.1 with it.
    expect([text.includes('15 ημέρες'), text.includes('1/2'), text.includes('όλα τα μέλη')]).toEqual([true, true, true]);
  });

  it('refuses a conflict between two paragraphs the vote left alone', async () => {
    const x = await improve(3, '3.2', '30', '15', { path: 'vote' });
    await back(x.id, 10, 25);
    await pass(21);
    await cast(10, () => [x.code]);
    await pass(7);
    expect(await refusal(run((s) => L.acts.flagConflict(s, c.actor(5), '3.1', '3.3', 'x')))).toBe('notChanged');
  });

  it('draws those who were members at the lock, tells them whatever they switched off, and hears a problem with its reason', async () => {
    id = await makeText(c, { drawnText: true });
    const { communityMembers, jobs } = await import('../../shared/schema') as any;
    const x = await improve(0, '3.2', '30', '15', { path: 'vote' });
    await back(x.id, 10, 25);
    await pass(20.5);
    // Everyone but two of those who could be drawn joined after the lock.
    const old = and(eq(communityMembers.communityId, c.communityId), sql`user_id <> ALL(ARRAY[${sql.raw([c.ids[0], c.ids[7], c.ids[8]].join(','))}])`);
    vi.stubEnv('SMTP_HOST', 'localhost'); vi.stubEnv('SMTP_USER', 'x'); vi.stubEnv('SMTP_PASS', 'x');
    try {
      await pass(0.5);
      await cast(10, () => [x.code]);
      await db.update(communityMembers).set({ joinedAt: clock.now() }).where(old);
      await db.execute(sql`INSERT INTO notification_preferences (user_id, proposal_advanced) SELECT unnest(ARRAY[${sql.raw(c.ids.join(','))}]::int[]), false ON CONFLICT (user_id) DO UPDATE SET proposal_advanced = false`);
      await pass(7);
      const who = await drawn();
      expect(who.map((w) => w.id).sort()).toEqual([c.ids[7], c.ids[8]].sort());
      expect((await told('Κληρώθηκες για έλεγχο')).map((n) => n.type)).toEqual(['sortition_assigned', 'sortition_assigned']);
      const mails = await db.select().from(jobs).where(sql`${jobs.type} = 'send_juror_email' AND ${jobs.payload}::text LIKE ${`%living_drawn:${id}:%`}`);
      expect(mails).toHaveLength(2);
      expect(await refusal(run((s) => L.acts.verdict(s, who[0], 'problem', ' ')))).toBe('reasonNeeded');
      expect(await refusal(run((s) => L.acts.verdict(s, who[0], 'problem', 'Λείπει μια λέξη')))).toBe('allowed');
      expect(await refusal(run((s) => L.acts.verdict(s, who[1], 'ok', '')))).toBe('allowed');
    } finally {
      vi.unstubAllEnvs();
      await db.execute(sql`DELETE FROM jobs WHERE payload::text LIKE ${`%living_drawn:${id}:%`}`);
      await db.execute(sql`DELETE FROM notification_preferences WHERE user_id = ANY(ARRAY[${sql.raw(c.ids.join(','))}])`);
      await db.update(communityMembers).set({ joinedAt: new Date('2020-01-01T00:00:00Z') }).where(eq(communityMembers.communityId, c.communityId));
    }
  });

  it('leaves the improvements of an earlier round as they ended, and its headings as headings', async () => {
    const text = `${TEXT}\n\n## Τελικές διατάξεις\n\nΙσχύει από αύριο.`;
    id = await makeText(c, { text });
    const count = (await S.deliberationRepo.blocks(await get())).length;
    const old = await improve(1, '3.2', '30', '15');
    await back(old.id, 2, 6);
    const o = await object(20, old.id);
    const x = await improve(3, '3.3', '1/5', '1/9', { path: 'vote' });
    await back(x.id, 10, 25);
    await pass(21); await cast(10, () => [x.code]); await pass(7); await pass(2);
    await cast(9, (q) => (q.kind === 'text' ? ['none', 'reject'] : ['round']));
    await pass(7);
    expect(await pass(3)).toMatchObject({ cycle: 2, step: 3 });
    for (const act of [
      () => run((s) => L.acts.support(s, c.actor(6), old.id, true)),
      () => run((s) => L.acts.withdraw(s, c.actor(1), old.id)),
      () => run((s) => L.acts.confirmObjection(s, c.actor(20), o.id)),
      () => object(9, old.id),
    ]) expect(await refusal(act())).toBe('settled');
    expect(await refusal(improve(1, '3.4', '1/2', '1/3', { needs: [old.id] }))).toBe('packageBroken');
    const blocks = await S.deliberationRepo.blocks(await get());
    expect(blocks).toHaveLength(count);
    expect(blocks.find((b) => b.text === 'Τελικές διατάξεις')).toMatchObject({ kind: 'heading', code: null });
  });

  it('waits for the emails and live events of a notice too', async () => {
    const { notificationBus } = await import('../../server/utils/notification-bus');
    const { EventEmitter } = await import('node:events');
    let sent = 0;
    const client = Object.assign(new EventEmitter(), { connect: async () => {}, query: async () => {}, end: async () => {} });
    const stop = notificationBus.bridge(async () => { await new Promise((r) => setTimeout(r, 60)); sent++; }, () => client as any);
    try {
      id = await makeText(c);
      await L.deliveriesDone();
      expect(sent).toBeGreaterThan(0);
      expect(await told('Νέο σχέδιο για διαβούλευση')).toHaveLength(39);
    } finally { stop(); }
  });
});
