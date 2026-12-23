/**
 * The two ballots of a living-text deliberation: the Schulze count against
 * known examples, the one-string encoding, packages and the final vote.
 */
import { describe, expect, it } from 'vitest';
import { addRanking, emptyPairs, schulzeWinner, schulzeWinners } from '../../shared/living/schulze';
import {
  ballotSizes, buildChangeBallot, buildFinalBallot, countBallots, decideChanges, decideFinal, decodeBallot, encodeBallot, packageParts, winningImprovements,
  type Answer, type BallotImprovement,
} from '../../shared/living/ballot';
import { rng } from '../helpers/random';

/** «A>C>B» as places for the options in `names`. */
const places = (order: string, names: string) => [...names].map((n) => order.split('>').indexOf(n) + 1);
const table = (names: string, votes: [number, string][]) => {
  const p = emptyPairs(names.length);
  for (const [n, order] of votes) addRanking(p, places(order, names), n);
  return p;
};

describe('Schulze', () => {
  it('finds E in the example of Schulze’s paper (45 voters, 5 options)', () => {
    const p = table('ABCDE', [[5, 'A>C>B>E>D'], [5, 'A>D>E>C>B'], [8, 'B>E>D>A>C'], [3, 'C>A>B>E>D'], [7, 'C>A>E>B>D'], [2, 'C>B>A>D>E'], [7, 'D>C>E>B>A'], [8, 'E>B>A>D>C']]);
    expect(p[0]).toEqual([0, 20, 26, 30, 22]);
    expect('ABCDE'[schulzeWinner(p, -1)]).toBe('E');
  });
  it('finds D in the 4-option example with a cycle (30 voters)', () => {
    const p = table('ABCD', [[5, 'A>C>B>D'], [2, 'A>C>D>B'], [3, 'A>D>C>B'], [4, 'B>A>C>D'], [3, 'C>B>D>A'], [3, 'C>D>B>A'], [1, 'D>A>C>B'], [5, 'D>B>A>C'], [4, 'D>C>B>A']]);
    expect('ABCD'[schulzeWinner(p, -1)]).toBe('D');
  });
  it('keeps what is in force on a tie and with no ballots', () => {
    expect(schulzeWinner(table('AB', [[3, 'A>B'], [3, 'B>A']]), 0)).toBe(0);
    expect(schulzeWinner(emptyPairs(4), 0)).toBe(0);
  });
  it('counts options left out as last', () => {
    const p = emptyPairs(3);
    addRanking(p, [0, 1, 0], 4);
    expect(p).toEqual([[0, 0, 0], [4, 0, 4], [0, 0, 0]]);
  });
  it('always picks the option that beats every other one, when there is one; names and order of ballots do not matter', () => {
    for (let seed = 1; seed <= 600; seed++) {
      const r = rng(seed);
      const n = 2 + r.int(6);
      const ballots = Array.from({ length: 1 + r.int(30) }, () => { const o = r.shuffle([...Array(n).keys()]); const cut = 1 + r.int(n); return o.map((x) => (x < cut ? x + 1 : 0)); });
      const p = emptyPairs(n);
      for (const b of ballots) addRanking(p, b);
      const w = schulzeWinners(p);
      expect(w.length, `seed ${seed}`).toBeGreaterThan(0);
      const best = [...Array(n).keys()].find((i) => [...Array(n).keys()].every((j) => i === j || p[i][j] > p[j][i]));
      if (best !== undefined) expect(w, `seed ${seed}`).toEqual([best]);
      // Rename the options: the winner is renamed with them.
      const map = r.shuffle([...Array(n).keys()]);
      const q = emptyPairs(n);
      for (const b of r.shuffle(ballots)) { const c = new Array(n).fill(0); b.forEach((rank, i) => { c[map[i]] = rank; }); addRanking(q, c); }
      expect(schulzeWinners(q).sort(), `seed ${seed}`).toEqual(w.map((i) => map[i]).sort());
    }
  });
});

