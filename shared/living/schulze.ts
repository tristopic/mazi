/**
 * Counting a ranked question (Schulze method, winning votes).
 *
 * A pure function of the ballots, so anyone holding the published table of
 * pairs can work out the winner again. Options left out of a ranking count
 * as tied last. Without a single winner nothing changes: `fallback`, the
 * text in force, stays (Π9).
 */

/** pairs[i][j]: how many ballots put option i above option j. */
export type PairTable = number[][];

export const emptyPairs = (n: number): PairTable => Array.from({ length: n }, () => new Array<number>(n).fill(0));

/** Add `count` ballots with the same ranking. ranks[i] is option i's place (1 = first), 0 when it was not ranked. */
export function addRanking(pairs: PairTable, ranks: readonly number[], count = 1): void {
  for (let i = 0; i < ranks.length; i++) {
    if (!ranks[i]) continue;
    for (let j = 0; j < ranks.length; j++) {
      if (i !== j && (!ranks[j] || ranks[i] < ranks[j])) pairs[i][j] += count;
    }
  }
}

/** Every option nobody beats, by the strength of the strongest chain of pairs. */
export function schulzeWinners(pairs: PairTable, among?: readonly number[]): number[] {
  const ids = among ?? pairs.map((_, i) => i);
  const n = ids.length;
  const p = emptyPairs(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const a = pairs[ids[i]][ids[j]];
      p[i][j] = a > pairs[ids[j]][ids[i]] ? a : 0;
    }
  }
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      for (let j = 0; j < n; j++) {
        if (j !== i && j !== k) p[i][j] = Math.max(p[i][j], Math.min(p[i][k], p[k][j]));
      }
    }
  }
  return ids.filter((_, i) => ids.every((__, j) => i === j || p[i][j] >= p[j][i]));
}

/** The one winner, or `fallback` when there is no single one. */
export function schulzeWinner(pairs: PairTable, fallback: number, among?: readonly number[]): number {
  const w = schulzeWinners(pairs, among);
  return w.length === 1 ? w[0] : fallback;
}
