/**
 * What this device keeps for a member while they write or rank, so that
 * opening something else, a reload or a wrong tap loses nothing.
 *
 * Every key carries the member it belongs to: a device may serve more than
 * one. How someone would vote is a secret, so the order they have put on a
 * ballot is kept for the signed-in member only, it goes the moment the ballot
 * is sent, and it goes when the election ends.
 */
import { useCallback, useState } from 'react';
import { ballotOwner } from '@/lib/ballot-owner';
import type { Answer } from '@shared/living';

/** For a private window that keeps nothing: at least while the page is open. */
const memory = new Map<string, string>();
const read = (key: string): string | null => { try { return localStorage.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); memory.delete(key); } catch { memory.set(key, value); } };
const drop = (key: string): void => { memory.delete(key); try { localStorage.removeItem(key); } catch { /* private window */ } };
const names = (start: string): string[] => {
  const all = [...memory.keys()];
  try { for (let i = 0; i < localStorage.length; i++) all.push(localStorage.key(i)!); } catch { /* private window */ }
  return all.filter((k) => k.startsWith(start));
};
const parse = <T,>(raw: string | null): T | null => { try { return raw === null ? null : JSON.parse(raw) as T; } catch { return null; } };

// ─── The order put on a ballot that has not been sent ────────────────────

const BALLOT = 'agora_ballot_';
interface KeptAnswers { until: string; /** Only the questions answered: «no position» is an answer, an untouched question is not. */ answers: [question: number, answer: Answer][] }
const ballotKey = (proposalId: number, no: number, member: number) => `${BALLOT}${proposalId}_${member}_${no}`;

/** The answers as they were left; `sizes` has the number of options of each question, and what does not fit them is left out. */
export function readAnswers(proposalId: number, no: number, sizes: readonly number[]): Answer[] {
  const { member } = ballotOwner();
  if (member === undefined) return [];
  const out: Answer[] = [];
  for (const [i, a] of parse<KeptAnswers>(read(ballotKey(proposalId, no, member)))?.answers ?? []) if (i < sizes.length && (a === null || a.length === sizes[i])) out[i] = a;
  return out;
}
export function keepAnswers(proposalId: number, no: number, until: string, answers: readonly (Answer | undefined)[]): void {
  const { member } = ballotOwner();
  if (member === undefined) return;
  const given = Array.from(answers, (a, i) => [i, a] as const).filter((x): x is readonly [number, Answer] => x[1] !== undefined).map(([i, a]): [number, Answer] => [i, a]);
  const key = ballotKey(proposalId, no, member);
  if (given.length) write(key, JSON.stringify({ until, answers: given } satisfies KeptAnswers)); else drop(key);
}
export function dropAnswers(proposalId: number, no: number): void {
  const { member } = ballotOwner();
  if (member !== undefined) drop(ballotKey(proposalId, no, member));
}
/** Elections that ended leave nothing behind, whoever used this device. */
export function tidyAnswers(now: Date, ended: { proposalId: number; elections: readonly number[] }): void {
  for (const key of names(BALLOT)) {
    const [proposalId, , no] = key.slice(BALLOT.length).split('_').map(Number);
    const kept = parse<KeptAnswers>(read(key));
    if (!kept || !(new Date(kept.until) > now) || (proposalId === ended.proposalId && ended.elections.includes(no))) drop(key);
  }
}

// ─── Words written in a small box next to what they are about ────────────

/** Like a text of state, except that it is still there after the box was closed. Call `done` once it was sent. */
export function useNote(proposalId: number, what: string, start = ''): [text: string, set: (text: string) => void, done: () => void] {
  const key = `agora_note_${proposalId}_${ballotOwner().member ?? ''}_${what}`;
  const [text, setText] = useState(() => read(key) ?? start);
  const set = useCallback((next: string) => { setText(next); if (next === start) drop(key); else write(key, next); }, [key, start]);
  return [text, set, useCallback(() => drop(key), [key])];
}
