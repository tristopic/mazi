/**
 * Deliberation Repository
 *
 * The tables of a «ζωντανό κείμενο» deliberation (migration 0074).
 *
 * Every write goes through `withLock`: it locks the deliberation's row, so
 * two members acting on the same text are taken one after the other and each
 * sees what the one before did. Inside, `DeliberationTx` offers the reads
 * and writes; what they mean (when 3 days start, what enters the text) is
 * decided in server/living/engine.ts, which never touches the database
 * itself.
 */
import { and, asc, count, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '../db';
import { verifyChain } from '../voting/vote-chain';
import {
  blindSigIssuance, communityMembers, deliberationArguments, deliberationBlockRevisions, deliberationBlocks, deliberationChecks, deliberationComments,
  deliberationElections, deliberationEvents, deliberationFlags, deliberationItemRevisions, deliberationItems, deliberationMarks,
  deliberationOpinions, deliberationSolutions, deliberationSourceChallenges, deliberationSources, deliberationSupports, deliberationVersions,
  deliberations, proposalVotes, proposals, users,
  type Deliberation, type DeliberationBlock, type DeliberationCheck, type DeliberationComment, type DeliberationElection, type DeliberationItem,
  type MarkKind, type MarkTarget,
} from '../../shared/schema';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ItemPatch = Partial<typeof deliberationItems.$inferInsert>;
export type NewItem = typeof deliberationItems.$inferInsert;

/**
 * Whether the member in `userId` is one now: in the community, and not
 * banned or erased. Supports and objections of others stay in the record and
 * count for nothing.
 */
const present = (userId: SQL | AnyPgColumn, communityId: number) => sql`EXISTS (
  SELECT 1 FROM community_members pm JOIN users pu ON pu.id = pm.user_id
  WHERE pm.user_id = ${userId} AND pm.community_id = ${communityId} AND coalesce(pu.account_status, 'active') NOT IN ('banned', 'erased'))`;

const openObjection = and(eq(deliberationItems.type, 'objection'), isNull(deliberationItems.withdrawnAt));

/** One locked deliberation. `d` is its row, kept in step with every patch. */
export class DeliberationTx {
  constructor(private readonly tx: Tx, public d: Deliberation, public now: Date) {}

  get id(): number { return this.d.proposalId; }

  async patch(values: Partial<typeof deliberations.$inferInsert>): Promise<void> {
    const [row] = await this.tx.update(deliberations).set(values).where(eq(deliberations.proposalId, this.id)).returning();
    this.d = row;
  }

  /** The text its author last saved. The row is locked: from here until publication nobody can change it. */
  async draftText(): Promise<string> {
    const [row] = await this.tx.select({ text: proposals.solution }).from(proposals).where(eq(proposals.id, this.id)).for('update');
    return row?.text ?? '';
  }

  /** As in the repository, under the lock, and with no ballot arriving meanwhile. */
  async votingRecorded(): Promise<boolean> {
    await this.tx.execute(sql`SELECT id FROM proposals WHERE id = ${this.id} FOR UPDATE`);
    return votingRecorded(this.tx, this.id);
  }

  async othersInvolved(authorId: number): Promise<number> { return othersInvolved(this.tx, this.id, authorId); }

  /** The proposal this deliberation belongs to: what lists and feeds read. */
  async setProposal(values: Partial<Pick<typeof proposals.$inferInsert, 'status' | 'phaseDeadline' | 'finalText' | 'winningOption'>>): Promise<void> {
    await this.tx.update(proposals).set({ ...values, updatedAt: this.now }).where(eq(proposals.id, this.id));
  }

  async event(type: string, e: { actorId?: number | null; itemId?: number | null; blockId?: number | null; data?: Record<string, unknown> } = {}): Promise<void> {
    await this.tx.insert(deliberationEvents).values({ proposalId: this.id, type, createdAt: this.now, ...e });
  }

  /** The next number of a kind of code; safe because the row is locked. */
  async nextNumber(seq: 'improvementSeq' | 'objectionSeq' | 'questionSeq' | 'sourceSeq' | 'commentSeq'): Promise<number> {
    await this.patch({ [seq]: this.d[seq] + 1 });
    return this.d[seq];
  }

  // ── text ───────────────────────────────────────────────────────────────

  async insertBlocks(rows: Omit<typeof deliberationBlocks.$inferInsert, 'proposalId' | 'cycle'>[], version: { major: number; minor: number }): Promise<void> {
    for (let i = 0; i < rows.length; i += 500) {
      const made = await this.tx.insert(deliberationBlocks)
        .values(rows.slice(i, i + 500).map((r) => ({ ...r, proposalId: this.id, cycle: this.d.cycle })))
        .returning({ id: deliberationBlocks.id, text: deliberationBlocks.text });
      await this.tx.insert(deliberationBlockRevisions).values(made.map((b) => ({ blockId: b.id, rev: 1, text: b.text, ...version, createdAt: this.now })));
    }
  }

  async blocks(): Promise<DeliberationBlock[]> {
    return this.tx.select().from(deliberationBlocks)
      .where(and(eq(deliberationBlocks.proposalId, this.id), eq(deliberationBlocks.cycle, this.d.cycle)))
      .orderBy(asc(deliberationBlocks.position));
  }

  async block(id: number): Promise<DeliberationBlock | undefined> {
    const [row] = await this.tx.select().from(deliberationBlocks)
      .where(and(eq(deliberationBlocks.id, id), eq(deliberationBlocks.proposalId, this.id), eq(deliberationBlocks.cycle, this.d.cycle)));
    return row;
  }

  async blockText(blockId: number, rev: number): Promise<string | undefined> {
    const [row] = await this.tx.select({ text: deliberationBlockRevisions.text }).from(deliberationBlockRevisions)
      .where(and(eq(deliberationBlockRevisions.blockId, blockId), eq(deliberationBlockRevisions.rev, rev)));
    return row?.text;
  }

  /** The paragraph's next wording, made by `itemId`, as part of a version of the whole text. */
  async reviseBlock(block: DeliberationBlock, text: string, version: { major: number; minor: number }, itemId: number | null): Promise<DeliberationBlock> {
    const [row] = await this.tx.update(deliberationBlocks).set({ text, rev: block.rev + 1 }).where(eq(deliberationBlocks.id, block.id)).returning();
    await this.tx.insert(deliberationBlockRevisions).values({ blockId: block.id, rev: row.rev, text, ...version, itemId, createdAt: this.now });
    return row;
  }

  async addVersion(v: Omit<typeof deliberationVersions.$inferInsert, 'proposalId' | 'cycle' | 'createdAt'>): Promise<void> {
    await this.tx.insert(deliberationVersions).values({ ...v, proposalId: this.id, cycle: this.d.cycle, createdAt: this.now });
  }

  // ── improvements, objections, questions ────────────────────────────────

  async insertItem(values: Omit<NewItem, 'proposalId' | 'cycle' | 'createdAt' | 'updatedAt'>, why: 'made' = 'made'): Promise<DeliberationItem> {
    const [row] = await this.tx.insert(deliberationItems)
      .values({ ...values, proposalId: this.id, cycle: this.d.cycle, createdAt: this.now, updatedAt: this.now }).returning();
    await this.keepRevision(row, why);
    return row;
  }

  async keepRevision(item: DeliberationItem, why: 'made' | 'edited' | 'carried' | 'adapted' | 'adopted'): Promise<void> {
    await this.tx.insert(deliberationItemRevisions)
      .values({ itemId: item.id, rev: item.rev, text: item.text, body: item.body, baseRev: item.baseRev, why, createdAt: this.now })
      .onConflictDoUpdate({ target: [deliberationItemRevisions.itemId, deliberationItemRevisions.rev], set: { text: item.text, body: item.body, baseRev: item.baseRev } });
  }

  async patchItem(id: number, values: ItemPatch): Promise<DeliberationItem> {
    const [row] = await this.tx.update(deliberationItems).set({ ...values, updatedAt: this.now }).where(eq(deliberationItems.id, id)).returning();
    return row;
  }

  async patchItems(ids: number[], values: ItemPatch): Promise<void> {
    if (ids.length) await this.tx.update(deliberationItems).set({ ...values, updatedAt: this.now }).where(inArray(deliberationItems.id, ids));
  }

  async item(id: number): Promise<DeliberationItem | undefined> {
    const [row] = await this.tx.select().from(deliberationItems).where(and(eq(deliberationItems.id, id), eq(deliberationItems.proposalId, this.id)));
    return row;
  }

  async items(ids: number[]): Promise<DeliberationItem[]> {
    if (ids.length === 0) return [];
    return this.tx.select().from(deliberationItems).where(and(inArray(deliberationItems.id, ids), eq(deliberationItems.proposalId, this.id)));
  }

  /** Improvements that can still enter: of one paragraph, or of the whole round. */
  async liveImprovements(blockId?: number): Promise<DeliberationItem[]> {
    return this.tx.select().from(deliberationItems).where(and(
      blockId === undefined ? and(eq(deliberationItems.proposalId, this.id), eq(deliberationItems.cycle, this.d.cycle)) : eq(deliberationItems.blockId, blockId),
      eq(deliberationItems.type, 'improvement'),
      isNull(deliberationItems.withdrawnAt), isNull(deliberationItems.mergedAt), isNull(deliberationItems.outcome),
    )).orderBy(asc(deliberationItems.id));
  }

  /** The objections on an improvement that still say something: not taken back, not solved, and their maker is still a member. */
  async standingObjections(targetId: number) {
    return this.tx.select({ id: deliberationItems.id, code: deliberationItems.code, ownerId: deliberationItems.ownerId, inWindowNo: deliberationItems.inWindowNo, backers: backers(this.d.communityId) })
      .from(deliberationItems).where(and(
        eq(deliberationItems.targetId, targetId), openObjection, present(deliberationItems.ownerId, this.d.communityId),
        sql`jsonb_array_length(${deliberationItems.issues}) > (
          SELECT count(DISTINCT s.issue_no) FROM deliberation_solutions s JOIN deliberation_items i ON i.id = s.improvement_id
          WHERE s.objection_id = "deliberation_items"."id" AND i.withdrawn_at IS NULL AND (i.merged_at IS NOT NULL OR i.outcome = 'won'))`,
      )).orderBy(asc(deliberationItems.id));
  }

  /**
   * Whether an objection counts in the 3 days that run: made or confirmed in
   * them, with as many members behind it as the rules ask. Whoever answers
   * for the improvement now does not object to it.
   */
  async windowObjection(item: DeliberationItem): Promise<boolean> {
    const need = this.d.rules.objectionBackers ?? 0;
    return (await this.standingObjections(item.id)).some((o) => o.inWindowNo === item.windowNo && o.ownerId !== item.ownerId && o.backers >= need);
  }

  /** The open objections that counted in one period (`from`, or any) of an improvement count in another, or in none until confirmed. */
  async moveObjections(targetId: number, from: number | null, to: number | null): Promise<void> {
    await this.tx.update(deliberationItems).set({ inWindowNo: to })
      .where(and(eq(deliberationItems.targetId, targetId), openObjection, from === null ? isNotNull(deliberationItems.inWindowNo) : eq(deliberationItems.inWindowNo, from)));
  }

  async hasOpenObjection(targetId: number, userId: number): Promise<boolean> {
    const [row] = await this.tx.select({ id: deliberationItems.id }).from(deliberationItems)
      .where(and(eq(deliberationItems.targetId, targetId), openObjection, eq(deliberationItems.ownerId, userId))).limit(1);
    return !!row;
  }

  /** How many objections a member has standing. Those on something withdrawn, or with every issue solved, no longer count. */
  async openObjectionCount(userId: number): Promise<number> {
    const result = await this.tx.execute(sql`
      SELECT count(*)::int AS n FROM deliberation_items o
      LEFT JOIN deliberation_items t ON t.id = o.target_id
      WHERE o.owner_id = ${userId} AND o.proposal_id = ${this.id} AND o.cycle = ${this.d.cycle}
        AND o.type = 'objection' AND o.withdrawn_at IS NULL
        AND (o.target_id IS NULL OR (t.withdrawn_at IS NULL AND t.outcome IS NULL))
        AND jsonb_array_length(o.issues) > (
          SELECT count(DISTINCT s.issue_no) FROM deliberation_solutions s JOIN deliberation_items i ON i.id = s.improvement_id
          WHERE s.objection_id = o.id AND i.withdrawn_at IS NULL AND (i.merged_at IS NOT NULL OR i.outcome = 'won'))`);
    return Number(result.rows[0]?.n ?? 0);
  }

  /** How many improvements a member has that can still enter. */
  async openImprovementCount(userId: number): Promise<number> {
    const [row] = await this.tx.select({ n: count() }).from(deliberationItems).where(and(
      eq(deliberationItems.proposalId, this.id), eq(deliberationItems.cycle, this.d.cycle), eq(deliberationItems.type, 'improvement'), eq(deliberationItems.ownerId, userId),
      isNull(deliberationItems.withdrawnAt), isNull(deliberationItems.mergedAt), isNull(deliberationItems.outcome)));
    return Number(row?.n ?? 0);
  }

  /** How many questions a member has asked that nobody has answered. */
  async openQuestionCount(userId: number): Promise<number> {
    const [row] = await this.tx.select({ n: count() }).from(deliberationItems).where(and(
      eq(deliberationItems.proposalId, this.id), eq(deliberationItems.cycle, this.d.cycle), eq(deliberationItems.type, 'question'), eq(deliberationItems.ownerId, userId),
      eq(deliberationItems.answerCount, 0), isNull(deliberationItems.withdrawnAt), isNull(deliberationItems.solvedAt)));
    return Number(row?.n ?? 0);
  }

  async addSolutions(improvementId: number, points: { objectionId: number; issueNo: number }[]): Promise<void> {
    if (points.length) await this.tx.insert(deliberationSolutions).values(points.map((p) => ({ ...p, improvementId }))).onConflictDoNothing();
  }

  /** The improvements that say they solve points of an objection. */
  async solversOf(objectionId: number) {
    return this.tx.select({
      issueNo: deliberationSolutions.issueNo, withdrawnAt: deliberationItems.withdrawnAt, mergedAt: deliberationItems.mergedAt, outcome: deliberationItems.outcome,
    }).from(deliberationSolutions).innerJoin(deliberationItems, eq(deliberationItems.id, deliberationSolutions.improvementId))
      .where(eq(deliberationSolutions.objectionId, objectionId));
  }

  // ── supports ───────────────────────────────────────────────────────────

  async setSupport(itemId: number, userId: number, rev: number): Promise<void> {
    await this.tx.insert(deliberationSupports).values({ itemId, userId, rev, createdAt: this.now })
      .onConflictDoUpdate({ target: [deliberationSupports.itemId, deliberationSupports.userId], set: { rev, createdAt: this.now } });
  }

  async dropSupport(itemId: number, userId: number): Promise<void> {
    await this.tx.delete(deliberationSupports).where(and(eq(deliberationSupports.itemId, itemId), eq(deliberationSupports.userId, userId)));
  }

  /** The wording a member supports, or undefined. */
  async supportedRev(itemId: number, userId: number): Promise<number | undefined> {
    const [row] = await this.tx.select({ rev: deliberationSupports.rev }).from(deliberationSupports)
      .where(and(eq(deliberationSupports.itemId, itemId), eq(deliberationSupports.userId, userId)));
    return row?.rev;
  }

  /** Supports of the wording `from` stand for `to` as well: nothing the supporters read has changed its meaning. */
  async carrySupports(itemId: number, from: number, to: number): Promise<void> {
    await this.tx.update(deliberationSupports).set({ rev: to }).where(and(eq(deliberationSupports.itemId, itemId), eq(deliberationSupports.rev, from)));
  }

  /** Count again from the rows, so the number can never drift from who supports. Only who is a member now counts. */
  async recountSupports(itemId: number): Promise<DeliberationItem> {
    const [row] = await this.tx.update(deliberationItems).set({
      supportCount: sql`(SELECT count(*)::int FROM deliberation_supports s WHERE s.item_id = ${itemId} AND s.rev = ${deliberationItems.rev} AND ${present(sql`s.user_id`, this.d.communityId)})`,
      updatedAt: this.now,
    }).where(eq(deliberationItems.id, itemId)).returning();
    return row;
  }

  /** The same for every contribution of the round that can still be supported, in one go: at the lock. */
  async recountAllSupports(): Promise<void> {
    await this.tx.execute(sql`
      UPDATE deliberation_items i SET support_count = c.n, updated_at = ${this.now.toISOString()}
      FROM (
        SELECT x.id, count(m.id)::int AS n FROM deliberation_items x
        LEFT JOIN deliberation_supports s ON s.item_id = x.id AND s.rev = x.rev
        LEFT JOIN (
          SELECT u.id FROM community_members cm JOIN users u ON u.id = cm.user_id
          WHERE cm.community_id = ${this.d.communityId} AND coalesce(u.account_status, 'active') NOT IN ('banned', 'erased')
        ) m ON m.id = s.user_id
        WHERE x.proposal_id = ${this.id} AND x.cycle = ${this.d.cycle} AND x.withdrawn_at IS NULL AND x.merged_at IS NULL AND x.outcome IS NULL
        GROUP BY x.id
      ) c WHERE i.id = c.id AND i.support_count <> c.n`);
  }

  /** Who has supported an item: in any of its wordings, or in one. */
  async supporterIds(itemId: number, rev?: number): Promise<number[]> {
    return (await this.tx.select({ id: deliberationSupports.userId }).from(deliberationSupports)
      .where(and(eq(deliberationSupports.itemId, itemId), rev === undefined ? undefined : eq(deliberationSupports.rev, rev)))).map((r) => r.id);
  }

  // ── discussion ─────────────────────────────────────────────────────────

  async comment(id: number): Promise<DeliberationComment | undefined> {
    const [row] = await this.tx.select().from(deliberationComments).where(and(eq(deliberationComments.id, id), eq(deliberationComments.proposalId, this.id)));
    return row;
  }

  async insertComment(values: Omit<typeof deliberationComments.$inferInsert, 'proposalId' | 'createdAt'>): Promise<DeliberationComment> {
    const [row] = await this.tx.insert(deliberationComments).values({ ...values, proposalId: this.id, createdAt: this.now }).returning();
    if (row.itemId) {
      const counter = row.kind === 'answer' ? { answerCount: sql`${deliberationItems.answerCount} + 1` } : { commentCount: sql`${deliberationItems.commentCount} + 1` };
      await this.tx.update(deliberationItems).set(counter).where(eq(deliberationItems.id, row.itemId));
    }
    return row;
  }

  async withdrawComment(row: DeliberationComment): Promise<void> {
    await this.tx.update(deliberationComments).set({ withdrawnAt: this.now }).where(eq(deliberationComments.id, row.id));
    if (row.itemId) {
      const counter = row.kind === 'answer' ? { answerCount: sql`greatest(0, ${deliberationItems.answerCount} - 1)` } : { commentCount: sql`greatest(0, ${deliberationItems.commentCount} - 1)` };
      await this.tx.update(deliberationItems).set(counter).where(eq(deliberationItems.id, row.itemId));
    }
  }

  async insertArgument(values: Omit<typeof deliberationArguments.$inferInsert, 'createdAt'>): Promise<number> {
    const [row] = await this.tx.insert(deliberationArguments).values({ ...values, createdAt: this.now }).returning({ id: deliberationArguments.id });
    return row.id;
  }

  async argument(id: number) {
    const [row] = await this.tx.select({ a: deliberationArguments }).from(deliberationArguments)
      .innerJoin(deliberationItems, eq(deliberationItems.id, deliberationArguments.itemId))
      .where(and(eq(deliberationArguments.id, id), eq(deliberationItems.proposalId, this.id)));
    return row?.a;
  }

  async withdrawArgument(id: number): Promise<void> {
    await this.tx.update(deliberationArguments).set({ withdrawnAt: this.now }).where(eq(deliberationArguments.id, id));
  }

  async insertSource(values: Omit<typeof deliberationSources.$inferInsert, 'proposalId' | 'createdAt'>): Promise<number> {
    const [row] = await this.tx.insert(deliberationSources).values({ ...values, proposalId: this.id, createdAt: this.now }).returning({ id: deliberationSources.id });
    return row.id;
  }

  async source(id: number) {
    const [row] = await this.tx.select().from(deliberationSources).where(and(eq(deliberationSources.id, id), eq(deliberationSources.proposalId, this.id)));
    return row;
  }

  async challengeSource(sourceId: number, userId: number, reason: string): Promise<void> {
    await this.tx.insert(deliberationSourceChallenges).values({ sourceId, userId, reason, createdAt: this.now })
      .onConflictDoUpdate({ target: [deliberationSourceChallenges.sourceId, deliberationSourceChallenges.userId], set: { reason } });
    await this.tx.update(deliberationSources)
      .set({ challengeCount: sql`(SELECT count(*)::int FROM deliberation_source_challenges c WHERE c.source_id = ${sourceId})` })
      .where(eq(deliberationSources.id, sourceId));
  }

  async withdrawSource(id: number): Promise<void> {
    await this.tx.update(deliberationSources).set({ withdrawnAt: this.now }).where(eq(deliberationSources.id, id));
  }

  async setOpinion(itemId: number, userId: number, stance: 'pos' | 'neu' | 'neg', reason: string): Promise<void> {
    await this.tx.insert(deliberationOpinions).values({ itemId, userId, stance, reason, createdAt: this.now })
      .onConflictDoUpdate({ target: [deliberationOpinions.itemId, deliberationOpinions.userId], set: { stance, reason, createdAt: this.now } });
  }

  /** Set or clear a mark and keep the number shown next to its target true. */
  async setMark(userId: number, kind: MarkKind, target: MarkTarget, targetId: number, on: boolean): Promise<void> {
    if (on) await this.tx.insert(deliberationMarks).values({ userId, kind, target, targetId, proposalId: this.id, createdAt: this.now }).onConflictDoNothing();
    else {
      await this.tx.delete(deliberationMarks).where(and(
        eq(deliberationMarks.userId, userId), eq(deliberationMarks.kind, kind), eq(deliberationMarks.target, target), eq(deliberationMarks.targetId, targetId)));
    }
    const total = sql`(SELECT count(*)::int FROM deliberation_marks m WHERE m.target = ${target} AND m.target_id = ${targetId} AND m.kind = ${kind})`;
    if (kind === 'metoo') await this.tx.update(deliberationItems).set({ metooCount: total }).where(eq(deliberationItems.id, targetId));
    if (kind === 'useful' && target === 'comment') await this.tx.update(deliberationComments).set({ usefulCount: total }).where(eq(deliberationComments.id, targetId));
    if (kind === 'useful' && target === 'argument') await this.tx.update(deliberationArguments).set({ usefulCount: total }).where(eq(deliberationArguments.id, targetId));
  }

  // ── time ───────────────────────────────────────────────────────────────

  /** The earliest end of a 3-day period, of an adaptation, or of a drawn member's turn. */
  async nextDue(adaptMs: number | null): Promise<{ kind: 'window' | 'adapt' | 'check'; id: number; at: Date } | null> {
    const round = and(eq(deliberationItems.proposalId, this.id), eq(deliberationItems.cycle, this.d.cycle));
    const [w] = await this.tx.select({ id: deliberationItems.id, at: deliberationItems.windowEndsAt }).from(deliberationItems)
      .where(and(round, isNotNull(deliberationItems.windowEndsAt))).orderBy(asc(deliberationItems.windowEndsAt), asc(deliberationItems.id)).limit(1);
    const [r] = adaptMs === null ? [] : await this.tx.select({ id: deliberationItems.id, since: deliberationItems.needsRebaseSince }).from(deliberationItems)
      .where(and(round, isNotNull(deliberationItems.needsRebaseSince), isNull(deliberationItems.withdrawnAt), isNull(deliberationItems.outcome)))
      .orderBy(asc(deliberationItems.needsRebaseSince), asc(deliberationItems.id)).limit(1);
    const [c] = await this.tx.select({ id: deliberationChecks.id, at: deliberationChecks.dueAt }).from(deliberationChecks)
      .where(and(eq(deliberationChecks.proposalId, this.id), isNull(deliberationChecks.doneAt), isNull(deliberationChecks.replacedAt)))
      .orderBy(asc(deliberationChecks.dueAt), asc(deliberationChecks.id)).limit(1);
    const all = [
      ...(w ? [{ kind: 'window' as const, id: w.id, at: w.at! }] : []),
      ...(r ? [{ kind: 'adapt' as const, id: r.id, at: new Date(r.since!.getTime() + adaptMs!) }] : []),
      ...(c ? [{ kind: 'check' as const, id: c.id, at: c.at }] : []),
    ];
    return all.reduce<(typeof all)[number] | null>((a, b) => (a && a.at <= b.at ? a : b), null);
  }

  // ── elections, checks, flags ───────────────────────────────────────────

  async insertElection(values: Omit<typeof deliberationElections.$inferInsert, 'proposalId' | 'cycle'>): Promise<void> {
    await this.tx.insert(deliberationElections).values({ ...values, proposalId: this.id, cycle: this.d.cycle });
  }

  async election(no: number): Promise<DeliberationElection | undefined> {
    const [row] = await this.tx.select().from(deliberationElections).where(and(eq(deliberationElections.proposalId, this.id), eq(deliberationElections.no, no)));
    return row;
  }

  async elections(): Promise<DeliberationElection[]> {
    return this.tx.select().from(deliberationElections).where(eq(deliberationElections.proposalId, this.id)).orderBy(asc(deliberationElections.no));
  }

  async patchElection(no: number, values: Partial<typeof deliberationElections.$inferInsert>): Promise<void> {
    await this.tx.update(deliberationElections).set(values).where(and(eq(deliberationElections.proposalId, this.id), eq(deliberationElections.no, no)));
  }

  /**
   * How many current ballots hold each choice string of one election. Takes
   * the proposal's lock first, the one every ballot is cast under: a ballot
   * is either in this count or was refused.
   */
  async ballotCounts(electionNo: number): Promise<Record<string, number>> {
    await this.tx.execute(sql`SELECT id FROM proposals WHERE id = ${this.id} FOR UPDATE`);
    const rows = await this.tx.select({ choice: proposalVotes.choice, n: sql<number>`count(*)::int` }).from(proposalVotes)
      .where(and(eq(proposalVotes.proposalId, this.id), isNull(proposalVotes.supersededById), sql`starts_with(${proposalVotes.choice}, ${`e${electionNo}_`})`))
      .groupBy(proposalVotes.choice);
    return Object.fromEntries(rows.map((r) => [r.choice, Number(r.n)]));
  }

  /** Signatures given for one election: there can be no more ballots than these. */
  async signaturesIssued(electionNo: number): Promise<number> {
    const [row] = await this.tx.select({ n: count() }).from(blindSigIssuance).where(and(eq(blindSigIssuance.proposalId, this.id), eq(blindSigIssuance.round, electionNo)));
    return Number(row?.n ?? 0);
  }

  /**
   * Whether the ballots of an election are as they were cast: the chain holds
   * over them, and one that was replaced was replaced by the same voter.
   */
  async chainHolds(electionNo: number): Promise<boolean> {
    const result = await this.tx.execute(sql`
      SELECT coalesce(max(v.id), 0)::int AS last,
        (SELECT count(*)::int FROM proposal_votes o LEFT JOIN proposal_votes n ON n.id = o.superseded_by_id AND n.proposal_id = o.proposal_id
          WHERE o.proposal_id = ${this.id} AND starts_with(o.choice, ${`e${electionNo}_`}) AND o.superseded_by_id IS NOT NULL
            AND (n.id IS NULL OR n.id <= o.id OR n.vote_token IS DISTINCT FROM o.vote_token)) AS lost
      FROM proposal_votes v WHERE v.proposal_id = ${this.id} AND substring(v.choice from '^e([0-9]+)_')::int < ${electionNo}`);
    const { last, lost } = result.rows[0] as { last: number; lost: number };
    // Ballots of the elections before are theirs to answer for: holding this vote again would not mend them.
    return Number(lost) === 0 && (await verifyChain(this.id, { on: this.tx, after: Number(last) })).ok;
  }

  async memberCount(until: Date): Promise<number> {
    const [row] = await this.tx.select({ n: count() }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, this.d.communityId), lte(communityMembers.joinedAt, until)));
    return Number(row?.n ?? 0);
  }

  /** The members of now who had joined by `until`. */
  async memberIds(until: Date): Promise<number[]> {
    return (await this.tx.select({ id: communityMembers.userId }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, this.d.communityId), lte(communityMembers.joinedAt, until), present(communityMembers.userId, this.d.communityId)))).map((r) => r.id);
  }

  /** The proposal's author and everyone who has written an improvement: they do not check their own work. */
  async makerIds(): Promise<number[]> {
    const result = await this.tx.execute(sql`
      SELECT author_id AS id FROM proposals WHERE id = ${this.id}
      UNION SELECT author_id FROM deliberation_items WHERE proposal_id = ${this.id} AND type = 'improvement'
      UNION SELECT owner_id FROM deliberation_items WHERE proposal_id = ${this.id} AND type = 'improvement'`);
    return result.rows.map((r) => Number(r.id));
  }

  async checks(electionNo: number): Promise<DeliberationCheck[]> {
    return this.tx.select().from(deliberationChecks)
      .where(and(eq(deliberationChecks.proposalId, this.id), eq(deliberationChecks.electionNo, electionNo))).orderBy(asc(deliberationChecks.id));
  }

  async insertChecks(electionNo: number, userIds: number[], dueAt: Date): Promise<void> {
    if (userIds.length === 0) return;
    await this.tx.insert(deliberationChecks).values(userIds.map((userId) => ({ proposalId: this.id, electionNo, userId, drawnAt: this.now, dueAt })));
  }

  async patchCheck(id: number, values: Partial<typeof deliberationChecks.$inferInsert>): Promise<void> {
    await this.tx.update(deliberationChecks).set(values).where(eq(deliberationChecks.id, id));
  }

  /** The turns still open when a step ends are over. */
  async closeChecks(electionNo: number): Promise<void> {
    await this.tx.update(deliberationChecks).set({ replacedAt: this.now })
      .where(and(eq(deliberationChecks.proposalId, this.id), eq(deliberationChecks.electionNo, electionNo), isNull(deliberationChecks.doneAt), isNull(deliberationChecks.replacedAt)));
  }

  async flags(electionNo: number) {
    return flagsOf(this.tx, this.d, electionNo);
  }

  async insertFlag(values: Omit<typeof deliberationFlags.$inferInsert, 'proposalId' | 'createdAt'>): Promise<number> {
    const [row] = await this.tx.insert(deliberationFlags).values({ ...values, proposalId: this.id, createdAt: this.now }).returning({ id: deliberationFlags.id });
    return row.id;
  }

  async patchFlag(id: number, values: { status: 'open' | 'confirmed' | 'rejected'; answer?: string | null }): Promise<void> {
    await this.tx.update(deliberationFlags).set(values).where(and(eq(deliberationFlags.id, id), eq(deliberationFlags.proposalId, this.id)));
  }

  /** The versions this round has made, oldest first. */
  async versions() {
    return this.tx.select().from(deliberationVersions)
      .where(and(eq(deliberationVersions.proposalId, this.id), eq(deliberationVersions.cycle, this.d.cycle)))
      .orderBy(asc(deliberationVersions.major), asc(deliberationVersions.minor));
  }

  /** Each paragraph as it stood in a version of the text. */
  async textAt(major: number, minor: number) {
    return textAt(this.tx, this.id, major, minor);
  }
}

