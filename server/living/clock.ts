/**
 * What time does to a deliberation.
 *
 * `advance` takes everything that is due in the order it was due and does it
 * as of that moment. A sweep that runs an hour late, or not at all until a
 * member opens the page, gives the same text, the same steps and the same
 * dates as one that ran on the second. Running it twice changes nothing.
 */
import { createHash } from 'node:crypto';
import {
  STEP, ballotNeed, buildChangeBallot, buildFinalBallot, composeText, decideChanges, decideFinal, goesWith, improvementState, mergeWords, offeredCodes, pairRefusal,
  plusDays, scheduleFrom, splitText, statusOfStep, winningImprovements,
  type ChangeBallot, type FinalBallot,
} from '@shared/living';
import type { DeliberationBlock, DeliberationItem, KeptText } from '@shared/schema';
import { cryptoShuffle } from '../utils/crypto-shuffle';
import { openBox } from './box';
import type { Session } from './session';

export const hashText = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

type Due = { at: Date; run: () => Promise<void> };

async function nextDue(s: Session): Promise<Due | null> {
  const { t } = s;
  // After the lock nothing can be adapted any more, so nothing expires either.
  const item = await t.nextDue(t.d.lockedAt ? null : s.rules.adaptDays * s.rules.dayMs);
  const step = t.d.stepDueAt;
  // On the same moment the 3 days end first, then the step: a period that
  // ends exactly at the lock still counts.
  if (item && (!step || item.at <= step)) {
    return { at: item.at, run: () => (item.kind === 'window' ? endWindow(s, item.id) : item.kind === 'adapt' ? expireAdaptation(s, item.id) : missedCheck(s, item.id)) };
  }
  return step ? { at: step, run: () => endStep(s) } : null;
}

export async function advance(s: Session): Promise<void> {
  const { t } = s;
  const until = t.now;
  if (!t.d.nextDueAt || t.d.nextDueAt > until) return;
  for (;;) {
    const due = await nextDue(s);
    if (!due || due.at > until) {
      t.now = until;
      await t.patch({ nextDueAt: due?.at ?? null });
      return;
    }
    t.now = due.at;
    await due.run();
  }
}

/** After an act that set a new moment: the sweep must not sleep past it. */
export async function dueBy(s: Session, at: Date): Promise<void> {
  if (!s.d.nextDueAt || at < s.d.nextDueAt) await s.t.patch({ nextDueAt: at });
}

// ─── The 3 days ──────────────────────────────────────────────────────────

/** Give the paragraph's free 3-day period to the improvement that has waited longest at its limit. */
export async function startNextWindow(s: Session, blockId: number): Promise<void> {
  if (s.phase !== 'open') return;
  const live = await s.t.liveImprovements(blockId);
  if (live.some((i) => i.windowEndsAt)) return;
  const ready = live
    .filter((i) => i.path === 'fast' && !i.divertedAt && !i.needsRebaseSince && i.supportCount >= s.rules.limits.fast)
    .sort((a, b) => (a.queuedAt?.getTime() ?? Infinity) - (b.queuedAt?.getTime() ?? Infinity) || a.id - b.id);
  for (const next of ready) {
    // Some of those who supported it may have left while it waited.
    if ((await s.t.recountSupports(next.id)).supportCount >= s.rules.limits.fast) return startWindow(s, next);
    await s.t.patchItem(next.id, { queuedAt: null });
  }
}

