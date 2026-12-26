/**
 * What a contribution is and what may be done with it, now.
 *
 * States are read from facts (supports, dates, who objected when) and never
 * stored, so a state on screen cannot disagree with the numbers next to it.
 * `why()` is the one place that says whether an act is allowed: the server
 * refuses with it and the buttons are drawn with it.
 */
import { STEP, type LivingRules } from './rules';

export type ItemType = 'improvement' | 'objection' | 'question';
export type Path = 'fast' | 'vote';
export type Outcome = 'won' | 'lost';

export type ImprovementState =
  | 'collect' | 'queued' | '3d' | 'tovote' | 'onballot' | 'missed' | 'merged' | 'won' | 'lost' | 'withdrawn' | 'needsRebase';
export type ObjectionState = 'oOpen' | 'oPart' | 'oDone' | 'oMoot' | 'withdrawn';
export type QuestionState = 'qWait' | 'qAns' | 'qDone' | 'withdrawn';
export type ItemState = ImprovementState | ObjectionState | QuestionState;

/** Where the deliberation stands. */
export interface Clock {
  step: number;
  now: Date;
  quietAt: Date | null;
  freezeAt: Date | null;
  lockAt: Date | null;
}

export type Phase = 'before' | 'open' | 'quiet' | 'frozen' | 'locked' | 'vote' | 'after';

/** Step 5 has three parts: quiet (supports still count), frozen (only objections), locked. */
export function phaseOf(c: Clock): Phase {
  if (c.step < STEP.OPEN) return 'before';
  if (c.step <= STEP.TIDY) return 'open';
  if (c.step === STEP.LOCK) {
    if (c.lockAt && c.now >= c.lockAt) return 'locked';
    if (c.freezeAt && c.now >= c.freezeAt) return 'frozen';
    return 'quiet';
  }
  return c.step === STEP.CHANGE_VOTE || c.step === STEP.FINAL_VOTE ? 'vote' : 'after';
}

export interface ImprovementFacts {
  path: Path;
  supportCount: number;
  windowEndsAt: Date | null;
  /** Set for good when the 3 days ended with an objection standing. */
  divertedAt: Date | null;
  /** An open objection that counts in the 3 days that run, by someone other than the maker. */
  windowObjection: boolean;
  /** Had the supports at the lock and still is not on the ballot: its package was not complete, or there was no room. */
  leftOut?: boolean;
  /** It had passed its 3 days when it met one on the same words with the ballot limit: it is on the ballot while it keeps the fast limit. */
  seatedAt?: Date | null;
  needsRebaseSince: Date | null;
  withdrawnAt: Date | null;
  mergedAt: Date | null;
  outcome: Outcome | null;
}

type Limits = LivingRules['limits'];

/** Whether an improvement of the fast path has left it: an objection stands, or the time for 3 days has passed. */
export function onVotePath(it: ImprovementFacts, phase: Phase): boolean {
  if (it.path === 'vote' || it.divertedAt) return true;
  if (it.windowEndsAt) return it.windowObjection;
  return phase !== 'before' && phase !== 'open';
}

/** The supports an improvement needs to be on the ballot. */
export const ballotNeed = (it: Pick<ImprovementFacts, 'seatedAt'>, limits: Limits): number => (it.seatedAt ? limits.fast : limits.ballot);

export function improvementState(it: ImprovementFacts, limits: Limits, phase: Phase): ImprovementState {
  if (it.withdrawnAt) return 'withdrawn';
  if (it.mergedAt) return 'merged';
  if (it.outcome) return it.outcome;
  if (it.needsRebaseSince) return phase === 'open' || phase === 'quiet' || phase === 'frozen' ? 'needsRebase' : 'missed';
  if (onVotePath(it, phase)) {
    // Σ1: an objection never carries an item to the ballot by itself; it needs the ballot limit like every other.
    if (it.supportCount >= ballotNeed(it, limits)) return it.leftOut ? 'missed' : 'onballot';
    if (phase === 'locked' || phase === 'vote' || phase === 'after') return 'missed';
    return it.path === 'fast' && (it.divertedAt || it.windowEndsAt) ? 'tovote' : 'collect';
  }
  if (it.windowEndsAt) return '3d';
  return it.supportCount >= limits.fast ? 'queued' : 'collect';
}

/** The number of supports an item is trying to reach. */
export function supportLimit(it: { type: ItemType } & Partial<ImprovementFacts>, limits: Limits, phase: Phase): number {
  if (it.type === 'objection') return limits.objection;
  return onVotePath(it as ImprovementFacts, phase) ? ballotNeed(it, limits) : limits.fast;
}