/** Members of now who stand behind an objection, besides its maker. */
const backers = (communityId: number) => sql<number>`(
  SELECT count(*)::int FROM deliberation_supports b
  WHERE b.item_id = "deliberation_items"."id" AND b.rev = "deliberation_items"."rev" AND b.user_id <> "deliberation_items"."owner_id" AND ${present(sql`b.user_id`, communityId)})`;

/** The flags raised after an election, each with how many members of now see the same. */
async function flagsOf(on: Pick<Tx, 'select'>, d: Pick<Deliberation, 'proposalId' | 'communityId'>, electionNo: number) {
  return on.select({
    ...getTableColumns(deliberationFlags),
    supports: sql<number>`(SELECT count(*)::int FROM deliberation_marks m
      WHERE m.target = 'flag' AND m.kind = 'agree' AND m.target_id = "deliberation_flags"."id" AND ${present(sql`m.user_id`, d.communityId)})`,
  }).from(deliberationFlags)
    .where(and(eq(deliberationFlags.proposalId, d.proposalId), eq(deliberationFlags.electionNo, electionNo))).orderBy(asc(deliberationFlags.id));
}

async function textAt(on: Pick<Tx, 'execute'>, proposalId: number, major: number, minor: number) {
  const result = await on.execute(sql`
    SELECT b.id, b.kind, b.marker, b.position, b.code, b.article, r.text, r.rev
    FROM deliberation_versions v
    JOIN deliberation_blocks b ON b.proposal_id = v.proposal_id AND b.cycle = v.cycle
    JOIN LATERAL (
      SELECT text, rev FROM deliberation_block_revisions
      WHERE block_id = b.id AND (major, minor) <= (v.major, v.minor) ORDER BY rev DESC LIMIT 1
    ) r ON true
    WHERE v.proposal_id = ${proposalId} AND v.major = ${major} AND v.minor = ${minor}
    ORDER BY b.position`);
  return result.rows as unknown as (Pick<DeliberationBlock, 'id' | 'kind' | 'marker' | 'text' | 'position' | 'code' | 'article' | 'rev'>)[];
}