async function startWindow(s: Session, next: DeliberationItem): Promise<void> {
  const endsAt = s.days(s.rules.windowDays);
  const it = await s.t.patchItem(next.id, { windowNo: next.windowNo + 1, windowEndsAt: endsAt, queuedAt: null });
  // An objection of its last period stands until it is taken back or solved, however often the 3 days start again.
  await s.t.moveObjections(it.id, next.windowNo, it.windowNo);
  await s.t.event('window_started', { itemId: it.id, blockId: it.blockId, data: { endsAt: endsAt.toISOString() } });
  const objections = (await s.t.standingObjections(it.id)).filter((o) => o.ownerId !== it.ownerId);
  const counts = (o: (typeof objections)[number]) => o.inWindowNo === it.windowNo;
  const alone = (o: (typeof objections)[number]) => o.backers < (s.rules.objectionBackers ?? 0);
  s.tell({ kind: 'windowStarted', to: [it.ownerId], itemId: it.id, code: it.code, at: endsAt, inWindow: objections.some(counts), needsBacker: !objections.some((o) => counts(o) && !alone(o)) });
  for (const o of objections) s.tell({ kind: 'objectedStarted', to: [o.ownerId], itemId: o.id, code: o.code, on: it.code, at: endsAt, inWindow: counts(o), needsBacker: alone(o) });
  await dueBy(s, endsAt);
}

/**
 * An objection that needs a second member and comes on the last day would
 * have no time to find one: the 3 days last one more, once, and never past
 * the lock.
 */
export async function moreTime(s: Session, it: DeliberationItem): Promise<void> {
  const { extraDays, objectionBackers } = s.rules;
  if (!extraDays || !objectionBackers || !it.windowEndsAt || it.extendedNo === it.windowNo || it.windowEndsAt > s.days(1)) return;
  const endsAt = new Date(Math.min(it.windowEndsAt.getTime() + extraDays * s.rules.dayMs, s.d.lockAt!.getTime()));
  if (endsAt <= it.windowEndsAt) return;
  await s.t.patchItem(it.id, { windowEndsAt: endsAt, extendedNo: it.windowNo });
  await s.t.event('window_extended', { itemId: it.id, blockId: it.blockId, data: { endsAt: endsAt.toISOString() } });
}

/** Bring one improvement's 3 days in line with its supports. */
export async function settle(s: Session, it: DeliberationItem): Promise<void> {
  if (it.type !== 'improvement' || !it.blockId) return;
  const enough = it.supportCount >= s.rules.limits.fast;
  if (it.windowEndsAt && !enough) {
    await s.t.patchItem(it.id, { windowEndsAt: null });
    await s.t.event('window_stopped', { itemId: it.id, blockId: it.blockId });
  } else if (!it.windowEndsAt && it.path === 'fast' && !it.divertedAt) {
    if (enough && !it.queuedAt) await s.t.patchItem(it.id, { queuedAt: s.t.now });
    if (!enough && it.queuedAt) await s.t.patchItem(it.id, { queuedAt: null });
  }
  await startNextWindow(s, it.blockId);
}

async function endWindow(s: Session, id: number): Promise<void> {
  // Those who left since they gave their support do not carry it into the text.
  const it = await s.t.recountSupports(id);
  if (it.supportCount < s.rules.limits.fast) return settle(s, it);
  if (await s.t.windowObjection(it)) {
    await s.t.patchItem(id, { windowEndsAt: null, divertedAt: s.t.now });
    await s.t.event('diverted', { itemId: id, blockId: it.blockId });
    s.tell({ kind: 'diverted', to: [it.ownerId], itemId: id, code: it.code });
  } else if (s.rules.sideBySide && await meetsRival(s, it)) {
    await s.t.patchItem(id, { windowEndsAt: null, divertedAt: s.t.now, seatedAt: s.t.now });
    await s.t.event('seated', { itemId: id, blockId: it.blockId });
    s.tell({ kind: 'seated', to: [it.ownerId], itemId: id, code: it.code });
  } else {
    await merge(s, it);
  }
  await startNextWindow(s, it.blockId!);
}

/** Whether entering now would take the words from under another that has already earned its place on the ballot. */
async function meetsRival(s: Session, it: DeliberationItem): Promise<boolean> {
  const block = (await s.t.block(it.blockId!))!;
  for (const other of await s.t.liveImprovements(block.id)) {
    if (other.id === it.id || other.needsRebaseSince || other.text === it.text || mergeWords(block.text, it.text!, other.text!) !== null) continue;
    if ((await s.t.recountSupports(other.id)).supportCount >= ballotNeed(other, s.rules.limits)) return true;
  }
  return false;
}

