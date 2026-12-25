/**
 * Where the reader is: the section they chose, how deep they have gone, what
 * they are writing. Nothing here is sent to the server.
 */
import { ballotOwner } from '@/lib/ballot-owner';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnKey } from '@/components/agora/deliberation';
import type { Living, Stance } from './api';
import { addressOf, follow, type Entry, type Place } from './places';

export type Open =
  /** `from`: the panel it was opened from (the ballot, the results), to go back to. */
  | { kind: 'item'; id: number; from?: Focus }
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
  // What is being written, as it was when it was opened. Each letter stays in
  // the composer (Composer.tsx): the text and the lists have nothing to do with it.
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Goes up with each opening, so the composer starts from what it is given. */
  const [draftNo, setDraftNo] = useState(0);
  // Each member's own, on a device that more than one of them uses.
  const own = `${id}_${ballotOwner().member ?? ''}`;
  const [drafts, setDrafts] = useStored<Record<string, Draft>>(`agora_drafts_${own}`, {});
  const [simple, setSimple] = useStored<boolean>('agora_simple', true);
  const [keys, setKeys] = useStored<boolean>('agora_keys', false);
  const [seen, setSeen] = useStored<Record<number, number>>(`agora_seen_${own}`, {});
  const [lexicon, showLexicon] = useState<string | null>(null);
  /** Told apart from the reader's own scrolling: the map or a code asked for this section. */
  const goTo = useRef<number | null>(null);

  // Autosave: a draft survives a reload, a lost connection and a wrong tap.
  const writing = useRef<Draft | null>(null);
  const saving = useRef<ReturnType<typeof setTimeout>>();
  const keep = useCallback((d: Draft | null) => {
    clearTimeout(saving.current);
    if (d && isWritten(d)) setDrafts((all) => (all[draftKey(d)] === d ? all : { ...all, [draftKey(d)]: d }));
  }, [setDrafts]);
  const start = useCallback((d: Draft | null) => { clearTimeout(saving.current); writing.current = d; setDraft(d); if (d) setDraftNo((n) => n + 1); }, []);
  /** The composer, at every letter: kept a moment later, or at once when the page goes away. */
  const write = useCallback((d: Draft) => {
    if (!writing.current) return;
    writing.current = d;
    clearTimeout(saving.current);
    saving.current = setTimeout(() => keep(d), 600);
  }, [keep]);
  useEffect(() => {
    const now = () => keep(writing.current);
    window.addEventListener('pagehide', now);
    return () => { window.removeEventListener('pagehide', now); now(); };
  }, [keep]);

  // Where the keyboard was before something opened, to give it back when it closes.
  const opener = useRef<HTMLElement | null>(null);
  const remember = useCallback(() => { const at = document.activeElement; opener.current = at instanceof HTMLElement && at !== document.body ? at : null; }, []);
  const setLexicon = useCallback((x: string | null) => { if (x !== null) remember(); showLexicon(x); }, [remember]);
  /** Until then a tap does nothing: it was meant for the button that has just gone. */
  const calm = useRef(0);

  const dropDraft = useCallback((d: Draft) => setDrafts((all) => { const { [draftKey(d)]: _, ...rest } = all; return rest; }), [setDrafts]);
  /** What was sent leaves the drafts. True when the writer is still on it; they may have started something else meanwhile. */
  const sent = useCallback((d: Draft): boolean => {
    dropDraft(d);
    const still = !!writing.current && draftKey(writing.current) === draftKey(d);
    if (still) start(null);
    calm.current = Date.now() + 500;
    return still;
  }, [dropDraft, start]);

  /** The reader went from one thing to another, rather than closing it (places.ts). */
  const onward = useRef(false);
  const chooseSection = useCallback((blockId: number | null, options: { column?: ColumnKey; scroll?: boolean } = {}) => {
    onward.current = true;
    setSection(blockId); setTrail([]); setScope('section'); setFilter(null);
    setFocus((f) => (f === 'ballot' ? f : null));
    if (options.scroll) goTo.current = blockId;
    if (options.column) setColumn(options.column);
  }, []);

  const openItem = useCallback((itemId: number, options: { deeper?: boolean; zone?: 'proposal' | 'talk' } = {}) => {
    onward.current = true;
    const it = l?.itemById.get(itemId);
    if (it?.blockId) { setSection(it.blockId); goTo.current = it.blockId; }
    setTrail((t) => {
      if (!options.deeper) return [{ kind: 'item', id: itemId, ...(focus ? { from: focus } : {}) }];
      const at = t.findIndex((x) => x.kind === 'item' && x.id === itemId);
      return at >= 0 ? t.slice(0, at + 1) : [...t, { kind: 'item', id: itemId }];
    });
    setZone(options.zone ?? (it?.type === 'question' ? 'talk' : 'proposal'));
    setFocus(null);
    setColumn('details');
  }, [l, focus]);

  const open = useCallback((o: Open) => { onward.current = true; setTrail((t) => [...(o.kind === 'issue' ? t : t.filter((x) => x.kind === 'item')), o]); setZone('proposal'); setFocus(null); setColumn('details'); }, []);
  const back = useCallback(() => {
    onward.current = false;
    const last = trail[trail.length - 1];
    setTrail(trail.slice(0, -1));
    if (last?.kind === 'item' && last.from) setFocus(last.from);
  }, [trail]);
  const openFocus = useCallback((f: Focus) => { onward.current = !!f; keep(writing.current); start(null); setFocus(f); setColumn(f ? 'details' : 'text'); }, [keep, start]);

  const compose = useCallback((intent: Intent, at: { blockId?: number | null; itemId?: number | null; parentId?: number | null } & Partial<Draft> = {}) => {
    if (!l) return;
    const { blockId = section, itemId = null, parentId = null, ...from } = at;
    const place = { intent, blockId, itemId, parentId };
    const block = blockId ? l.blockById.get(blockId) : undefined;
    // A draft left here earlier wins, unless this one starts from something particular.
    const here = writing.current && draftKey(writing.current) === draftKey(place) ? writing.current : undefined;
    const kept = from.from ? undefined : here ?? drafts[draftKey(place)];
    const base = block && { rev: block.rev, text: block.text };
    keep(writing.current);
    remember();
    start(kept ? { ...kept, ...(from.solves ? { solves: from.solves } : {}) } : { ...blank, base, text: base?.text ?? '', ...place, ...from });
    if (ON_TEXT.includes(intent)) { setColumn('text'); setReading('now'); if (blockId) { setSection(blockId); goTo.current = blockId; } } else {
      setColumn('details'); setFocus(null);
      setZone(['object', 'edit', 'conflict', 'dispute'].includes(intent) ? 'proposal' : 'talk');
    }
  }, [l, section, drafts, keep, start, remember]);

  const closeDraft = useCallback(() => { keep(writing.current); start(null); }, [keep, start]);

  // The browser's Back and Forward stay inside the deliberation (places.ts).
  const place = useMemo<Place>(() => ({ section, trail, zone, filter, scope, focus, column }), [section, trail, zone, filter, scope, focus, column]);
  const itemId = ([...trail].reverse().find((x) => x.kind === 'item') as { id: number } | undefined)?.id ?? null;
  const at = useRef({ place, itemId });
  at.current = { place, itemId };
  const [following, setFollowing] = useState(false);
  const returning = useRef(false);
  const sync = useCallback(() => {
    if (!following || returning.current) return;
    const step = follow((window.history.state?.living as Entry | undefined) ?? null, id, at.current.place, window.innerWidth < 1280, onward.current);
    onward.current = false;
    if (step.do === 'back') { returning.current = true; window.history.back(); return; }
    window.history[step.do === 'push' ? 'pushState' : 'replaceState']({ ...window.history.state, living: step.entry }, '', addressOf(window.location.href, at.current.itemId));
  }, [id, following]);
  useEffect(sync, [sync, place]);
  const show = useCallback((p: Place) => {
    setSection(p.section); setTrail(p.trail); setZone(p.zone); setFilter(p.filter); setScope(p.scope); setFocus(p.focus); setColumn(p.column);
    if (p.column === 'text') goTo.current = p.section;
  }, []);
  useEffect(() => {
    const on = () => {
      const entry = window.history.state?.living as Entry | undefined;
      // We asked for this one ourselves: the reader is already there.
      if (returning.current) { returning.current = false; sync(); return; }
      if (entry?.id === id) { keep(writing.current); show(entry.place); }
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, [id, sync, show, keep]);
  /** Once the page has opened: where the reader was before a reload, or where the address points. */
  const begin = useCallback((open: () => void) => {
    const entry = window.history.state?.living as Entry | undefined;
    if (entry?.id === id) show(entry.place); else open();
    setFollowing(true);
  }, [id, show]);

  return useMemo(() => ({
    section, trail, zone, filter, scope, focus, column, reading, draft, draftNo, drafts, simple, keys, seen, lexicon, goTo,
    top: trail[trail.length - 1] as Open | undefined,
    /** The contribution the reader is on, at any depth. */
    itemId, opener, calm, begin, write,
    chooseSection, openItem, open, back, openFocus, compose, closeDraft, dropDraft, sent, setTrail, setZone, setFilter, setScope, setColumn, setReading, setSimple, setKeys, setSeen, setLexicon,
  }), [section, trail, zone, filter, scope, focus, column, reading, itemId, begin, write, draft, draftNo, drafts, simple, keys, seen, lexicon, chooseSection, openItem, open, back, openFocus, compose, closeDraft, dropDraft, sent, setDrafts, setSimple, setKeys, setSeen]);
}
export type View = ReturnType<typeof useView>;
export type { Stance };
