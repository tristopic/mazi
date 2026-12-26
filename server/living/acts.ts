/**
 * What members do in a living-text deliberation.
 *
 * Every act asks `why()` (shared/living/states.ts) first, the function the
 * buttons are drawn with, so the page and the server cannot disagree on what
 * is allowed. The rest is the act itself and what follows from it.
 */
import {
  STEP, TEXT_ACTS, changesMeaning, freezeRules, issueState, itemCode, mergeWords, objectionState, pairRefusal, questionState, commentCode, sourceCode, splitText,
  variantCode, why, type Act, type ChangeBallot, type ItemState, type LivingRules, type Path, type Solver, type TargetFacts, type Viewer,
} from '@shared/living';
import { visibleText } from '@shared/visible-text';
import type { DeliberationBlock, DeliberationItem, MarkKind, MarkTarget } from '@shared/schema';
import { carry, moreTime, openRound, settle, startNextWindow } from './clock';
import { Refused, type Session } from './session';

export const MAX_PARAGRAPHS = 3000;
export const MAX_TEXT = 1_000_000;

export interface Actor { id: number; member: boolean }

async function stateOf(s: Session, it: DeliberationItem): Promise<ItemState> {
  if (it.type === 'improvement') return s.stateOf(it);
  if (it.type === 'question') return questionState({ ...it, answers: it.answerCount });
  const target = it.targetId ? await s.t.item(it.targetId) : undefined;
  const solvers = await s.t.solversOf(it.id);
  const issues = it.issues.map((_, i) => issueState(solvers.filter((x) => x.issueNo === i).map((x): Solver => ({ withdrawn: !!x.withdrawnAt, inText: !!x.mergedAt || x.outcome === 'won' }))));
  return objectionState({ withdrawnAt: it.withdrawnAt, targetWithdrawn: !!target?.withdrawnAt || target?.outcome === 'lost', issues });
}

async function check(s: Session, act: Act, actor: Actor, it?: DeliberationItem): Promise<void> {
  // What belongs to an earlier round is a record of it: it can be discussed, not moved.
  if (it && it.cycle !== s.d.cycle && TEXT_ACTS.includes(act)) throw new Refused('settled');
  const target: TargetFacts | null = it ? { type: it.type, state: await stateOf(s, it), withdrawnAt: it.withdrawnAt } : null;
  if (target && act === 'support' && it!.type === 'objection' && it!.targetId) {
    const on = await s.t.item(it!.targetId);
    target.inWindow = !!on?.windowEndsAt && it!.inWindowNo === on.windowNo;
  }
  const viewer: Viewer = {
    member: actor.member,
    isMaker: it?.ownerId === actor.id,
    supports: it ? (await s.t.supportedRev(it.id, actor.id)) === it.rev : false,
    objects: it?.type === 'improvement' ? await s.t.hasOpenObjection(it.id, actor.id) : false,
    openObjections: act === 'object' ? await s.t.openObjectionCount(actor.id) : 0,
    openImprovements: act === 'improve' ? await s.t.openImprovementCount(actor.id) : 0,
    openQuestions: act === 'question' ? await s.t.openQuestionCount(actor.id) : 0,
  };
  const refusal = why(act, s.clock, viewer, target, s.rules, !!s.d.closedAt);
  if (refusal) throw new Refused(refusal);
}

async function itemOf(s: Session, id: number, type?: DeliberationItem['type']): Promise<DeliberationItem> {
  const it = await s.t.item(id);
  if (!it || (type && it.type !== type)) throw new Refused('notFound');
  return it;
}

async function paragraphOf(s: Session, id: number): Promise<DeliberationBlock> {
  const block = await s.t.block(id);
  if (!block?.code) throw new Refused('noParagraph');
  return block;
}

// ─── The text ────────────────────────────────────────────────────────────