// ─── Into the text ───────────────────────────────────────────────────────

async function textNow(s: Session): Promise<string> {
  return composeText(await s.t.blocks());
}

/** The improvement becomes the paragraph; every other one on it is carried over or handed back to its maker. */
export async function merge(s: Session, it: DeliberationItem): Promise<void> {
  const { t } = s;
  const before = (await t.block(it.blockId!))!;
  const version = { major: t.d.versionMajor, minor: t.d.versionMinor + 1 };
  const block = await t.reviseBlock(before, it.text!, version, it.id);
  await t.patchItem(it.id, { windowEndsAt: null, queuedAt: null, mergedAt: t.now });
  await t.addVersion({ ...version, kind: 'fast', itemId: it.id, textHash: hashText(await textNow(s)) });
  await t.patch({ versionMinor: version.minor });
  await t.event('merged', { itemId: it.id, blockId: block.id, data: { version: `${version.major}.${version.minor}` } });
  s.tell({ kind: 'merged', to: [it.ownerId, ...await t.supporterIds(it.id)], itemId: it.id, code: it.code, version: `v${version.major}.${version.minor}` });
  for (const other of await t.liveImprovements(block.id)) await carry(s, other, before.text, block, it.id);
}

/**
 * Carry an improvement from the wording it was written on to the paragraph's
 * present one. When all it asked for is already there it counts as entered;
 * when it touches the words that changed, its maker has some days to adapt it.
 */
export async function carry(s: Session, it: DeliberationItem, base: string, block: DeliberationBlock, viaId: number | null): Promise<DeliberationItem> {
  const { t } = s;
  // One that already waits for its maker keeps its date: a second change does not give more days.
  if (it.needsRebaseSince && it.text !== block.text) return it;
  const carried = mergeWords(base, block.text, it.text!);
  if (it.text === block.text || carried === block.text) {
    await t.event('merged_same', { itemId: it.id, blockId: block.id });
    return t.patchItem(it.id, { windowEndsAt: null, queuedAt: null, needsRebaseSince: null, mergedAt: t.now, mergedViaId: viaId });
  }
  if (carried === null) {
    const until = s.days(s.rules.adaptDays);
    await t.event('needs_rebase', { itemId: it.id, blockId: block.id });
    // Nothing can be adapted after the lock. When that is this very moment, the lock itself tells the maker.
    const last = t.d.lockAt && t.d.lockAt < until ? t.d.lockAt : until;
    if (last > t.now) s.tell({ kind: 'needsRebase', to: [it.ownerId], itemId: it.id, code: it.code, at: last });
    await dueBy(s, until);
    return t.patchItem(it.id, { windowEndsAt: null, queuedAt: null, needsRebaseSince: t.now });
  }
  const next = await t.patchItem(it.id, { text: carried, baseRev: block.rev, rev: it.rev + 1 });
  await t.keepRevision(next, 'carried');
  await t.carrySupports(it.id, it.rev, next.rev);
  return next;
}

async function expireAdaptation(s: Session, id: number): Promise<void> {
  const it = await s.t.patchItem(id, { needsRebaseSince: null, withdrawnAt: s.t.now, withdrawnReason: 'expired' });
  await s.t.event('expired', { itemId: id, blockId: it.blockId });
  s.tell({ kind: 'expired', to: [it.ownerId], itemId: id, code: it.code, at: s.adoptableUntil() });
}

// ─── Steps ───────────────────────────────────────────────────────────────

async function toStep(s: Session, step: number, dueAt: Date | null, extra: Record<string, unknown> = {}): Promise<void> {
  await s.t.patch({ step, stepDueAt: dueAt, ...extra });
  // Lists and countdowns elsewhere show the end of the round, not of each small step in it.
  await s.t.setProposal({ status: statusOfStep(step), phaseDeadline: step <= STEP.LOCK ? s.d.lockAt : dueAt });
  await s.t.event('step', { data: { step, cycle: s.d.cycle } });
}

