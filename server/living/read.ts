/**
 * What a reader of a living text gets.
 *
 * States are worked out here from the stored facts, for the whole round in
 * one pass, so the text, the map, the lists and the counters all show the
 * same picture. Names travel once, in `people`.
 */
import {
  improvementState, issueState, mustAnswer, objectionState, phaseOf, questionState, supportLimit,
  type Clock, type ItemState, type Phase, type Solver,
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
  const [facts, solutions] = await Promise.all([deliberationRepo.itemFacts(d), deliberationRepo.solutions(d.proposalId)]);
  const phase = phaseOf(clockOf(d, now));
  const { limits } = d.rules;
  const byId = new Map(facts.map((f) => [f.id, f]));
  const objectionsOn = new Map<number, Facts[]>();
  for (const f of facts) if (f.type === 'objection' && f.targetId && !f.withdrawnAt) objectionsOn.set(f.targetId, [...(objectionsOn.get(f.targetId) ?? []), f]);
  const solversOf = new Map<string, Solver[]>();
  for (const s of solutions) {
    const by = byId.get(s.improvementId);
    if (!by) continue;
    const key = `${s.objectionId}#${s.issueNo}`;
    solversOf.set(key, [...(solversOf.get(key) ?? []), { withdrawn: !!by.withdrawnAt, inText: !!by.mergedAt || by.outcome === 'won' }]);
  }
  return facts.map((f): ItemCard => {
    const against = objectionsOn.get(f.id) ?? [];
    const common = { ...f, issueStates: [] as ItemCard['issueStates'], strong: false, objections: against.length };
    if (f.type === 'improvement') {
      const windowObjection = !!f.windowEndsAt && against.some((o) => o.inWindowNo === f.windowNo && o.authorId !== f.authorId && o.authorId !== f.ownerId);
      const it = { ...f, windowObjection };
      return { ...common, state: improvementState(it, limits, phase), limit: supportLimit(it, limits, phase) };
    }
    if (f.type === 'question') return { ...common, state: questionState({ ...f, answers: f.answerCount }), limit: limits.metoo, strong: mustAnswer({ ...f, answers: f.answerCount }, limits) };
    const target = f.targetId ? byId.get(f.targetId) : undefined;
    const issueStates = f.issues.map((_, i) => issueState(solversOf.get(`${f.id}#${i}`) ?? []));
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

/** The whole page: the text with its counters, the steps, the ballot that is open, and what this member has done. */
export async function overview(d: Deliberation, viewer: { id?: number; member: boolean }) {
  const now = livingNow();
  const [blocks, items, versions, elections, talkCounts, mine, joinedAt] = await Promise.all([
    deliberationRepo.blocks(d), cards(d, now), deliberationRepo.versions(d.proposalId), deliberationRepo.elections(d.proposalId),
    deliberationRepo.talkCounts(d.proposalId),
    viewer.id ? deliberationRepo.mine(d.proposalId, viewer.id) : null,
    viewer.id ? deliberationRepo.joinedAt(d.communityId, viewer.id) : undefined,
  ]);
  const open = elections[elections.length - 1];
  const ballotsCast = open && !open.closedAt && open.opensAt <= now ? await deliberationRepo.ballotsCast(d.proposalId, open.no) : null;
  const review = open?.closedAt ? await deliberationRepo.checksAndFlags(d.proposalId, open.no) : null;
  const { proposalId, communityId, step, cycle, rules, testPace, openedAt, tidyAt, quietAt, freezeAt, lockAt, lockedAt, stepDueAt, versionMajor, versionMinor, outcome, closedAt } = d;
  return {
    proposalId, communityId, step, cycle, rules, testPace, openedAt, tidyAt, quietAt, freezeAt, lockAt, lockedAt, stepDueAt, outcome, closedAt,
    now, phase: phaseOf(clockOf(d, now)) as Phase, version: { major: versionMajor, minor: versionMinor },
    blocks: blocks.map(({ id, kind, code, article, marker, text, rev }) => ({ id, kind, code, article, marker, text, rev })),
    items, talkCounts,
    versions: versions.map(({ major, minor, cycle: round, kind, itemId, textHash, createdAt }) => ({ major, minor, cycle: round, kind, itemId, textHash, createdAt })),
    elections: elections.map((e) => ({
      no: e.no, kind: e.kind, cycle: e.cycle, ballot: e.ballot, eligible: e.eligible, membersUntil: e.membersUntil, opensAt: e.opensAt, closesAt: e.closesAt, closedAt: e.closedAt, result: e.result,
      cast: e === open ? ballotsCast : e.result?.ballots ?? null,
      mayVote: !!joinedAt && joinedAt <= e.membersUntil,
    })),
    review: review && {
      checks: review.checks.map(({ id, userId, dueAt, doneAt, replacedAt, verdict, note }) => ({ id, userId, dueAt, doneAt, replacedAt, verdict, note })),
      flags: review.flags,
    },
    viewer: { id: viewer.id ?? null, member: viewer.member, ...(mine ?? { supports: [], marks: [], opinions: [], checks: [] }) },
    people: await peopleOf([...items.flatMap((i) => [i.authorId, i.ownerId]), ...(review?.checks.map((c) => c.userId) ?? []), ...(review?.flags.map((f) => f.authorId) ?? [])]),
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
  const found = (await deliberationRepo.blockRevisions(row.blockId!)).find((r) => r.rev === row.baseRev);
  return found ? { rev: found.rev, text: found.text } : null;
}

export async function paragraph(d: Deliberation, blockId: number) {
  const [revisions, sources, events] = await Promise.all([
    deliberationRepo.blockRevisions(blockId), sourcesOf(d.proposalId, { blockId }), deliberationRepo.events(d.proposalId, { blockId, limit: 40 }),
  ]);
  return { revisions, sources, events, people: await peopleOf([...sources.flatMap((s) => [s.addedBy, ...s.challenges.map((c) => c.userId)]), ...events.map((e) => e.actorId)]) };
}

export async function history(proposalId: number, before: number | null) {
  const events = await deliberationRepo.events(proposalId, { before, limit: 50 });
  return { events, next: events.length === 50 ? events[49].id : null, people: await peopleOf(events.map((e) => e.actorId)) };
}

