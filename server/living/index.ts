/**
 * The «ζωντανό κείμενο» deliberation, as the rest of the server sees it.
 *
 *   await visit(proposalId, (s) => acts.support(s, actor, itemId, true));
 *
 * rules and words: shared/living · tables: server/storage/deliberations.ts
 * under the lock: session.ts · time: clock.ts · members' acts: acts.ts
 */
import { freezeRules, type LivingRules } from '@shared/living';
import { deliberationRepo } from '../storage';
import { visit } from './session';

export * as acts from './acts';
export { visit, Refused, setLivingClock, deliveriesDone, type RefusalCode } from './session';

/** A draft of a living text: its row, with the rules it would have today. They are fixed when it is published. */
export async function start(input: {
  proposalId: number; communityId: number; members: number;
  openDays?: number | null; finalVoteDays?: number | null; testPace?: boolean;
  majority?: LivingRules['majority']; quorumPct?: number | null;
}) {
  const { proposalId, communityId, testPace, ...rest } = input;
  return deliberationRepo.create({ proposalId, communityId, testPace: !!testPace, rules: freezeRules({ ...rest, testPace }) });
}

/** Bring up to date every deliberation that has something due. Safe on several servers at once: each is taken under its lock. */
export async function sweep(now = new Date()): Promise<number> {
  const due = await deliberationRepo.listDue(now);
  for (const id of due) {
    try { await visit(id, async () => {}); } catch (error) { console.error(`[living] sweep of ${id} failed:`, error); }
  }
  return due.length;
}

/** For readers: the same, for one deliberation, only when it is needed. */
export async function settled(proposalId: number) {
  const d = await deliberationRepo.get(proposalId);
  if (!d || !d.nextDueAt || d.nextDueAt > new Date()) return d;
  return visit(proposalId, async (s) => s.d);
}
