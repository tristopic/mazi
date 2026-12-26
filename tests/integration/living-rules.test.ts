/**
 * The rules of a living-text deliberation, as pure functions: limits, the
 * text cut into paragraphs, changes carried over changes, states and what
 * may be done. Random cases come from a seeded generator; the seed is in
 * the failure message.
 */
import { describe, expect, it } from 'vitest';
import { LIMIT_RULES, STEP, freezeRules, limitFor, scheduleFrom, statusOfStep } from '../../shared/living/rules';
import { changesMeaning, composeText, diffWords, mergeWords, splitText, words } from '../../shared/living/text';
import {
  improvementState, issueState, mustAnswer, normalizeCode, objectionState, phaseOf, questionState, stepRefusal, supportLimit, why,
  type Act, type Clock, type ImprovementFacts, type Viewer,
} from '../../shared/living/states';
import { rng } from '../helpers/random';

const rules = freezeRules({ members: 1000 });
const t0 = new Date('2027-01-01T12:00:00Z');
const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);

describe('limits', () => {
  it('are 20 / 50 / 20 / 10 at 1.000 members and 100 / 250 / 100 / 50 at 10.000', () => {
    expect(rules.limits).toEqual({ fast: 20, ballot: 50, objection: 20, metoo: 10 });
    expect(freezeRules({ members: 10_000 }).limits).toEqual({ fast: 100, ballot: 250, objection: 100, metoo: 50 });
  });
  it('can be reached in the smallest community, never by one member alone, and never go down as it grows', () => {
    for (const rule of Object.values(LIMIT_RULES)) {
      let before = 0;
      for (let n = 2; n <= 20_000; n = n < 300 ? n + 1 : n + 97) {
        const v = limitFor(rule, n);
        expect(v).toBeGreaterThanOrEqual(2);
        expect(v).toBeLessThanOrEqual(n);
        expect(v).toBeGreaterThanOrEqual(before);
        before = v;
      }
    }
    for (let n = 2; n < 5000; n++) {
      const l = freezeRules({ members: n }).limits;
      expect(l.ballot).toBeGreaterThanOrEqual(l.fast);
    }
  });
});

describe('the clock of a round', () => {
  const s = scheduleFrom(t0, rules);
  it('has one set of dates, counted back from the lock', () => {
    expect(s.tidyAt).toEqual(day(14));
    expect(s.quietAt).toEqual(day(17));
    expect(s.freezeAt).toEqual(day(18));
    expect(s.lockAt).toEqual(day(20));
  });
  it('gives every 3-day period room to end before the lock', () => {
    expect(s.quietAt.getTime() + rules.windowDays * rules.dayMs).toBeLessThanOrEqual(s.lockAt.getTime());
  });
  it('maps every step to a proposal status', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(statusOfStep)).toEqual([
      'draft', 'draft', 'draft', 'community_signal', 'community_signal', 'community_signal', 'voting', 'final_review', 'voting', 'final_review',
    ]);
  });
});

const STATUTE = `Καταστατικό Συνεταιρισμού

Το παρόν ρυθμίζει τη λειτουργία.

ΚΕΦΑΛΑΙΟ Α΄ Γενικά

Άρθρο 1 - Επωνυμία
Ιδρύεται συνεταιρισμός.
Η έδρα είναι στην Αθήνα.

Άρθρο 3 - Γενική Συνέλευση
Η Γενική Συνέλευση είναι το ανώτατο όργανο.

1. Αποτελείται από όλα τα μέλη.
2. Συγκαλείται τακτικά κάθε 30 ημέρες με φυσική παρουσία.
α) Το Σάββατο.
β) Την Κυριακή.
3. Συγκαλείται έκτακτα όταν το ζητήσει το 1/5 των μελών.

Άρθρο 5Α
Μόνο μία παράγραφος.`;