export function checkText(text: string): void {
  if (text.length > MAX_TEXT) throw new Refused('textTooLong');
  const paragraphs = splitText(text).filter((b) => b.kind === 'text').length;
  if (paragraphs === 0) throw new Refused('noText');
  if (paragraphs > MAX_PARAGRAPHS) throw new Refused('tooManyParagraphs', { max: MAX_PARAGRAPHS });
}

/** Steps 2 and 3: the rules and the text are fixed, the clock starts. */
export async function publish(s: Session, text: string, terms: Partial<Pick<LivingRules, 'majority' | 'quorumPct' | 'drawnText' | 'drawnCount'>>): Promise<void> {
  if (s.d.step !== STEP.IDEA) throw new Refused('notDraft');
  checkText(text);
  const { openDays, finalVoteDays } = s.rules;
  await s.t.patch({ rules: freezeRules({ members: await s.t.memberCount(s.t.now), openDays, finalVoteDays, testPace: s.d.testPace, ...terms }) });
  await s.t.event('published');
  await openRound(s, text);
  s.tell({ kind: 'published', to: 'members', at: s.d.lockAt! });
}

/** A wording written on an older version of the paragraph, on the present one. */
async function fitted(s: Session, block: DeliberationBlock, text: string, baseRev: number): Promise<string> {
  let fit: string | null = text;
  if (baseRev !== block.rev) {
    const base = await s.t.blockText(block.id, baseRev);
    if (base === undefined) throw new Refused('badVersion');
    fit = mergeWords(base, block.text, text);
    if (fit === null) throw new Refused('wordsTaken', { current: block.text, rev: block.rev });
  }
  if (visibleText(fit).trim() === visibleText(block.text).trim()) throw new Refused('noChange');
  return fit;
}

async function notTwice(s: Session, blockId: number, text: string, except?: number): Promise<void> {
  const same = (await s.t.liveImprovements(blockId)).find((i) => i.id !== except && i.text === text);
  if (same) throw new Refused('sameAsOther', { code: same.code, itemId: same.id });
}

/** An improvement that only stands with others: they must exist, on other paragraphs, and be few enough to read as one. */
async function checkPackage(s: Session, blockId: number, needs: number[], self?: number): Promise<void> {
  const seen = new Map<number, number>();
  let next = needs;
  while (next.length) {
    const found = await s.t.items(next);
    if (found.length !== new Set(next).size) throw new Refused('packageBroken');
    next = [];
    for (const it of found) {
      if (it.type !== 'improvement' || !it.blockId || it.withdrawnAt || it.outcome === 'lost' || it.cycle !== s.d.cycle) throw new Refused('packageBroken', { code: it.code });
      seen.set(it.id, it.blockId);
      if (!it.mergedAt) next.push(...it.needs.filter((n) => !seen.has(n) && n !== self));
    }
  }
  const sections = new Set([...seen.values()]);
  if (sections.has(blockId) || sections.size !== seen.size) throw new Refused('packageBroken');
  if (sections.size + 1 > s.rules.packageSections) throw new Refused('packageSections', { max: s.rules.packageSections });
}

export interface NewImprovement {
  blockId: number;
  text: string;
  baseRev: number;
  title?: string | null;
  body: string;
  path: Path;
  variantOf?: number | null;
  needs?: number[];
  solves?: { objectionId: number; issueNo: number }[];
}

export async function improve(s: Session, actor: Actor, input: NewImprovement): Promise<DeliberationItem> {
  await check(s, 'improve', actor);
  const block = await paragraphOf(s, input.blockId);
  const text = await fitted(s, block, input.text.trim(), input.baseRev);
  await notTwice(s, block.id, text);
  const needs = [...new Set(input.needs ?? [])];
  if (needs.length) await checkPackage(s, block.id, needs);

  let code: string;
  let parentId: number | null = null;
  if (input.variantOf) {
    const from = await itemOf(s, input.variantOf, 'improvement');
    const root = from.parentId ? await itemOf(s, from.parentId, 'improvement') : from;
    if (root.blockId !== block.id) throw new Refused('badTarget');
    await s.t.patchItem(root.id, { variantSeq: root.variantSeq + 1 });
    code = variantCode(root.code, root.variantSeq + 1);
    parentId = root.id;
  } else {
    code = itemCode('improvement', await s.t.nextNumber('improvementSeq'));
  }
  const it = await s.t.insertItem({
    type: 'improvement', code, blockId: block.id, parentId, authorId: actor.id, ownerId: actor.id, title: input.title || null, body: input.body,
    text, baseRev: block.rev, needs,
    // A variant is judged next to its first form and a package as a whole: both by vote.
    path: needs.length || parentId ? 'vote' : input.path,
  });
  await s.t.addSolutions(it.id, await solvable(s, input.solves ?? []));
  await s.t.event('improvement', { actorId: actor.id, itemId: it.id, blockId: block.id });
  return it;
}