export async function openRound(s: Session, text: string): Promise<void> {
  const { t } = s;
  const major = t.d.versionMajor + 1;
  const when = scheduleFrom(t.now, s.rules);
  await t.patch({ versionMajor: major, versionMinor: 0, openedAt: t.now, tidyAt: when.tidyAt, quietAt: when.quietAt, freezeAt: when.freezeAt, lockAt: when.lockAt, lockedAt: null });
  await t.insertBlocks(splitText(text).map((b, position) => ({ ...b, position })), { major, minor: 0 });
  await t.addVersion({ major, minor: 0, kind: 'published', textHash: hashText(await textNow(s)) });
  await toStep(s, STEP.OPEN, when.tidyAt);
  await t.patch({ nextDueAt: when.tidyAt });
}

async function endStep(s: Session): Promise<void> {
  const { t } = s;
  switch (t.d.step) {
    case STEP.OPEN: return toStep(s, STEP.TIDY, t.d.quietAt);
    case STEP.TIDY: return toStep(s, STEP.LOCK, t.d.lockAt);
    case STEP.LOCK: return t.d.lockedAt ? openElection(s) : lock(s);
    case STEP.CHANGE_VOTE: return closeChangeVote(s);
    case STEP.NEW_TEXT: return openFinalVote(s);
    case STEP.FINAL_VOTE: return closeFinalVote(s);
    case STEP.CERTIFY: return certify(s);
  }
}

/** The lock: what is on the ballot is fixed and can be read before voting opens. */
async function lock(s: Session): Promise<void> {
  const { t } = s;
  await t.patch({ lockedAt: t.now });
  await t.event('locked');
  await t.recountAllSupports();
  const live = await t.liveImprovements();
  // No 3 days run any more; what is left out is known once the ballot is made.
  const ready = live.filter((i) => improvementState({ ...i, windowObjection: false }, s.rules.limits, s.phase) === 'onballot');
  const order = (await t.blocks()).filter((b) => b.code);
  const codeOf = new Map(order.map((b) => [b.id, b.code!]));
  const known = new Map((await t.items([...new Set(ready.flatMap((i) => i.needs))])).map((i) => [i.id, i]));
  const ballot = buildChangeBallot(
    ready.map((i) => ({
      code: i.code, paragraph: codeOf.get(i.blockId!)!, supportCount: i.supportCount, onBallot: true,
      // What it needed and is already in the text is there; anything else must be on the ballot too.
      needs: i.needs.filter((id) => !known.get(id)?.mergedAt).map((id) => known.get(id)?.code ?? `#${id}`),
    })),
    order.map((b) => b.code!),
    s.rules.packageSections,
  );
  const offered = offeredCodes(ballot);
  const noRoom = new Set(ballot.leftOut.filter((x) => x.reason === 'room').flatMap((x) => x.code.split('+')));
  for (const i of live) {
    if (offered.has(i.code)) continue;
    const reason = i.needsRebaseSince ? 'rebase' as const : !ready.includes(i) ? 'supports' as const : noRoom.has(i.code) || i.needs.length === 0 ? 'room' as const : 'package' as const;
    s.tell({ kind: 'missed', to: [i.ownerId], itemId: i.id, code: i.code, reason });
  }
  if (ballot.questions.length === 0) {
    // Nothing to choose between: straight to the vote on the text as it stands.
    await t.patch({ stepDueAt: s.days(s.rules.previewDays) });
    return;
  }
  const opensAt = s.days(s.rules.previewDays);
  const no = t.d.electionNo + 1;
  await t.insertElection({
    no, kind: 'change', ballot, eligible: 0, membersUntil: t.now, opensAt, closesAt: plusDays(opensAt, s.rules.changeVoteDays, s.rules),
  });
  await t.patch({ electionNo: no, stepDueAt: opensAt });
}

