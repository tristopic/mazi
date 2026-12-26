/**
 * What a vote amounts to under the community's own rules.
 *
 * Used by the proposal routes (showing a result), the phase job (closing a
 * vote when its deadline passes) and the constitution (which statutes carry).
 */
import {
  isBindingKind, majorityFraction, meetsMajority, proposalKindOf, voteRulesFor,
} from '@shared/proposal-kinds';
import { isArticleBallot, tallyArticleBallot, type ArticleResult } from '@shared/article-ballot';
import type { VoterView } from '../voting';
import { communityRepo, deliberationRepo } from '../storage';

/**
 * Build the vote-results payload the client expects from a backend-provided
 * VoterView plus the community's quorum config. Works for any VotingBackend:
 * private backends seal the tally (yes/no/abstain are 0 and `sealed` is true)
 * until the election closes.
 */
export async function computeVoteResults(
  proposal: { id: number; track?: string | null; communityId: number; ballotOptions?: unknown; articleBallot?: unknown; kind?: string | null },
  view: VoterView,
  /** What is in force now: a living text in another round reads as what an earlier one adopted. */
  inForce = false,
) {
  const kind = proposalKindOf(proposal.kind);
  if (proposal.track === 'living') return livingResults(proposal.id, kind, view, inForce);
  const community = await communityRepo.getCommunity(proposal.communityId);
  // The community's terms for this kind of vote. Quorum is stored as a
  // percentage of members (0–100) and compared as a share: comparing the
  // raw 40 against a turnout of 0.4 meant no vote in such a community could
  // ever reach quorum.
  const rules = voteRulesFor(community as unknown as Record<string, unknown>, kind);
  const minParticipationPct = (rules.quorumPct ?? 0) / 100;
  const majority = rules.majority ?? 'simple';
  const [num, den] = majorityFraction(majority);
  const votePassThreshold = num / den;

  const memberCount = await communityRepo.countMembers(proposal.communityId);

  const participants = view.ballotCount;
  const participationPct = memberCount > 0 ? participants / memberCount : 0;
  const meetsQuorum = participationPct >= minParticipationPct;

  const tally = view.tally;
  // A statute voted article by article: the question on the whole reads as
  // an ordinary yes/no/abstain, and each article gets its own result.
  const articleBallot = isArticleBallot((proposal as any).articleBallot) ? (proposal as any).articleBallot : null;
  const articleTally = articleBallot && tally ? tallyArticleBallot(articleBallot, tally.counts ?? {}, majority) : null;
  const yes = articleTally ? articleTally.whole.yes : tally?.yes ?? 0;
  const no = articleTally ? articleTally.whole.no : tally?.no ?? 0;
  const abstain = articleTally ? articleTally.whole.abstain : tally?.abstain ?? 0;
  const total = tally?.total ?? view.ballotCount;

  // Option ballots (deliberation track with counter-proposal alternatives):
  // plurality wins; ties keep the earlier-listed option (final text first).
  const ballotOptions = Array.isArray((proposal as any).ballotOptions) && (proposal as any).ballotOptions.length > 0
    ? (proposal as any).ballotOptions as Array<{ id: string; label: string }>
    : null;
  let winner: string | null = null;
  let counts: Record<string, number> | null = null;
  let passes: boolean;
  let hasDecisive: boolean;
  if (ballotOptions) {
    counts = {};
    for (const opt of ballotOptions) counts[opt.id] = tally?.counts?.[opt.id] ?? 0;
    for (const opt of ballotOptions) {
      if (winner === null || (counts[opt.id] ?? 0) > (counts[winner] ?? 0)) winner = opt.id;
    }
    hasDecisive = total > 0;
    // "Passes" = a change wins: any option other than the status quo.
    passes = !!tally && meetsQuorum && hasDecisive && winner !== 'status_quo';
  } else {
    hasDecisive = yes + no > 0;
    passes = !!tally && meetsQuorum && hasDecisive && meetsMajority(yes, no, majority);
    winner = passes ? 'yes' : null;
  }

  // A poll is reported, never "passed", and quorum is a condition for a
  // binding decision — so a poll that anyone answered closes as decided
  // (its result stays on view) instead of being archived for turnout.
  const binding = isBindingKind(kind);
  const concludes = binding ? meetsQuorum && hasDecisive : total > 0;
  // An article enters the statute only if it carries and the whole does.
  let articles: ArticleResult[] | null = null;
  if (articleTally) {
    articles = articleTally.articles.map((a) => ({ ...a, adopted: passes && a.passes }));
  }
  return {
    yes, no, abstain, total,
    kind, binding, concludes,
    ballotOptions, counts: articleBallot ? null : counts, winner, hasDecisive,
    articles,
    sealed: view.tallySealed || !tally,
    hasVoted: view.hasVoted,
    ballotCount: view.ballotCount,
    participants, participationPct, meetsQuorum, passes, minParticipationPct, votePassThreshold, majority,
    userVote: view.userChoice,
  };
}

/**
 * A living text votes twice and by ranking. In the terms of the other tracks,
 * "for" and "against" are the final text and «no text», one to one. Until a
 * vote is counted only how many voted is known: a running count would tell
 * the last voters how the first ones voted.
 */
async function livingResults(proposalId: number, kind: ReturnType<typeof proposalKindOf>, view: VoterView, inForce: boolean) {
  const elections = await deliberationRepo.elections(proposalId);
  const d = await deliberationRepo.get(proposalId);
  const kept = d?.kept && (d.closedAt ? d.outcome === 'kept' || d.outcome === 'withdrawn' : inForce) ? d.kept : null;
  const last = kept ? elections.find((e) => e.no === kept.electionNo) : elections[elections.length - 1];
  const final = last?.closedAt && (d?.closedAt || kept) ? last.result?.final ?? null : null;
  const { majority, quorumPct } = d?.rules ?? { majority: 'simple' as const, quorumPct: 0 };
  const [yes, no] = final?.versusReject ?? [0, 0];
  const participants = !last ? 0 : last.closedAt ? last.result?.ballots ?? 0 : await deliberationRepo.ballotsCast(proposalId, last.no);
  const [num, den] = majorityFraction(majority);
  const passes = !!final && final.adopted !== 'reject';
  return {
    yes, no, abstain: 0, total: participants,
    kind, binding: isBindingKind(kind), concludes: passes,
    ballotOptions: null, counts: null, winner: passes ? 'yes' : null, hasDecisive: yes + no > 0,
    articles: null as ArticleResult[] | null,
    sealed: !final,
    hasVoted: view.hasVoted,
    ballotCount: participants,
    participants, participationPct: last?.eligible ? participants / last.eligible : 0, meetsQuorum: final?.quorumMet ?? false, passes,
    minParticipationPct: quorumPct / 100, votePassThreshold: num / den, majority,
    userVote: null,
  };
}
