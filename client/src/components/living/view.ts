/**
 * Where the reader is: the section they chose, how deep they have gone, what
 * they are writing. Nothing here is sent to the server.
 */
import { ballotOwner } from '@/lib/ballot-owner';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnKey } from '@/components/agora/deliberation';
import type { Living, Stance } from './api';

export type Open =
  | { kind: 'item'; id: number }
  | { kind: 'issue'; id: number; no: number }
  | { kind: 'compare' } | { kind: 'history' } | { kind: 'versions' };

export type Intent = 'improve' | 'vary' | 'adapt' | 'edit' | 'object' | 'ask' | 'write' | 'answer' | 'argue' | 'source' | 'conflict' | 'dispute';
/** The ones written on the text itself, in the middle column. */
export const ON_TEXT: readonly Intent[] = ['improve', 'vary', 'adapt'];

export interface Draft {
  intent: Intent;
  /** The section it is about; null for the whole text. */
  blockId: number | null;
  /** The contribution it is about. */
  itemId: number | null;
  /** The comment it answers. */
  parentId?: number | null;
  /** What the writer started from. */
  base?: { rev: number; text: string };
  text: string;
  title: string;
  body: string;
  path: 'fast' | 'vote';
  issues: string;
  side: 'pro' | 'con';
  url: string;
  needs: number[];
  solves: { objectionId: number; issueNo: number }[];
  other: string;
  /** The code of the comment it grew from. */
  from?: string;
}

export type Filter = 'soon' | 'objection' | 'question' | 'opinion' | 'mine' | 'kept' | 'supported' | 'adopt';
export type Focus = 'ballot' | 'review' | 'results' | null;
export type Reading = 'now' | 'original' | 'origin' | 'before';

const read = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window */ } };

export function useStored<T>(key: string, fallback: T): [T, (v: T | ((now: T) => T)) => void] {
  const [value, set] = useState<T>(() => read(key, fallback));
  const now = useRef(value);
  return [value, useCallback((v: T | ((now: T) => T)) => { now.current = typeof v === 'function' ? (v as (now: T) => T)(now.current) : v; set(now.current); write(key, now.current); }, [key])];
}

const draftKey = (d: Pick<Draft, 'intent' | 'blockId' | 'itemId' | 'parentId'>) => [d.intent, d.blockId ?? '', d.itemId ?? '', d.parentId ?? ''].join(':');
const blank: Omit<Draft, 'intent' | 'blockId' | 'itemId'> = { text: '', title: '', body: '', path: 'fast', issues: '', side: 'pro', url: '', needs: [], solves: [], other: '' };
const isWritten = (d: Draft) => !!(d.title.trim() || d.body.trim() || d.issues.trim() || d.url.trim() || (d.base && d.text.trim() !== d.base.text.trim()));