/** The day after the lock: open the ballot that was fixed, or go on to the final vote when there was none. */
async function openElection(s: Session): Promise<void> {
  const { t } = s;
  const e = await t.election(t.d.electionNo);
  if (!e || e.closedAt || e.kind !== 'change') return openFinalVote(s);
  await t.patchElection(e.no, { eligible: await t.memberCount(e.membersUntil) });
  await toStep(s, STEP.CHANGE_VOTE, e.closesAt);
  s.tell({ kind: 'voteOpened', to: 'members', at: e.closesAt, final: false });
}

/** Count an election's ballots. More of them than signatures means some were not cast by members: said out loud, and the check of the box says so too. */
async function count(s: Session, no: number, ballot: ChangeBallot | FinalBallot) {
  const counted = await openBox(s, { no, ballot });
  return counted.box.enough ? counted : { ...counted, issued: counted.box.signatures };
}

async function closeChangeVote(s: Session): Promise<void> {
  const { t } = s;
  const e = (await t.election(t.d.electionNo))!;
  const ballot = e.ballot as ChangeBallot;
  const counted = await count(s, e.no, ballot);
  const change = decideChanges(ballot, counted.questions, s.rules.minAnswers);
  await t.patchElection(e.no, { closedAt: t.now, result: { ...counted, change } });
  const winners = winningImprovements(ballot, change);
  const won = new Set(Object.values(winners));

  const asked = await t.liveImprovements();
  const byCode = new Map(asked.map((i) => [i.code, i]));
  const lost = [...offeredCodes(ballot)].filter((c) => !won.has(c) && byCode.has(c)).map((c) => byCode.get(c)!);
  await t.patchItems([...won].map((c) => byCode.get(c)!.id), { outcome: 'won', queuedAt: null });
  await t.patchItems(lost.map((i) => i.id), { outcome: 'lost', queuedAt: null });
  for (const c of won) s.tell({ kind: 'won', to: [byCode.get(c)!.ownerId], itemId: byCode.get(c)!.id, code: c });
  for (const i of lost) s.tell({ kind: 'lost', to: [i.ownerId], itemId: i.id, code: i.code });

  if (won.size) {
    const version = { major: t.d.versionMajor + 1, minor: 0 };
    const blocks = new Map((await t.blocks()).map((b) => [b.code, b]));
    for (const [paragraph, code] of Object.entries(winners)) {
      const it = byCode.get(code)!;
      await t.reviseBlock(blocks.get(paragraph)!, it.text!, version, it.id);
      await t.event('won', { itemId: it.id, blockId: it.blockId, data: { version: `${version.major}.0` } });
    }
    await t.addVersion({ ...version, kind: 'ballot', textHash: hashText(await textNow(s)) });
    await t.patch({ versionMajor: version.major, versionMinor: 0 });
  }
  await t.event('change_vote_closed', { data: { electionNo: e.no, ballots: counted.ballots, changed: won.size } });
  s.tell({ kind: 'changesCounted', to: 'members', count: won.size });
  if (won.size === 0) return openFinalVote(s);
  await toStep(s, STEP.NEW_TEXT, s.days(s.rules.verifyDays));
  if (s.rules.drawnText) await drawCheckers(s, s.rules.checkers, s.rules.verifyDays);
}