/** Whether anyone has begun to vote in any election of it, or one has already been closed. */
async function votingRecorded(on: Pick<Tx, 'execute'>, proposalId: number): Promise<boolean> {
  const { rows } = await on.execute(sql`SELECT
    EXISTS (SELECT 1 FROM proposal_votes WHERE proposal_id = ${proposalId})
    OR EXISTS (SELECT 1 FROM blind_sig_issuance WHERE proposal_id = ${proposalId})
    OR EXISTS (SELECT 1 FROM deliberation_elections WHERE proposal_id = ${proposalId} AND closed_at IS NOT NULL) AS yes`);
  return rows[0].yes === true;
}

/** What others have put into it. A saved item is a private bookmark and does not count. */
async function othersInvolved(on: Pick<Tx, 'execute'>, proposalId: number, authorId: number): Promise<number> {
  const { rows } = await on.execute(sql`SELECT
    (SELECT count(*) FROM deliberation_items WHERE proposal_id = ${proposalId} AND author_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_comments WHERE proposal_id = ${proposalId} AND author_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_sources WHERE proposal_id = ${proposalId} AND added_by <> ${authorId})
    + (SELECT count(*) FROM deliberation_source_challenges x JOIN deliberation_sources s ON s.id = x.source_id WHERE s.proposal_id = ${proposalId} AND x.user_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_supports x JOIN deliberation_items i ON i.id = x.item_id WHERE i.proposal_id = ${proposalId} AND x.user_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_arguments x JOIN deliberation_items i ON i.id = x.item_id WHERE i.proposal_id = ${proposalId} AND x.author_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_opinions x JOIN deliberation_items i ON i.id = x.item_id WHERE i.proposal_id = ${proposalId} AND x.user_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_flags WHERE proposal_id = ${proposalId} AND author_id <> ${authorId})
    + (SELECT count(*) FROM deliberation_marks WHERE proposal_id = ${proposalId} AND user_id <> ${authorId} AND kind <> 'save') AS n`);
  return Number(rows[0].n);
}

