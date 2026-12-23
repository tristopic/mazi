/**
 * Key Repository
 *
 * Where the signing keys are kept: one blind-signature key per anonymous
 * election (a proposal has one, a living text one per ballot, by `round`), and the enrollment key of the polling panel. The private part is
 * stored encrypted; encrypting and decrypting it is the vaults' job
 * (server/utils/blind-sig-vault.ts, server/utils/panel-vault.ts), not this
 * module's. Nothing here ever sees a private key in the clear.
 */

import { db } from '../db';
import { blindSigKeys, panelEnrollmentKeys, type BlindSigKey, type PanelEnrollmentKey } from '../../shared/schema';
import { and, eq, sql } from 'drizzle-orm';

export interface SealedKey {
  publicN: string;
  publicE: string;
  secretDCiphertext: string;
  secretDIv: string;
  secretDTag: string;
}

export class KeyRepository {
  // ── one key per anonymous election ─────────────────────────────────────

  async getProposalKey(proposalId: number, round = 1): Promise<BlindSigKey | undefined> {
    const [row] = await db.select().from(blindSigKeys)
      .where(and(eq(blindSigKeys.proposalId, proposalId), eq(blindSigKeys.round, round))).limit(1);
    return row || undefined;
  }

  /**
   * Store a proposal's key unless it already has one, and return the key that
   * is stored. Two requests arriving together both get the same key back.
   */
  async putProposalKeyIfAbsent(proposalId: number, key: SealedKey, round = 1): Promise<BlindSigKey> {
    await db.insert(blindSigKeys).values({ proposalId, round, ...key }).onConflictDoNothing();
    const stored = await this.getProposalKey(proposalId, round);
    if (!stored) throw new Error('key store: failed to persist the proposal key');
    return stored;
  }

  async replaceProposalKey(proposalId: number, key: SealedKey, round = 1): Promise<BlindSigKey> {
    const [row] = await db.update(blindSigKeys).set(key)
      .where(and(eq(blindSigKeys.proposalId, proposalId), eq(blindSigKeys.round, round))).returning();
    if (!row) throw new Error('key store: no proposal key to replace');
    return row;
  }

  // ── the polling panel's enrollment key ─────────────────────────────────

  async getActiveEnrollmentKey(): Promise<PanelEnrollmentKey | undefined> {
    const [row] = await db.select().from(panelEnrollmentKeys).where(eq(panelEnrollmentKeys.active, true)).limit(1);
    return row || undefined;
  }

  async listEnrollmentKeys(): Promise<PanelEnrollmentKey[]> {
    return db.select().from(panelEnrollmentKeys);
  }

  /**
   * Return the active enrollment key, creating it on first use.
   *
   * `create` is called only when there is none. It gets the id of the new row
   * (the private part is sealed to that id) and returns the sealed key. The
   * whole step runs in one transaction under a lock, so two first requests
   * cannot each create an active key, and a failure leaves no half-written
   * key behind.
   */
  async ensureEnrollmentKey(create: (id: number) => Promise<SealedKey>): Promise<PanelEnrollmentKey> {
    const existing = await this.getActiveEnrollmentKey();
    if (existing) return existing;
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mazi.panel_enrollment_key'))`);
      const [raced] = await tx.select().from(panelEnrollmentKeys).where(eq(panelEnrollmentKeys.active, true)).limit(1);
      if (raced) return raced;
      const [placeholder] = await tx.insert(panelEnrollmentKeys).values({
        publicN: 'pending', publicE: 'pending',
        secretDCiphertext: 'pending', secretDIv: 'pending', secretDTag: 'pending',
      }).returning({ id: panelEnrollmentKeys.id });
      const sealed = await create(placeholder.id);
      const [row] = await tx.update(panelEnrollmentKeys).set(sealed).where(eq(panelEnrollmentKeys.id, placeholder.id)).returning();
      return row;
    });
  }
}
