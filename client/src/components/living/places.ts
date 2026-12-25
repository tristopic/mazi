/**
 * The browser's own Back, inside one deliberation: opening an improvement, a
 * panel or (where one column shows at a time) a column is a step Back undoes.
 * Pure, so that it can be tested without a browser.
 */
import type { ColumnKey } from '@/components/agora/deliberation';
import type { Filter, Focus, Open } from './view';

export interface Place {
  section: number | null; trail: Open[]; zone: 'proposal' | 'talk'; filter: Filter | null; scope: 'section' | 'article' | 'all'; focus: Focus; column: ColumnKey;
}
/** What is written into one entry of the browser's history. */
export interface Entry { id: number; place: Place; mark: string; /** The mark of the entry before it, when that is ours too. */ before: string | null }

/** Two places with the same mark are one step: choosing a section or a filter is not something to go back from. */
export const markOf = (p: Place, narrow: boolean): string => JSON.stringify([p.trail.map((x) => [x.kind, 'id' in x ? x.id : 0, 'no' in x ? x.no : 0]), p.focus, narrow ? p.column : '']);

export type Step = { do: 'replace' | 'push'; entry: Entry } | { do: 'back' };
/**
 * How the history follows the reader. Closing what was just opened goes back,
 * so that Back never walks through the same thing twice. `onward`: they did not
 * close it but went from it to something else, and Back must bring it again.
 */
export function follow(now: Entry | null, id: number, place: Place, narrow: boolean, onward = false): Step {
  const mark = markOf(place, narrow);
  if (!now || now.id !== id) return { do: 'replace', entry: { id, place, mark, before: null } };
  if (mark === now.mark) return { do: 'replace', entry: { ...now, place } };
  if (mark === now.before && !onward) return { do: 'back' };
  return { do: 'push', entry: { id, place, mark, before: now.mark } };
}

/** The address of a place: a link copied from the address bar opens the same contribution. */
export function addressOf(href: string, itemId: number | null): string {
  const url = new URL(href);
  if (itemId) url.searchParams.set('item', String(itemId)); else url.searchParams.delete('item');
  return url.toString();
}