describe('the text in paragraphs', () => {
  const blocks = splitText(STATUTE);
  const texts = blocks.filter((b) => b.kind === 'text');
  it('gives each paragraph the code members would read on it', () => {
    expect(texts.map((b) => b.code)).toEqual(['Π.1', '1.1', '3', '3.1', '3.2', '3.3', '5Α.1']);
    expect(texts.find((b) => b.code === '3.2')).toMatchObject({ marker: '2.', article: '3', text: 'Συγκαλείται τακτικά κάθε 30 ημέρες με φυσική παρουσία.\nα) Το Σάββατο.\nβ) Την Κυριακή.' });
  });
  it('is stable: the composed text splits into the same paragraphs', () => {
    expect(splitText(composeText(blocks))).toEqual(blocks);
  });
  it('numbers a plain text §1, §2, …', () => {
    expect(splitText('Πρώτη παράγραφος.\n\nΔεύτερη.\n\n- σημείο\n- άλλο').map((b) => [b.code, b.text])).toEqual([
      ['1', 'Πρώτη παράγραφος.'], ['2', 'Δεύτερη.\n- σημείο\n- άλλο'],
    ]);
  });
  it('keeps codes unique whatever the text, and loses no word', () => {
    const lines = ['Άρθρο 1', 'Άρθρο 2 - Μέλη', 'ΚΕΦΑΛΑΙΟ Β΄', '1. Ένα.', '2) Δύο.', '1. Πάλι ένα.', 'α) Άλφα.', '- Παύλα.', 'Απλή πρόταση εδώ.', '', '**Τίτλος**', 'Άρθρο 1', '(β) Βήτα'];
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const text = Array.from({ length: 1 + r.int(25) }, () => r.pick(lines)).join('\n');
      const out = splitText(text);
      const codes = out.flatMap((b) => (b.code ? [b.code] : []));
      expect(new Set(codes).size, `seed ${seed}`).toBe(codes.length);
      const bag = (s: string) => (s.replace(/\*\*/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).sort().join(' ');
      expect(bag(composeText(out)), `seed ${seed}`).toBe(bag(text));
    }
  });
  it('keeps a heading a heading when the text is read again', () => {
    for (const text of ['## Σκοπός\n\nΠρώτη παράγραφος.\n\n**Μέλη**\n\nΔεύτερη.', 'ΤΙΤΛΟΣ\n\nΚάτι.\n\nΜΕΛΗ\n\nΆλλο.', `${STATUTE}\n\n## 2. Τέλος\n\nΚάτι ακόμα.`]) {
      const once = splitText(text);
      expect(splitText(composeText(once))).toEqual(once);
    }
    expect(composeText(splitText('ΤΙΤΛΟΣ\n\n**Σκοπός**\n\nΚάτι.'))).toBe('ΤΙΤΛΟΣ\n\n## Σκοπός\n\nΚάτι.');
    // How versions made before were written, for their hash.
    expect(composeText(splitText('ΤΙΤΛΟΣ\n\n**Σκοπός**\n\nΚάτι.'), false)).toBe('ΤΙΤΛΟΣ\n\nΣκοπός\n\nΚάτι.');
    expect(composeText(blocks)).not.toContain('#');
  });
  it('leaves out a paragraph that was taken away', () => {
    expect(composeText([{ kind: 'text', marker: '1.', text: 'Α' }, { kind: 'text', marker: '2.', text: '' }])).toBe('1. Α');
  });
});

