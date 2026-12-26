/**
 * What the author rejected and the members support goes to the vote of all
 * members: no drawn body, no AI. On the real database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { hasDatabase } from '../helpers/database';
import { makeCommunity, removeCommunity, type TestCommunity } from '../helpers/living';
import { adoptedText, encodeArticleChoice, tallyArticleBallot, type ArticleBallot } from '../../shared/article-ballot';

describe.skipIf(!hasDatabase)('amendments the author rejected', () => {
  let c: TestCommunity;
  let S: typeof import('../../server/storage');
  let M: typeof import('../../server/utils/ai-merger');
  let schema: typeof import('../../shared/schema');
  let db: typeof import('../../server/db')['db'];

  beforeAll(async () => {
    ({ db } = await import('../../server/db'));
    schema = await import('../../shared/schema');
    S = await import('../../server/storage');
    M = await import('../../server/utils/ai-merger');
    c = await makeCommunity(6);
  });
  afterAll(async () => { if (c) await removeCommunity(c); });

  const mode = (synthesisMode: string) => db.update(schema.communities).set({ synthesisMode } as any).where(eq(schema.communities.id, c.communityId));
  type Amendment = { type?: string; text: string; decision?: string | null; votes?: [number, number]; support?: [number, number]; articleRef?: string };
  /** A proposal with amendments, through the end of co-drafting; what the ballot will ask. */
  const ballotOf = async (kind: string, solution: string, amendments: Amendment[]) => {
    const [p] = await db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Τι κάνουμε με την αυλή;', solution, kind, track: 'deliberation', status: 'final_review' } as any).returning({ id: schema.proposals.id });
    const ids: number[] = [];
    for (const a of amendments) {
      const [row] = await db.insert(schema.proposalAmendments).values({
        proposalId: p.id, authorId: c.ids[1], type: a.type ?? 'addition', text: a.text, articleRef: a.articleRef ?? null,
        authorDecision: a.decision === undefined ? 'rejected' : a.decision, rejectionUpvotes: a.votes?.[0] ?? 0, rejectionDownvotes: a.votes?.[1] ?? 0,
        upvotes: a.support?.[0] ?? 0, downvotes: a.support?.[1] ?? 0,
      } as any).returning({ id: schema.proposalAmendments.id });
      ids.push(row.id);
    }
    await M.prepareFinalReview(p.id);
    const options = await M.buildBallotOptions(p.id);
    const row = (await S.proposalRepo.getProposal(p.id))!;
    return { id: p.id, ids, options, text: row.finalText!, ballot: row.articleBallot as ArticleBallot | null };
  };

  it('become a question each under the text when enough members support them', async () => {
    await mode('vote');
    const x = await ballotOf('decision', 'Η αυλή ανοίγει για όλους.', [
      { text: 'Να μπουν παγκάκια.', decision: 'accepted' },
      { text: 'Να κλείνει στις δέκα.', votes: [3, 0] },
      { text: 'Να μπει κάγκελο.', votes: [2, 0] }, // two voices are not enough
      { text: 'Να γίνει πάρκινγκ.', votes: [3, 2] },
    ]);
    expect(x.options).toBeNull();
    expect(x.text).toContain('παγκάκια');
    expect(x.text).not.toMatch(/δέκα|κάγκελο|πάρκινγκ/);
    expect(x.ballot).toMatchObject({ amendments: true, articles: [{ counterIds: [x.ids[1]], versions: ['Να κλείνει στις δέκα.'] }] });
    // The text can pass with the amendment and without it.
    const said = (whole: 'yes' | 'no', a: 0 | 'no') => encodeArticleChoice(x.ballot!, { whole, articles: [a] });
    const outcome = (votes: Record<string, number>) => {
      const { articles } = tallyArticleBallot(x.ballot!, votes, 'simple');
      for (const r of articles) r.adopted = r.passes;
      return adoptedText(x.ballot!, articles);
    };
    expect(outcome({ [said('yes', 0)]: 3, [said('yes', 'no')]: 1 })).toMatch(/παγκάκια[\s\S]*Προσθήκη που ενέκριναν τα μέλη .*δέκα/);
    expect(outcome({ [said('yes', 0)]: 1, [said('yes', 'no')]: 3 })).toMatch(/παγκάκια(?![\s\S]*δέκα)/);
  });

  it('stand as another version of their article in a statute', async () => {
    await mode('vote');
    const x = await ballotOf('statute', 'Άρθρο 1 - Επωνυμία\nMazi.\n\nΆρθρο 2 - Έδρα\nΑθήνα.', [
      { type: 'improvement', text: 'Πειραιάς.', votes: [4, 0], articleRef: '2' },
    ]);
    expect(x.ballot!.amendments).toBeFalsy();
    expect(x.ballot!.articles.map((a) => a.versions.length)).toEqual([1, 2]);
    expect(x.ballot!.articles[1].versions[0]).not.toContain('Πειραιάς');
    expect(x.ballot!.articles[1].versions[1]).toContain('Πειραιάς');
    expect(x.text).not.toContain('Πειραιάς');
  });

  it('leave an ordinary vote when nobody asks for them', async () => {
    await mode('vote');
    const x = await ballotOf('decision', 'Η αυλή ανοίγει για όλους.', [{ text: 'Να κλείνει στις δέκα.' }]);
    expect(x).toMatchObject({ options: null, ballot: null });
    await expect(M.refineFinalText(x.id, 'Πιο σύντομο')).rejects.toThrow();
  });

  it('go the way that was set when the co-drafting opened', async () => {
    const { transitionProposal } = await import('../../server/utils/proposal-state-machine');
    const { shouldDrawSynthesisJury } = await import('../../server/utils/amendment-processor');
    const [p] = await db.insert(schema.proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Τι κάνουμε με την αυλή;', solution: 'Η αυλή ανοίγει.', kind: 'decision', track: 'deliberation', status: 'review' } as any).returning();
    await mode('vote');
    const open = await transitionProposal(p, 'community_signal');
    expect(open.synthesisMode).toBe('vote');
    await db.insert(schema.proposalAmendments).values({ proposalId: p.id, authorId: c.ids[1], type: 'addition', text: 'Να κλείνει στις δέκα.', authorDecision: 'rejected', rejectionUpvotes: 4 } as any);
    await mode('sortition');
    expect(await shouldDrawSynthesisJury(open)).toBe(false);
    expect(await shouldDrawSynthesisJury({ ...open, synthesisMode: null })).toBe(true);
    await M.prepareFinalReview(p.id); await M.buildBallotOptions(p.id);
    expect((await S.proposalRepo.getProposal(p.id))!.articleBallot).toMatchObject({ amendments: true });
  });

  it('are taken up as before where the community chose otherwise', async () => {
    await mode('ai');
    const x = await ballotOf('decision', 'Η αυλή ανοίγει για όλους.', [{ text: 'Να κλείνει στις δέκα.', votes: [3, 0], support: [5, 0] }]);
    expect(x).toMatchObject({ options: null, ballot: null });
  });
});
