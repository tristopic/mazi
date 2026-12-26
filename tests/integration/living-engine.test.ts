/**
 * The living-text deliberation on a real database: what happens to the text
 * when members act and time passes, and what stays true when many act at
 * once. Limits for its 40 members: 5 for the 3 days, 10 for the ballot.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { hasDatabase } from '../helpers/database';
import { handClock, makeCommunity, makeText, removeCommunity, type TestCommunity } from '../helpers/living';

type Living = typeof import('../../server/living');

describe.skipIf(!hasDatabase)('living text', () => {
  let c: TestCommunity;
  let L: Living;
  let repo: typeof import('../../server/storage')['deliberationRepo'];
  let clock: ReturnType<typeof handClock>;
  let id: number;

  const blocks = async () => { const d = (await repo.get(id))!; return repo.blocks(d); };
  const para = async (code: string) => (await blocks()).find((b) => b.code === code)!;
  const improve = async (who: number, code: string, change: (t: string) => string, path: 'fast' | 'vote' = 'fast', extra: Record<string, unknown> = {}) => {
    const b = await para(code);
    return L.visit(id, (s) => L.acts.improve(s, c.actor(who), { blockId: b.id, text: change(b.text), baseRev: b.rev, body: 'Γιατί έτσι είναι καλύτερα', path, ...extra }));
  };
  const back = (item: number, from: number, to: number) => Promise.all(Array.from({ length: to - from }, (_, i) => L.visit(id, (s) => L.acts.support(s, c.actor(from + i), item, true))));
  const read = async (item: number) => (await repo.itemsById(id, [item]))[0];
  const state = (item: number) => L.visit(id, async (s) => s.stateOf((await s.t.item(item))!));
  const tick = () => L.visit(id, async () => {});
  const refusal = (p: Promise<unknown>) => p.then(() => 'allowed', (e) => e.code ?? String(e));

  beforeAll(async () => {
    L = await import('../../server/living');
    repo = (await import('../../server/storage')).deliberationRepo;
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

  it('publishes v1.0 with numbered paragraphs and frozen rules', async () => {
    const d = (await repo.get(id))!;
    expect(d).toMatchObject({ step: 3, versionMajor: 1, versionMinor: 0 });
    expect(d.rules.limits).toEqual({ fast: 5, ballot: 10, objection: 5, metoo: 5 });
    expect((await blocks()).map((b) => b.code)).toEqual([null, '3.1', '3.2', '3.3', '3.4']);
    expect(await refusal(L.visit(id, (s) => L.acts.publish(s, 'Άλλο κείμενο.', {})))).toBe('notDraft');
  });

  it('puts an improvement in the text after 5 supports and 3 quiet days', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    await back(b.id, 2, 6);
    expect(await state(b.id)).toBe('collect');
    await back(b.id, 6, 7);
    expect(await state(b.id)).toBe('3d');
    clock.pass(2.99); await tick();
    expect((await para('3.2')).text).toContain('30 ημέρες');
    clock.pass(0.02); await tick();
    expect(await state(b.id)).toBe('merged');
    expect((await para('3.2')).text).toContain('15 ημέρες');
    expect((await repo.versions(id)).map((v) => `${v.major}.${v.minor}`)).toEqual(['1.0', '1.1']);
    expect((await repo.textAt(id, 1, 0)).find((x) => x.code === '3.2')!.text).toContain('30 ημέρες');
    expect(await refusal(L.visit(id, (s) => L.acts.support(s, c.actor(9), b.id, true)))).toBe('inText');
  });

  it('gives the same text and dates when nobody looks until the end', async () => {
    const make = async () => {
      const a = await improve(1, '3.2', (t) => t.replace('30', '15'));
      const b = await improve(2, '3.2', (t) => t.replace('φυσική παρουσία', 'εξ αποστάσεως συμμετοχή'));
      await back(a.id, 2, 8); await back(b.id, 2, 8);
      return [a.id, b.id];
    };
    const picture = async (items: number[]) => ({
      text: (await para('3.2')).text,
      items: await Promise.all(items.map(async (i) => { const x = await read(i); return [x.mergedAt!.getTime() - t0, x.windowNo]; })),
      versions: (await repo.versions(id)).map((v) => [v.major, v.minor, v.textHash, v.createdAt.getTime() - t0]),
      step: (await repo.get(id))!.step,
    });
    let t0 = clock.now().getTime();
    const first = await make();
    for (let i = 0; i < 40; i++) { clock.pass(0.25); await tick(); }
    const punctual = await picture(first);
    clock = handClock(); L.setLivingClock(clock.now); id = await makeText(c); t0 = clock.now().getTime();
    const second = await make();
    clock.pass(10); await tick();
    expect(await picture(second)).toEqual(punctual);
    expect(punctual.text).toContain('15 ημέρες με εξ αποστάσεως συμμετοχή');
  });

  it('turns to the ballot when an objection stands at the end of the 3 days, and not when it is taken back', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    await back(b.id, 2, 7);
    const o = await L.visit(id, (s) => L.acts.object(s, c.actor(20), { targetId: b.id, title: 'Πολύ συχνά', body: '', issues: ['Τα μέλη δεν προλαβαίνουν'] }));
    expect(o.inWindowNo).toBe(1);
    // One member alone does not stop it: a second one has to agree.
    expect(await state(b.id)).toBe('3d');
    // Their own support does not make two.
    await back(o.id, 20, 21);
    expect(await state(b.id)).toBe('3d');
    await back(o.id, 22, 23);
    expect(await state(b.id)).toBe('tovote');
    await L.visit(id, (s) => L.acts.withdraw(s, c.actor(20), o.id));
    expect(await state(b.id)).toBe('3d');
    const again = await L.visit(id, (s) => L.acts.object(s, c.actor(21), { targetId: b.id, title: 'Κόστος', body: '', issues: ['Κοστίζει'] }));
    await back(again.id, 22, 23);
    clock.pass(3.1); await tick();
    expect(await state(b.id)).toBe('tovote');
    await L.visit(id, (s) => L.acts.withdraw(s, c.actor(21), again.id));
    expect(await state(b.id)).toBe('tovote');
    await back(b.id, 7, 12);
    expect(await state(b.id)).toBe('onballot');
  });

  it('counts an earlier objection in the 3 days only once its maker confirms it', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    const o = await L.visit(id, (s) => L.acts.object(s, c.actor(20), { targetId: b.id, title: 'Όχι', body: '', issues: ['α'] }));
    await back(b.id, 2, 7);
    expect(await state(b.id)).toBe('3d');
    await L.visit(id, (s) => L.acts.confirmObjection(s, c.actor(20), o.id));
    expect(await state(b.id)).toBe('3d');
    await back(o.id, 22, 23);
    expect(await state(b.id)).toBe('tovote');
    expect(await refusal(L.visit(id, (s) => L.acts.confirmObjection(s, c.actor(21), o.id)))).toBe('notOwn');
  });

  it('runs one 3-day period per paragraph and keeps the order of the queue', async () => {
    const a = await improve(1, '3.2', (t) => t.replace('30', '15'));
    const b = await improve(2, '3.2', (t) => t.replace('φυσική παρουσία', 'τηλεδιάσκεψη'));
    const z = await improve(3, '3.4', (t) => t.replace('1/2', '1/3'));
    await back(a.id, 4, 9); await back(b.id, 4, 9); await back(z.id, 4, 9);
    expect(await Promise.all([a, b, z].map((x) => state(x.id)))).toEqual(['3d', 'queued', '3d']);
    clock.pass(3); await tick();
    expect(await Promise.all([a, b, z].map((x) => state(x.id)))).toEqual(['merged', '3d', 'merged']);
    // b was carried onto the new wording with its supports.
    expect(await read(b.id)).toMatchObject({ supportCount: 5, rev: 2, baseRev: 2 });
    clock.pass(3); await tick();
    expect((await para('3.2')).text).toBe('Συγκαλείται τακτικά κάθε 15 ημέρες με τηλεδιάσκεψη των μελών.');
  });

  it('hands an improvement back when the same words changed, then lets it go after 5 days', async () => {
    const a = await improve(1, '3.2', (t) => t.replace('30', '15'));
    const b = await improve(2, '3.2', (t) => t.replace('30', '45'));
    const same = await improve(3, '3.2', (t) => `${t.replace('30', '15')} `.trim() + ' ').catch((e) => e);
    expect(same.code).toBe('sameAsOther');
    const d = await improve(3, '3.2', (t) => t.replace('30', '60'));
    await back(a.id, 4, 9); await back(b.id, 4, 9);
    clock.pass(3); await tick();
    expect(await Promise.all([b, d].map((x) => state(x.id)))).toEqual(['needsRebase', 'needsRebase']);
    expect(await refusal(L.visit(id, (s) => L.acts.support(s, c.actor(10), b.id, true)))).toBe('mustRebase');
    const p = await para('3.2');
    const adapted = await L.visit(id, (s) => L.acts.edit(s, c.actor(2), b.id, { text: p.text.replace('15', '40'), baseRev: p.rev }));
    expect(adapted).toMatchObject({ needsRebaseSince: null, supportCount: 0 });
    clock.pass(5); await tick();
    expect(await Promise.all([b, d].map((x) => state(x.id)))).toEqual(['collect', 'withdrawn']);
    const mine = await L.visit(id, (s) => L.acts.adopt(s, c.actor(12), d.id));
    expect(mine).toMatchObject({ ownerId: c.ids[12], authorId: c.ids[3] });
    expect(await state(d.id)).toBe('needsRebase');
  });

  it('asks supporters again only when the meaning changed', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    await back(b.id, 2, 6);
    const p = await para('3.2');
    const dot = await L.visit(id, (s) => L.acts.edit(s, c.actor(1), b.id, { text: `${p.text.replace('30', '15')}..`, baseRev: p.rev }));
    expect(dot).toMatchObject({ rev: 2, supportCount: 4 });
    const other = await L.visit(id, (s) => L.acts.edit(s, c.actor(1), b.id, { text: p.text.replace('30', '20'), baseRev: p.rev }));
    expect(other).toMatchObject({ rev: 3, supportCount: 0 });
    await back(b.id, 2, 7);
    expect(await state(b.id)).toBe('3d');
  });

  it('stops the 3 days when supports fall below the limit', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    await back(b.id, 2, 7);
    clock.pass(2);
    await L.visit(id, (s) => L.acts.support(s, c.actor(2), b.id, false));
    expect(await state(b.id)).toBe('collect');
    await L.visit(id, (s) => L.acts.support(s, c.actor(2), b.id, true));
    clock.pass(1.5); await tick();
    expect(await state(b.id)).toBe('3d');
    expect((await read(b.id)).windowNo).toBe(2);
  });

  it('keeps five objections per member, and none on what one supports', async () => {
    const b = await improve(1, '3.2', (t) => t.replace('30', '15'));
    for (let i = 0; i < 5; i++) await L.visit(id, (s) => L.acts.object(s, c.actor(9), { title: `${i}`, body: '', issues: ['α'] }));
    expect(await refusal(L.visit(id, (s) => L.acts.object(s, c.actor(9), { title: '6', body: '', issues: ['α'] })))).toBe('objectionCap');
    await back(b.id, 10, 11);
    expect(await refusal(L.visit(id, (s) => L.acts.object(s, c.actor(10), { targetId: b.id, title: 'x', body: '', issues: ['α'] })))).toBe('supporting');
    expect(await refusal(L.visit(id, (s) => L.acts.object(s, c.actor(1), { targetId: b.id, title: 'x', body: '', issues: ['α'] })))).toBe('own');
    expect(await refusal(L.visit(id, (s) => L.acts.support(s, { id: c.ids[11], member: false }, b.id, true)))).toBe('notMember');
  });

  // ── many at once ─────────────────────────────────────────────────────────

  it('counts every support once when 39 members press together, twice each', async () => {
    const b = await improve(0, '3.2', (t) => t.replace('30', '15'));
    await Promise.all(Array.from({ length: 78 }, (_, i) => L.visit(id, (s) => L.acts.support(s, c.actor(1 + (i % 39)), b.id, true))));
    expect(await read(b.id)).toMatchObject({ supportCount: 39, windowNo: 1 });
  });

  it('never runs two 3-day periods in a paragraph, however many reach the limit together', async () => {
    const made = [];
    for (let i = 0; i < 8; i++) made.push(await improve(i, '3.2', (t) => t.replace('30', String(100 + i))));
    await Promise.all(made.flatMap((b) => Array.from({ length: 6 }, (_, k) => L.visit(id, (s) => L.acts.support(s, c.actor(10 + k), b.id, true)))));
    const states = await Promise.all(made.map((b) => state(b.id)));
    expect(states.filter((x) => x === '3d')).toHaveLength(1);
    expect(states.filter((x) => x === 'queued')).toHaveLength(7);
  });

  it('gives one answer when objections race the end of the 3 days', async () => {
    for (let round = 0; round < 6; round++) {
      const b = await improve(1, '3.4', (t) => `${t} Γύρος ${round}.`);
      await back(b.id, 2, 7);
      clock.pass(3);
      const answers = await Promise.all([
        ...Array.from({ length: 5 }, (_, i) => refusal(L.visit(id, (s) => L.acts.object(s, c.actor(20 + i), { targetId: b.id, title: 'x', body: '', issues: ['α'] })))),
        ...Array.from({ length: 5 }, () => tick().then(() => 'tick')),
      ]);
      // The period was over when they asked: all of them hear the same.
      expect(answers.slice(0, 5)).toEqual(Array(5).fill('inText'));
      expect((await para('3.4')).text).toContain(`Γύρος ${round}.`);
      // Leave room for the next round in the open phase.
      if (round === 3) { id = await makeText(c); }
    }
  });

  it('numbers codes without a gap or a double when many write together', async () => {
    const b = await para('3.3');
    await Promise.all(Array.from({ length: 30 }, (_, i) => L.visit(id, (s) => (i % 2
      ? L.acts.improve(s, c.actor(i), { blockId: b.id, text: `${b.text} Προσθήκη ${i}.`, baseRev: 1, body: 'x', path: 'fast' })
      : L.acts.ask(s, c.actor(i), { blockId: b.id, body: `Ερώτηση ${i};` })))));
    const facts = await repo.itemFacts((await repo.get(id))!);
    expect(facts.filter((f) => f.type === 'improvement').map((f) => f.code).sort()).toEqual(Array.from({ length: 15 }, (_, i) => `Β-${String(i + 1).padStart(3, '0')}`));
    expect(facts.filter((f) => f.type === 'question')).toHaveLength(15);
  });

  it('rejects a second 3-day period in the database itself', async () => {
    const { db } = await import('../../server/db');
    const { deliberationItems } = await import('../../shared/schema');
    const a = await improve(1, '3.2', (t) => t.replace('30', '15'));
    const b = await improve(2, '3.2', (t) => t.replace('30', '20'));
    await db.update(deliberationItems).set({ windowEndsAt: new Date() }).where(eq(deliberationItems.id, a.id));
    await expect(db.update(deliberationItems).set({ windowEndsAt: new Date() }).where(eq(deliberationItems.id, b.id))).rejects.toThrow();
  });
});
