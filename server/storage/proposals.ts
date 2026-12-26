/**
 * Proposal Repository
 *
 * Handles proposal lifecycle: CRUD, state transitions, LLM validation,
 * support/oppose voting, and category management.
 */

import { db, voteDb } from '../db';
import { dayOf } from '../utils/coarse-time';
import { proposals, proposalSupport, proposalVotes, proposalOptionSuggestions, communities, users, validationResults, blindSigIssuance, proposalAmendments, debateThreads, debateArguments, deliberations, type Proposal, type InsertProposal, type ProposalSupport, type ProposalVote } from '../../shared/schema';
import { createHash } from 'node:crypto';
import { eq, ne, or, and, asc, desc, getTableColumns, ilike, isNull, isNotNull, lt, sql, count, inArray, notInArray } from 'drizzle-orm';
import { isProposalState } from '../../shared/proposal-lifecycle';
import { refuseLiving } from './living-guard';
import { castProposalVoteWithChain, castAnonymousVoteWithChain, type VoteReceipt } from '../voting/vote-chain';

/**
 * The step a living text is in, for lists: null for every other proposal. The
 * outer id is written out, because in a query on one table drizzle leaves the
 * table's name off and `proposal_id = id` would then mean something else.
 */
export const livingStep = sql<number | null>`(SELECT d.step FROM deliberations d WHERE d.proposal_id = "proposals"."id")`;
const LISTED_TEXT = 600;
/** A proposal as lists read it. */
export type ListedProposal = Proposal & { livingStep: number | null };

export class ProposalRepository {

  /** Create a new proposal. */
  async createProposal(insertProposal: InsertProposal): Promise<Proposal> {
    const [proposal] = await db
      .insert(proposals)
      .values(insertProposal)
      .returning();
    return proposal;
  }