const item = (code: string, paragraph: string, o: Partial<BallotImprovement> = {}): BallotImprovement => ({ code, paragraph, needs: [], supportCount: 50, onBallot: true, ...o });

describe('building the change ballot', () => {
  it('asks one question per paragraph and always offers the text in force', () => {
    const b = buildChangeBallot([item('Β-024', '3.2'), item('Β-027', '3.2'), item('Β-033', '3.4'), item('Β-029', '3.1', { onBallot: false })], ['3.1', '3.2', '3.3', '3.4']);
    expect(b.questions).toEqual([
      { kind: 'section', paragraph: '3.2', options: ['cur', 'Β-024', 'Β-027'] },
      { kind: 'section', paragraph: '3.4', options: ['cur', 'Β-033'] },
    ]);
  });
  it('puts a package in every question it touches, only when every part reached the limit (Σ7)', () => {
    const parts = [item('Β-041', '3.2', { needs: ['Β-050'] }), item('Β-050', '3.4')];
    const b = buildChangeBallot(parts, ['3.2', '3.4']);
    expect(b.questions[0].options).toEqual(['cur', 'Β-041+Β-050']);
    expect(b.questions[1].options).toEqual(['cur', 'Β-050', 'Β-041+Β-050'].sort((x, y) => (x === 'cur' ? -1 : y === 'cur' ? 1 : x < y ? -1 : 1)));
    expect(b.questions[2]).toEqual({ kind: 'package', pkg: 'Β-041+Β-050', options: ['pkg', 'sep'] });
    const short = buildChangeBallot([parts[0], { ...parts[1], onBallot: false }], ['3.2', '3.4']);
    expect(short.questions).toEqual([]);
    expect(short.leftOut).toEqual([{ code: 'Β-041', reason: 'package' }]);
  });
  it('sees two improvements that need each other as one package', () => {
    const items = new Map([item('Β-1', '1', { needs: ['Β-2'] }), item('Β-2', '2', { needs: ['Β-1'] })].map((i) => [i.code, i]));
    expect(packageParts('Β-1', items)).toEqual(['Β-1', 'Β-2']);
    expect(packageParts('Β-2', items)).toEqual(['Β-1', 'Β-2']);
  });
  it('keeps the most supported when a question would not fit', () => {
    const many = Array.from({ length: 60 }, (_, i) => item(`Β-${String(i).padStart(3, '0')}`, '1', { supportCount: 50 + i }));
    const b = buildChangeBallot(many, ['1']);
    expect(b.questions[0].options).toHaveLength(34);
    expect(b.questions[0].options).toContain('Β-059');
    expect(b.leftOut).toHaveLength(27);
  });
});

describe('one string for all the answers', () => {
  it('comes back as it was, for any ballot', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rng(seed);
      const sizes = Array.from({ length: 1 + r.int(90) }, () => 2 + r.int(6));
      const answers: Answer[] = sizes.map((n) => {
        if (r.chance(0.2)) return null;
        const cut = 1 + r.int(n);
        return r.shuffle([...Array(n).keys()]).map((x) => (x < cut ? x + 1 : 0));
      });
      const s = encodeBallot(1, sizes, answers);
      expect(s).toMatch(/^[a-z0-9_]+$/);
      expect(decodeBallot(1, sizes, s), `seed ${seed}`).toEqual(answers);
      expect(decodeBallot(2, sizes, s)).toBeNull();
    }
  });
  it('accepts one form only, so a ballot cannot be marked', () => {
    expect(decodeBallot(1, [3], 'e1_130')).toBeNull();
    expect(decodeBallot(1, [3], 'e1_110')).toBeNull();
    expect(decodeBallot(1, [3], 'e1_000')).toBeNull();
    expect(decodeBallot(1, [3], 'e1_12')).toBeNull();
    expect(decodeBallot(1, [3], 'e1_1z2')).toBeNull();
    expect(decodeBallot(1, [3], 'e1_102')).toEqual([[1, 0, 2]]);
    expect(encodeBallot(1, [3], [[3, 0, 7]])).toBe('e1_102');
  });
  it('counts «Δεν παίρνω θέση» in the turnout and for no option', () => {
    const c = countBallots(1, [2], { e1_zz: 3, e1_12: 2, e1_99: 1, e2_12: 7, yes: 5 });
    expect(c).toMatchObject({ ballots: 5, invalid: 1 });
    expect(c.questions[0]).toEqual({ pairs: [[0, 2], [0, 0]], answered: 2, noPosition: 3 });
  });
});