describe('a change carried onto another change', () => {
  const base = 'Συγκαλείται τακτικά κάθε 30 ημέρες με φυσική παρουσία των μελών.';
  it('keeps both when they touch other words', () => {
    expect(mergeWords(base, base.replace('30', '15'), base.replace('φυσική παρουσία', 'εξ αποστάσεως συμμετοχή')))
      .toBe('Συγκαλείται τακτικά κάθε 15 ημέρες με εξ αποστάσεως συμμετοχή των μελών.');
  });
  it('asks the maker when they touch the same words', () => {
    expect(mergeWords(base, base.replace('30', '15'), base.replace('30', '45'))).toBeNull();
  });
  it('sees the same change made twice as one', () => {
    expect(mergeWords(base, base.replace('30', '15'), base.replace('30', '15'))).toBe(base.replace('30', '15'));
  });
  it('never loses what already entered: a carried change holds every word the other put in', () => {
    const vocabulary = 'το μέλος ψηφίζει κάθε χρόνο στη συνέλευση και ορίζει την επιτροπή με κλήρωση για δύο έτη'.split(' ');
    let carried = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const r = rng(seed);
      const b = Array.from({ length: 6 + r.int(14) }, () => r.pick(vocabulary));
      const edit = (tag: string) => { const w = [...b]; const i = r.int(w.length); if (r.chance(0.2)) w.splice(i, 1); else if (r.chance(0.3)) w.splice(i, 0, tag); else w[i] = tag; return w.join(' '); };
      const theirs = edit('ΠΡΩΤΗ');
      const mine = edit('ΔΕΥΤΕΡΗ');
      const out = mergeWords(b.join(' '), theirs, mine);
      if (out === null) continue;
      carried++;
      if (theirs.includes('ΠΡΩΤΗ')) expect(out, `seed ${seed}`).toContain('ΠΡΩΤΗ');
      if (mine.includes('ΔΕΥΤΕΡΗ')) expect(out, `seed ${seed}`).toContain('ΔΕΥΤΕΡΗ');
    }
    expect(carried).toBeGreaterThan(1000);
  });
  it('carries two small changes far apart in a long paragraph, and gives up quickly on a rewrite', () => {
    const r = rng(5);
    const long = Array.from({ length: 1600 }, () => r.pick(['μέλος', 'ψήφος', 'και', 'χρόνος', 'το', 'όργανο']));
    const edit = (changes: Record<number, string>) => long.map((w, i) => changes[i] ?? w).join(' ');
    expect(mergeWords(long.join(' '), edit({ 3: 'ΠΡΩΤΗ', 1500: 'ΤΡΙΤΗ' }), edit({ 40: 'ΔΕΥΤΕΡΗ', 1590: 'ΤΕΤΑΡΤΗ' })))
      .toBe(edit({ 3: 'ΠΡΩΤΗ', 1500: 'ΤΡΙΤΗ', 40: 'ΔΕΥΤΕΡΗ', 1590: 'ΤΕΤΑΡΤΗ' }));
    expect(diffWords(long.join(' '), edit({ 3: 'ΠΡΩΤΗ', 1500: 'ΤΡΙΤΗ' })).filter((p) => p.op === 'add').map((p) => p.text)).toEqual(['ΠΡΩΤΗ', 'ΤΡΙΤΗ']);
    const started = performance.now();
    expect(mergeWords(long.join(' '), long.map((w, i) => (i % 2 ? `${w}α` : w)).join(' '), edit({ 40: 'ΔΕΥΤΕΡΗ' }))).toBeNull();
    // About 5 ms; before, over 60.
    expect(performance.now() - started).toBeLessThan(45);
  });
  it('shows a difference that puts both wordings back together', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const r = rng(seed);
      const make = () => Array.from({ length: r.int(20) }, () => r.pick(['α', 'β', ' ', 'γάμμα', '.', '\n'])).join('');
      const a = make();
      const b = make();
      const d = diffWords(a, b);
      expect(d.filter((p) => p.op !== 'add').map((p) => p.text).join('')).toBe(a);
      expect(d.filter((p) => p.op !== 'del').map((p) => p.text).join('')).toBe(b);
    }
    expect(words('Κάθε 30 ημέρες.')).toEqual(['Κάθε', ' ', '30', ' ', 'ημέρες', '.']);
  });
  it('shows whole phrases and whole numbers as changed', () => {
    const read = (a: string, b: string) => diffWords(a, b).map((p) => (p.op === 'same' ? p.text : `[${p.op === 'del' ? '-' : '+'}${p.text}]`)).join('');
    expect(read('παρουσία των μελών. Οι', 'παρουσία ή με τηλεδιάσκεψη. Οι')).toBe('παρουσία [-των μελών][+ή με τηλεδιάσκεψη]. Οι');
    expect(read('το 1/2 των', 'το 1/4 των')).toBe('το [-1/2][+1/4] των');
    expect(read('1.5 και 1.7', '1.6 και 1.8')).toBe('[-1.5][+1.6] και [-1.7][+1.8]');
    expect(read('ένα', 'ένα δύο')).toBe('ένα[+ δύο]');
  });
  it('asks supporters again only when the meaning can have changed', () => {
    for (const [a, b] of [
      ['Η  συνέλευση ,κάθε μήνα', 'η Συνέλευση, κάθε μήνα.'], ['«Ναι» λέει', '"Ναι" λέει'], ['ο ΜΕΛΟΣ', 'ο μελοσ'], ['των μελών.', 'των μελών...'], ['α\nβ', 'α β'],
    ]) expect(changesMeaning(a, b), `${a} / ${b}`).toBe(false);
    for (const [a, b] of [
      ['5%', '5€'], ['5%', '5'], ['-5', '5'], ['ποτέ', 'πότε'], ['ή', 'η'], ['1,5', '1/5'], ['1.000', '1,000'], ['1 000', '1000'], ['30-60', '30/60'], ['x < 5', 'x > 5'],
      ['άλλα', 'αλλά'], ['Όχι, πληρώνει', 'Όχι πληρώνει'], ['Όχι. Πληρώνει', 'Όχι πληρώνει'], ['Ναι.', 'Ναι;'], ['α ≥ β', 'α ≤ β'], ['15', '\u202e15\u202c'],
    ]) expect(changesMeaning(a, b), `${a} / ${b}`).toBe(true);
    expect(changesMeaning('κάθε 30 ημέρες', 'κάθε 15 ημέρες')).toBe(true);
  });
});