const person = { id: users.id, name: users.name, username: users.username, avatar: users.profilePicture };

export class DeliberationRepository {
  async create(values: typeof deliberations.$inferInsert): Promise<Deliberation> {
    const [row] = await db.insert(deliberations).values(values).onConflictDoNothing().returning();
    return row ?? (await this.get(values.proposalId))!;
  }

  async get(proposalId: number): Promise<Deliberation | undefined> {
    const [row] = await db.select().from(deliberations).where(eq(deliberations.proposalId, proposalId));
    return row;
  }

  /**
   * Lock the deliberation, run `fn` in one transaction, return what it
   * returned. Undefined when there is none.
   *
   * The time is read once the lock is held, and from the database: of two
   * acts, the one that got the lock second is also the later one, whichever
   * server took it.
   */
  async withLock<T>(proposalId: number, fn: (t: DeliberationTx) => Promise<T>, clock?: () => Date): Promise<T | undefined> {
    // Members of this server queue here, not in the database: a hundred acts
    // on one text would otherwise hold every connection while they wait, and
    // nobody could read anything meanwhile.
    const before = this.queues.get(proposalId);
    const turn = (async () => { await before?.catch(() => {}); return this.locked(proposalId, fn, clock); })();
    this.queues.set(proposalId, turn);
    try { return await turn; } finally { if (this.queues.get(proposalId) === turn) this.queues.delete(proposalId); }
  }
  private readonly queues = new Map<number, Promise<unknown>>();

