/**
 * Times kept only as finely as they are needed.
 *
 * The moment a member asked for a signature and the moment a ballot arrived
 * lie a few minutes apart. Kept to the millisecond, the two columns side by
 * side would tell who cast which ballot.
 */
export const dayOf = (d: Date): Date => new Date(new Date(d).setUTCHours(0, 0, 0, 0));
export const minuteOf = (d: Date): Date => new Date(new Date(d).setUTCSeconds(0, 0));