async function solvable(s: Session, points: { objectionId: number; issueNo: number }[]) {
  const unique = new Map(points.map((p) => [`${p.objectionId}#${p.issueNo}`, p]));
  const told = new Set<number>();
  for (const p of unique.values()) {
    const o = await itemOf(s, p.objectionId, 'objection');
    if (o.withdrawnAt || p.issueNo < 0 || p.issueNo >= o.issues.length) throw new Refused('badTarget');
    // One improvement that answers several points of an objection is one piece of news.
    if (!told.has(o.id)) s.tell({ kind: 'solutionProposed', to: [o.ownerId], itemId: o.id, code: o.code });
    told.add(o.id);
  }
  return [...unique.values()];
}

/** A new wording under the same code. Who supported or objected to the old one is asked again, unless nothing in it can mean something else (Κ2). */
export async function edit(s: Session, actor: Actor, id: number, input: { text?: string; baseRev?: number; body?: string; title?: string | null }): Promise<DeliberationItem> {
  const it = await itemOf(s, id);
  const adapting = !!it.needsRebaseSince && !it.withdrawnAt;
  await check(s, adapting ? 'adapt' : 'edit', actor, it);
  const words = { ...(input.body === undefined ? {} : { body: input.body }), ...(input.title === undefined ? {} : { title: input.title || null }) };
  if (it.type !== 'improvement' || input.text === undefined || (!adapting && input.text.trim() === it.text)) {
    if (adapting) throw new Refused('noChange');
    const same = await s.t.patchItem(id, words);
    await s.t.keepRevision(same, 'edited');
    return same;
  }
  const block = await paragraphOf(s, it.blockId!);
  const text = await fitted(s, block, input.text.trim(), input.baseRev ?? it.baseRev!);
  await notTwice(s, block.id, text, id);
  const next = await s.t.patchItem(id, { ...words, text, baseRev: block.rev, rev: it.rev + 1, needsRebaseSince: null, windowEndsAt: null, queuedAt: null });
  // Its place on the ballot was given to the wording that passed the 3 days.
  if (it.seatedAt && changesMeaning(it.text!, text)) await s.t.patchItem(id, { seatedAt: null });
  await s.t.keepRevision(next, adapting ? 'adapted' : 'edited');
  const asks = changesMeaning(it.text!, text);
  if (asks) {
    s.tell({ kind: 'confirmSupport', to: (await s.t.supporterIds(id, it.rev)).filter((u) => u !== actor.id), itemId: id, code: it.code });
    // An objection was to the wording it read: like one made early, it counts again once its maker confirms it.
    for (const o of await s.t.standingObjections(id)) if (o.inWindowNo !== null && o.ownerId !== it.ownerId) s.tell({ kind: 'objectedChanged', to: [o.ownerId], itemId: o.id, code: o.code, on: it.code });
    await s.t.moveObjections(id, null, null);
  } else await s.t.carrySupports(id, it.rev, next.rev);
  await s.t.event(adapting ? 'adapted' : 'edited', { actorId: actor.id, itemId: id, blockId: block.id, data: { rev: next.rev, asks } });
  const counted = await s.t.recountSupports(id);
  await settle(s, counted);
  return (await s.t.item(id))!;
}

