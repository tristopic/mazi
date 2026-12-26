/**
 * The two ballots of a living-text deliberation.
 *
 * Step 7, the change ballot: one ranked question for every paragraph with an
 * option that reached the limit. The text in force is always an option. A
 * package (improvements that only stand together) is one option in every
 * question it touches and enters the text only whole; when it wins in one
 * paragraph and not in another, a question on the same ballot has already
 * asked «το πακέτο ή όσα κέρδισαν χωριστά;», so no extra round is needed.
 *
 * Step 9, the final ballot: whole texts, ranked, and one question that counts
 * only if the new text does not win.
 *
 * All the answers of a member travel as one string through mazi's ballot box
 * (one blind signature, one receipt, one entry in the vote chain), like the
 * per-article ballot in shared/article-ballot.ts. Only per-question totals
 * are ever published, never a whole ballot: a full ranking could be used as
 * a mark to prove a sold vote.
 */
import { meetsMajority, type MajorityRule } from '../proposal-kinds';
import { addRanking, emptyPairs, schulzeWinner, schulzeWinners, type PairTable } from './schulze';

export const CURRENT = 'cur';

export interface BallotImprovement {
  code: string;
  /** Paragraph code. */
  paragraph: string;
  /** Codes of the improvements it only stands with. */
  needs: string[];
  supportCount: number;
  onBallot: boolean;
}

export interface SectionQuestion {
  kind: 'section';
  paragraph: string;
  /** 'cur', improvement codes, package ids. */
  options: string[];
}
export interface PackageQuestion {
  kind: 'package';
  /** The package's id: the codes of its parts, joined with «+». */
  pkg: string;
  options: ['pkg', 'sep'];
}
export type Question = SectionQuestion | PackageQuestion;

export interface ChangeBallot {
  questions: Question[];
  /** Each package's parts: improvement code by paragraph. */
  packages: Record<string, Record<string, string>>;
  /** Improvements that reached the limit and still could not enter, and why. */
  leftOut: { code: string; reason: 'package' | 'room' }[];
}

/** A rank is one character, so a question holds at most this many options. */
export const MAX_OPTIONS = 34;
const RANKS = '0123456789abcdefghijklmnopqrstuvwxy';
const NO_POSITION = 'z';

