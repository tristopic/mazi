/**
 * A proposal that is being written is kept on this device until it is saved,
 * so a reload or a wrong tap does not cost a whole statute. Each member has
 * their own, and an open form never writes over what another one left: the
 * last few are kept and the newest is offered back.
 */
export interface KeptProposal<T> { /** The form it was written in. */ form: number; at: number; /** The draft on the server it edits; null for a new proposal. */ edits: number | null; fields: T }

const MOST = 3;
const keyOf = (member: number) => `mazi_proposal_drafts_${member}`;
const all = <T,>(member: number): KeptProposal<T>[] => { try { const x = JSON.parse(localStorage.getItem(keyOf(member)) ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const store = (member: number, list: KeptProposal<unknown>[]): void => {
  try { if (list.length) localStorage.setItem(keyOf(member), JSON.stringify(list)); else localStorage.removeItem(keyOf(member)); } catch { /* private window, or no room */ }
};

export function keepProposal<T>(member: number, draft: KeptProposal<T>): void {
  store(member, [draft, ...all(member).filter((x) => x.form !== draft.form)].sort((a, b) => b.at - a.at).slice(0, MOST));
}
export function dropProposal(member: number, form: number): void { store(member, all(member).filter((x) => x.form !== form)); }
/** The newest one left by another form, for the same thing. */
export function leftProposal<T>(member: number, form: number, edits: number | null): KeptProposal<T> | undefined {
  return all<T>(member).filter((x) => x.form !== form && x.edits === edits).sort((a, b) => b.at - a.at)[0];
}
