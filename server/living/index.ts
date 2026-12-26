/**
 * The «ζωντανό κείμενο» deliberation, as the rest of the server sees it.
 *
 *   await visit(proposalId, (s) => acts.support(s, actor, itemId, true));
 *
 * rules and words: shared/living · tables: server/storage/deliberations.ts
 * under the lock: session.ts · time: clock.ts · members' acts: acts.ts
 */
import { STEP, freezeRules, type LivingRules } from '@shared/living';
import { visibleText } from '@shared/visible-text';
import { voteRulesFor } from '@shared/proposal-kinds';
import type { Proposal } from '@shared/schema';
import { communityRepo, deliberationRepo } from '../storage';
import { publish as publishText } from './acts';
import { Refused, livingNow, visit } from './session';

export * as acts from './acts';
export { visit, Refused, livingNow, testTime, setLivingClock, deliveriesDone, type RefusalCode } from './session';

/** A draft of a living text: its row, with the rules it would have today. They are fixed when it is published. */
export async function start(input: {
  proposalId: number; communityId: number; members: number;
  openDays?: number | null; finalVoteDays?: number | null; testPace?: boolean;
  majority?: LivingRules['majority'] | null; quorumPct?: number | null;
}) {
  const { proposalId, communityId, testPace, majority, ...rest } = input;
  return deliberationRepo.create({ proposalId, communityId, testPace: !!testPace, rules: freezeRules({ ...rest, majority: majority ?? undefined, testPace }) });
}

/** Publish a draft: its text becomes v1.0 and the members may work on it. */
export async function publish(proposal: Proposal) {
  const community = await communityRepo.getCommunity(proposal.communityId);
  const { majority, quorumPct } = voteRulesFor(community as unknown as Record<string, unknown>, proposal.kind === 'statute' ? 'statute' : 'decision');
  if (!(await deliberationRepo.get(proposal.id))) {
    await start({ proposalId: proposal.id, communityId: proposal.communityId, members: await communityRepo.countMembers(proposal.communityId), openDays: daysOf(proposal.deliberationDurationHours), finalVoteDays: daysOf(proposal.votingDurationHours) });
  }
  // The text is read here, under the lock: an edit sent at the same moment is either in v1.0 or refused.
  return visit(proposal.id, async (s) => { await publishText(s, visibleText(await s.t.draftText()), { majority: majority ?? 'simple', quorumPct: quorumPct ?? 0, drawnText: community?.drawTextCheck, drawnCount: community?.drawCountCheck }); return s.d; });
}

export const daysOf = (hours: number | null | undefined) => (hours ? Math.ceil(hours / 24) : null);

/**
 * End it without a decision. Its author can while nobody else has taken part
 * and nobody has voted; from then on it belongs to the community.
 */
export async function stop(proposal: Proposal, actor: { id: number; isAdmin: boolean }): Promise<void> {
  await visit(proposal.id, async (s) => {
    if (s.d.closedAt) throw new Refused('over');
    if (!actor.isAdmin) {
      if (await s.t.votingRecorded()) throw new Refused('votingBegun');
      if (await s.t.othersInvolved(proposal.authorId) > 0) throw new Refused('engaged');
    }
    const seen = s.d.step >= STEP.OPEN;
    // What an earlier round adopted was a decision, and stays one.
    const outcome = s.d.kept ? 'kept' as const : 'withdrawn' as const;
    await s.t.patch({ step: STEP.CERTIFY, stepDueAt: null, nextDueAt: null, closedAt: s.t.now, outcome });
    await s.t.setProposal({ status: s.d.kept ? 'decided' : 'archived', phaseDeadline: null, ...(s.d.kept ? { winningOption: s.d.kept.option } : {}) });
    await s.t.event('closed', { actorId: actor.id, data: { outcome } });
    // A draft nobody has seen goes without a word.
    if (seen) s.tell({ kind: 'stopped', to: 'members', except: actor.id });
  });
}

/** Bring up to date every deliberation that has something due. Safe on several servers at once: each is taken under its lock. */
export async function sweep(now = livingNow()): Promise<number> {
  const due = await deliberationRepo.listDue(now);
  for (const id of due) {
    try { await visit(id, async () => {}); } catch (error) { console.error(`[living] sweep of ${id} failed:`, error); }
  }
  return due.length;
}

/** For readers: the same, for one deliberation, only when it is needed. */
export async function settled(proposalId: number) {
  const d = await deliberationRepo.get(proposalId);
  if (!d || !d.nextDueAt || d.nextDueAt > livingNow()) return d;
  await visit(proposalId, async () => {});
  // Read again: the visit raises `stamp` as it ends, and a page kept for the one before is out of date.
  return deliberationRepo.get(proposalId);
}