async function openFinalVote(s: Session, repeat = false): Promise<void> {
  const { t } = s;
  await t.closeChecks(t.d.electionNo);
  const versions = await t.versions();
  const previous = await t.election(t.d.electionNo);
  let ballot: FinalBallot;
  if (repeat) ballot = previous!.ballot as FinalBallot;
  else {
    const flags = previous && previous.cycle === t.d.cycle ? await t.flags(previous.no) : [];
    const seen = new Set<string>();
    const change = previous?.result?.change;
    const asked = flags.filter((f) => f.kind === 'conflict' && f.blockA && f.blockB && (f.status === 'confirmed' || f.supports >= s.rules.limits.ballot));
    // What became of each is part of the record.
    for (const f of flags) if (f.kind === 'conflict' && f.status === 'open') await t.patchFlag(f.id, { status: asked.includes(f) ? 'confirmed' : 'rejected' });
    const conflicts = asked.sort((x, y) => y.supports - x.supports || x.id - y.id)
      .map((f) => ({ a: f.blockA!, b: f.blockB! }))
      .filter((c) => !change || !pairRefusal(previous!.ballot as ChangeBallot, change, c.a, c.b))
      // A paragraph can be asked about once: two questions could give it two answers.
      .filter((c) => !seen.has(c.a) && !seen.has(c.b) && seen.add(c.a) && seen.add(c.b));
    ballot = buildFinalBallot({
      hasNew: versions.some((v) => v.kind === 'ballot'), hasFast: versions.some((v) => v.kind === 'fast'),
      mayRepeat: t.d.cycle < s.rules.maxCycles, conflicts,
    });
  }
  const no = t.d.electionNo + 1;
  const closesAt = s.days(s.rules.finalVoteDays);
  const membersUntil = t.d.lockedAt!;
  await t.insertElection({ no, kind: 'final', ballot, eligible: await t.memberCount(membersUntil), membersUntil, opensAt: t.now, closesAt });
  await t.patch({ electionNo: no });
  await toStep(s, STEP.FINAL_VOTE, closesAt);
  s.tell({ kind: 'voteOpened', to: 'members', at: closesAt, final: true });
}

async function closeFinalVote(s: Session): Promise<void> {
  const { t } = s;
  const e = (await t.election(t.d.electionNo))!;
  const ballot = e.ballot as FinalBallot;
  const counted = await count(s, e.no, ballot);
  const final = decideFinal(ballot, counted, { eligible: e.eligible, quorumPct: s.rules.quorumPct, majority: s.rules.majority, majorityFirst: s.rules.majorityFirst });
  await t.patchElection(e.no, { closedAt: t.now, result: { ...counted, final } });
  await t.event('final_vote_closed', { data: { electionNo: e.no, ballots: counted.ballots, adopted: final.adopted } });
  await toStep(s, STEP.CERTIFY, s.days(s.rules.certifyDays));
  if (s.rules.drawnCount) await drawCheckers(s, s.rules.checkers, s.rules.certifyDays);
}

/**
 * The count stands unless the ballot box does not hold, or the members drawn
 * by a community that draws say it is wrong. Then the final vote is held once
 * more, and once only.
 */