export function useView(id: number, l: Living | undefined) {
  const [section, setSection] = useState<number | null>(null);
  const [trail, setTrail] = useState<Open[]>([]);
  const [zone, setZone] = useState<'proposal' | 'talk'>('proposal');
  const [filter, setFilter] = useState<Filter | null>(null);
  const [scope, setScope] = useState<'section' | 'article' | 'all'>('section');
  const [focus, setFocus] = useState<Focus>(null);
  const [column, setColumn] = useState<ColumnKey>('text');
  const [reading, setReading] = useState<Reading>('now');
  const [draft, setDraft] = useState<Draft | null>(null);
  // Each member's own, on a device that more than one of them uses.
  const own = `${id}_${ballotOwner().member ?? ''}`;
  const [drafts, setDrafts] = useStored<Record<string, Draft>>(`agora_drafts_${own}`, {});
  const [simple, setSimple] = useStored<boolean>('agora_simple', true);
  const [keys, setKeys] = useStored<boolean>('agora_keys', false);
  const [seen, setSeen] = useStored<Record<number, number>>(`agora_seen_${own}`, {});
  const [lexicon, setLexicon] = useState<string | null>(null);
  /** Told apart from the reader's own scrolling: the map or a code asked for this section. */
  const goTo = useRef<number | null>(null);

  // Autosave: a draft survives a reload, a lost connection and a wrong tap.
  const writing = useRef(draft);
  writing.current = draft;
  const keep = useCallback((d: Draft | null) => { if (d && isWritten(d)) setDrafts((all) => ({ ...all, [draftKey(d)]: d })); }, [setDrafts]);
  useEffect(() => {
    if (!draft) return;
    const at = setTimeout(() => keep(draft), 600);
    return () => clearTimeout(at);
  }, [draft, keep]);

  const dropDraft = useCallback((d: Draft) => setDrafts((all) => { const { [draftKey(d)]: _, ...rest } = all; return rest; }), [setDrafts]);
  /** What was sent leaves the drafts. True when the writer is still on it; they may have started something else meanwhile. */
  const sent = useCallback((d: Draft): boolean => {
    dropDraft(d);
    const still = !!writing.current && draftKey(writing.current) === draftKey(d);
    if (still) setDraft(null);
    return still;
  }, [dropDraft]);

  const chooseSection = useCallback((blockId: number | null, options: { column?: ColumnKey; scroll?: boolean } = {}) => {
    setSection(blockId); setTrail([]); setScope('section'); setFilter(null);
    setFocus((f) => (f === 'ballot' ? f : null));
    if (options.scroll) goTo.current = blockId;
    if (options.column) setColumn(options.column);
  }, []);

  const openItem = useCallback((itemId: number, options: { deeper?: boolean; zone?: 'proposal' | 'talk' } = {}) => {
    const it = l?.itemById.get(itemId);
    if (it?.blockId) { setSection(it.blockId); goTo.current = it.blockId; }
    setTrail((t) => {
      if (!options.deeper) return [{ kind: 'item', id: itemId }];
      const at = t.findIndex((x) => x.kind === 'item' && x.id === itemId);
      return at >= 0 ? t.slice(0, at + 1) : [...t, { kind: 'item', id: itemId }];
    });
    setZone(options.zone ?? (it?.type === 'question' ? 'talk' : 'proposal'));
    setFocus(null);
    setColumn('details');
  }, [l]);

  const open = useCallback((o: Open) => { setTrail((t) => [...(o.kind === 'issue' ? t : t.filter((x) => x.kind === 'item')), o]); setZone('proposal'); setFocus(null); setColumn('details'); }, []);
  const back = useCallback(() => setTrail((t) => t.slice(0, -1)), []);
  const openFocus = useCallback((f: Focus) => { setFocus(f); setDraft(null); setColumn(f ? 'details' : 'text'); }, []);

  const compose = useCallback((intent: Intent, at: { blockId?: number | null; itemId?: number | null; parentId?: number | null } & Partial<Draft> = {}) => {
    if (!l) return;
    const { blockId = section, itemId = null, parentId = null, ...start } = at;
    const place = { intent, blockId, itemId, parentId };
    const block = blockId ? l.blockById.get(blockId) : undefined;
    // A draft left here earlier wins, unless this one starts from something particular.
    const kept = start.from ? undefined : drafts[draftKey(place)];
    const base = block && { rev: block.rev, text: block.text };
    keep(writing.current);
    setDraft(kept ? { ...kept, ...(start.solves ? { solves: start.solves } : {}) } : { ...blank, base, text: base?.text ?? '', ...place, ...start });
    if (ON_TEXT.includes(intent)) { setColumn('text'); setReading('now'); if (blockId) { setSection(blockId); goTo.current = blockId; } } else {
      setColumn('details'); setFocus(null);
      setZone(['object', 'edit', 'conflict', 'dispute'].includes(intent) ? 'proposal' : 'talk');
    }
  }, [l, section, drafts, keep]);

  const closeDraft = useCallback(() => { keep(writing.current); setDraft(null); }, [keep]);

  return useMemo(() => ({
    section, trail, zone, filter, scope, focus, column, reading, draft, drafts, simple, keys, seen, lexicon, goTo,
    top: trail[trail.length - 1] as Open | undefined,
    /** The contribution the reader is on, at any depth. */
    itemId: ([...trail].reverse().find((x) => x.kind === 'item') as { id: number } | undefined)?.id ?? null,
    chooseSection, openItem, open, back, openFocus, compose, closeDraft, dropDraft, sent, setTrail, setZone, setFilter, setScope, setColumn, setReading, setDraft, setSimple, setKeys, setSeen, setLexicon,
  }), [section, trail, zone, filter, scope, focus, column, reading, draft, drafts, simple, keys, seen, lexicon, chooseSection, openItem, open, back, openFocus, compose, closeDraft, dropDraft, sent, setDrafts, setSimple, setKeys, setSeen]);
}
export type View = ReturnType<typeof useView>;
export type { Stance };
