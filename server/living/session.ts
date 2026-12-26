/**
 * One visit to a deliberation under its lock.
 *
 * `visit` locks it, brings it up to date (`advance` in clock.ts: periods
 * that ended, steps that are due) and only then runs the act. So an act
 * never works on a picture the clock has already changed, however late the
 * background sweep is.
 *
 * What people should hear about is collected here and sent after the
 * transaction has been committed: nobody is told of something that did not
 * happen.
 */
import { deliberationRepo } from '../storage';
import type { DeliberationTx } from '../storage/deliberations';
import type { DeliberationItem } from '@shared/schema';
import { ballotNeed, improvementState, offeredCodes, onVotePath, phaseOf, type ChangeBallot, type Clock, type ImprovementFacts, type ImprovementState, type Phase, type Refusal } from '@shared/living';
import { advance } from './clock';
import { deliver, type LivingNotice } from './notices';
import { followUpsDone } from '../utils/notifications';

export type RefusalCode =
  | Exclude<Refusal, ''>
  | 'notFound' | 'notDraft' | 'noText' | 'textTooLong' | 'tooManyParagraphs' | 'noChange' | 'sameAsOther' | 'wordsTaken'
  | 'notChanged' | 'samePackage' | 'reasonNeeded' | 'badBallot' | 'packageSections' | 'packageBroken' | 'badTarget' | 'noIssues' | 'noParagraph' | 'notDrawn' | 'badVersion' | 'engaged' | 'votingBegun' | 'notVoting' | 'joinedLate';

/** An act the rules do not allow. The router turns it into words and a 4xx. */
export class Refused extends Error {
  constructor(public readonly code: RefusalCode, public readonly info: Record<string, unknown> = {}) {
    super(`living: ${code}`);
  }
}

export class Session {
  readonly notices: LivingNotice[] = [];
  constructor(readonly t: DeliberationTx) {}

  get d() { return this.t.d; }
  get rules() { return this.t.d.rules; }
  get clock(): Clock {
    const { step, quietAt, freezeAt, lockAt } = this.t.d;
    return { step, quietAt, freezeAt, lockAt, now: this.t.now };
  }
  get phase(): Phase { return phaseOf(this.clock); }
  days(n: number): Date { return new Date(this.t.now.getTime() + n * this.rules.dayMs); }

  /** Until when another member can take over what is withdrawn now, or undefined when it is already too late: from the freeze on nobody can. */
  adoptableUntil(): Date | undefined {
    const until = Math.min(this.days(this.rules.adoptDays).getTime(), this.d.freezeAt?.getTime() ?? Infinity);
    return until > this.t.now.getTime() ? new Date(until) : undefined;
  }

  async facts(it: DeliberationItem): Promise<ImprovementFacts> {
    return { ...it, windowObjection: it.windowEndsAt ? await this.t.windowObjection(it) : false, leftOut: await this.leftOut(it) };
  }

  /** After the lock: enough supports and still not on the ballot that was made. */
  private async leftOut(it: DeliberationItem): Promise<boolean> {
    if (!this.d.lockedAt || it.supportCount < ballotNeed(it, this.rules.limits)) return false;
    const e = (await this.t.elections()).find((x) => x.kind === 'change' && x.cycle === it.cycle);
    return !e || !offeredCodes(e.ballot as ChangeBallot).has(it.code);
  }

  async stateOf(it: DeliberationItem): Promise<ImprovementState> {
    return improvementState(await this.facts(it), this.rules.limits, this.phase);
  }

  async onVotePath(it: DeliberationItem): Promise<boolean> {
    return onVotePath(await this.facts(it), this.phase);
  }

  tell(notice: LivingNotice): void { this.notices.push(notice); }
}

let testClock: (() => Date) | undefined;
/** Tests move time by hand; everywhere else the database's clock is used. */
export function setLivingClock(clock: (() => Date) | undefined): void { testClock = clock; }
/** The time for reading; acts read theirs from the database, under the lock. */
export const livingNow = (): Date => testClock?.() ?? new Date();
/** The time a test has set, if any; a ballot is otherwise judged by the database's clock. */
export const testTime = (): Date | undefined => testClock?.();

const underWay = new Set<Promise<void>>();
/** When every notice handed over so far has been sent or given up on. */
export async function deliveriesDone(): Promise<void> {
  while (underWay.size) await Promise.all([...underWay]);
  await followUpsDone();
}

export async function visit<T>(proposalId: number, act: (s: Session) => Promise<T>): Promise<T> {
  const done = await deliberationRepo.withLock(proposalId, async (t) => {
    const s = new Session(t);
    await advance(s);
    const result = await act(s);
    return { result, notices: s.notices, d: t.d };
  }, testClock);
  if (!done) throw new Refused('notFound');
  const sending = deliver(done.d, done.notices).finally(() => underWay.delete(sending));
  underWay.add(sending);
  return done.result;
}