export async function withdraw(s: Session, actor: Actor, id: number): Promise<void> {
  const it = await itemOf(s, id);
  // A question is discussion: its maker can take it back in any step.
  if (it.type === 'question') {
    if (!actor.member) throw new Refused('notMember');
    if (it.ownerId !== actor.id) throw new Refused('notOwn');
    if (it.withdrawnAt) throw new Refused('gone');
  } else await check(s, 'withdraw', actor, it);
  await s.t.patchItem(id, { withdrawnAt: s.t.now, withdrawnReason: 'owner', windowEndsAt: null, queuedAt: null, needsRebaseSince: null });
  await s.t.event('withdrawn', { actorId: actor.id, itemId: id, blockId: it.blockId });
  if (it.type === 'improvement') {
    s.tell({ kind: 'withdrawn', to: (await s.t.supporterIds(id)).filter((u) => u !== actor.id), itemId: id, code: it.code, at: s.adoptableUntil() });
    await startNextWindow(s, it.blockId!);
  }
}

/** Another member answers for a withdrawn improvement from now on. Its code and its supports stay (Κ9). */
export async function adopt(s: Session, actor: Actor, id: number): Promise<DeliberationItem> {
  const it = await itemOf(s, id);
  await check(s, 'adopt', actor, it);
  const block = await paragraphOf(s, it.blockId!);
  let mine = await s.t.patchItem(id, { ownerId: actor.id, withdrawnAt: null, withdrawnReason: null, needsRebaseSince: null });
  await s.t.event('adopted', { actorId: actor.id, itemId: id, blockId: block.id });
  if (it.baseRev !== block.rev) mine = await carry(s, mine, (await s.t.blockText(block.id, it.baseRev!))!, block, null);
  if (!mine.mergedAt && !mine.needsRebaseSince) await settle(s, await s.t.recountSupports(id));
  return (await s.t.item(id))!;
}

/** `rev` is the wording the member had in front of them; pages opened before it was asked for do not send it. */
export async function support(s: Session, actor: Actor, id: number, on: boolean, rev?: number | null): Promise<DeliberationItem> {
  const it = await itemOf(s, id);
  await check(s, on ? 'support' : 'unsupport', actor, it);
  // A support is for what was read. Taking one back needs no such care.
  if (on && rev && rev !== it.rev) throw new Refused('badVersion', { rev: it.rev });
  if (on) await s.t.setSupport(id, actor.id, it.rev); else await s.t.dropSupport(id, actor.id);
  const counted = await s.t.recountSupports(id);
  await settle(s, counted);
  return (await s.t.item(id))!;
}

// ─── Objections and questions ────────────────────────────────────────────

export async function object(s: Session, actor: Actor, input: { targetId?: number | null; blockId?: number | null; title: string; body: string; issues: string[] }): Promise<DeliberationItem> {
  const target = input.targetId ? await itemOf(s, input.targetId, 'improvement') : undefined;
  await check(s, 'object', actor, target);
  const blockId = target?.blockId ?? (input.blockId ? (await paragraphOf(s, input.blockId)).id : null);
  const issues = input.issues.map((x) => x.trim()).filter(Boolean);
  if (issues.length === 0) throw new Refused('noIssues');
  const inWindow = !!target?.windowEndsAt;
  // A support given to an earlier wording no longer counts; objecting settles it.
  if (target) await s.t.dropSupport(target.id, actor.id);
  const it = await s.t.insertItem({
    type: 'objection', code: itemCode('objection', await s.t.nextNumber('objectionSeq')), blockId, targetId: target?.id ?? null,
    authorId: actor.id, ownerId: actor.id, title: input.title, body: input.body, issues, inWindowNo: inWindow ? target!.windowNo : null,
  });
  await s.t.event('objection', { actorId: actor.id, itemId: it.id, blockId, data: { targetId: target?.id, inWindow } });
  if (inWindow) await moreTime(s, target!);
  if (target) s.tell({ kind: 'objection', to: [target.ownerId], itemId: it.id, code: it.code, on: target.code, inWindow, needsBacker: needsBacker(s) });
  return it;
}