/** The parts of the package an improvement leads: itself and everything it needs, and what those need. */
export function packageParts(code: string, items: ReadonlyMap<string, BallotImprovement>): string[] | null {
  const seen = new Set<string>([code]);
  const queue = [code];
  while (queue.length) {
    const it = items.get(queue.shift()!);
    if (!it) return null;
    for (const n of it.needs) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return [...seen].sort();
}

export function buildChangeBallot(
  improvements: readonly BallotImprovement[],
  paragraphOrder: readonly string[],
  maxSections = 3,
): ChangeBallot {
  const items = new Map(improvements.map((i) => [i.code, i]));
  const packages: ChangeBallot['packages'] = {};
  const leftOut: ChangeBallot['leftOut'] = [];
  const byParagraph = new Map<string, { id: string; support: number }[]>();
  const add = (paragraph: string, id: string, support: number) => {
    const list = byParagraph.get(paragraph) ?? [];
    if (!list.some((o) => o.id === id)) list.push({ id, support });
    byParagraph.set(paragraph, list);
  };

  for (const it of [...improvements].sort((a, b) => (a.code < b.code ? -1 : 1))) {
    if (!it.onBallot) continue;
    if (it.needs.length === 0) { add(it.paragraph, it.code, it.supportCount); continue; }
    const parts = packageParts(it.code, items);
    const facts = parts?.map((c) => items.get(c)!) ?? [];
    const sections = new Set(facts.map((f) => f.paragraph));
    if (!parts || !facts.every((f) => f.onBallot) || sections.size !== facts.length || sections.size > maxSections || sections.size < 2) {
      leftOut.push({ code: it.code, reason: 'package' });
      continue;
    }
    const id = parts.join('+');
    packages[id] = Object.fromEntries(facts.map((f) => [f.paragraph, f.code]));
    // A package is as strong as its weakest part.
    const support = Math.min(...facts.map((f) => f.supportCount));
    for (const f of facts) add(f.paragraph, id, support);
  }

  const dropped = new Set<string>();
  for (const list of byParagraph.values()) {
    if (list.length < MAX_OPTIONS) continue;
    list.sort((a, b) => b.support - a.support || (a.id < b.id ? -1 : 1));
    for (const o of list.slice(MAX_OPTIONS - 1)) dropped.add(o.id);
  }
  for (const id of dropped) {
    leftOut.push({ code: id, reason: 'room' });
    delete packages[id];
  }

  const questions: Question[] = [];
  for (const paragraph of paragraphOrder) {
    const options = (byParagraph.get(paragraph) ?? []).map((o) => o.id).filter((id) => !dropped.has(id)).sort();
    if (options.length) questions.push({ kind: 'section', paragraph, options: [CURRENT, ...options] });
  }
  for (const pkg of Object.keys(packages).sort()) {
    questions.push({ kind: 'package', pkg, options: ['pkg', 'sep'] });
  }
  return { questions, packages, leftOut };
}

/** Every improvement that can be chosen on a ballot, alone or inside a package. */
export function offeredCodes(ballot: ChangeBallot): Set<string> {
  return new Set(ballot.questions.flatMap((q) => (q.kind === 'section'
    ? q.options.filter((o) => o !== CURRENT).flatMap((o) => (ballot.packages[o] ? Object.values(ballot.packages[o]) : [o])) : [])));
}

// ─── One string for all the answers ──────────────────────────────────────

/** A member's place for each option of one question (0 = left out), or null for «Δεν παίρνω θέση». */
export type Answer = number[] | null;

const prefix = (election: number) => `e${election}_`;

/** 1, 3, 7 become 1, 2, 3: only the order says something, and gaps could mark a ballot. */
export function tidyRanks(ranks: readonly number[]): number[] {
  const order = [...new Set(ranks.filter((r) => r > 0))].sort((a, b) => a - b);
  return ranks.map((r) => (r > 0 ? order.indexOf(r) + 1 : 0));
}

function encodeRanks(size: number, answer: Answer): string {
  if (!answer || answer.every((r) => !r)) return NO_POSITION.repeat(size);
  return tidyRanks(answer).map((r) => RANKS[r]).join('');
}

/** undefined when the characters are not a valid answer in the one form the ballot accepts. */
function decodeRanks(s: string): Answer | undefined {
  if (s === NO_POSITION.repeat(s.length)) return null;
  const ranks = [...s].map((c) => RANKS.indexOf(c));
  const placed = ranks.filter((r) => r > 0).sort((a, b) => a - b);
  if (ranks.includes(-1) || placed.length === 0 || placed.some((r, i) => r !== i + 1)) return undefined;
  return ranks;
}

export function encodeBallot(election: number, sizes: readonly number[], answers: readonly Answer[]): string {
  return prefix(election) + sizes.map((n, i) => encodeRanks(n, answers[i] ?? null)).join('');
}

export function decodeBallot(election: number, sizes: readonly number[], choice: string): Answer[] | null {
  if (!choice.startsWith(prefix(election))) return null;
  const body = choice.slice(prefix(election).length);
  if (body.length !== sizes.reduce((a, b) => a + b, 0)) return null;
  const out: Answer[] = [];
  let at = 0;
  for (const n of sizes) {
    const a = decodeRanks(body.slice(at, at + n));
    if (a === undefined) return null;
    out.push(a);
    at += n;
  }
  return out;
}

export const ballotSizes = (questions: readonly { options: readonly string[] }[]) => questions.map((q) => q.options.length);

export interface QuestionCount {
  pairs: PairTable;
  /** Ballots that ranked something here. */
  answered: number;
  noPosition: number;
}

/** Per-question totals from the counts per choice string. Strings that are not valid ballots of this election are counted apart. */
export function countBallots(election: number, sizes: readonly number[], counts: Record<string, number>): { questions: QuestionCount[]; ballots: number; invalid: number } {
  const questions = sizes.map((n): QuestionCount => ({ pairs: emptyPairs(n), answered: 0, noPosition: 0 }));
  let ballots = 0;
  let invalid = 0;
  for (const [choice, n] of Object.entries(counts)) {
    if (!(n > 0) || !choice.startsWith(prefix(election))) continue;
    const answers = decodeBallot(election, sizes, choice);
    if (!answers) { invalid += n; continue; }
    ballots += n;
    answers.forEach((a, i) => {
      if (!a) { questions[i].noPosition += n; return; }
      questions[i].answered += n;
      addRanking(questions[i].pairs, a, n);
    });
  }
  return { questions, ballots, invalid };
}

// ─── What the change ballot decides ──────────────────────────────────────

export interface ChangeResult {
  /** Winning option of each paragraph: 'cur', an improvement code or a package id. */
  winners: Record<string, string>;
  /** Sections that stay because too few members ranked them. */
  few?: string[];
  /** Packages that won in some of their paragraphs only, and what the members chose for them. */
  split: { pkg: string; kept: boolean }[];
}

/** `minAnswers`: with fewer ballots that rank a question, nothing changes there. */
export function decideChanges(ballot: ChangeBallot, counts: readonly QuestionCount[], minAnswers = 0): ChangeResult {
  const sections = ballot.questions.map((q, i) => ({ q, count: counts[i] })).filter((x): x is { q: SectionQuestion; count: QuestionCount } => x.q.kind === 'section');
  const touches = (pkg: string) => Object.keys(ballot.packages[pkg]);
  const fixed = new Map<string, string>();
  const out = new Set<string>();
  const split: ChangeResult['split'] = [];
  const few = sections.filter(({ count }) => count.answered < minAnswers).map(({ q }) => q.paragraph);
  const done = (winners: Record<string, string>): ChangeResult => ({ winners, split, ...(few.length ? { few } : {}) });
  // A package enters whole or not at all: it needs every one of its sections.
  for (const pkg of Object.keys(ballot.packages)) if (touches(pkg).some((p) => few.includes(p))) out.add(pkg);

  /** The package takes all its paragraphs; any other package on one of them can no longer enter whole. */
  const enter = (pkg: string) => {
    for (const p of touches(pkg)) fixed.set(p, pkg);
    for (const other of Object.keys(ballot.packages)) {
      if (other !== pkg && touches(other).some((p) => fixed.get(p) === pkg)) out.add(other);
    }
  };

  for (;;) {
    const winners: Record<string, string> = {};
    for (const { q, count } of sections) {
      const taken = fixed.get(q.paragraph);
      if (taken) { winners[q.paragraph] = taken; continue; }
      if (few.includes(q.paragraph)) { winners[q.paragraph] = CURRENT; continue; }
      const among = q.options.map((_, i) => i).filter((i) => !out.has(q.options[i]));
      winners[q.paragraph] = q.options[schulzeWinner(count.pairs, 0, among)];
    }
    const open = Object.keys(ballot.packages).sort().filter((pkg) => !out.has(pkg) && ![...fixed.values()].includes(pkg));
    const whole = open.find((pkg) => touches(pkg).every((p) => winners[p] === pkg));
    if (whole) { enter(whole); continue; }
    const partly = open.find((pkg) => touches(pkg).some((p) => winners[p] === pkg));
    if (!partly) return done(winners);
    const i = ballot.questions.findIndex((q) => q.kind === 'package' && q.pkg === partly);
    const { pairs, answered } = counts[i];
    const kept = answered >= minAnswers && pairs[0][1] > pairs[1][0];
    split.push({ pkg: partly, kept });
    if (kept) enter(partly); else out.add(partly);
  }
}

/** The improvements that entered the new text, by paragraph. */
export function winningImprovements(ballot: ChangeBallot, result: ChangeResult): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [paragraph, option] of Object.entries(result.winners)) {
    if (option === CURRENT) continue;
    out[paragraph] = ballot.packages[option]?.[paragraph] ?? option;
  }
  return out;
}

