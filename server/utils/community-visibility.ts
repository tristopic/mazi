/**
 * Community content visibility
 *
 * One rule, applied server-side everywhere content is read:
 * a community's content (proposals, debates, votes, media/docs) is visible
 * iff contentVisibility is 'public' OR the viewer is a member.
 *
 * The community row itself (name, description, member count, founder/admins)
 * is always public. memberListVisibility separately gates the regular-member
 * roster; officeholders (founder/admin) are always public for accountability.
 */

import { communityRepo, proposalRepo } from '../storage';
import { parseId } from './parse-id';

type CommunityLike = { id: number; contentVisibility?: string | null };

export function isContentPublic(community: { contentVisibility?: string | null }): boolean {
  return (community.contentVisibility ?? 'public') !== 'members';
}

export function isMemberListPublic(community: { memberListVisibility?: string | null }): boolean {
  return (community.memberListVisibility ?? 'public') !== 'members';
}

/** Can this (possibly anonymous) viewer read the community's content? */
export async function canViewCommunityContent(
  community: CommunityLike,
  userId?: number,
): Promise<boolean> {
  if (isContentPublic(community)) return true;
  if (!userId) return false;
  return communityRepo.isCommunityMember(community.id, userId);
}

export async function canViewCommunityContentById(
  communityId: number,
  userId?: number,
): Promise<boolean> {
  const [community] = await communityRepo.contentVisibilityOf([communityId]);
  if (!community) return false;
  return canViewCommunityContent(community, userId);
}

/**
 * A draft is there only for its author and the platform's administrators.
 * To anyone else, a community's administrators included, it does not exist.
 */
export function isHiddenDraft(proposal: { status: string; authorId: number }, user?: { id: number; isAdmin?: boolean | null }): boolean {
  return proposal.status === 'draft' && proposal.authorId !== user?.id && !user?.isAdmin;
}

/** Can this viewer read the given proposal (via its community's visibility)? A draft only its author can. */
export async function canViewProposal(proposalId: number, userId?: number): Promise<boolean> {
  const row = await proposalRepo.getVisibilityScope(proposalId);
  if (!row || isHiddenDraft(row, userId ? { id: userId } : undefined)) return false;
  return canViewCommunityContent({ id: row.communityId, contentVisibility: row.contentVisibility }, userId);
}

/**
 * Route middleware: block access to a proposal-scoped endpoint when the
 * proposal's community keeps its content members-only and the viewer is not
 * a member. Responds 403 with contentHidden so clients can render the gated
 * state. A missing proposal and someone else's draft get the same answer,
 * so nobody learns that a draft exists.
 */
export function requireProposalContentAccess(
  param = 'id',
  missing: (req: any, res: any) => unknown = (_req, res) => res.status(404).json({ message: 'Proposal not found' }),
) {
  return async (req: any, res: any, next: any) => {
    try {
      const proposalId = parseId(req.params[param]);
      if (proposalId === undefined) {
        return res.status(400).json({ message: 'invalid proposal id' });
      }
      const row = await proposalRepo.getVisibilityScope(proposalId);
      if (!row || isHiddenDraft(row, req.user)) return missing(req, res);
      const ok = await canViewCommunityContent(
        { id: row.communityId, contentVisibility: row.contentVisibility },
        req.user?.id,
      );
      if (!ok) return res.status(403).json({ message: 'Members only', contentHidden: true });
      next();
    } catch (err) {
      res.status(500).json({ message: 'visibility check failed' });
    }
  };
}

/**
 * For feed-style lists: given community ids, return the subset whose content
 * this viewer may read (public communities plus the viewer's memberships).
 * Two queries total, regardless of list size.
 */
export async function visibleCommunityIdSet(
  communityIds: number[],
  userId?: number,
): Promise<Set<number>> {
  const ids = Array.from(new Set(communityIds));
  if (ids.length === 0) return new Set();

  const rows = await communityRepo.contentVisibilityOf(ids);
  const visible = new Set(rows.filter(isContentPublic).map((r) => r.id));

  const restricted = rows.filter((r) => !isContentPublic(r)).map((r) => r.id);
  if (userId && restricted.length > 0) {
    const memberships = await communityRepo.membershipsOf(userId, restricted);
    for (const m of memberships) visible.add(m.communityId);
  }
  return visible;
}