const fast = (o: Partial<ImprovementFacts> = {}): ImprovementFacts => ({
  path: 'fast', supportCount: 0, windowEndsAt: null, divertedAt: null, windowObjection: false,
  needsRebaseSince: null, withdrawnAt: null, mergedAt: null, outcome: null, ...o,
});
const L = rules.limits;

describe('the state of an improvement', () => {
  it('follows the fast path: supports, 3 days, text', () => {
    expect(improvementState(fast({ supportCount: 19 }), L, 'open')).toBe('collect');
    expect(improvementState(fast({ supportCount: 20 }), L, 'open')).toBe('queued');
    expect(improvementState(fast({ supportCount: 20, windowEndsAt: day(3) }), L, 'open')).toBe('3d');
    expect(improvementState(fast({ supportCount: 20, mergedAt: t0 }), L, 'open')).toBe('merged');
  });
  it('does not let an objection carry it to the ballot below the limit (Σ1)', () => {
    const objected = fast({ supportCount: 22, windowEndsAt: day(3), windowObjection: true });
    expect(improvementState(objected, L, 'open')).toBe('tovote');
    expect(improvementState({ ...objected, supportCount: 50 }, L, 'open')).toBe('onballot');
    expect(supportLimit({ type: 'improvement', ...objected }, L, 'open')).toBe(50);
    expect(supportLimit({ type: 'improvement', ...fast() }, L, 'open')).toBe(20);
  });
  it('goes back to the 3 days when the objection is taken back in time, and not after', () => {
    expect(improvementState(fast({ supportCount: 22, windowEndsAt: day(3) }), L, 'open')).toBe('3d');
    expect(improvementState(fast({ supportCount: 22, divertedAt: day(3) }), L, 'open')).toBe('tovote');
  });
  it('asks the ballot limit of a fast one that found no time for its 3 days', () => {
    expect(improvementState(fast({ supportCount: 49 }), L, 'quiet')).toBe('collect');
    expect(improvementState(fast({ supportCount: 50 }), L, 'quiet')).toBe('onballot');
    expect(improvementState(fast({ supportCount: 49 }), L, 'locked')).toBe('missed');
  });
});

describe('objections and questions', () => {
  it('solves a point only when the solution is in the text', () => {
    expect(issueState([])).toBe('open');
    expect(issueState([{ withdrawn: false, inText: false }])).toBe('prop');
    expect(issueState([{ withdrawn: true, inText: false }])).toBe('open');
    expect(issueState([{ withdrawn: false, inText: true }])).toBe('ok');
    const o = { withdrawnAt: null, targetWithdrawn: false };
    expect(objectionState({ ...o, issues: ['open', 'open'] })).toBe('oOpen');
    expect(objectionState({ ...o, issues: ['ok', 'open'] })).toBe('oPart');
    expect(objectionState({ ...o, issues: ['ok', 'ok'] })).toBe('oDone');
    expect(objectionState({ ...o, targetWithdrawn: true, issues: ['open'] })).toBe('oMoot');
  });
  it('lifts the duty to answer with the first answer, not with the asker’s word', () => {
    const q = { withdrawnAt: null, solvedAt: null, answers: 0, metooCount: 10 };
    expect(mustAnswer(q, L)).toBe(true);
    expect(mustAnswer({ ...q, metooCount: 9 }, L)).toBe(false);
    expect(mustAnswer({ ...q, answers: 1 }, L)).toBe(false);
    expect(questionState({ ...q, answers: 1 })).toBe('qAns');
  });
});

const viewer: Viewer = { member: true, isMaker: false, supports: false, objects: false, openObjections: 0 };
const clock = (step: number, now = t0): Clock => ({ step, now, quietAt: day(17), freezeAt: day(18), lockAt: day(20) });
const imp = { type: 'improvement' as const, state: 'collect' as const, withdrawnAt: null };