/**
 * Why two paragraphs cannot be put against each other in the final vote, or
 * '' when they can: this vote changed at least one of them, and they are not
 * parts of one package, which stays or goes whole.
 */
export function pairRefusal(ballot: ChangeBallot, result: ChangeResult, a: string, b: string): '' | 'notChanged' | 'samePackage' {
  const [x, y] = [result.winners[a] ?? CURRENT, result.winners[b] ?? CURRENT];
  if (x === CURRENT && y === CURRENT) return 'notChanged';
  return x === y ? 'samePackage' : '';
}

/** The paragraphs that go back together with one: all of its package. */
export const goesWith = (ballot: ChangeBallot, result: ChangeResult, paragraph: string): string[] =>
  Object.keys(ballot.packages[result.winners[paragraph] ?? CURRENT] ?? { [paragraph]: '' });

// ─── The final ballot ────────────────────────────────────────────────────

/** new: with what won · fast: only what entered by the fast path · none: as published · reject: no text at all. */
export type FinalOption = 'new' | 'fast' | 'none' | 'reject';
export type FollowUp = 'round' | 'archive';

export interface FinalQuestionText { kind: 'text'; options: FinalOption[] }
export interface FinalQuestionFollowUp { kind: 'followup'; options: ['round', 'archive'] }
/** Two paragraphs whose changes do not stand together, as enough members (or a drawn one) said. */
export interface FinalQuestionConflict { kind: 'conflict'; a: string; b: string; options: ['both', 'a', 'b'] }
export type FinalQuestion = FinalQuestionText | FinalQuestionFollowUp | FinalQuestionConflict;
export interface FinalBallot { questions: FinalQuestion[] }

