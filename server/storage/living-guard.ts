import { eq } from 'drizzle-orm';
import { db } from '../db';
import { proposals } from '../../shared/schema';

/**
 * The other tracks' writes must not reach a living text. The router stops
 * them first; this holds if a request ever finds a way round it.
 */
export async function refuseLiving(proposalId: number): Promise<void> {
  const [row] = await db.select({ track: proposals.track }).from(proposals).where(eq(proposals.id, proposalId));
  if (row?.track === 'living') throw new Error(`proposal ${proposalId} is a living text: the other tracks do not write on it`);
}