async function certify(s: Session): Promise<void> {
  const { t } = s;
  const e = (await t.election(t.d.electionNo))!;
  const again = await openBox(s, e, e.result!);
  await t.patchElection(e.no, { result: { ...e.result!, box: again.box } });
  const verdicts = !s.rules.drawnCount ? [] : (await t.checks(e.no)).filter((c) => c.doneAt);
  const problems = verdicts.filter((c) => c.verdict === 'problem').length;
  const finals = (await t.elections()).filter((x) => x.kind === 'final' && x.cycle === t.d.cycle).length;
  await t.closeChecks(e.no);
  if ((!again.box.ok || problems * 2 > verdicts.length) && finals < 2) {
    await t.event('vote_repeated', { data: { electionNo: e.no, box: again.box.ok } });
    s.tell({ kind: 'repeated', to: 'members' });
    return openFinalVote(s, true);
  }
  const final = e.result!.final!;
  const versions = await t.versions();
  const lastOf = (...kinds: string[]) => versions.filter((v) => kinds.includes(v.kind)).pop();
  const versionOf = { new: lastOf('ballot'), fast: lastOf('fast'), none: lastOf('published'), reject: undefined };

  if (final.adopted === 'new') {
    const voted = (await t.elections()).find((x) => x.kind === 'change' && x.cycle === t.d.cycle);
    const drop = final.conflicts.filter((c) => c.keep !== 'both').map((c) => (c.keep === 'a' ? c.b : c.a))
      // A package leaves the way it came: whole.
      .flatMap((p) => (voted?.result?.change ? goesWith(voted.ballot as ChangeBallot, voted.result.change, p) : [p]));
    if (drop.length) {
      const base = lastOf('fast', 'published')!;
      const old = new Map((await t.textAt(base.major, base.minor)).map((b) => [b.id, b.text]));
      const version = { major: t.d.versionMajor, minor: t.d.versionMinor + 1 };
      for (const b of (await t.blocks()).filter((x) => x.code && drop.includes(x.code))) await t.reviseBlock(b, old.get(b.id)!, version, null);
      await t.addVersion({ ...version, kind: 'conflict', textHash: hashText(await textNow(s)) });
      await t.patch({ versionMinor: version.minor });
      versionOf.new = { ...versionOf.new!, ...version };
    }
  }

  const inForce = versionOf[final.adopted];
  if (final.next === 'round') {
    const base = inForce ?? versionOf.fast ?? versionOf.none!;
    const text = composeText(await t.textAt(base.major, base.minor));
    // Asking for more work on a text does not take back that it was adopted.
    if (inForce && s.rules.keepAdopted) {
      await t.patch({ kept: { electionNo: e.no, option: final.adopted as KeptText['option'], major: inForce.major, minor: inForce.minor, at: t.now.toISOString() } });
      await t.setProposal({ finalText: text });
    }
    await t.patch({ cycle: t.d.cycle + 1 });
    await t.event('new_round', { data: { cycle: t.d.cycle } });
    s.tell({ kind: 'newRound', to: 'members' });
    return openRound(s, text);
  }
  // No text this time: the one an earlier round adopted stays.
  const stands = inForce ?? t.d.kept;
  const outcome = inForce || !t.d.kept ? final.adopted : 'kept';
  await t.patch({ step: STEP.CERTIFY, stepDueAt: null, closedAt: t.now, outcome });
  const text = stands ? composeText(await t.textAt(stands.major, stands.minor)) : null;
  await t.setProposal({ status: stands ? 'decided' : 'archived', phaseDeadline: null, finalText: text, winningOption: inForce ? final.adopted : t.d.kept?.option ?? final.adopted });
  await t.event('closed', { data: { outcome, version: stands ? `${stands.major}.${stands.minor}` : null } });
  s.tell({ kind: 'closed', to: 'members', outcome });
}

// ─── Drawn members ───────────────────────────────────────────────────────

/** Draw members who did not write what they are going to check. A drawn member who does not answer in half the time gives their place. */
async function drawCheckers(s: Session, n: number, stepDays: number): Promise<void> {
  const { t } = s;
  const no = t.d.electionNo;
  const out = new Set([...await t.makerIds(), ...(await t.checks(no)).map((c) => c.userId)]);
  const drawn = cryptoShuffle((await t.memberIds(t.d.lockedAt!)).filter((id) => !out.has(id))).slice(0, n);
  if (drawn.length === 0) return;
  const dueAt = new Date(Math.min(s.days(stepDays / 2).getTime(), t.d.stepDueAt!.getTime()));
  await t.insertChecks(no, drawn, dueAt);
  await t.event('checkers_drawn', { data: { electionNo: no, count: drawn.length } });
  s.tell({ kind: 'drawn', to: drawn, at: dueAt });
  await dueBy(s, dueAt);
}

async function missedCheck(s: Session, id: number): Promise<void> {
  const { t } = s;
  await t.patchCheck(id, { replacedAt: t.now });
  if (t.d.stepDueAt && t.now < t.d.stepDueAt) {
    await drawCheckers(s, 1, t.d.step === STEP.NEW_TEXT ? s.rules.verifyDays : s.rules.certifyDays);
  }
}