export function buildFinalBallot(input: {
  hasNew: boolean;
  hasFast: boolean;
  mayRepeat: boolean;
  conflicts?: { a: string; b: string }[];
}): FinalBallot {
  const options: FinalOption[] = [...(input.hasNew ? ['new' as const] : []), ...(input.hasFast ? ['fast' as const] : []), 'none', 'reject'];
  const questions: FinalQuestion[] = [{ kind: 'text', options }];
  if (input.hasNew) {
    for (const c of input.conflicts ?? []) questions.push({ kind: 'conflict', a: c.a, b: c.b, options: ['both', 'a', 'b'] });
    if (input.mayRepeat) questions.push({ kind: 'followup', options: ['round', 'archive'] });
  }
  return { questions };
}

/** On a tie the text that changes least stays, and no text before any text. */
const LEAST_CHANGE: FinalOption[] = ['reject', 'none', 'fast', 'new'];

export interface FinalResult {
  /** The text the ranking put first. */
  first: FinalOption;
  /** The text in force after quorum and majority: 'reject' when none is. */
  adopted: FinalOption;
  next: 'adopt' | 'round' | 'archive';
  turnoutPct: number;
  quorumMet: boolean;
  majorityMet: boolean;
  /** For and against one to one with «no text»: of the adopted text, or of the first when none is. */
  versusReject: [number, number];
  conflicts: { a: string; b: string; keep: 'both' | 'a' | 'b' }[];
}

export function decideFinal(
  ballot: FinalBallot,
  counted: { questions: readonly QuestionCount[]; ballots: number },
  terms: { eligible: number; quorumPct: number; majority: MajorityRule; majorityFirst?: boolean },
): FinalResult {
  const q = ballot.questions[0] as FinalQuestionText;
  const { pairs, answered } = counted.questions[0];
  const fallback = q.options.indexOf(LEAST_CHANGE.find((o) => q.options.includes(o))!);
  // No single winner: of those tied, the one that changes least.
  const tied = answered === 0 ? [] : schulzeWinners(pairs);
  const leastOf = (among: readonly number[]) => q.options.indexOf(LEAST_CHANGE.find((o) => among.includes(q.options.indexOf(o)))!);
  const w = tied.length === 0 ? fallback : leastOf(tied);
  const first = q.options[w];
  const r = q.options.indexOf('reject');
  const against = (i: number): [number, number] => (i === r ? [0, answered] : [pairs[i][r], pairs[r][i]]);
  const turnoutPct = terms.eligible > 0 ? (counted.ballots * 100) / terms.eligible : 0;
  const quorumMet = counted.ballots > 0 && turnoutPct >= terms.quorumPct;
  const passes = (i: number) => i !== r && meetsMajority(...against(i), terms.majority);
  // The first text may lack a raised majority that another one has: those
  // without it leave first, and the ranking picks among the rest.
  const able = q.options.map((_, i) => i).filter(passes);
  const best = !terms.majorityFirst ? (passes(w) ? w : r) : able.length ? leastOf(schulzeWinners(pairs, able)) : r;
  const majorityMet = best !== r;
  const adopted = quorumMet && majorityMet ? q.options[best] : 'reject';
  const versusReject = against(best === r ? w : best);

  const conflicts: FinalResult['conflicts'] = [];
  let again = false;
  ballot.questions.forEach((question, i) => {
    const p = counted.questions[i]?.pairs;
    if (question.kind === 'conflict') {
      conflicts.push({ a: question.a, b: question.b, keep: question.options[schulzeWinner(p, 0)] });
    } else if (question.kind === 'followup') {
      again = p[0][1] > p[1][0];
    }
  });
  const next = adopted === 'new' ? 'adopt' : again && quorumMet ? 'round' : adopted === 'reject' ? 'archive' : 'adopt';
  return { first, adopted, next, turnoutPct, quorumMet, majorityMet, versusReject, conflicts };
}