  /** Get a proposal by ID. */
  async getProposal(id: number): Promise<Proposal | undefined> {
    const [proposal] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, id));
    return proposal;
  }

  /** Get proposals for a community with optional filters. */
  async getProposals(communityId: number, filters?: { status?: string; category?: string }): Promise<ListedProposal[]> {
    const conditions = [eq(proposals.communityId, communityId)];
    if (filters?.status) {
      conditions.push(eq(proposals.status, filters.status));
    }
    if (filters?.category) {
      conditions.push(eq(proposals.category, filters.category));
    }
    return await db
      .select({ ...getTableColumns(proposals), livingStep })
      .from(proposals)
      .where(and(...conditions))
      .orderBy(desc(proposals.createdAt));
  }

  /** Update a proposal. */
  async updateProposal(id: number, updates: Partial<Proposal>): Promise<Proposal> {
    const [proposal] = await db
      .update(proposals)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(proposals.id, id))
      .returning();
    if (!proposal) throw new Error("Proposal not found");
    return proposal;
  }

  /** Change a draft. Undefined when it is no longer one: what was published stays as it was published. */
  async updateDraft(id: number, updates: Partial<Proposal>): Promise<Proposal | undefined> {
    const [proposal] = await db.update(proposals).set({ ...updates, updatedAt: new Date() })
      .where(and(eq(proposals.id, id), eq(proposals.status, 'draft'))).returning();
    return proposal;
  }

  /** Delete a proposal. Caller must enforce status/author rules. */
  async deleteProposal(id: number): Promise<void> {
    await db.delete(proposals).where(eq(proposals.id, id));
  }

  /** Transition proposal to a new state. */
  async transitionProposalState(id: number, newState: string): Promise<Proposal> {
    if (!isProposalState(newState)) {
      throw new Error(`Invalid proposal state: ${newState}`);
    }
    const [proposal] = await db
      .update(proposals)
      .set({ status: newState, updatedAt: new Date() })
      .where(eq(proposals.id, id))
      .returning();
    if (!proposal) throw new Error("Proposal not found");
    return proposal;
  }

  /**
   * Every proposal, newest first, for lists: long texts come as their
   * beginning, because a list with the statutes of forty communities in it
   * weighs megabytes. `search` looks in the whole title and text.
   */
  async getAllProposals(limit?: number, search?: string): Promise<ListedProposal[]> {
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const query = db
      .select({
        ...getTableColumns(proposals), livingStep,
        solution: sql<string>`left(${proposals.solution}, ${LISTED_TEXT})`,
        finalText: sql<string | null>`left(${proposals.finalText}, ${LISTED_TEXT})`,
      })
      .from(proposals)
      .where(pattern ? or(ilike(proposals.question, pattern), ilike(proposals.solution, pattern)) : undefined)
      .orderBy(desc(proposals.createdAt));
    if (limit) {
      query.limit(limit);
    }
    return await query;
  }

  /** What a community's page lists: no texts at all. */
  async listForSummary(communityId: number) {
    return db.select({
      id: proposals.id, question: proposals.question, status: proposals.status, livingStep, kind: proposals.kind, authorId: proposals.authorId, createdAt: proposals.createdAt,
    }).from(proposals).where(eq(proposals.communityId, communityId)).orderBy(desc(proposals.createdAt));
  }

  /** Search proposals by text. */
  async searchProposals(query: string, limit = 10): Promise<Proposal[]> {
    return await db
      .select()
      .from(proposals)
      .where(ilike(proposals.question, `%${query}%`))
      .limit(limit)
      .orderBy(desc(proposals.createdAt));
  }

  /** A member supports or opposes a proposal: one of the two, the last one they said. */
  async setProposalSupport(proposalId: number, userId: number, type: 'support' | 'oppose'): Promise<void> {
    await refuseLiving(proposalId);
    await db.transaction(async (tx) => {
      await tx.delete(proposalSupport).where(and(eq(proposalSupport.proposalId, proposalId), eq(proposalSupport.userId, userId), ne(proposalSupport.type, type)));
      await tx.insert(proposalSupport).values({ proposalId, userId, type }).onConflictDoNothing();
    });
  }

  /** Get proposal support counts. */
  async getProposalSupport(proposalId: number, userId?: number): Promise<{ support: number; oppose: number; userVote?: string }> {
    const supports = await db
      .select({ count: count() })
      .from(proposalSupport)
      .where(and(
        eq(proposalSupport.proposalId, proposalId),
        eq(proposalSupport.type, 'support')
      ));
    
    const opposes = await db
      .select({ count: count() })
      .from(proposalSupport)
      .where(and(
        eq(proposalSupport.proposalId, proposalId),
        eq(proposalSupport.type, 'oppose')
      ));

    const result: { support: number; oppose: number; userVote?: string } = {
      support: supports[0]?.count || 0,
      oppose: opposes[0]?.count || 0
    };

    if (userId) {
      const [userVote] = await db
        .select()
        .from(proposalSupport)
        .where(and(
          eq(proposalSupport.proposalId, proposalId),
          eq(proposalSupport.userId, userId)
        ));
      if (userVote) {
        result.userVote = userVote.type;
      }
    }

    return result;
  }

  /**
   * Cast a final ratification vote. Append-only: re-voting inserts a new row
   * and supersedes the prior one via the hash-chain helper.
   */
  async castProposalVote(proposalId: number, userId: number, choice: string): Promise<ProposalVote & { receipt: VoteReceipt }> {
    return await castProposalVoteWithChain({ proposalId, userId, choice });
  }

  /** Get the user's current (non-superseded) vote on a proposal. */
  async getUserProposalVote(proposalId: number, userId: number): Promise<ProposalVote | undefined> {
    const [vote] = await db
      .select()
      .from(proposalVotes)
      .where(and(
        eq(proposalVotes.proposalId, proposalId),
        eq(proposalVotes.userId, userId),
        isNull(proposalVotes.supersededById),
      ));
    return vote;
  }

  /** Get proposal vote results. */
  async getProposalVoteResults(proposalId: number): Promise<{
    yes: number;
    no: number;
    abstain: number;
    total: number;
    participants: number;
    participationPct: number;
    passes: boolean;
    meetsQuorum: boolean;
    minParticipationPct: number;
  }> {
    const { communityMembers, communities } = await import('../../shared/schema');

    const proposal = await this.getProposal(proposalId);
    if (!proposal) {
      return {
        yes: 0, no: 0, abstain: 0, total: 0,
        participants: 0, participationPct: 0,
        passes: false, meetsQuorum: false, minParticipationPct: 0,
      };
    }

    const tallies = await db
      .select({ choice: proposalVotes.choice, count: count() })
      .from(proposalVotes)
      .where(and(
        eq(proposalVotes.proposalId, proposalId),
        isNull(proposalVotes.supersededById),
      ))
      .groupBy(proposalVotes.choice);

    const yes = tallies.find(t => t.choice === 'yes')?.count ?? 0;
    const no = tallies.find(t => t.choice === 'no')?.count ?? 0;
    const abstain = tallies.find(t => t.choice === 'abstain')?.count ?? 0;
    const total = yes + no + abstain;

    const [community] = await db
      .select({ minParticipationPct: communities.minParticipationPct })
      .from(communities)
      .where(eq(communities.id, proposal.communityId));
    // Stored as a percentage (0–100); compared and returned as a share.
    const minParticipationPct = Number(community?.minParticipationPct ?? 0) / 100;

    const [memberRow] = await db
      .select({ count: count() })
      .from(communityMembers)
      .where(eq(communityMembers.communityId, proposal.communityId));
    const memberCount = memberRow?.count ?? 0;

    const participants = total;
    const participationPct = memberCount > 0 ? participants / memberCount : 0;
    const meetsQuorum = participationPct >= minParticipationPct;
    const passes = meetsQuorum && (yes + no) > 0 && yes > no;

    return {
      yes, no, abstain, total,
      participants, participationPct,
      passes, meetsQuorum, minParticipationPct,
    };
  }

  /** The newest proposals that are neither drafts nor archived, with community and author names: the feed's proposal cards. */
  async recentPublic(limit: number) {
    return db.select({
      id: proposals.id,
      question: proposals.question,
      solution: proposals.solution,
      status: proposals.status,
      livingStep,
      kind: proposals.kind,
      thumbnailKey: proposals.thumbnailKey,
      createdAt: proposals.createdAt,
      communityId: proposals.communityId,
      communityName: communities.name,
      authorName: users.name,
    })
      .from(proposals)
      .innerJoin(communities, eq(proposals.communityId, communities.id))
      .innerJoin(users, eq(proposals.authorId, users.id))
      .where(notInArray(proposals.status, ['draft', 'archived']))
      .orderBy(desc(proposals.createdAt))
      .limit(limit);
  }

  /** Which community each of these proposals belongs to, and its status. */
  async getCommunityLinks(proposalIds: number[]): Promise<Array<{ id: number; communityId: number; status: string }>> {
    if (proposalIds.length === 0) return [];
    return db
      .select({ id: proposals.id, communityId: proposals.communityId, status: proposals.status })
      .from(proposals)
      .where(inArray(proposals.id, proposalIds));
  }

  /** Drafts are private to their author; everything else is shared. */
  private visibleTo(viewerId: number | undefined) {
    return viewerId
      ? or(ne(proposals.status, 'draft'), eq(proposals.authorId, viewerId))
      : ne(proposals.status, 'draft');
  }

  /** The proposals of these communities this viewer may see, newest first: the directory's teasers. */
  async listForCommunities(communityIds: number[], viewerId?: number) {
    if (communityIds.length === 0) return [];
    return db
      .select({
        id: proposals.id,
        communityId: proposals.communityId,
        question: proposals.question,
        status: proposals.status,
        createdAt: proposals.createdAt,
      })
      .from(proposals)
      .where(and(inArray(proposals.communityId, communityIds), this.visibleTo(viewerId)))
      .orderBy(desc(proposals.createdAt));
  }

  /** How many proposals this viewer may see in each of these communities. */
  async countByCommunity(communityIds: number[], viewerId?: number): Promise<Map<number, number>> {
    if (communityIds.length === 0) return new Map();
    const rows = await db
      .select({ communityId: proposals.communityId, count: sql<number>`cast(count(*) as int)` })
      .from(proposals)
      .where(and(inArray(proposals.communityId, communityIds), this.visibleTo(viewerId)))
      .groupBy(proposals.communityId);
    return new Map(rows.map((r) => [r.communityId, r.count]));
  }

  /** Distinct supporters of each of these proposals. Proposals nobody supports are absent. */
  async supporterCounts(proposalIds: number[]): Promise<Map<number, number>> {
    if (proposalIds.length === 0) return new Map();
    const rows = await db
      .select({
        proposalId: proposalSupport.proposalId,
        supporters: sql<number>`cast(count(distinct ${proposalSupport.userId}) as int)`,
      })
      .from(proposalSupport)
      .where(and(eq(proposalSupport.type, 'support'), inArray(proposalSupport.proposalId, proposalIds)))
      .groupBy(proposalSupport.proposalId);
    return new Map(rows.map((r) => [r.proposalId, r.supporters]));
  }

  /** Keep the validator's full verdict for the audit trail. */
  async recordValidation(result: { proposalId: number; score: number; feedback: string; details: unknown; category: string }): Promise<void> {
    await db.insert(validationResults).values({
      proposalId: result.proposalId,
      score: Math.round(result.score),
      feedback: result.feedback,
      details: result.details as any,
      category: result.category,
    });
  }

  /**
   * Record that this member drew their one blind signature for this proposal
   * and sign in the same transaction, so a failed signature leaves no record
   * and the member can ask again.
   *
   * The same request asked twice gets the same answer: a phone that lost the
   * first one still gets its ballot. A different second request is refused
   * with null: one member, one ballot.
   *
   * Only the day is kept: the exact time, next to that of the ballots, would
   * tell which one is theirs.
   *
   * `sign` must not touch the database: it runs while the transaction holds
   * a connection, and waiting for a second one is how the pool ran dry.
   */
  async issueBlindSignature(proposalId: number, userId: number, blinded: string, sign: () => string | Promise<string>, round = 1): Promise<string | null> {
    const requestHash = createHash('sha256').update(blinded).digest('hex');
    return db.transaction(async (tx) => {
      const [first] = await tx.insert(blindSigIssuance).values({ proposalId, userId, round, requestHash, issuedAt: dayOf(new Date()) }).onConflictDoNothing().returning({ id: blindSigIssuance.id });
      if (!first) {
        const [before] = await tx.select({ requestHash: blindSigIssuance.requestHash }).from(blindSigIssuance)
          .where(and(eq(blindSigIssuance.proposalId, proposalId), eq(blindSigIssuance.round, round), eq(blindSigIssuance.userId, userId)));
        if (before?.requestHash !== requestHash) return null;
      }
      return sign();
    });
  }

  /**
   * Cast an anonymous ballot on the vote connection: a database role that
   * cannot read identity tables when VOTE_DATABASE_URL is set.
   */
  async castAnonymousBallot(proposalId: number, voteToken: string, choice: string, options: { replace?: boolean; election?: number; keep?: boolean; now?: Date } = {}) {
    return castAnonymousVoteWithChain({ proposalId, voteToken, choice, ...options, database: voteDb });
  }

  /** Whether a ballot with this row hash is in the proposal's chain. Never the choice. */
  async findBallotByRowHash(proposalId: number, rowHash: string): Promise<{ castAt: Date | null } | undefined> {
    const [row] = await db
      .select({ castAt: proposalVotes.castAt })
      .from(proposalVotes)
      .where(and(eq(proposalVotes.proposalId, proposalId), eq(proposalVotes.rowHash, rowHash)))
      .limit(1);
    return row || undefined;
  }

  /** Whether a ballot cast with this token is in the proposal's chain. Never the choice. */
  async findBallotByToken(proposalId: number, voteToken: string): Promise<{ castAt: Date | null; rowHash: string | null } | undefined> {
    const [row] = await db
      .select({ castAt: proposalVotes.castAt, rowHash: proposalVotes.rowHash })
      .from(proposalVotes)
      .where(and(eq(proposalVotes.proposalId, proposalId), eq(proposalVotes.voteToken, voteToken)))
      .orderBy(desc(proposalVotes.id))
      .limit(1);
    return row || undefined;
  }

  /**
   * How much other people have put into this proposal: amendments, signals,
   * ballots and debate. Zero across the board means it is still only its
   * author's and may be deleted.
   */
  async engagement(proposalId: number): Promise<{ amendments: number; support: number; votes: number; debate: number }> {
    const countIn = async (table: any, column: any) => {
      const [row] = await db.select({ c: count() }).from(table).where(eq(column, proposalId));
      return row?.c ?? 0;
    };
    const [amendments, support, votes, threads, args] = await Promise.all([
      countIn(proposalAmendments, proposalAmendments.proposalId),
      countIn(proposalSupport, proposalSupport.proposalId),
      countIn(proposalVotes, proposalVotes.proposalId),
      countIn(debateThreads, debateThreads.proposalId),
      countIn(debateArguments, debateArguments.proposalId),
    ]);
    return { amendments, support, votes, debate: threads + args };
  }

  /**
   * Whether anyone has begun to vote: a ballot recorded, or an anonymous
   * ballot signed and waiting out its delay.
   */
  async votingHasBegun(proposalId: number): Promise<boolean> {
    const [[votes], [issued]] = await Promise.all([
      db.select({ c: count() }).from(proposalVotes).where(eq(proposalVotes.proposalId, proposalId)),
      db.select({ c: count() }).from(blindSigIssuance).where(eq(blindSigIssuance.proposalId, proposalId)),
    ]);
    return (votes?.c ?? 0) + (issued?.c ?? 0) > 0;
  }

  /**
   * Record a validation verdict and move the proposal out of review, in one
   * transaction. The move is conditional on the proposal still being in
   * review: if another writer routed it meanwhile, nothing is written and
   * the result is null.
   */
  async applyValidation(
    proposalId: number,
    result: { score: number; feedback: string; details: unknown; category: string },
    move: { status: string; phaseDeadline: Date | null; llmValidationRound: number },
  ): Promise<{ validationId: number } | null> {
    return db.transaction(async (tx) => {
      const advanced = await tx
        .update(proposals)
        .set({
          status: move.status,
          phaseDeadline: move.phaseDeadline,
          llmScore: String(result.score),
          llmFeedback: result.feedback,
          llmValidatedAt: new Date(),
          llmValidationRound: move.llmValidationRound,
          updatedAt: new Date(),
        })
        .where(and(eq(proposals.id, proposalId), eq(proposals.status, 'review')))
        .returning({ id: proposals.id });
      if (advanced.length === 0) return null;
      const [persisted] = await tx.insert(validationResults).values({
        proposalId,
        score: Math.round(result.score),
        feedback: result.feedback,
        details: result.details as any,
        category: result.category,
      }).returning({ id: validationResults.id });
      return { validationId: persisted.id };
    });
  }

  /**
   * What a community has decided, oldest decision first: the order its rules
   * were made in. A living text that is in another round counts with what an
   * earlier round adopted, which stays in force meanwhile.
   */
  async listDecided(communityId: number): Promise<Proposal[]> {
    return db.select().from(proposals)
      .where(and(eq(proposals.communityId, communityId), or(
        eq(proposals.status, 'decided'),
        inArray(proposals.id, db.select({ id: deliberations.proposalId }).from(deliberations)
          .where(and(eq(deliberations.communityId, communityId), isNotNull(deliberations.kept)))),
      )))
      .orderBy(asc(proposals.updatedAt), asc(proposals.id));
  }

  /** A proposal's community and that community's content visibility, in one read. */
  async getVisibilityScope(proposalId: number): Promise<{ communityId: number; contentVisibility: string | null; status: string; authorId: number } | undefined> {
    const [row] = await db
      .select({ communityId: proposals.communityId, status: proposals.status, authorId: proposals.authorId, contentVisibility: communities.contentVisibility })
      .from(proposals)
      .innerJoin(communities, eq(proposals.communityId, communities.id))
      .where(eq(proposals.id, proposalId));
    return row || undefined;
  }

  // ── options collected for an election or a poll ────────────────────────

  /** The entries on the list, in the order they were added. */
  async listActiveOptions(proposalId: number) {
    return db
      .select({
        id: proposalOptionSuggestions.id,
        label: proposalOptionSuggestions.label,
        userId: proposalOptionSuggestions.userId,
        nomineeUserId: proposalOptionSuggestions.nomineeUserId,
        createdAt: proposalOptionSuggestions.createdAt,
      })
      .from(proposalOptionSuggestions)
      .where(and(eq(proposalOptionSuggestions.proposalId, proposalId), isNull(proposalOptionSuggestions.removedAt)))
      .orderBy(asc(proposalOptionSuggestions.createdAt), asc(proposalOptionSuggestions.id));
  }

  /** Add an entry. A duplicate label or a second candidacy violates a unique index. */
  async addOption(values: { proposalId: number; userId: number; nomineeUserId: number | null; label: string }) {
    const [row] = await db.insert(proposalOptionSuggestions).values(values).returning();
    return row;
  }

  async getActiveOption(proposalId: number, optionId: number) {
    const [row] = await db.select().from(proposalOptionSuggestions)
      .where(and(
        eq(proposalOptionSuggestions.id, optionId),
        eq(proposalOptionSuggestions.proposalId, proposalId),
        isNull(proposalOptionSuggestions.removedAt),
      ));
    return row || undefined;
  }

  /** Take an entry off the list, keeping the record of who removed it. */
  async removeOption(optionId: number, removedBy: number): Promise<void> {
    await db.update(proposalOptionSuggestions)
      .set({ removedAt: new Date(), removedBy })
      .where(eq(proposalOptionSuggestions.id, optionId));
  }

  /** Proposals in a timed phase whose deadline has passed. */
  async listPastDeadline(now: Date): Promise<Proposal[]> {
    return db.select().from(proposals).where(and(
      inArray(proposals.status, ['author_review', 'community_signal', 'final_review', 'voting']),
      isNotNull(proposals.phaseDeadline),
      lt(proposals.phaseDeadline, now),
      // A living text keeps its own time (server/living/clock.ts).
      ne(proposals.track, 'living'),
    ));
  }

  /** Proposals still in review that nothing has touched since `cutoff`. */
  async listStalledInReview(cutoff: Date): Promise<Proposal[]> {
    return db.select().from(proposals).where(and(eq(proposals.status, 'review'), lt(proposals.updatedAt, cutoff)));
  }
}
