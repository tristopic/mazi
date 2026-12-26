/** Χάρτης (v4 / Στήλη Χάρτη): the structure with its counters, my own things, what changed. */
import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Bell, History, Map as MapIcon, UserRound, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Column } from '@/components/agora/deliberation';
import { Counter } from '@/components/agora/primitives';
import { PREAMBLE } from '@shared/living';
import { fetchHistory, historyKey, type Block, type Item, type Living, type LivingEvent, type People } from './api';
import { LinkButton, useL, useWords } from './parts';
import type { Draft, Filter } from './view';
import type { TermKey } from './lexicon';
import { STEPS } from './lexicon';

export interface Tally { improvement: number; objection: number; question: number; soon: number }
const live = (i: Item) => !['withdrawn', 'merged', 'lost', 'missed', 'oMoot', 'oDone', 'qDone'].includes(i.state);
export function tally(items: Item[]): Tally {
  const c: Tally = { improvement: 0, objection: 0, question: 0, soon: 0 };
  for (const i of items) if (live(i)) { c[i.type]++; if (i.state === '3d') c.soon++; }
  return c;
}

export function Tallies({ c, className, stacked }: { c: Tally; className?: string; stacked?: boolean }) {
  const { many, t } = useWords();
  return (
    <span className={cn('inline-flex shrink-0 gap-1.5', stacked && 'flex-col items-end gap-0.5', className)}>
      {c.improvement > 0 && <Counter kind="improvement" value={c.improvement} label={many(c.improvement, 'improvement')} />}
      {c.objection > 0 && <Counter kind="objection" value={c.objection} label={many(c.objection, 'objection')} />}
      {c.question > 0 && <Counter kind="question" value={c.question} label={many(c.question, 'question')} />}
      {c.soon > 0 && <Counter kind="pending" value={c.soon} label={t('living.soon.count', { n: c.soon })} />}
    </span>
  );
}

/** The text in parts a reader knows: its articles, or its headings when it has none. */
export function partsOf(l: Living): { key: string; title: Block | null; blocks: Block[] }[] {
  const parts: { key: string; title: Block | null; blocks: Block[] }[] = [];
  for (const b of l.blocks) {
    if (b.kind === 'title' || b.kind === 'chapter') continue;
    if (b.kind === 'article' || (b.kind === 'heading' && !b.article) || parts.length === 0) parts.push({ key: String(b.id), title: b.kind === 'text' ? null : b, blocks: b.kind === 'text' ? [b] : [] });
    else if (b.code) parts[parts.length - 1].blocks.push(b);
  }
  return parts;
}