const decide = (items: BallotImprovement[], order: string[], votes: [number, Record<string, string[]>][]) => {
  const ballot = buildChangeBallot(items, order);
  const sizes = ballotSizes(ballot.questions);
  const counts: Record<string, number> = {};
  for (const [n, v] of votes) {
    const s = encodeBallot(1, sizes, ballot.questions.map((q) => { const w = v[q.kind === 'section' ? q.paragraph : q.pkg]; return w ? q.options.map((o) => w.indexOf(o) + 1) : null; }));
    counts[s] = (counts[s] ?? 0) + n;
  }
  const result = decideChanges(ballot, countBallots(1, sizes, counts).questions);
  return { ballot, result, text: winningImprovements(ballot, result) };
};

describe('what the change ballot decides', () => {
  const pkg = 'Β-041+Β-050';
  const items = [item('Β-024', '3.2'), item('Β-041', '3.2', { needs: ['Β-050'] }), item('Β-050', '3.4'), item('Β-033', '3.4')];
  it('enters a package that wins everywhere', () => {
    const d = decide(items, ['3.2', '3.4'], [[10, { '3.2': [pkg], '3.4': [pkg] }]]);
    expect(d.text).toEqual({ '3.2': 'Β-041', '3.4': 'Β-050' });
    expect(d.result.split).toEqual([]);
  });
  it('asks the same ballot when it wins in one paragraph only', () => {
    const votes = (choice: string): [number, Record<string, string[]>][] => [[6, { '3.2': [pkg, 'Β-024'], '3.4': ['Β-033'], [pkg]: [choice] }], [4, { '3.2': ['Β-024'], '3.4': ['Β-033'] }]];
    expect(decide(items, ['3.2', '3.4'], votes('pkg'))).toMatchObject({ text: { '3.2': 'Β-041', '3.4': 'Β-050' }, result: { split: [{ pkg, kept: true }] } });
    expect(decide(items, ['3.2', '3.4'], votes('sep'))).toMatchObject({ text: { '3.2': 'Β-024', '3.4': 'Β-033' }, result: { split: [{ pkg, kept: false }] } });
  });
  it('never leaves half a package in the text, or two texts in one paragraph', () => {
    let splits = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const r = rng(seed);
      const paragraphs = ['1', '2', '3', '4'];
      const its: BallotImprovement[] = [];
      for (let i = 0; i < 3 + r.int(8); i++) its.push(item(`Β-${String(i).padStart(3, '0')}`, r.pick(paragraphs), { onBallot: r.chance(0.9), supportCount: 50 + r.int(30) }));
      for (const it of its) if (r.chance(0.4)) { const other = r.pick(its); if (other.paragraph !== it.paragraph) it.needs = [other.code]; }
      const ballot = buildChangeBallot(its, paragraphs);
      if (ballot.questions.length === 0) continue;
      const sizes = ballotSizes(ballot.questions);
      const counts: Record<string, number> = {};
      for (let v = 0; v < 1 + r.int(12); v++) {
        const s = encodeBallot(1, sizes, sizes.map((n) => (r.chance(0.15) ? null : r.shuffle([...Array(n).keys()]).map((x) => x + 1))));
        counts[s] = (counts[s] ?? 0) + 1;
      }
      const result = decideChanges(ballot, countBallots(1, sizes, counts).questions);
      const text = winningImprovements(ballot, result);
      splits += result.split.length;
      for (const q of ballot.questions) if (q.kind === 'section') expect(q.options, `seed ${seed}`).toContain(result.winners[q.paragraph]);
      for (const [id, parts] of Object.entries(ballot.packages)) {
        const inside = Object.keys(parts).filter((p) => result.winners[p] === id);
        expect([0, Object.keys(parts).length], `seed ${seed} ${id}`).toContain(inside.length);
      }
      for (const [p, code] of Object.entries(text)) expect(its.find((i) => i.code === code)!.paragraph, `seed ${seed}`).toBe(p);
    }
    expect(splits).toBeGreaterThan(50);
  });
});

