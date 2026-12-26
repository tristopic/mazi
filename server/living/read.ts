/**
 * What a reader of a living text gets.
 *
 * States are worked out here from the stored facts, for the whole round in
 * one pass, so the text, the map, the lists and the counters all show the
 * same picture. Names travel once, in `people`.
 */
import {
  improvementState, issueState, mustAnswer, offeredCodes, objectionState, phaseOf, questionState, supportLimit,
  type ChangeBallot, type Clock, type ItemState, type Phase, type Solver,
} from '@shared/living';
import type { Deliberation, DeliberationComment, DeliberationItem } from '@shared/schema';
import { deliberationRepo } from '../storage';
import { Refused, livingNow } from './session';

type Facts = Awaited<ReturnType<typeof deliberationRepo.itemFacts>>[number];

export interface ItemCard extends Facts {
  state: ItemState;
  limit: number;
  issueStates: ('ok' | 'prop' | 'open')[];
  strong: boolean;
  /** Open objections on it. */
  objections: number;
}

export const clockOf = (d: Deliberation, now = livingNow()): Clock => ({ step: d.step, now, quietAt: d.quietAt, freezeAt: d.freezeAt, lockAt: d.lockAt });

export async function cards(d: Deliberation, now = livingNow()): Promise<ItemCard[]> {
  const [facts, solutions, absent, elections] = await Promise.all([
    deliberationRepo.itemFacts(d), deliberationRepo.solutions(d.proposalId), deliberationRepo.absentObjections(d), d.lockedAt ? deliberationRepo.elections(d.proposalId) : [],
  ]);
  const changeVote = elections.find((e) => e.kind === 'change' && e.cycle === d.cycle);
  const offered = changeVote ? offeredCodes(changeVote.ballot as ChangeBallot) : new Set<string>();
  const phase = phaseOf(clockOf(d, now));
  const { limits } = d.rules;
  const byId = new Map(facts.map((f) => [f.id, f]));
  const objectionsOn = new Map<number, Facts[]>();
  for (const f of facts) if (f.type === 'objection' && f.targetId && !f.withdrawnAt && !absent.has(f.id)) objectionsOn.set(f.targetId, [...(objectionsOn.get(f.targetId) ?? []), f]);
  const solversOf = new Map<string, Solver[]>();
  for (const s of solutions) {
    const by = byId.get(s.improvementId);
    if (!by) continue;
    const key = `${s.objectionId}#${s.issueNo}`;
    solversOf.set(key, [...(solversOf.get(key) ?? []), { withdrawn: !!by.withdrawnAt, inText: !!by.mergedAt || by.outcome === 'won' }]);
  }
  const issuesOf = (f: Facts) => f.issues.map((_, i) => issueState(solversOf.get(`${f.id}#${i}`) ?? []));
  return facts.map((f): ItemCard => {
    const against = objectionsOn.get(f.id) ?? [];
    const common = { ...f, issueStates: [] as ItemCard['issueStates'], strong: false, objections: against.length };
    if (f.type === 'improvement') {
      const windowObjection = !!f.windowEndsAt && against.some((o) => o.inWindowNo === f.windowNo && o.ownerId !== f.ownerId && o.backers >= (d.rules.objectionBackers ?? 0) && issuesOf(o).some((x) => x !== 'ok'));
      const it = { ...f, windowObjection, leftOut: !!d.lockedAt && !offered.has(f.code) };
      return { ...common, state: improvementState(it, limits, phase), limit: supportLimit(it, limits, phase) };
    }
    if (f.type === 'question') return { ...common, state: questionState({ ...f, answers: f.answerCount }), limit: limits.metoo, strong: mustAnswer({ ...f, answers: f.answerCount }, limits) };
    const target = f.targetId ? byId.get(f.targetId) : undefined;
    const issueStates = issuesOf(f);
    return {
      ...common, issueStates, limit: limits.objection, strong: f.supportCount >= limits.objection,
      state: objectionState({ withdrawnAt: f.withdrawnAt, targetWithdrawn: !!target?.withdrawnAt || target?.outcome === 'lost', issues: issueStates }),
    };
  });
}

async function peopleOf(ids: (number | null | undefined)[]) {
  const rows = await deliberationRepo.people(ids.filter((x): x is number => typeof x === 'number'));
  return Object.fromEntries(rows.map((p) => [p.id, { name: p.name, username: p.username, avatar: p.avatar }]));
}

// ── the whole page ───────────────────────────────────────────────────────

/**
 * What every reader of a text gets alike: the text with its counters, the
 * items, the steps. It is made once and kept until the next act (`stamp`),
 * the next phase, or five minutes, after which a changed name shows too.
 */
