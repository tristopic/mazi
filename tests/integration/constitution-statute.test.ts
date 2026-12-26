/**
 * Constitution: the statute in force.
 *
 * Approved statutes written in articles read as one statute: each article
 * in the wording of the latest decision that adopted it, in article order,
 * with the decision it comes from. Every other decision stays in the list.
 * The layout is pure; the database behind buildConstitution is not touched.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../server/db', () => ({ db: {} }));
vi.mock('../../server/utils/community-visibility', () => ({ canViewCommunityContentById: async () => true }));
vi.mock('../../server/utils/constitution-ai', () => ({
  aiAvailable: () => false, ensureArticles: () => {}, getCachedArticles: async () => new Map(), pendingCount: () => 0,
}));

const { layout } = await import('../../server/utils/constitution');
type Doc = Parameters<typeof layout>[0];

function doc(decisions: Doc['decisions']): Doc {
  return {
    communityId: 1, communityName: 'Δοκιμή', description: null, lang: 'el',
    articles: [{ title: 'Διακυβέρνηση', body: '…' }],
    decisions, ai: null, fingerprint: '', generatedAt: new Date(0).toISOString(),
  };
}

const decision = (proposalId: number, kind: 'statute' | 'decision', text: string, date: string) => ({
  proposalId, kind, question: `Πρόταση ${proposalId}`, text, result: 'Ναι 3', participation: '3', date,
});

describe('constitution — the statute in force', () => {
  it('takes each article from the latest decision that adopted it', () => {
    const l = layout(doc([
      decision(1, 'statute', 'ΚΑΤΑΣΤΑΤΙΚΟ\n\nΆρθρο 1 - Επωνυμία\nMazi.\n\nΆρθρο 2 - Σκοπός\nΗ δημοκρατία.', '2026-01-01'),
      decision(2, 'decision', 'Να γίνει γιορτή.', '2026-02-01'),
      decision(3, 'statute', 'Άρθρο 2 - Σκοπός\nΗ άμεση δημοκρατία.\n\nΆρθρο 10 - Πόροι\nΣυνδρομές.', '2026-03-01'),
    ]), 'raw');

    expect(l.parts.map((p) => p.heading)).toEqual(['Μέρος Α — Κανόνες', 'Μέρος Β — Καταστατικό', 'Μέρος Γ — Αποφάσεις']);
    const statute = l.parts[1].blocks;
    expect(statute.map((b) => b.heading)).toEqual(['Άρθρο 1 - Επωνυμία', 'Άρθρο 2 - Σκοπός', 'Άρθρο 10 - Πόροι']);
    expect(statute.map((b) => b.body)).toEqual(['Mazi.', 'Η άμεση δημοκρατία.', 'Συνδρομές.']);
    expect(statute.map((b) => b.proposalId)).toEqual([1, 3, 3]);
    expect(l.parts[2].blocks.map((b) => b.proposalId)).toEqual([2]);
  });

  describe('two texts written together at the same time', () => {
    const law = (two: string, three = 'Άρθρο 3 - Μέλη\nΌλοι.') => `Άρθρο 1 - Επωνυμία\nMazi.\n\nΆρθρο 2 - Σκοπός\n${two}\n\n${three}`.trim();
    const living = (id: number, start: string, text: string, opened: string, date: string) => ({ ...decision(id, 'statute', text, date), base: { text: start, at: opened } });
    const inForce = (...decisions: any[]) => layout(doc(decisions), 'raw').parts[1].blocks.map((b) => [b.proposalId, b.body]);
    const first = decision(1, 'statute', law('Η δημοκρατία.'), '2026-01-01');

    it('keep what each of them changed', () => {
      expect(inForce(
        first,
        living(2, law('Η δημοκρατία.'), law('Η άμεση δημοκρατία.'), '2026-02-01', '2026-03-01'),
        // Opened before the one above ended, on the same old wording, about article 3 only.
        living(3, law('Η δημοκρατία.'), law('Η  δημοκρατία.', 'Άρθρο 3 - Μέλη\nΌσοι θέλουν.'), '2026-02-15', '2026-03-10'),
      )).toEqual([[1, 'Mazi.'], [2, 'Η άμεση δημοκρατία.'], [3, 'Όσοι θέλουν.']]);
    });

    it('take back an earlier change only when their author wrote so', () => {
      expect(inForce(
        first,
        living(2, law('Η δημοκρατία.'), law('Η άμεση δημοκρατία.'), '2026-02-01', '2026-03-01'),
        living(3, law('Η δημοκρατία.'), law('Η δημοκρατία.'), '2026-04-01', '2026-05-01'),
      )[1]).toEqual([3, 'Η δημοκρατία.']);
    });

    it('take out an article only when they had it and left it out', () => {
      const part = 'Άρθρο 2 - Σκοπός\nΗ δημοκρατία.\n\nΆρθρο 4 - Πόροι\nΣυνδρομές.';
      expect(inForce(first, living(2, part, part, '2026-02-01', '2026-03-01')).map(([id]) => id)).toEqual([1, 1, 1, 2]);
      expect(inForce(first, living(2, law('Η δημοκρατία.'), law('Η δημοκρατία.', ''), '2026-02-01', '2026-03-01'))).toEqual([[1, 'Mazi.'], [1, 'Η δημοκρατία.']]);
    });
  });

  it('stays a plain list of decisions when no statute is written in articles', () => {
    const l = layout(doc([
      decision(1, 'statute', 'Τροποποιείται η έδρα σε Πειραιά.', '2026-01-01'),
      decision(2, 'decision', 'Να γίνει γιορτή.', '2026-02-01'),
    ]), 'raw');
    expect(l.parts.map((p) => p.heading)).toEqual(['Μέρος Α — Κανόνες', 'Μέρος Β — Αποφάσεις']);
    expect(l.parts[1].blocks.map((b) => b.proposalId)).toEqual([1, 2]);
  });
});
