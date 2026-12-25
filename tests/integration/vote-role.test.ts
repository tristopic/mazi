/**
 * Casting ballots the way a server does: as a database user that may touch
 * the ballots and cannot read who the members are. Everything that goes
 * through `voteDb` runs here as that user, so a query that needs a right it
 * does not have fails in the tests and not on the day of a vote.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDatabase } from '../helpers/database';
import { makeCommunity, removeCommunity, type TestCommunity } from '../helpers/living';
import { prepareVoteRole } from '../../server/voting/vote-role';

const user = `mazi_vote_test_${randomBytes(4).toString('hex')}`;
const urlWith = (password: string) => Object.assign(new URL(process.env.DATABASE_URL!), { username: user, password }).toString();
const url = urlWith('a pass/word@1');

describe.skipIf(!hasDatabase)('the voting database user', () => {
  let main: typeof import('../../server/db');
  let schema: typeof import('../../shared/schema');
  let storage: typeof import('../../server/storage');
  let c: TestCommunity;
  let proposalId: number;
  const token = () => randomBytes(32).toString('hex');
  const refused = (query: string) => expect(main.votePoolConn.query(query), query).rejects.toThrow(/permission denied/);

  beforeAll(async () => {
    process.env.VOTE_DATABASE_URL = url;
    // Two servers that start at the same moment.
    const made = await Promise.all([prepareVoteRole(process.env.DATABASE_URL!, url), prepareVoteRole(process.env.DATABASE_URL!, url)]);
    expect(made).toEqual([{ user, restricted: true }, { user, restricted: true }]);
    main = await import('../../server/db');
    schema = await import('../../shared/schema');
    storage = await import('../../server/storage');
    c = await makeCommunity(2);
    const [p] = await main.db.insert(schema.proposals).values({
      communityId: c.communityId, authorId: c.ids[0], question: 'Ψήφος από τον χρήστη της κάλπης', solution: 'x', status: 'voting', votingMode: 'anonymous',
    } as any).returning({ id: schema.proposals.id });
    proposalId = p.id;
  });

  afterAll(async () => {
    if (!main) return;
    if (proposalId) await main.db.delete(schema.proposals).where(eq(schema.proposals.id, proposalId));
    if (c) await removeCommunity(c);
    await main.votePoolConn.end();
    await main.db.execute(sql.raw(`DROP OWNED BY ${user}`));
    await main.db.execute(sql.raw(`DROP ROLE ${user}`));
  });

  it('casts, replaces and counts ballots, one behind the other', async () => {
    const { castAnonymousVoteWithChain, verifyChain } = await import('../../server/voting/vote-chain');
    expect((await main.votePoolConn.query('SELECT current_user AS u')).rows[0].u).toBe(user);
    const cast = (voteToken: string, choice: string, replace = false) => castAnonymousVoteWithChain({ proposalId, voteToken, choice, replace, database: main.voteDb });
    const first = token();
    await cast(first, 'yes');
    await Promise.all(Array.from({ length: 12 }, () => cast(token(), 'no')));
    await expect(cast(first, 'no')).rejects.toThrow();
    await cast(first, 'abstain', true);
    expect(await verifyChain(proposalId)).toMatchObject({ ok: true, total: 14 });
    const { rows } = await main.pool.query('SELECT choice, count(*)::int AS n FROM proposal_votes WHERE proposal_id = $1 AND superseded_by_id IS NULL GROUP BY 1 ORDER BY 1', [proposalId]);
    expect(rows).toEqual([{ choice: 'abstain', n: 1 }, { choice: 'no', n: 12 }]);
  });

  it('casts in an election of a living text while it is open, without reading the deliberation', async () => {
    const { makeText } = await import('../helpers/living');
    const id = await makeText(c);
    await main.db.update(schema.proposals).set({ status: 'voting' }).where(eq(schema.proposals.id, id));
    const hours = (from: number, to: number) => ({ opensAt: new Date(Date.now() + from * 3_600_000), closesAt: new Date(Date.now() + to * 3_600_000) });
    const row = { proposalId: id, kind: 'final' as const, cycle: 1, ballot: { questions: [] } as any, eligible: 2, membersUntil: new Date() };
    await main.db.insert(schema.deliberationElections).values([{ ...row, no: 1, ...hours(-2, -1) }, { ...row, no: 2, ...hours(-1, 1) }]);
    const cast = (election: number) => storage.proposalRepo.castAnonymousBallot(id, token(), `e${election}_1`, { election, replace: true, keep: true });
    await expect(cast(1)).rejects.toThrow(/voting phase/);
    expect(await cast(2)).toMatchObject({ choice: 'e2_1' });
    await refused('SELECT 1 FROM deliberation_elections');
    // A server that still runs the earlier code asks the function's first form.
    expect((await main.votePoolConn.query('SELECT public.lock_proposal_for_vote($1) AS status', [id])).rows).toEqual([{ status: 'voting' }]);
  });

  it('waits for a vote that is being closed, and is then refused', async () => {
    const { castAnonymousVoteWithChain } = await import('../../server/voting/vote-chain');
    const closing = await main.pool.connect();
    try {
      await closing.query('BEGIN');
      await closing.query("UPDATE proposals SET status = 'decided' WHERE id = $1", [proposalId]);
      let answered = false;
      const late = castAnonymousVoteWithChain({ proposalId, voteToken: token(), choice: 'yes', database: main.voteDb }).finally(() => { answered = true; });
      const outcome = expect(late).rejects.toThrow(/clos|voting/i);
      await new Promise((ok) => setTimeout(ok, 200));
      expect(answered).toBe(false);
      await closing.query('COMMIT');
      await outcome;
    } finally {
      closing.release();
    }
  });

  it('keeps the anonymous panel and its answers', async () => {
    const { surveyRepo, panelRepo } = storage;
    const [poll] = await main.db.insert(schema.surveyPolls).values({ title: 'x', topicTag: 'x', createdBy: c.ids[0], communityId: c.communityId, status: 'live' } as any).returning();
    const [item] = await main.db.insert(schema.surveyItems).values({ pollId: poll.id, position: 1, itemType: 'single', text: 'x' } as any).returning();
    const profile = { ageBand: '35-44', gender: 'female', region: 'EL30', education: 'tertiary', urbanity: 'urban', pastVote2023: 'other', benchmarks: {} };
    const hash = token();
    const p = await panelRepo.register(hash, 'test', profile);
    try {
      expect(await panelRepo.register(hash, 'test', profile)).toBeNull();
      expect((await panelRepo.findActiveByTokenHash(hash)).id).toBe(p.id);
      await panelRepo.touch(p.id);
      await panelRepo.replaceProfile(p.id, { ...profile, region: 'EL52' });
      expect((await panelRepo.getProfile(p.id)).region).toBe('EL52');
      await panelRepo.saveModuleAssignment(p.id, 1, []);
      await panelRepo.saveModuleAssignment(p.id, 1, [item.id]);
      expect(await panelRepo.getModuleAssignment(p.id, 1)).toEqual([item.id]);
      const response = await surveyRepo.startResponse({ pollId: poll.id, panelistId: p.id, orderSeed: 1, hostTopicTag: 'x' } as any);
      const code = token();
      expect(await surveyRepo.completeResponse(response.id, [{ itemId: item.id, value: 1, timeMs: 10 }], { completedAt: new Date(), durationMs: 10, qualityFlags: [], qualityPassed: true, claimCodeHash: code })).toBe(true);
      expect(await surveyRepo.completionStats(poll.id)).toEqual({ completed: 1, qualityPassed: 1 });
      expect(await surveyRepo.listCompletedRespondents(poll.id)).toHaveLength(1);
      expect(await surveyRepo.listAnswers([response.id])).toHaveLength(1);
      expect([await surveyRepo.burnClaimCode(poll.id, code), await surveyRepo.burnClaimCode(poll.id, code)]).toEqual([true, false]);
    } finally {
      await main.db.delete(schema.surveyPolls).where(eq(schema.surveyPolls.id, poll.id));
      await main.db.delete(schema.panelists).where(eq(schema.panelists.id, p.id));
    }
  });

  it('cannot read who the members are, change a proposal, or touch a ballot that was cast', async () => {
    for (const table of ['users', 'community_members', 'blind_sig_issuance', 'blind_sig_keys', 'panel_enrollments', 'user_consents', 'user_sessions']) await refused(`SELECT 1 FROM ${table} LIMIT 1`);
    await refused("UPDATE proposals SET status = 'voting'");
    await refused("UPDATE proposal_votes SET choice = 'yes'");
    await refused('DELETE FROM proposal_votes');
  });

  it('is given a new password when its own no longer works, and loses rights it should not have', async () => {
    await main.db.execute(sql.raw(`GRANT SELECT ON users TO ${user}`));
    const other = urlWith('another one');
    expect(await prepareVoteRole(process.env.DATABASE_URL!, other)).toEqual({ user, restricted: true });
    const client = new pg.Client({ connectionString: other });
    await client.connect();
    await expect(client.query('SELECT 1 FROM users LIMIT 1')).rejects.toThrow(/permission denied/);
    await client.end();
  });

  it('is the main user when no other is set', async () => {
    const own = new URL(process.env.DATABASE_URL!).username;
    expect(await prepareVoteRole(process.env.DATABASE_URL!, undefined)).toEqual({ user: own, restricted: false });
    expect(await prepareVoteRole(process.env.DATABASE_URL!, process.env.DATABASE_URL)).toEqual({ user: own, restricted: false });
  });
});
