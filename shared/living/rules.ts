/**
 * The rules of a «ζωντανό κείμενο» deliberation (track 'living').
 *
 * One object holds every number. It is worked out once, when the text is
 * published, and stored with the deliberation: rules never change while
 * members take part (Κ11). Nothing else in the code writes 20, 50 or
 * «3 μέρες» by hand.
 */

export const DAY_MS = 86_400_000;
/** In a test-pace deliberation a day passes in one minute. */
export const TEST_DAY_MS = 60_000;

/** A limit as a share of the members, with a floor and a ceiling (Π4). */
export interface LimitRule {
  /** Percent of the members counted at the start. */
  pct: number;
  floor: number;
  ceiling: number;
  /** In a small community the floor never asks for more than this percent of the members. */
  maxPct: number;
}

/** At 1.000 members: 20 for the 3 days, 50 for the ballot, 20 for a strong objection, 10 «κι εγώ». */
export const LIMIT_RULES = {
  fast: { pct: 2, floor: 5, ceiling: 100, maxPct: 25 },
  ballot: { pct: 5, floor: 10, ceiling: 250, maxPct: 40 },
  objection: { pct: 2, floor: 5, ceiling: 100, maxPct: 25 },
  metoo: { pct: 1, floor: 5, ceiling: 50, maxPct: 25 },
} as const satisfies Record<string, LimitRule>;

export type LimitName = keyof typeof LIMIT_RULES;

export function limitFor(rule: LimitRule, members: number): number {
  const n = Math.max(0, Math.floor(members));
  const share = Math.ceil((n * rule.pct) / 100);
  const floor = Math.min(rule.floor, Math.ceil((n * rule.maxPct) / 100));
  // Never one: a limit of one would let a maker carry their own item alone.
  return Math.max(2, Math.min(rule.ceiling, Math.max(floor, share)));
}

export interface LivingRules {
  version: 1;
  /** Members counted when the text was published: the base of every limit. */
  members: number;
  limits: Record<LimitName, number>;
  dayMs: number;
  openDays: number;
  tidyDays: number;
  /** The quiet period before the lock: no new 3 days start. Equal to windowDays, so every one that runs has ended by the lock. */
  quietDays: number;
  /** Supports stop counting this long before the lock. */
  freezeDays: number;
  /** The locked ballot can be read this long before voting opens. */
  previewDays: number;
  windowDays: number;
  changeVoteDays: number;
  verifyDays: number;
  finalVoteDays: number;
  certifyDays: number;
  adoptDays: number;
  adaptDays: number;
  objectionCap: number;
  packageSections: number;
  maxCycles: number;
  /** How many members are drawn, where the community has asked for a draw. */
  checkers: number;
  // What follows was added after the first deliberations. One that was
  // published before it goes on by the rules it was published with, so here
  // «absent» is the older rule, except for the draws: those are off
  // everywhere unless the community has switched them on.
  /** Drawn members look at the new text (step 8). */
  drawnText?: boolean;
  /** Drawn members look at the count (step 10). */
  drawnCount?: boolean;
  /** Members, besides its maker, who must stand behind an objection for it to count in the 3 days. */
  objectionBackers?: number;
  /** An objection on the last day of the 3 gives this many days more, once. */
  extraDays?: number;
  /** An improvement on the same words as one that has reached the ballot limit does not enter ahead of it: both are voted on. */
  sideBySide?: boolean;
  /** What a final vote adopted stays in force while another round runs, and after it. */
  keepAdopted?: boolean;
  /** Only texts with the majority against «no text» can win. */
  majorityFirst?: boolean;
  /** Members who must rank a section for the vote to change it. */
  minAnswers?: number;
  /** Open improvements, and questions nobody has answered, that one member can have. */
  improvementCap?: number;
  questionCap?: number;
  /** The community's terms for the final vote, as they stood at the start. */
  majority: 'simple' | 'three_fifths' | 'two_thirds' | 'three_quarters';
  quorumPct: number;
}