async function makeShared(d: Deliberation, now: Date) {
  const [blocks, items, versions, elections, talkCounts] = await Promise.all([
    deliberationRepo.blocks(d), cards(d, now), deliberationRepo.versions(d.proposalId), deliberationRepo.elections(d.proposalId), deliberationRepo.talkCounts(d.proposalId),
  ]);
  const last = elections[elections.length - 1];
  const review = last?.closedAt ? await deliberationRepo.checksAndFlags(d, last.no) : null;
  // The final ballot asks about paragraphs that do not fit: who votes needs the reason too, and it was given after the vote before.
  const asked = last?.kind === 'final' ? elections.find((e) => e.kind === 'change' && e.cycle === last.cycle) : undefined;
  const conflicts = asked ? (await deliberationRepo.checksAndFlags(d, asked.no)).flags.filter((f) => f.kind === 'conflict' && f.status === 'confirmed') : [];
  const { proposalId, communityId, step, cycle, rules, testPace, openedAt, tidyAt, quietAt, freezeAt, lockAt, lockedAt, stepDueAt, versionMajor, versionMinor, outcome, closedAt, kept: keptText } = d;
  const page = {
    proposalId, communityId, step, cycle, rules, testPace, openedAt, tidyAt, quietAt, freezeAt, lockAt, lockedAt, stepDueAt, outcome, closedAt, kept: keptText,
    phase: phaseOf(clockOf(d, now)) as Phase, version: { major: versionMajor, minor: versionMinor },
    blocks: blocks.map(({ id, kind, code, article, marker, text, rev }) => ({ id, kind, code, article, marker, text, rev })),
    items, talkCounts,
    versions: versions.map(({ major, minor, cycle: round, kind, itemId, textHash, createdAt }) => ({ major, minor, cycle: round, kind, itemId, textHash, createdAt })),
    review: review && {
      checks: review.checks.map(({ id, userId, dueAt, doneAt, replacedAt, verdict, note }) => ({ id, userId, dueAt, doneAt, replacedAt, verdict, note })),
      flags: review.flags,
    },
    conflicts,
    people: await peopleOf([...items.flatMap((i) => [i.authorId, i.ownerId]), ...(review?.checks.map((c) => c.userId) ?? []), ...(review?.flags.map((f) => f.authorId) ?? []), ...conflicts.map((f) => f.authorId)]),
  };
  return { page, json: JSON.stringify(page), elections };
}
type Shared = Awaited<ReturnType<typeof makeShared>>;

const kept = new Map<number, { key: string; made: Promise<Shared> }>();
const KEPT_TEXTS = 50;
const KEPT_MS = 5 * 60_000;

function shared(d: Deliberation, now: Date): { key: string; made: Promise<Shared> } {
  const key = [d.stamp, phaseOf(clockOf(d, now)), Math.floor(now.getTime() / KEPT_MS)].join('.');
  let one = kept.get(d.proposalId);
  if (one?.key !== key) {
    one = { key, made: makeShared(d, now) };
    one.made.catch(() => kept.delete(d.proposalId));
  }
  // The one read last goes to the end, so the one that leaves is the one nobody reads.
  kept.delete(d.proposalId);
  kept.set(d.proposalId, one);
  if (kept.size > KEPT_TEXTS) kept.delete(kept.keys().next().value!);
  return one;
}

/** Ballots cast in the election that runs, counted again at most every few seconds. */
const casts = new Map<number, { no: number; at: number; n: Promise<number> }>();
const CAST_MS = 5_000;
function castNow(proposalId: number, no: number): Promise<number> {
  const had = casts.get(proposalId);
  if (had && had.no === no && Date.now() - had.at < CAST_MS) return had.n;
  const n = deliberationRepo.ballotsCast(proposalId, no);
  n.catch(() => casts.delete(proposalId));
  casts.set(proposalId, { no, at: Date.now(), n });
  return n;
}
/** A ballot was just counted here: the next reading counts again. */
export const ballotCounted = (proposalId: number): void => { casts.delete(proposalId); };

/**
 * The whole page for one reader. `tag` names exactly this answer: with the
 * same one, nothing the reader would see has changed, and `body` is not needed.
 */
export async function overviewFor(d: Deliberation, viewerId?: number) {
  const now = livingNow();
  const common = shared(d, now);
  const [{ page, json, elections }, joinedAt] = await Promise.all([common.made, viewerId ? deliberationRepo.joinedAt(d.communityId, viewerId) : undefined]);
  const open = elections[elections.length - 1];
  const cast = open && !open.closedAt && open.opensAt <= now ? await castNow(d.proposalId, open.no) : null;
  const own = async () => ({
    now,
    elections: elections.map((e) => ({
      no: e.no, kind: e.kind, cycle: e.cycle, ballot: e.ballot, eligible: e.eligible, membersUntil: e.membersUntil, opensAt: e.opensAt, closesAt: e.closesAt, closedAt: e.closedAt, result: e.result,
      cast: e === open ? cast : e.result?.ballots ?? null,
      mayVote: !!joinedAt && joinedAt <= e.membersUntil,
    })),
    viewer: { id: viewerId ?? null, member: !!joinedAt, ...(viewerId ? await deliberationRepo.mine(d.proposalId, viewerId) : { supports: [], marks: [], opinions: [], checks: [] }) },
  });
  return {
    tag: `W/"${[d.proposalId, common.key, cast ?? '', viewerId ?? 0, joinedAt?.getTime() ?? 0].join('-')}"`,
    page: async () => ({ ...page, ...(await own()) }),
    /** The same as JSON, without writing the common part out again for each reader. */
    body: async () => `${json.slice(0, -1)},${JSON.stringify(await own()).slice(1)}`,
  };
}