const needsBacker = (s: Session) => (s.rules.objectionBackers ?? 0) > 0;

/** An objection made before the 3 days began, or to another wording, counts in them once its maker says it still stands. */
export async function confirmObjection(s: Session, actor: Actor, id: number): Promise<DeliberationItem> {
  const it = await itemOf(s, id, 'objection');
  await check(s, 'confirm', actor, it);
  const target = it.targetId ? await s.t.item(it.targetId) : undefined;
  if (!target?.windowEndsAt) throw new Refused('badTarget');
  if (it.inWindowNo === target.windowNo) throw new Refused('objectedAlready');
  await s.t.event('objection_confirmed', { actorId: actor.id, itemId: id, blockId: it.blockId });
  await moreTime(s, target);
  s.tell({ kind: 'objection', to: [target.ownerId], itemId: id, code: it.code, on: target.code, inWindow: true, needsBacker: needsBacker(s) });
  return s.t.patchItem(id, { inWindowNo: target.windowNo });
}

export async function ask(s: Session, actor: Actor, input: { targetId?: number | null; blockId?: number | null; body: string; quote?: string | null }): Promise<DeliberationItem> {
  await check(s, 'question', actor);
  const target = input.targetId ? await itemOf(s, input.targetId) : undefined;
  const blockId = target?.blockId ?? (input.blockId ? (await paragraphOf(s, input.blockId)).id : null);
  const it = await s.t.insertItem({
    type: 'question', code: itemCode('question', await s.t.nextNumber('questionSeq')), blockId, targetId: target?.id ?? null,
    authorId: actor.id, ownerId: actor.id, body: input.body, quote: input.quote || null,
  });
  await s.t.event('question', { actorId: actor.id, itemId: it.id, blockId });
  if (target && target.ownerId !== actor.id) s.tell({ kind: 'question', to: [target.ownerId], itemId: it.id, code: it.code, on: target.code });
  return it;
}

/** The one who asked says the answer covers them. */
export async function solve(s: Session, actor: Actor, id: number): Promise<DeliberationItem> {
  const it = await itemOf(s, id, 'question');
  await check(s, 'solve', actor, it);
  await s.t.event('question_solved', { actorId: actor.id, itemId: id, blockId: it.blockId });
  return s.t.patchItem(id, { solvedAt: s.t.now });
}

// ─── Discussion: open in every step ──────────────────────────────────────

export async function comment(s: Session, actor: Actor, input: { itemId?: number | null; blockId?: number | null; parentId?: number | null; body: string; answer?: boolean }) {
  let parent = input.parentId ? await s.t.comment(input.parentId) : undefined;
  if (input.parentId && !parent) throw new Refused('notFound');
  // Three levels are as deep as a conversation is shown; a reply to the third goes next to it.
  if (parent && parent.depth >= 3 && parent.parentId) parent = await s.t.comment(parent.parentId);
  const itemId = parent ? parent.itemId : input.itemId ?? null;
  const it = itemId ? await itemOf(s, itemId) : undefined;
  const answer = !!input.answer && !parent;
  if (answer && it?.type !== 'question') throw new Refused('badTarget');
  await check(s, answer ? 'answer' : 'comment', actor, it);
  const blockId = parent ? parent.blockId : it?.blockId ?? (input.blockId ? (await paragraphOf(s, input.blockId)).id : null);
  const row = await s.t.insertComment({
    code: commentCode(await s.t.nextNumber('commentSeq')), itemId, blockId, parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 1,
    kind: answer ? 'answer' : 'comment', authorId: actor.id, body: input.body,
  });
  if (answer) await s.t.event('answer', { actorId: actor.id, itemId, blockId });
  const to = parent ? parent.authorId : it?.ownerId;
  if (to && to !== actor.id) s.tell({ kind: answer ? 'answer' : 'reply', to: [to], itemId: itemId ?? undefined, code: answer ? it!.code : row.code });
  return row;
}