// ─── Objections and questions ────────────────────────────────────────────

/** A solver is an improvement that says it answers one point of an objection. */
export interface Solver { withdrawn: boolean; inText: boolean }
export type IssueState = 'ok' | 'prop' | 'open';

/** A point is solved only when what solves it is in the text; until then a solution is only proposed. */
export function issueState(solvers: readonly Solver[]): IssueState {
  if (solvers.some((s) => s.inText && !s.withdrawn)) return 'ok';
  return solvers.some((s) => !s.withdrawn) ? 'prop' : 'open';
}

export function objectionState(o: { withdrawnAt: Date | null; targetWithdrawn: boolean; issues: readonly IssueState[] }): ObjectionState {
  if (o.withdrawnAt) return 'withdrawn';
  if (o.targetWithdrawn) return 'oMoot';
  if (o.issues.length > 0 && o.issues.every((s) => s === 'ok')) return 'oDone';
  return o.issues.some((s) => s !== 'open') ? 'oPart' : 'oOpen';
}

export function questionState(q: { withdrawnAt: Date | null; solvedAt: Date | null; answers: number }): QuestionState {
  if (q.withdrawnAt) return 'withdrawn';
  if (q.solvedAt) return 'qDone';
  return q.answers > 0 ? 'qAns' : 'qWait';
}

/** A question enough members share must be answered before the lock; the first answer settles it. */
export const mustAnswer = (q: { withdrawnAt: Date | null; solvedAt: Date | null; answers: number; metooCount: number }, limits: Limits) =>
  questionState(q) === 'qWait' && q.metooCount >= limits.metoo;

// ─── What may be done ────────────────────────────────────────────────────

export type Act =
  | 'support' | 'unsupport' | 'improve' | 'object' | 'confirm' | 'adopt' | 'withdraw' | 'edit' | 'adapt'
  | 'comment' | 'question' | 'answer' | 'argue' | 'source' | 'opinion' | 'metoo' | 'solve' | 'flag' | 'dispute';

/** Why not. '' means yes. The words for each are in shared/living/words.ts. */
export type Refusal =
  | '' | 'notMember' | 'notOpenYet' | 'locked' | 'frozen' | 'byVote' | 'over'
  | 'notNewText' | 'notCertify' | 'own' | 'notOwn' | 'gone' | 'inText' | 'settled' | 'mustRebase' | 'nothingToAdapt'
  | 'supporting' | 'objecting' | 'objectedAlready' | 'objectionCap' | 'improvementCap' | 'questionCap' | 'adoptWindow' | 'answered';

/** Acts that change or judge the text. Everything else is «Συζήτηση» and stays open in every step (Κ15). */
export const TEXT_ACTS: readonly Act[] = ['support', 'unsupport', 'improve', 'object', 'confirm', 'adopt', 'withdraw', 'edit', 'adapt'];

export function stepRefusal(act: Act, phase: Phase, step: number): Refusal {
  if (act === 'flag') return step === STEP.NEW_TEXT ? '' : 'notNewText';
  if (act === 'dispute') return step === STEP.CERTIFY ? '' : 'notCertify';
  if (!TEXT_ACTS.includes(act)) return '';
  if (phase === 'before') return 'notOpenYet';
  if (phase === 'locked') return 'locked';
  if (phase === 'vote' || phase === 'after') return 'byVote';
  // Between Λ−48h and the lock nothing new can reach a limit, but a 3-day
  // period that still runs can be objected to, and one's own work taken back.
  if (phase === 'frozen' && act !== 'object' && act !== 'confirm' && act !== 'withdraw' && act !== 'adapt') return 'frozen';
  return '';
}

/** What the viewer has done with an item. */
export interface Viewer {
  member: boolean;
  isMaker: boolean;
  supports: boolean;
  /** Has an open objection on this improvement. */
  objects: boolean;
  /** Open objections in the whole deliberation. */
  openObjections: number;
  /** Their improvements that can still enter, and their questions nobody has answered. */
  openImprovements?: number;
  openQuestions?: number;
}

export interface TargetFacts {
  type: ItemType;
  state: ItemState;
  withdrawnAt: Date | null;
  /** An objection on an improvement whose 3 days run: whoever stands behind it is heard until they end. */
  inWindow?: boolean;
}

