/** Small things the page works out from what the server sent. No screen here, so tests can call them. */
import type { Election, Overview } from './api';

/** What the page itself can see of others: their contributions, or supports on the author's own. */
export const othersTookPart = (l: Pick<Overview, 'items' | 'cycle'>, authorId: number): boolean =>
  l.cycle > 1 || l.items.some((i) => i.authorId !== authorId || i.supportCount > 0 || i.metooCount > 0);

/** The drawn members found a mistake in the count, and the same vote was held again: the first one decided nothing. */
export const setAside = (e: Pick<Election, 'kind' | 'cycle' | 'no'>, all: readonly Pick<Election, 'kind' | 'cycle' | 'no'>[]): boolean =>
  e.kind === 'final' && all.some((x) => x.kind === 'final' && x.cycle === e.cycle && x.no > e.no);