describe('the final ballot', () => {
  const terms = { eligible: 100, quorumPct: 0, majority: 'simple' as const };
  const run = (ballot: ReturnType<typeof buildFinalBallot>, votes: [number, (string[] | null)[]][], t = terms) => {
    const sizes = ballotSizes(ballot.questions);
    const counts: Record<string, number> = {};
    for (const [n, a] of votes) counts[encodeBallot(2, sizes, ballot.questions.map((q, i) => (a[i] ? (q.options as string[]).map((o) => a[i]!.indexOf(o) + 1) : null)))] = n;
    return decideFinal(ballot, countBallots(2, sizes, counts), t);
  };
  const full = buildFinalBallot({ hasNew: true, hasFast: true, mayRepeat: true });

  it('offers whole texts, no text at all, and asks what follows if the new one fails', () => {
    expect(full.questions.map((q) => q.options)).toEqual([['new', 'fast', 'none', 'reject'], ['round', 'archive']]);
    expect(buildFinalBallot({ hasNew: false, hasFast: false, mayRepeat: true }).questions).toEqual([{ kind: 'text', options: ['none', 'reject'] }]);
  });
  it('adopts the text that wins', () => {
    expect(run(full, [[30, [['new', 'fast'], ['round']]], [20, [['none'], ['archive']]]])).toMatchObject({ first: 'new', adopted: 'new', next: 'adopt' });
  });
  it('opens one more round only when the new text did not win and members asked for it', () => {
    expect(run(full, [[30, [['fast', 'new'], ['round']]], [20, [['new'], ['archive']]]])).toMatchObject({ adopted: 'fast', next: 'round' });
    expect(run(full, [[30, [['fast', 'new'], ['archive']]], [20, [['new'], ['round']]]])).toMatchObject({ adopted: 'fast', next: 'adopt' });
  });
  it('keeps the community’s majority against «no text» and its quorum', () => {
    const votes: [number, (string[] | null)[]][] = [[60, [['new'], null]], [40, [['reject'], null]]];
    expect(run(full, votes)).toMatchObject({ adopted: 'new', versusReject: [60, 40] });
    expect(run(full, votes, { ...terms, majority: 'two_thirds' as any })).toMatchObject({ first: 'new', adopted: 'reject', majorityMet: false, next: 'archive' });
    expect(run(full, [[9, [['new'], null]]], { ...terms, quorumPct: 10 })).toMatchObject({ adopted: 'reject', quorumMet: false, next: 'archive' });
  });
  it('changes least on a tie, and adopts nothing when nobody votes', () => {
    expect(run(full, [[5, [['new', 'fast'], null]], [5, [['fast', 'new'], null]]])).toMatchObject({ first: 'fast' });
    expect(run(full, [])).toMatchObject({ first: 'reject', adopted: 'reject', next: 'archive' });
    expect(run(full, [[5, [null, null]]])).toMatchObject({ first: 'reject', adopted: 'reject' });
  });
  it('settles two changes that do not stand together with a question of its own', () => {
    const b = buildFinalBallot({ hasNew: true, hasFast: false, mayRepeat: false, conflicts: [{ a: '3.2', b: '3.4' }] });
    expect(run(b, [[5, [['new'], ['a']]], [3, [['new'], ['b']]]]).conflicts).toEqual([{ a: '3.2', b: '3.4', keep: 'a' }]);
    expect(run(b, [[5, [['new'], null]]]).conflicts).toEqual([{ a: '3.2', b: '3.4', keep: 'both' }]);
  });
});
