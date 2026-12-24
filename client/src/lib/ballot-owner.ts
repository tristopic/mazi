/**
 * Whose ballots this device is showing.
 *
 * A device may serve more than one member: the tablet at an assembly, the
 * computer at home. What the browser keeps of a vote carries the member it
 * belongs to, so the second to sign in neither sees nor replaces the ballot
 * of the first. It stays on the device; none of it is ever sent.
 */
interface Kept { member?: number; election?: number }

let current: number | undefined;

/** Told by the sign-in state, before any page is drawn. */
export const setBallotOwner = (member: number | undefined): void => { current = member; };
export const ballotOwner = (): { member?: number } => (current === undefined ? {} : { member: current });

/** What was kept before owners were written down has none; only proposals that vote once are that old. */
export const ownedBy = (x: Kept, member: number | undefined): boolean => x.member === member || (x.member === undefined && x.election === undefined);
export const isMine = (x: Kept): boolean => ownedBy(x, current);
