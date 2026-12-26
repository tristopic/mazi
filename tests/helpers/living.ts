/** A community with members and a published living text, on the real database. */
import { eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../server/living/acts';

export const TEXT = `Άρθρο 3 - Γενική Συνέλευση
1. Η Γενική Συνέλευση αποτελείται από όλα τα μέλη.
2. Συγκαλείται τακτικά κάθε 30 ημέρες με φυσική παρουσία των μελών.
3. Συγκαλείται έκτακτα όταν το ζητήσει το 1/5 των μελών.
4. Βρίσκεται σε απαρτία όταν παρίσταται το 1/2 των μελών.`;

export async function makeCommunity(members: number, tag = `lv${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`) {
  const { db } = await import('../../server/db');
  const { users, communities, communityMembers } = await import('../../shared/schema');
  const ids: number[] = [];
  for (let i = 0; i < members; i += 1000) {
    const rows = await db.insert(users).values(Array.from({ length: Math.min(1000, members - i) }, (_, k) => ({
      username: `${tag}_${i + k}`, name: `Μέλος ${i + k}`, email: `${tag}_${i + k}@example.invalid`, requiresConsent: false,
    }))).returning({ id: users.id });
    ids.push(...rows.map((r) => r.id));
  }
  const [community] = await db.insert(communities).values({ name: tag, creatorId: ids[0], adminIds: [ids[0]] } as any).returning({ id: communities.id });
  const joinedAt = new Date('2020-01-01T00:00:00Z');
  for (let i = 0; i < ids.length; i += 1000) {
    await db.insert(communityMembers).values(ids.slice(i, i + 1000).map((userId) => ({ communityId: community.id, userId, joinedAt })));
  }
  return { communityId: community.id, ids, actor: (i: number): Actor => ({ id: ids[i], member: true }) };
}
export type TestCommunity = Awaited<ReturnType<typeof makeCommunity>>;

export async function makeText(c: TestCommunity, options: { text?: string; openDays?: number; testPace?: boolean; quorumPct?: number; drawnText?: boolean; drawnCount?: boolean } = {}) {
  const { db } = await import('../../server/db');
  const { proposals } = await import('../../shared/schema');
  const living = await import('../../server/living');
  const { text = TEXT, drawnText, drawnCount, ...rules } = options;
  const [p] = await db.insert(proposals).values({ communityId: c.communityId, authorId: c.ids[0], question: 'Δοκιμαστικό κείμενο', solution: text, track: 'living', votingMode: 'anonymous' } as any).returning({ id: proposals.id });
  await living.start({ proposalId: p.id, communityId: c.communityId, members: c.ids.length, ...rules });
  await living.visit(p.id, (s) => living.acts.publish(s, text, { quorumPct: options.quorumPct ?? 0, drawnText, drawnCount }));
  return p.id;
}

/** The signatures behind ballots that a test puts straight into the box: one for each of the first `n` members who have none yet. */
export async function sign(c: TestCommunity, proposalId: number, election: number, n: number) {
  const { db } = await import('../../server/db');
  await db.execute(sql`INSERT INTO blind_sig_issuance (proposal_id, round, user_id)
    SELECT ${proposalId}, ${election}, u FROM unnest(ARRAY[${sql.raw(c.ids.join(','))}]::int[]) u
    WHERE NOT EXISTS (SELECT 1 FROM blind_sig_issuance b WHERE b.proposal_id = ${proposalId} AND b.round = ${election} AND b.user_id = u) LIMIT ${n}`);
}

export async function removeCommunity(c: TestCommunity) {
  const { db } = await import('../../server/db');
  const { proposals, communities, users, communityMembers, sortitionNotifications: notifications, jobs } = await import('../../shared/schema') as any;
  const { deliveriesDone } = await import('../../server/living');
  await deliveriesDone();
  await db.delete(notifications).where(eq(notifications.communityId, c.communityId));
  await db.delete(proposals).where(eq(proposals.communityId, c.communityId));
  await db.delete(communityMembers).where(eq(communityMembers.communityId, c.communityId));
  await db.delete(communities).where(eq(communities.id, c.communityId));
  await db.delete(jobs).where(sql`${jobs.payload}::text LIKE '%example.invalid%'`);
  for (let i = 0; i < c.ids.length; i += 5000) await db.delete(users).where(inArray(users.id, c.ids.slice(i, i + 5000)));
}

/** Time that moves only when told to. */
export function handClock(start = new Date()) {
  let now = start.getTime();
  return { now: () => new Date(now), pass: (days: number) => { now += Math.round(days * 86_400_000); }, to: (d: Date) => { now = Math.max(now, d.getTime()); } };
}