export function why(
  act: Act,
  clock: Clock,
  viewer: Viewer,
  target: TargetFacts | null,
  rules: Pick<LivingRules, 'objectionCap' | 'improvementCap' | 'questionCap' | 'adoptDays' | 'dayMs'>,
  over = false,
): Refusal {
  if (!viewer.member) return 'notMember';
  if (over) return 'over';
  const phase = phaseOf(clock);
  const backing = act === 'support' && phase === 'frozen' && target?.type === 'objection' && target.inWindow;
  const step = backing ? '' : stepRefusal(act, phase, clock.step);
  if (step) return step;
  const s = target?.state;
  const settled = s === 'won' || s === 'lost' || s === 'missed' || s === 'oDone' || s === 'oMoot';
  switch (act) {
    case 'improve':
      return rules.improvementCap && (viewer.openImprovements ?? 0) >= rules.improvementCap ? 'improvementCap' : '';
    case 'question':
      if (s === 'withdrawn') return 'gone';
      return rules.questionCap && (viewer.openQuestions ?? 0) >= rules.questionCap ? 'questionCap' : '';
    case 'support':
      if (!target || target.type === 'question') return 'settled';
      if (s === 'withdrawn') return 'gone';
      if (s === 'merged') return 'inText';
      if (settled) return 'settled';
      if (s === 'needsRebase') return 'mustRebase';
      return viewer.objects ? 'objecting' : '';
    case 'unsupport': // Only a support that already changed the text stays.
      return s === 'merged' ? 'inText' : '';
    case 'object':
      if (viewer.openObjections >= rules.objectionCap) return 'objectionCap';
      if (!target) return '';
      if (s === 'withdrawn') return 'gone';
      if (s === 'merged') return 'inText';
      if (settled) return 'settled';
      if (viewer.isMaker) return 'own';
      if (viewer.supports) return 'supporting';
      return viewer.objects ? 'objectedAlready' : '';
    case 'confirm':
      if (!viewer.isMaker) return 'notOwn';
      return s === 'withdrawn' ? 'gone' : settled ? 'settled' : '';
    case 'withdraw':
    case 'edit':
      if (!viewer.isMaker) return 'notOwn';
      if (s === 'withdrawn') return 'gone';
      if (s === 'merged') return 'inText';
      if (act === 'edit' && s === 'needsRebase') return 'mustRebase';
      return settled ? 'settled' : '';
    case 'adapt':
      if (!viewer.isMaker) return 'notOwn';
      return s === 'needsRebase' ? '' : 'nothingToAdapt';
    case 'adopt':
      if (s !== 'withdrawn' || target?.type !== 'improvement') return 'settled';
      if (viewer.isMaker) return 'own';
      return target.withdrawnAt && clock.now.getTime() - target.withdrawnAt.getTime() < rules.adoptDays * rules.dayMs ? '' : 'adoptWindow';
    case 'solve':
      return viewer.isMaker ? (s === 'qDone' ? 'answered' : '') : 'notOwn';
    case 'metoo':
      if (viewer.isMaker) return 'own';
      return s === 'qDone' || s === 'withdrawn' ? 'answered' : '';
    default:
      return s === 'withdrawn' && act !== 'comment' ? 'gone' : '';
  }
}

// ─── Codes ───────────────────────────────────────────────────────────────

const PREFIX: Record<ItemType, string> = { improvement: 'Β', objection: 'Ε', question: 'Ερ' };
export const itemCode = (type: ItemType, n: number) => `${PREFIX[type]}-${String(n).padStart(3, '0')}`;
export const variantCode = (parent: string, n: number) => `${parent}.${n}`;
export const sourceCode = (n: number) => `Πη-${String(n).padStart(3, '0')}`;
export const commentCode = (n: number) => `Σ-${n}`;

/** «B-24», «β24», «E-8» all find Β-024 and Ε-008: Latin look-alikes and missing zeros are accepted. */
export function normalizeCode(input: string): string | null {
  const s = input.trim().toUpperCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, '');
  const m = s.match(/^(ΕΡ|EP|ER|ΠΗ|PI|ΣΧ|[ΒBΕEΣS])-?0*(\d+)((?:\.\d+)?)$/u);
  if (!m) return null;
  const kind = /^(ΕΡ|EP|ER)$/u.test(m[1]) ? 'Ερ' : /^(ΠΗ|PI)$/u.test(m[1]) ? 'Πη' : /^[ΒB]$/u.test(m[1]) ? 'Β' : /^[ΕE]$/u.test(m[1]) ? 'Ε' : 'Σ';
  return kind === 'Σ' ? `Σ-${m[2]}` : `${kind}-${m[2].padStart(3, '0')}${m[3]}`;
}