export async function withdrawComment(s: Session, actor: Actor, id: number): Promise<void> {
  const row = await s.t.comment(id);
  if (!row || row.withdrawnAt) throw new Refused('notFound');
  if (row.authorId !== actor.id) throw new Refused('notOwn');
  await s.t.withdrawComment(row);
}

export async function argue(s: Session, actor: Actor, itemId: number, side: 'pro' | 'con', body: string): Promise<number> {
  const it = await itemOf(s, itemId);
  await check(s, 'argue', actor, it);
  return s.t.insertArgument({ itemId, side, authorId: actor.id, body });
}

export async function withdrawArgument(s: Session, actor: Actor, id: number): Promise<void> {
  const row = await s.t.argument(id);
  if (!row || row.withdrawnAt) throw new Refused('notFound');
  if (row.authorId !== actor.id) throw new Refused('notOwn');
  await s.t.withdrawArgument(id);
}

export async function addSource(s: Session, actor: Actor, input: { itemId?: number | null; blockId?: number | null; title: string; url?: string | null; note?: string | null }): Promise<number> {
  const it = input.itemId ? await itemOf(s, input.itemId) : undefined;
  await check(s, 'source', actor, it);
  const blockId = it?.blockId ?? (input.blockId ? (await paragraphOf(s, input.blockId)).id : null);
  const code = sourceCode(await s.t.nextNumber('sourceSeq'));
  const id = await s.t.insertSource({ code, itemId: it?.id ?? null, blockId, title: input.title, url: input.url || null, note: input.note || null, addedBy: actor.id });
  await s.t.event('source', { actorId: actor.id, itemId: it?.id, blockId, data: { code } });
  return id;
}

export async function challengeSource(s: Session, actor: Actor, id: number, reason: string): Promise<void> {
  if (!actor.member) throw new Refused('notMember');
  const source = await s.t.source(id);
  if (!source || source.withdrawnAt) throw new Refused('notFound');
  if (source.addedBy === actor.id) throw new Refused('own');
  await s.t.challengeSource(id, actor.id, reason);
  if (source.challengeCount === 0) s.tell({ kind: 'sourceChallenged', to: [source.addedBy], itemId: source.itemId ?? undefined, code: source.code });
}

export async function withdrawSource(s: Session, actor: Actor, id: number): Promise<void> {
  const source = await s.t.source(id);
  if (!source || source.withdrawnAt) throw new Refused('notFound');
  if (source.addedBy !== actor.id) throw new Refused('notOwn');
  await s.t.withdrawSource(id);
}

export async function opinion(s: Session, actor: Actor, itemId: number, stance: 'pos' | 'neu' | 'neg', reason: string): Promise<void> {
  const it = await itemOf(s, itemId);
  await check(s, 'opinion', actor, it);
  await s.t.setOpinion(itemId, actor.id, stance, reason);
}

export async function mark(s: Session, actor: Actor, input: { kind: MarkKind; target: MarkTarget; targetId: number; on: boolean }): Promise<void> {
  const { kind, target, targetId, on } = input;
  if (!actor.member) throw new Refused('notMember');
  // Seeing a conflict too belongs to a step and has its own way in.
  if (target === 'flag' || kind === 'agree') throw new Refused('badTarget');
  if (target === 'item') {
    if (kind === 'useful') throw new Refused('badTarget');
    const it = await itemOf(s, targetId, kind === 'metoo' ? 'question' : undefined);
    if (kind === 'metoo' && on) await check(s, 'metoo', actor, it);
  } else {
    if (kind !== 'useful') throw new Refused('badTarget');
    const row = target === 'comment' ? await s.t.comment(targetId) : await s.t.argument(targetId);
    if (!row || row.withdrawnAt) throw new Refused('notFound');
    if (row.authorId === actor.id) throw new Refused('own');
  }
  await s.t.setMark(actor.id, kind, target, targetId, on);
}

// ─── Checking the new text and the count ─────────────────────────────────