  private locked<T>(proposalId: number, fn: (t: DeliberationTx) => Promise<T>, clock?: () => Date): Promise<T | undefined> {
    return db.transaction(async (tx) => {
      const [d] = await tx.select().from(deliberations).where(eq(deliberations.proposalId, proposalId)).for('update');
      if (!d) return undefined;
      const now = clock ? clock() : new Date(Number((await tx.execute(sql`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::text AS ms`)).rows[0].ms));
      const t = new DeliberationTx(tx, d, now);
      const result = await fn(t);
      await t.patch({ stamp: t.d.stamp + 1 });
      return result;
    });
  }

  /** What members other than `authorId` have put into it. */
  async othersInvolved(proposalId: number, authorId: number): Promise<number> {
    return othersInvolved(db, proposalId, authorId);
  }

  async votingRecorded(proposalId: number): Promise<boolean> { return votingRecorded(db, proposalId); }

  /** Which of these people are members today. */
  async membersAmong(communityId: number, ids: number[]): Promise<number[]> {
    if (ids.length === 0) return [];
    const rows = await db.select({ id: communityMembers.userId }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, communityId), inArray(communityMembers.userId, ids)));
    const here = new Set(rows.map((r) => r.id));
    return ids.filter((id) => here.has(id));
  }

  /** Deliberations where a moment has passed that nobody acted on yet. */
  async listDue(now: Date, limit = 200): Promise<number[]> {
    const rows = await db.select({ id: deliberations.proposalId }).from(deliberations)
      .where(and(isNotNull(deliberations.nextDueAt), lte(deliberations.nextDueAt, now))).orderBy(asc(deliberations.nextDueAt)).limit(limit);
    return rows.map((r) => r.id);
  }

  // ── reading ────────────────────────────────────────────────────────────

  async blocks(d: Pick<Deliberation, 'proposalId' | 'cycle'>): Promise<DeliberationBlock[]> {
    return db.select().from(deliberationBlocks)
      .where(and(eq(deliberationBlocks.proposalId, d.proposalId), eq(deliberationBlocks.cycle, d.cycle))).orderBy(asc(deliberationBlocks.position));
  }

  async versions(proposalId: number) {
    return db.select().from(deliberationVersions).where(eq(deliberationVersions.proposalId, proposalId))
      .orderBy(asc(deliberationVersions.major), asc(deliberationVersions.minor));
  }

  async textAt(proposalId: number, major: number, minor: number) {
    return textAt(db, proposalId, major, minor);
  }

  async elections(proposalId: number): Promise<DeliberationElection[]> {
    return db.select().from(deliberationElections).where(eq(deliberationElections.proposalId, proposalId)).orderBy(asc(deliberationElections.no));
  }

  async election(proposalId: number, no: number): Promise<DeliberationElection | undefined> {
    const [row] = await db.select().from(deliberationElections).where(and(eq(deliberationElections.proposalId, proposalId), eq(deliberationElections.no, no)));
    return row;
  }

  /** Ballots in the box of one election: participation, never the choices. */
  async ballotsCast(proposalId: number, electionNo: number): Promise<number> {
    const [row] = await db.select({ n: count() }).from(proposalVotes).where(and(
      eq(proposalVotes.proposalId, proposalId), isNull(proposalVotes.supersededById), sql`starts_with(${proposalVotes.choice}, ${`e${electionNo}_`})`));
    return Number(row?.n ?? 0);
  }

  /** When a member joined, to know whether they may vote in an election. */
  async joinedAt(communityId: number, userId: number): Promise<Date | undefined> {
    const [row] = await db.select({ at: communityMembers.joinedAt }).from(communityMembers)
      .where(and(eq(communityMembers.communityId, communityId), eq(communityMembers.userId, userId)));
    return row?.at ?? undefined;
  }

  /** Those of a round's open objections whose maker is no longer a member: they are shown and do not count. */
  async absentObjections(d: Pick<Deliberation, 'proposalId' | 'cycle' | 'communityId'>): Promise<Set<number>> {
    const rows = await db.select({ id: deliberationItems.id }).from(deliberationItems)
      .where(and(eq(deliberationItems.proposalId, d.proposalId), eq(deliberationItems.cycle, d.cycle), openObjection, sql`NOT ${present(deliberationItems.ownerId, d.communityId)}`));
    return new Set(rows.map((r) => r.id));
  }

  /** All the improvements, objections and questions of a round, without their long texts: what the lists, the map and the counters need. */
  async itemFacts(d: Pick<Deliberation, 'proposalId' | 'cycle' | 'communityId'>) {
    return db.select({
      id: deliberationItems.id, type: deliberationItems.type, code: deliberationItems.code, blockId: deliberationItems.blockId, targetId: deliberationItems.targetId,
      authorId: deliberationItems.authorId, ownerId: deliberationItems.ownerId, path: deliberationItems.path, supportCount: deliberationItems.supportCount,
      metooCount: deliberationItems.metooCount, answerCount: deliberationItems.answerCount, issues: deliberationItems.issues, needs: deliberationItems.needs,
      windowNo: deliberationItems.windowNo, windowEndsAt: deliberationItems.windowEndsAt, divertedAt: deliberationItems.divertedAt, inWindowNo: deliberationItems.inWindowNo,
      needsRebaseSince: deliberationItems.needsRebaseSince, withdrawnAt: deliberationItems.withdrawnAt, mergedAt: deliberationItems.mergedAt,
      outcome: deliberationItems.outcome, solvedAt: deliberationItems.solvedAt, createdAt: deliberationItems.createdAt, rev: deliberationItems.rev,
      parentId: deliberationItems.parentId, commentCount: deliberationItems.commentCount, title: deliberationItems.title, seatedAt: deliberationItems.seatedAt,
      backers: sql<number>`CASE WHEN ${deliberationItems.type} = 'objection' THEN ${backers(d.communityId)} ELSE 0 END`,
      excerpt: sql<string>`left(coalesce(nullif(${deliberationItems.text}, ''), ${deliberationItems.body}), 220)`,
    }).from(deliberationItems).where(and(eq(deliberationItems.proposalId, d.proposalId), eq(deliberationItems.cycle, d.cycle))).orderBy(asc(deliberationItems.id));
  }

  /** Comments under each paragraph, those on its improvements included. */
  async talkCounts(proposalId: number): Promise<Record<number, number>> {
    const rows = await db.select({ blockId: deliberationComments.blockId, n: count() }).from(deliberationComments)
      .where(and(eq(deliberationComments.proposalId, proposalId), isNull(deliberationComments.withdrawnAt), isNotNull(deliberationComments.blockId))).groupBy(deliberationComments.blockId);
    return Object.fromEntries(rows.map((r) => [r.blockId!, Number(r.n)]));
  }

  /** Members who asked to hear about an item. */
  async followers(proposalId: number, itemId: number): Promise<number[]> {
    const rows = await db.select({ userId: deliberationMarks.userId }).from(deliberationMarks).where(and(
      eq(deliberationMarks.proposalId, proposalId), eq(deliberationMarks.kind, 'follow'), eq(deliberationMarks.target, 'item'), eq(deliberationMarks.targetId, itemId)));
    return rows.map((r) => r.userId);
  }

  async solutions(proposalId: number) {
    return db.select({ objectionId: deliberationSolutions.objectionId, issueNo: deliberationSolutions.issueNo, improvementId: deliberationSolutions.improvementId })
      .from(deliberationSolutions).innerJoin(deliberationItems, eq(deliberationItems.id, deliberationSolutions.objectionId))
      .where(eq(deliberationItems.proposalId, proposalId));
  }

  /** What an improvement says it solves, and who says they solve the issues of an objection. */
  async solutionsOf(itemId: number) {
    return db.select({ objectionId: deliberationSolutions.objectionId, issueNo: deliberationSolutions.issueNo, improvementId: deliberationSolutions.improvementId })
      .from(deliberationSolutions).where(or(eq(deliberationSolutions.objectionId, itemId), eq(deliberationSolutions.improvementId, itemId)));
  }

  async itemsById(proposalId: number, ids: number[]): Promise<DeliberationItem[]> {
    if (ids.length === 0) return [];
    return db.select().from(deliberationItems).where(and(eq(deliberationItems.proposalId, proposalId), inArray(deliberationItems.id, ids)));
  }

  async itemByCode(proposalId: number, code: string): Promise<DeliberationItem | undefined> {
    const [row] = await db.select().from(deliberationItems).where(and(eq(deliberationItems.proposalId, proposalId), eq(deliberationItems.code, code)));
    return row;
  }

  async itemRevisions(itemId: number) {
    return db.select().from(deliberationItemRevisions).where(eq(deliberationItemRevisions.itemId, itemId)).orderBy(desc(deliberationItemRevisions.rev));
  }

  /** The wordings of a paragraph, if it is one of this text. */
  async blockRevisions(proposalId: number, blockId: number) {
    return db.select(getTableColumns(deliberationBlockRevisions)).from(deliberationBlockRevisions)
      .innerJoin(deliberationBlocks, eq(deliberationBlocks.id, deliberationBlockRevisions.blockId))
      .where(and(eq(deliberationBlockRevisions.blockId, blockId), eq(deliberationBlocks.proposalId, proposalId))).orderBy(desc(deliberationBlockRevisions.rev));
  }

  async argumentsOf(itemId: number) {
    return db.select().from(deliberationArguments).where(and(eq(deliberationArguments.itemId, itemId), isNull(deliberationArguments.withdrawnAt)))
      .orderBy(desc(deliberationArguments.usefulCount), asc(deliberationArguments.id)).limit(200);
  }

  async sourcesOf(proposalId: number, on: { itemId?: number; blockId?: number } = {}) {
    return db.select().from(deliberationSources).where(and(
      eq(deliberationSources.proposalId, proposalId), isNull(deliberationSources.withdrawnAt),
      on.itemId ? eq(deliberationSources.itemId, on.itemId) : undefined,
      on.blockId ? eq(deliberationSources.blockId, on.blockId) : undefined,
    )).orderBy(asc(deliberationSources.id)).limit(200);
  }

  async challengesOf(sourceIds: number[]) {
    if (sourceIds.length === 0) return [];
    return db.select().from(deliberationSourceChallenges).where(inArray(deliberationSourceChallenges.sourceId, sourceIds))
      .orderBy(asc(deliberationSourceChallenges.createdAt)).limit(500);
  }

  async opinionOf(itemId: number, userId: number) {
    const [row] = await db.select().from(deliberationOpinions).where(and(eq(deliberationOpinions.itemId, itemId), eq(deliberationOpinions.userId, userId)));
    return row;
  }

  async opinionsOf(itemId: number, limit = 60) {
    return db.select().from(deliberationOpinions).where(eq(deliberationOpinions.itemId, itemId)).orderBy(desc(deliberationOpinions.createdAt)).limit(limit);
  }

  /** One page of a conversation: on an item, on a paragraph, or on the whole text. Replies come with their first comment. */
  async comments(proposalId: number, on: { itemId?: number; blockId?: number }, before: number | null, limit: number) {
    const place = on.itemId ? eq(deliberationComments.itemId, on.itemId)
      : on.blockId ? and(eq(deliberationComments.blockId, on.blockId), isNull(deliberationComments.itemId))
      : and(isNull(deliberationComments.blockId), isNull(deliberationComments.itemId));
    const roots = await db.select().from(deliberationComments)
      .where(and(eq(deliberationComments.proposalId, proposalId), place, isNull(deliberationComments.parentId), before ? lt(deliberationComments.id, before) : undefined))
      .orderBy(desc(deliberationComments.id)).limit(limit);
    if (roots.length === 0) return [];
    const second = await db.select().from(deliberationComments).where(inArray(deliberationComments.parentId, roots.map((r) => r.id))).orderBy(asc(deliberationComments.id));
    const third = second.length ? await db.select().from(deliberationComments).where(inArray(deliberationComments.parentId, second.map((r) => r.id))).orderBy(asc(deliberationComments.id)) : [];
    return [...roots, ...second, ...third];
  }

  async events(proposalId: number, options: { before?: number | null; itemId?: number; blockId?: number; limit?: number } = {}) {
    return db.select().from(deliberationEvents).where(and(
      eq(deliberationEvents.proposalId, proposalId),
      options.before ? lt(deliberationEvents.id, options.before) : undefined,
      options.itemId ? eq(deliberationEvents.itemId, options.itemId) : undefined,
      options.blockId ? eq(deliberationEvents.blockId, options.blockId) : undefined,
    )).orderBy(desc(deliberationEvents.id)).limit(options.limit ?? 50);
  }

  async people(ids: number[]) {
    if (ids.length === 0) return [];
    return db.select(person).from(users).where(inArray(users.id, [...new Set(ids)]));
  }

  /** What one member has done here, to draw their buttons as they left them. */
  async mine(proposalId: number, userId: number) {
    const [supports, marks, opinions, checks] = await Promise.all([
      db.select({ itemId: deliberationSupports.itemId, rev: deliberationSupports.rev }).from(deliberationSupports)
        .innerJoin(deliberationItems, eq(deliberationItems.id, deliberationSupports.itemId))
        .where(and(eq(deliberationSupports.userId, userId), eq(deliberationItems.proposalId, proposalId))),
      db.select({ kind: deliberationMarks.kind, target: deliberationMarks.target, targetId: deliberationMarks.targetId }).from(deliberationMarks)
        .where(and(eq(deliberationMarks.proposalId, proposalId), eq(deliberationMarks.userId, userId))),
      db.select({ itemId: deliberationOpinions.itemId, stance: deliberationOpinions.stance }).from(deliberationOpinions)
        .innerJoin(deliberationItems, eq(deliberationItems.id, deliberationOpinions.itemId))
        .where(and(eq(deliberationOpinions.userId, userId), eq(deliberationItems.proposalId, proposalId))),
      db.select().from(deliberationChecks).where(and(eq(deliberationChecks.proposalId, proposalId), eq(deliberationChecks.userId, userId))),
    ]);
    return { supports, marks, opinions, checks };
  }

  async checksAndFlags(d: Pick<Deliberation, 'proposalId' | 'communityId'>, electionNo: number) {
    const { proposalId } = d;
    const [checks, flags] = await Promise.all([
      db.select().from(deliberationChecks).where(and(eq(deliberationChecks.proposalId, proposalId), eq(deliberationChecks.electionNo, electionNo))).orderBy(asc(deliberationChecks.id)),
      flagsOf(db, d, electionNo),
    ]);
    return { checks, flags };
  }

  // ── a member's data ────────────────────────────────────────────────────

  /** Everything a member has put into deliberations, for the export of their data (GDPR Art. 15). */
  async exportFor(userId: number) {
    const [items, comments, args, sources, opinions, supports, marks] = await Promise.all([
      db.select().from(deliberationItems).where(or(eq(deliberationItems.authorId, userId), eq(deliberationItems.ownerId, userId))).orderBy(asc(deliberationItems.id)),
      db.select().from(deliberationComments).where(eq(deliberationComments.authorId, userId)).orderBy(asc(deliberationComments.id)),
      db.select().from(deliberationArguments).where(eq(deliberationArguments.authorId, userId)).orderBy(asc(deliberationArguments.id)),
      db.select().from(deliberationSources).where(eq(deliberationSources.addedBy, userId)).orderBy(asc(deliberationSources.id)),
      db.select().from(deliberationOpinions).where(eq(deliberationOpinions.userId, userId)).orderBy(asc(deliberationOpinions.itemId)),
      db.select().from(deliberationSupports).where(eq(deliberationSupports.userId, userId)).orderBy(asc(deliberationSupports.itemId)),
      db.select().from(deliberationMarks).where(eq(deliberationMarks.userId, userId)),
    ]);
    return { items, comments, arguments: args, sources, opinions, supports, marks };
  }
}