export const DEFAULT_OPEN_DAYS = 14;
export const MIN_OPEN_DAYS = 3;
export const COMMENT_DEPTH = 3;

export function freezeRules(input: {
  members: number;
  openDays?: number | null;
  finalVoteDays?: number | null;
  majority?: LivingRules['majority'];
  quorumPct?: number | null;
  testPace?: boolean;
  drawnText?: boolean | null;
  drawnCount?: boolean | null;
}): LivingRules {
  const limits = Object.fromEntries(
    (Object.keys(LIMIT_RULES) as LimitName[]).map((k) => [k, limitFor(LIMIT_RULES[k], input.members)]),
  ) as Record<LimitName, number>;
  return {
    version: 1,
    members: input.members,
    limits,
    dayMs: input.testPace ? TEST_DAY_MS : DAY_MS,
    openDays: Math.max(MIN_OPEN_DAYS, input.openDays ?? DEFAULT_OPEN_DAYS),
    tidyDays: 3,
    quietDays: 3,
    freezeDays: 2,
    previewDays: 1,
    windowDays: 3,
    changeVoteDays: 7,
    verifyDays: 2,
    finalVoteDays: Math.max(1, input.finalVoteDays ?? 7),
    certifyDays: 3,
    adoptDays: 7,
    adaptDays: 5,
    objectionCap: 5,
    packageSections: 3,
    maxCycles: 2,
    checkers: 2,
    drawnText: !!input.drawnText,
    drawnCount: !!input.drawnCount,
    // Among two or three there is nobody left to stand behind one.
    objectionBackers: input.members > 3 ? 1 : 0,
    extraDays: 1,
    sideBySide: true,
    keepAdopted: true,
    majorityFirst: true,
    minAnswers: limits.ballot,
    improvementCap: 10,
    questionCap: 10,
    majority: input.majority ?? 'simple',
    quorumPct: Math.min(100, Math.max(0, input.quorumPct ?? 0)),
  };
}

/** The dates of one round, all counted back from the lock (Λ). */
export interface Schedule {
  openedAt: Date;
  /** Step 4 starts. */
  tidyAt: Date;
  /** Step 5 starts: the quiet period. */
  quietAt: Date;
  /** Supports freeze. */
  freezeAt: Date;
  lockAt: Date;
}

export function scheduleFrom(openedAt: Date, r: LivingRules): Schedule {
  const at = (days: number) => new Date(openedAt.getTime() + days * r.dayMs);
  const quiet = r.openDays + r.tidyDays;
  const lock = quiet + r.quietDays;
  return { openedAt, tidyAt: at(r.openDays), quietAt: at(quiet), freezeAt: at(lock - r.freezeDays), lockAt: at(lock) };
}

export const plusDays = (from: Date, days: number, r: Pick<LivingRules, 'dayMs'>) => new Date(from.getTime() + days * r.dayMs);

// ─── Steps ───────────────────────────────────────────────────────────────

/** The ten steps, 0–9. A member sees them as «βήμα 1» to «βήμα 10», grouped in four stages. */
export const STEP = {
  IDEA: 0, PREPARE: 1, PUBLISH: 2, OPEN: 3, TIDY: 4, LOCK: 5, CHANGE_VOTE: 6, NEW_TEXT: 7, FINAL_VOTE: 8, CERTIFY: 9,
} as const;
export type Step = (typeof STEP)[keyof typeof STEP];

export const STAGE_OF_STEP = [0, 0, 0, 1, 1, 2, 2, 3, 3, 3] as const;
export const STAGE_COUNT = 4;

/** The proposal's own status while the deliberation is in a step, so lists and feeds that know only statuses stay right. */
export function statusOfStep(step: number): 'draft' | 'community_signal' | 'voting' | 'final_review' {
  if (step < STEP.OPEN) return 'draft';
  if (step <= STEP.LOCK) return 'community_signal';
  return step === STEP.CHANGE_VOTE || step === STEP.FINAL_VOTE ? 'voting' : 'final_review';
}
