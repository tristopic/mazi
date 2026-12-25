/**
 * What the page of a living text remembers on the device, how the browser's
 * Back follows the reader, and the few decisions the page takes on its own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; },
});

const { setBallotOwner } = await import('../../client/src/lib/ballot-owner');
const { dropAnswers, keepAnswers, readAnswers, tidyAnswers } = await import('../../client/src/components/living/kept');
const { addressOf, follow } = await import('../../client/src/components/living/places');
const { dropProposal, keepProposal, leftProposal } = await import('../../client/src/lib/proposal-draft');
const { safeAuthReturnTo, signInPath } = await import('../../client/src/lib/auth-return');
type Place = import('../../client/src/components/living/places').Place;
type Entry = import('../../client/src/components/living/places').Entry;

beforeEach(() => { store.clear(); setBallotOwner(undefined); });

describe('a ballot that was filled in and not sent', () => {
  const until = '2027-01-08T12:00:00Z', during = new Date('2027-01-05T12:00:00Z');

  it('is there again after a reload, and tells «no position» from an untouched question', () => {
    setBallotOwner(1);
    const answers: any[] = []; answers[0] = [2, 1, null]; answers[2] = null;
    keepAnswers(7, 1, until, answers);
    const back = readAnswers(7, 1, [3, 2, 4]);
    expect(back[0]).toEqual([2, 1, null]);
    expect(1 in back).toBe(false);
    expect(back[2]).toBeNull();
  });

  it('is never shown to another member of the same device, nor to a visitor', () => {
    setBallotOwner(1); keepAnswers(7, 1, until, [[1, 2]]);
    setBallotOwner(2); expect(readAnswers(7, 1, [2])).toEqual([]);
    dropAnswers(7, 1);
    setBallotOwner(undefined); expect(readAnswers(7, 1, [2])).toEqual([]);
    keepAnswers(7, 1, until, [[2, 1]]);
    expect(store.size).toBe(1);
    setBallotOwner(1); expect(readAnswers(7, 1, [2])).toEqual([[1, 2]]);
  });

  it('belongs to one election, and what does not fit its questions is left out', () => {
    setBallotOwner(1); keepAnswers(7, 1, until, [[1, 2], [1, 2, 3]]);
    expect(readAnswers(7, 2, [2, 3])).toEqual([]);
    expect(readAnswers(8, 1, [2, 3])).toEqual([]);
    expect(readAnswers(7, 1, [3, 3])[0]).toBeUndefined();
    expect(readAnswers(7, 1, [2])).toEqual([[1, 2]]);
  });

  it('leaves nothing on the device once it is sent', () => {
    setBallotOwner(1); keepAnswers(7, 1, until, [[1, 2]]);
    dropAnswers(7, 1);
    expect(store.size).toBe(0);
  });

  it('leaves nothing on the device once the election ends, whoever filled it in', () => {
    setBallotOwner(1); keepAnswers(7, 1, until, [[1, 2]]); keepAnswers(9, 1, '2027-02-01T00:00:00Z', [[1, 2]]);
    setBallotOwner(2);
    tidyAnswers(during, { proposalId: 7, elections: [] }); expect(store.size).toBe(2);
    tidyAnswers(during, { proposalId: 7, elections: [1] }); expect([...store.keys()]).toEqual(['agora_ballot_9_1_1']);
    tidyAnswers(new Date('2027-02-01T00:00:01Z'), { proposalId: 7, elections: [] }); expect(store.size).toBe(0);
  });
});

describe('Back inside a deliberation', () => {
  const list: Place = { section: null, trail: [], zone: 'proposal', filter: null, scope: 'all', focus: null, column: 'text' };
  const item = { ...list, trail: [{ kind: 'item', id: 5 }], column: 'details' } as Place;
  const at = (step: ReturnType<typeof follow>): Entry => { if (step.do === 'back') throw new Error('back'); return step.entry; };

  it('undoes opening an improvement or a panel', () => {
    const first = follow(null, 7, list, false);
    expect(first.do).toBe('replace');
    const opened = follow(at(first), 7, item, false);
    expect(opened.do).toBe('push');
    expect(follow(at(opened), 7, { ...list, focus: 'ballot' }, false).do).toBe('push');
  });
  it('is the same step as the page’s own «Back», so nothing is walked through twice', () => {
    const opened = at(follow(at(follow(null, 7, list, false)), 7, item, false));
    expect(follow(opened, 7, list, false).do).toBe('back');
  });
  it('comes back to a panel that was left for a paragraph and not closed', () => {
    const panel = at(follow(at(follow(null, 7, list, false)), 7, { ...list, focus: 'review' }, false));
    expect(follow(panel, 7, list, false, true).do).toBe('push');
  });
  it('counts a column as a step only where one shows at a time, and never a section', () => {
    const now = at(follow(null, 7, list, false));
    expect(follow(now, 7, { ...list, column: 'details' }, false).do).toBe('replace');
    expect(follow(at(follow(null, 7, list, true)), 7, { ...list, column: 'details' }, true).do).toBe('push');
    expect(follow(now, 7, { ...list, section: 3 }, false).do).toBe('replace');
  });
  it('writes the open contribution in the address and keeps the rest of it', () => {
    expect(addressOf('https://x.invalid/proposals/7?a=1#b', 5)).toBe('https://x.invalid/proposals/7?a=1&item=5#b');
    expect(addressOf('https://x.invalid/proposals/7?item=5', null)).toBe('https://x.invalid/proposals/7');
  });
});

describe('a link opened before signing in', () => {
  it('keeps the contribution it points to', () => {
    const path = signInPath({ pathname: '/proposals/7', search: '?item=5&x=α', hash: '#c' });
    expect(safeAuthReturnTo(new URL(path, 'https://x.invalid').searchParams.get('returnTo'))).toBe(`/proposals/7?item=5&x=${encodeURIComponent('α')}#c`);
  });
});

describe('a proposal being written', () => {
  const draft = (form: number, at: number, edits: number | null = null) => ({ form, at, edits, fields: { question: `q${form}` } });
  it('is offered back by the next form, to the same member and for the same thing', () => {
    keepProposal(1, draft(10, 1)); keepProposal(1, draft(10, 2));
    expect(leftProposal<any>(1, 10, null)).toBeUndefined();
    expect(leftProposal<any>(1, 11, null)?.fields.question).toBe('q10');
    expect(leftProposal(2, 11, null)).toBeUndefined();
    expect(leftProposal(1, 11, 5)).toBeUndefined();
    dropProposal(1, 10);
    expect(store.size).toBe(0);
  });
  it('is not written over by another form', () => {
    keepProposal(1, draft(10, 1)); keepProposal(1, draft(11, 2));
    dropProposal(1, 11);
    expect(leftProposal<any>(1, 12, null)?.fields.question).toBe('q10');
    for (const n of [13, 14, 15, 16]) keepProposal(1, draft(n, n));
    expect(JSON.parse([...store.values()][0])).toHaveLength(3);
  });
});

describe('what the page decides by itself', () => {
  it('a final vote that was held again decided nothing', async () => {
    const { setAside } = await import('../../client/src/components/living/told');
    const all = [{ kind: 'change', cycle: 1, no: 1 }, { kind: 'final', cycle: 1, no: 2 }, { kind: 'final', cycle: 1, no: 3 }, { kind: 'final', cycle: 2, no: 5 }] as const;
    expect(all.map((e) => setAside(e, all))).toEqual([false, true, false, false]);
  });
  it('the author may delete only while nobody else took part', async () => {
    const { othersTookPart } = await import('../../client/src/components/living/told');
    const own = { authorId: 1, supportCount: 0, metooCount: 0 } as any;
    expect(othersTookPart({ cycle: 1, items: [] }, 1)).toBe(false);
    expect(othersTookPart({ cycle: 1, items: [own] }, 1)).toBe(false);
    expect(othersTookPart({ cycle: 1, items: [own, { ...own, authorId: 2 }] }, 1)).toBe(true);
    expect(othersTookPart({ cycle: 1, items: [{ ...own, supportCount: 1 }] }, 1)).toBe(true);
    expect(othersTookPart({ cycle: 2, items: [] }, 1)).toBe(true);
  });
  it('the words for support say when it really stops', async () => {
    expect(JSON.stringify(await import('../../client/src/components/living/lexicon'))).toContain('48 ώρες πριν το κλείδωμα');
  });
});