describe('what may be done', () => {
  const TEXT: Act[] = ['support', 'improve', 'object', 'adopt', 'withdraw', 'edit', 'adapt'];
  const TALK: Act[] = ['comment', 'question', 'answer', 'argue', 'source', 'opinion'];
  it('keeps «Συζήτηση» open in every step (Κ15)', () => {
    for (let step = 0; step <= 9; step++) for (const act of TALK) expect(why(act, clock(step, day(19.5)), viewer, imp, rules)).toBe('');
  });
  it('changes nothing in the text outside steps 4 to 6', () => {
    for (const act of TEXT) {
      expect(stepRefusal(act, 'before', 2)).toBe('notOpenYet');
      expect(stepRefusal(act, 'locked', 5)).toBe('locked');
      for (const step of [6, 7, 8, 9]) expect(stepRefusal(act, phaseOf(clock(step)), step)).toBe('byVote');
    }
  });
  it('has a quiet, a frozen and a locked part before the vote', () => {
    expect(phaseOf(clock(STEP.LOCK, day(17.5)))).toBe('quiet');
    expect(phaseOf(clock(STEP.LOCK, day(18)))).toBe('frozen');
    expect(phaseOf(clock(STEP.LOCK, day(20)))).toBe('locked');
    expect(why('support', clock(5, day(17.5)), viewer, imp, rules)).toBe('');
    expect(why('support', clock(5, day(19)), viewer, imp, rules)).toBe('frozen');
    expect(why('object', clock(5, day(19)), viewer, imp, rules)).toBe('');
  });
  it('gives the maker nothing the others do not have, except taking back their own', () => {
    const maker = { ...viewer, isMaker: true };
    expect(why('support', clock(3), maker, imp, rules)).toBe(why('support', clock(3), viewer, imp, rules));
    expect(why('object', clock(3), maker, imp, rules)).toBe('own');
    expect(why('withdraw', clock(3), viewer, imp, rules)).toBe('notOwn');
    expect(why('withdraw', clock(3), maker, imp, rules)).toBe('');
  });
  it('does not let one member support and object, or object past five', () => {
    expect(why('object', clock(3), { ...viewer, supports: true }, imp, rules)).toBe('supporting');
    expect(why('support', clock(3), { ...viewer, objects: true }, imp, rules)).toBe('objecting');
    // What was given can be taken back while supports still count, but not after it changed the text.
    expect(why('unsupport', clock(3), { ...viewer, supports: true }, imp, rules)).toBe('');
    expect(why('unsupport', clock(3), { ...viewer, supports: true }, { ...imp, state: 'merged' }, rules)).toBe('inText');
    expect(why('unsupport', clock(5, day(19)), { ...viewer, supports: true }, imp, rules)).toBe('frozen');
    expect(why('object', clock(3), { ...viewer, openObjections: 5 }, imp, rules)).toBe('objectionCap');
    expect(why('object', clock(3), viewer, { ...imp, state: 'merged' }, rules)).toBe('inText');
  });
  it('leaves a withdrawn improvement open to another member for 7 days', () => {
    const gone = { ...imp, state: 'withdrawn' as const, withdrawnAt: t0 };
    expect(why('adopt', clock(3, day(6.9)), viewer, gone, rules)).toBe('');
    expect(why('adopt', clock(3, day(7)), viewer, gone, rules)).toBe('adoptWindow');
    expect(why('adopt', clock(3), { ...viewer, isMaker: true }, gone, rules)).toBe('own');
  });
  it('refuses everything to someone who is not a member', () => {
    for (const act of [...TEXT, ...TALK]) expect(why(act, clock(3), { ...viewer, member: false }, imp, rules)).toBe('notMember');
  });
});

describe('codes', () => {
  it('are found with Latin letters and without zeros', () => {
    expect(normalizeCode('B-24')).toBe('Β-024');
    expect(normalizeCode('β24.1')).toBe('Β-024.1');
    expect(normalizeCode('e-8')).toBe('Ε-008');
    expect(normalizeCode('Ερ-12')).toBe('Ερ-012');
    expect(normalizeCode('πη 9')).toBe('Πη-009');
    expect(normalizeCode('Σ-128')).toBe('Σ-128');
    expect(normalizeCode('καλημέρα')).toBeNull();
  });
});