export function MapColumn({ className }: { className?: string }) {
  const { l, v } = useL();
  const { t } = useWords();
  const parts = useMemo(() => partsOf(l), [l.blocks]);
  const counts = useMemo(() => new Map(l.sections.map((b) => [b.id, tally(l.itemsOf(b.id))])), [l]);
  const sum = (blocks: Block[]) => blocks.reduce<Tally>((a, b) => { const c = counts.get(b.id)!; return { improvement: a.improvement + c.improvement, objection: a.objection + c.objection, question: a.question + c.question, soon: a.soon + c.soon }; }, { improvement: 0, objection: 0, question: 0, soon: 0 });
  const articles = parts.filter((p) => p.title).length;
  const go = (b: Block) => v.chooseSection(b.id, { column: 'text', scroll: true });

  return (
    <Column label={t('v4.column.map')} className={cn('p-2.5', className)} data-testid="column-map">
      <div className="mb-2 flex items-center gap-1.5">
        <MapIcon className="size-4 text-ink-soft" aria-hidden />
        <h2 className="ag-title-card text-ink">{t('v4.column.map')}</h2>
        {articles > 0 && <span className="ml-auto ag-label-meta text-ink-faint">{t('v4.map.articles', { count: articles })}</span>}
      </div>
      <ol className="space-y-px">
        {parts.map((p, i) => {
          const here = p.blocks.some((b) => b.id === v.section);
          const number = p.title?.article && p.title.article !== PREAMBLE ? p.title.article : p.title ? i + 1 : '§';
          const label = p.title ? p.title.text.replace(/^(Άρθρο|Article)\s+\S+?[.:]?\s+(?:[-–—:]\s*)?(?=\S)/i, '') : t('living.map.start');
          return (
            <li key={p.key}>
              <button type="button" onClick={() => { const first = p.blocks[0]; if (first) go(first); }} aria-expanded={here}
                className={cn('flex min-h-7 w-full items-start gap-1.5 rounded-[2px] px-1.5 py-[5px] text-left', here ? 'bg-sunken' : 'hover:bg-paper')}>
                <span className="w-4 shrink-0 ag-number-count text-ink-faint">{number}</span>
                <span className="min-w-0 flex-1 ag-title-author text-ink">{label}</span>
                {!here && <Tallies c={sum(p.blocks)} />}
              </button>
              {here && (
                <ul className="my-1 space-y-px pl-5">
                  {p.blocks.map((b) => {
                    const changed = (v.seen[b.id] ?? b.rev) < b.rev;
                    return (
                      <li key={b.id}>
                        <button type="button" onClick={() => go(b)} aria-current={b.id === v.section ? 'true' : undefined}
                          className={cn('flex min-h-7 w-full items-center gap-1.5 rounded-[2px] px-1.5 py-1 text-left', b.id === v.section ? 'bg-sunken' : 'hover:bg-paper')}>
                          <span className="ag-number-code text-ink-soft">§{b.code}</span>
                          {changed && <History className="size-3.5 text-warn" aria-label={t('living.changedSince')} />}
                          <Tallies c={counts.get(b.id)!} className="ml-auto" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {l.viewer.member && <Mine />}
      <Changes />
    </Column>
  );
}

function Mine() {
  const { l, v } = useL();
  const { t } = useWords();
  const [listed, setListed] = useState(false);
  const own = l.items.filter((i) => i.ownerId === l.me && i.state !== 'withdrawn');
  const kept = l.viewer.marks.filter((m) => m.kind === 'save').length;
  const drafts = Object.values(v.drafts);
  const show = (f: Filter) => { v.setTrail([]); v.setZone('proposal'); v.setScope('all'); v.setFilter(f); v.setColumn('details'); };
  const rows: [string, number, (() => void) | null][] = [
    ['living.mine.opinions', l.viewer.opinions.length, null],
    ['living.mine.supports', l.supports.size, () => show('supported')],
    ['living.mine.objections', own.filter((i) => i.type === 'objection').length, () => show('mine')],
    ['living.mine.improvements', own.filter((i) => i.type === 'improvement').length, () => show('mine')],
    ['living.mine.kept', kept, () => show('kept')],
    ['living.mine.drafts', drafts.length, () => setListed(!listed)],
  ];
  return (
    <section className="mt-3 space-y-1.5 border-t border-line pt-2.5">
      <h3 className="flex items-center gap-1.5 ag-title-card text-ink"><UserRound className="size-4 text-ink-soft" aria-hidden />{t('living.mine.title')}</h3>
      <ul>
        {rows.filter(([, n], i) => n > 0 || i < 4).map(([label, n, act]) => {
          const inner = <><span className="ag-label-meta text-ink-soft">{t(label)}</span><span className="ml-auto ag-number-count text-ink">{n}</span></>;
          return <li key={label}>{act && n > 0 ? <button type="button" onClick={act} aria-expanded={label === 'living.mine.drafts' ? listed : undefined} className="flex min-h-6 w-full items-center rounded-[2px] px-1 text-left hover:bg-paper">{inner}</button> : <span className="flex min-h-6 items-center px-1">{inner}</span>}</li>;
        })}
      </ul>
      {listed && drafts.length > 0 && <ul className="space-y-1" data-testid="living-drafts">{[...drafts].reverse().map((d) => <DraftRow key={[d.intent, d.blockId, d.itemId, d.parentId].join()} d={d} />)}</ul>}
      <p className="px-1 ag-reading-help text-ink-faint">{t('living.mine.note')}</p>
    </section>
  );
}

const DRAFT_WORD: Record<Draft['intent'], TermKey> = {
  improve: 'improvement', vary: 'variant', adapt: 'improvement', edit: 'edit', object: 'objection', ask: 'question', write: 'comment', answer: 'answer', argue: 'argument', source: 'source', conflict: 'conflict', dispute: 'dispute',
};
function DraftRow({ d }: { d: Draft }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  const item = d.itemId ? l.itemById.get(d.itemId) : undefined;
  const block = d.blockId ? l.blockById.get(d.blockId) : undefined;
  // Written in an earlier round: its section is no longer there, but the words are.
  const gone = (!!d.itemId && !item) || (!!d.blockId && !block);
  const words = (d.title || d.body || d.issues || d.url || d.text).replace(/\s+/g, ' ').trim().slice(0, 80);
  const inner = <><span className="ag-label-meta text-ink-soft">{w(DRAFT_WORD[d.intent]).word}{item ? ` · ${item.code}` : block?.code ? ` · §${block.code}` : ''}{gone && ` · ${t('living.mine.drafts.gone')}`}</span><span className="line-clamp-2 ag-reading-help text-ink">{words}</span></>;
  const box = 'flex min-w-0 flex-1 flex-col items-start rounded-[2px] px-1.5 py-1 text-left';
  return (
    <li className="flex items-start gap-1 rounded-sm border border-line">
      {gone ? <span className={box}>{inner}</span>
        : <button type="button" className={cn(box, 'min-h-9 hover:bg-paper')} onClick={() => { if (d.itemId) v.openItem(d.itemId); else v.chooseSection(d.blockId); v.compose(d.intent, { blockId: d.blockId, itemId: d.itemId, parentId: d.parentId }); }}>{inner}</button>}
      <button type="button" className="inline-flex size-9 shrink-0 items-center justify-center rounded-[2px] text-ink-soft hover:bg-paper" aria-label={t('living.write.discard')} title={t('living.write.discard')} onClick={() => { if (window.confirm(t('living.mine.drafts.drop'))) v.dropDraft(d); }}><X className="size-4" aria-hidden /></button>
    </li>
  );
}

/** What an event says, in one line. */
export function useEventWords() {
  const { t, lang, w } = useWords();
  const { l } = useL();
  return (e: LivingEvent, people?: People) => {
    const it = e.itemId ? l.itemById.get(e.itemId) : undefined;
    const block = e.blockId ? l.blockById.get(e.blockId) : undefined;
    const who = l.nameOf(e.actorId, people);
    const params = {
      who, code: it?.code ?? String(e.data.code ?? ''), at: block?.code ? `§${block.code}` : t('living.whole'), version: e.data.version ? `v${e.data.version}` : '',
      step: typeof e.data.step === 'number' ? STEPS[e.data.step][lang][0] : '', n: Number(e.data.changed ?? e.data.count ?? 0), a: `§${e.data.a}`, b: `§${e.data.b}`,
    };
    const known = t(`living.event.${e.type}`, params);
    return known === `living.event.${e.type}` ? w('changed').word : known;
  };
}

function Changes() {
  const { l, v } = useL();
  const { t, dateTime } = useWords();
  const words = useEventWords();
  const { data } = useInfiniteQuery({
    queryKey: historyKey(l.id), queryFn: ({ pageParam }) => fetchHistory(l.id, pageParam), initialPageParam: null as number | null, getNextPageParam: (p) => p.next, staleTime: 15_000,
  });
  const first = data?.pages[0];
  if (!first?.events.length) return null;
  return (
    <section className="mt-3 space-y-1.5 border-t border-line pt-2.5">
      <h3 className="flex items-center gap-1.5 ag-title-card text-ink"><Bell className="size-4 text-ink-soft" aria-hidden />{t('living.changes')}</h3>
      <ul className="space-y-0.5">
        {first.events.slice(0, 5).map((e) => (
          <li key={e.id}>
            <button type="button" disabled={!e.itemId && !e.blockId} onClick={() => (e.itemId && l.itemById.has(e.itemId) ? v.openItem(e.itemId) : e.blockId && v.chooseSection(e.blockId, { column: 'text', scroll: true }))}
              className="flex w-full flex-col items-start rounded-[2px] px-1 py-1 text-left enabled:hover:bg-paper">
              <span className="ag-label-meta text-ink-faint">{dateTime(e.createdAt)}</span>
              <span className="ag-reading-help text-ink">{words(e, first.people)}</span>
            </button>
          </li>
        ))}
      </ul>
      <LinkButton onClick={() => { v.setTrail([]); v.open({ kind: 'versions' }); }}>{t('living.changes.all')}</LinkButton>
    </section>
  );
}