const commentView = (c: DeliberationComment) => ({
  id: c.id, code: c.code, itemId: c.itemId, blockId: c.blockId, parentId: c.parentId, depth: c.depth, kind: c.kind, authorId: c.authorId,
  // What was taken back leaves its place, so the replies under it still make sense.
  body: c.withdrawnAt ? null : c.body, usefulCount: c.usefulCount, createdAt: c.createdAt,
});

export async function talk(proposalId: number, on: { itemId?: number; blockId?: number }, before: number | null, limit: number) {
  const rows = await deliberationRepo.comments(proposalId, on, before, limit);
  const roots = rows.filter((r) => !r.parentId);
  return { comments: rows.map(commentView), next: roots.length === limit ? roots[roots.length - 1].id : null, people: await peopleOf(rows.map((r) => r.authorId)) };
}

async function sourcesOf(proposalId: number, on: { itemId?: number; blockId?: number }) {
  const sources = await deliberationRepo.sourcesOf(proposalId, on);
  const challenges = await deliberationRepo.challengesOf(sources.filter((s) => s.challengeCount > 0).map((s) => s.id));
  return sources.map((s) => ({ ...s, challenges: challenges.filter((c) => c.sourceId === s.id).map(({ userId, reason, createdAt }) => ({ userId, reason, createdAt })) }));
}

/** Everything about one improvement, objection or question. */
export async function item(d: Deliberation, id: number, viewerId?: number) {
  const [row] = await deliberationRepo.itemsById(d.proposalId, [id]);
  if (!row) throw new Refused('notFound');
  const [revisions, args, sources, mine, events, wording, solutions] = await Promise.all([
    deliberationRepo.itemRevisions(id), deliberationRepo.argumentsOf(id), sourcesOf(d.proposalId, { itemId: id }),
    viewerId ? deliberationRepo.opinionOf(id, viewerId) : undefined,
    deliberationRepo.events(d.proposalId, { itemId: id, limit: 40 }),
    row.type === 'improvement' && row.blockId ? baseOf(row) : null, deliberationRepo.solutionsOf(id),
  ]);
  // What others think is shown to those who have said what they think, as reasons and not as a score.
  const opinions = mine ? (await deliberationRepo.opinionsOf(id)).filter((o) => o.userId !== viewerId) : null;
  return {
    item: row, base: wording, solutions, revisions, arguments: args, sources, events,
    opinion: mine ? { stance: mine.stance, reason: mine.reason } : null,
    opinions: opinions?.filter((o) => o.reason.trim()).map((o) => ({ userId: o.userId, stance: o.stance, reason: o.reason })) ?? null,
    people: await peopleOf([
      row.authorId, row.ownerId, ...args.map((a) => a.authorId), ...sources.flatMap((s) => [s.addedBy, ...s.challenges.map((c) => c.userId)]),
      ...events.map((e) => e.actorId), ...(opinions?.map((o) => o.userId) ?? []),
    ]),
  };
}

/** The wording an improvement is compared with: the one it is written on, which for one that entered is the one it replaced. */
async function baseOf(row: DeliberationItem): Promise<{ rev: number; text: string } | null> {
  const found = (await deliberationRepo.blockRevisions(row.proposalId, row.blockId!)).find((r) => r.rev === row.baseRev);
  return found ? { rev: found.rev, text: found.text } : null;
}

export async function paragraph(d: Deliberation, blockId: number) {
  const [revisions, sources, events] = await Promise.all([
    deliberationRepo.blockRevisions(d.proposalId, blockId), sourcesOf(d.proposalId, { blockId }), deliberationRepo.events(d.proposalId, { blockId, limit: 40 }),
  ]);
  // A paragraph always has its first wording; without one it belongs to another text.
  if (revisions.length === 0) throw new Refused('notFound');
  return { revisions, sources, events, people: await peopleOf([...sources.flatMap((s) => [s.addedBy, ...s.challenges.map((c) => c.userId)]), ...events.map((e) => e.actorId)]) };
}

export async function history(proposalId: number, before: number | null) {
  const events = await deliberationRepo.events(proposalId, { before, limit: 50 });
  return { events, next: events.length === 50 ? events[49].id : null, people: await peopleOf(events.map((e) => e.actorId)) };
}

