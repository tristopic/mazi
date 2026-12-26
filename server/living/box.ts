/**
 * The check of a ballot box: done by the server after the count, again when
 * the days of certification end, and shown to everyone. It needs nobody's
 * judgement. Anyone can repeat it from the public chain (/verify).
 */
import { isDeepStrictEqual } from 'node:util';
import { ballotSizes, countBallots } from '@shared/living';
import type { BoxCheck, DeliberationElection, ElectionResult } from '@shared/schema';
import type { Session } from './session';

type Counted = Pick<ElectionResult, 'questions' | 'ballots' | 'invalid'>;

/** The ballots of an election, counted, and what holds of its box. `stored` is the count it was closed with. */
export async function openBox(s: Session, e: Pick<DeliberationElection, 'no' | 'ballot'>, stored?: Counted): Promise<Counted & { box: BoxCheck }> {
  const perChoice = await s.t.ballotCounts(e.no);
  const { questions, ballots, invalid } = countBallots(e.no, ballotSizes(e.ballot.questions), perChoice);
  const signatures = await s.t.signaturesIssued(e.no);
  const inBox = Object.values(perChoice).reduce((a, b) => a + b, 0);
  const box = {
    at: s.t.now.toISOString(), ballots: inBox, signatures, enough: inBox <= signatures, chain: await s.t.chainHolds(e.no),
    recount: !stored || isDeepStrictEqual({ questions, ballots, invalid }, { questions: stored.questions, ballots: stored.ballots, invalid: stored.invalid }),
  };
  const ok = box.enough && box.chain && box.recount;
  if (!ok) console.error(`[living] proposal ${s.d.proposalId}, election ${e.no}: the ballot box does not hold`, box);
  return { questions, ballots, invalid, box: { ...box, ok } };
}