/** Any member: these two paragraphs do not stand together (step 8). */
export async function flagConflict(s: Session, actor: Actor, a: string, b: string, reason: string): Promise<number> {
  await check(s, 'flag', actor);
  const codes = new Set((await s.t.blocks()).map((x) => x.code));
  if (a === b || !codes.has(a) || !codes.has(b)) throw new Refused('noParagraph');
  const e = await s.t.election(s.d.electionNo);
  const refusal = e?.result?.change ? pairRefusal(e.ballot as ChangeBallot, e.result.change, a, b) : '';
  if (refusal) throw new Refused(refusal);
  const [blockA, blockB] = [a, b].sort();
  const known = (await s.t.flags(s.d.electionNo)).find((f) => f.kind === 'conflict' && f.blockA === blockA && f.blockB === blockB);
  // The same two again: one more member who sees it.
  if (known) { await s.t.setMark(actor.id, 'agree', 'flag', known.id, true); return known.id; }
  const id = await s.t.insertFlag({ electionNo: s.d.electionNo, kind: 'conflict', authorId: actor.id, blockA, blockB, reason });
  await s.t.setMark(actor.id, 'agree', 'flag', id, true);
  await s.t.event('conflict_flagged', { actorId: actor.id, data: { a: blockA, b: blockB } });
  return id;
}

/** Any member: I see it too, or I take that back. With the supports a change needs for the ballot, it becomes a question of the final vote. */
export async function backConflict(s: Session, actor: Actor, id: number, on: boolean): Promise<void> {
  await check(s, 'flag', actor);
  const flag = (await s.t.flags(s.d.electionNo)).find((f) => f.id === id && f.kind === 'conflict');
  if (!flag) throw new Refused('notFound');
  await s.t.setMark(actor.id, 'agree', 'flag', id, on);
}

/** Any member: this count is wrong, and why (step 10). Everyone can read it; what holds the vote again is the check of the ballot box (box.ts). */
export async function dispute(s: Session, actor: Actor, reason: string): Promise<number> {
  await check(s, 'dispute', actor);
  const id = await s.t.insertFlag({ electionNo: s.d.electionNo, kind: 'dispute', authorId: actor.id, reason });
  await s.t.event('count_disputed', { actorId: actor.id });
  return id;
}

async function drawnTurn(s: Session, actor: Actor) {
  if (!actor.member) throw new Refused('notMember');
  if (!(s.d.step === STEP.CERTIFY ? s.rules.drawnCount : s.rules.drawnText)) throw new Refused('notDrawn');
  const turn = (await s.t.checks(s.d.electionNo)).find((c) => c.userId === actor.id && !c.replacedAt);
  if (!turn || !(s.d.step === STEP.NEW_TEXT || s.d.step === STEP.CERTIFY) || s.d.closedAt) throw new Refused('notDrawn');
  return turn;
}

/** A drawn member answers a flag. One «yes» is enough to ask everyone: the ballot decides, not the two. */
export async function answerFlag(s: Session, actor: Actor, id: number, confirm: boolean, answer: string): Promise<void> {
  await drawnTurn(s, actor);
  // The count has its own verdict; what is answered here is a pair of paragraphs.
  const flag = (await s.t.flags(s.d.electionNo)).find((f) => f.id === id);
  if (!flag) throw new Refused('notFound');
  if (flag.authorId === actor.id) throw new Refused('own');
  if (flag.status !== 'confirmed') await s.t.patchFlag(id, { status: confirm ? 'confirmed' : 'rejected', answer });
  await s.t.event('flag_answered', { actorId: actor.id, data: { flagId: id, confirm } });
}

export async function verdict(s: Session, actor: Actor, value: 'ok' | 'problem', note: string): Promise<void> {
  const turn = await drawnTurn(s, actor);
  // It can hold a vote again: everyone must be able to read why.
  if (value === 'problem' && !note.trim()) throw new Refused('reasonNeeded');
  await s.t.patchCheck(turn.id, { doneAt: s.t.now, verdict: value, note });
  await s.t.event('checked', { actorId: actor.id, data: { verdict: value } });
}

