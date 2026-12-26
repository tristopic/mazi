/** Λεπτομέρειες (v4 / Στήλη Λεπτομερειών): what others say about what the reader chose, from the list down to one issue. */
import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft, Columns2, HeartHandshake, History, ListFilter, Users, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Column } from '@/components/agora/deliberation';
import { DeliberationCard, ZoneTab } from '@/components/agora/cards';
import { AttentionChip, EmptyState, GroupLabel } from '@/components/agora/primitives';
import { fetchHistory, historyKey, useItemDetail, useSection, useVersionText, type Item } from './api';
import { useActs } from './acts';
import { Composer } from './Composer';
import { ItemDetailView, IssueView, SourceList } from './ItemDetail';
import { Diff, FACES, LinkButton, Section, Segmented, StateChip, Supports, titleOf, useL, useStoredFlag, useTick, useWords } from './parts';
import { Talk } from './Talk';
import { ON_TEXT, type Filter } from './view';
import { partsOf, useEventWords } from './MapColumn';

const active = (i: Item) => i.state !== 'withdrawn';
export const FILTERS: Record<Filter, (i: Item, x: { me: number | null; supports: Set<number>; kept: Set<number>; opinions: Map<number, unknown>; adoptable: (i: Item) => boolean }) => boolean> = {
  soon: (i) => i.state === '3d',
  objection: (i) => i.type === 'objection' && (i.state === 'oOpen' || i.state === 'oPart'),
  question: (i) => i.type === 'question' && i.state === 'qWait',
  opinion: (i, x) => i.type !== 'question' && ['collect', 'queued', '3d', 'tovote', 'onballot', 'oOpen', 'oPart'].includes(i.state) && i.ownerId !== x.me && !x.opinions.has(i.id),
  mine: (i, x) => i.ownerId === x.me && active(i),
  kept: (i, x) => x.kept.has(i.id),
  supported: (i, x) => x.supports.has(i.id),
  adopt: (i, x) => x.adoptable(i),
};

export function DetailsColumn({ className }: { className?: string }) {
  const { l, v } = useL();
  useTick(60_000); // «enters in 5 hours»
  const { t } = useWords();
  const block = v.section ? l.blockById.get(v.section) : undefined;
  const top = v.top;
  const writing = v.draft && !ON_TEXT.includes(v.draft.intent) && !(v.draft.intent === 'write' && v.draft.parentId);
  const crumbs = v.trail.map((x, i) => ({ i, label: x.kind === 'item' ? l.itemById.get(x.id)?.code ?? '…' : x.kind === 'issue' ? t('living.issueN', { n: x.no + 1 }) : t(`living.open.${x.kind}`) }));
  const discussed = v.section ? l.talkCounts[v.section] ?? 0 : undefined;
  const here = v.section ? l.itemsOf(v.section) : l.items;

  return (
    <Column label={t('v4.column.details')} className={cn('p-2.5', className)} data-testid="column-details" {...(top?.kind === 'item' ? {} : { tabIndex: -1, 'data-keyboard': 'details' })}>
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-1.5">
        {top && <Button size="sm" variant="ghost" onClick={v.back} data-testid="living-back"><ArrowLeft aria-hidden />{t('common.back')}</Button>}
        <nav aria-label={t('living.trail')} className="flex min-w-0 flex-wrap items-center gap-1 ag-number-code text-ink-soft">
          {top ? <LinkButton className="ag-number-code text-ink-soft" onClick={() => v.setTrail([])}>{block ? `§${block.code}` : t('living.whole')}</LinkButton> : <span>{block ? `§${block.code}` : t('living.whole')}</span>}
          {crumbs.map((c) => (
            <span key={c.i} className="flex items-center gap-1"><span aria-hidden>›</span>
              {c.i === crumbs.length - 1 ? <span className="text-ink" aria-current="page">{c.label}</span> : <LinkButton className="ag-number-code text-ink-soft" onClick={() => v.setTrail(v.trail.slice(0, c.i + 1))}>{c.label}</LinkButton>}
            </span>
          ))}
        </nav>
        {!top && (
          <span className="ml-auto flex gap-1">
            {block && <Button size="sm" variant="ghost" onClick={() => v.open({ kind: 'compare' })}><Columns2 aria-hidden />{t('living.open.compare')}</Button>}
            <Button size="sm" variant="ghost" onClick={() => v.open({ kind: block ? 'history' : 'versions' })}><History aria-hidden />{t('living.open.history')}</Button>
          </span>
        )}
      </div>
      {top?.kind === 'compare' ? <Compare /> : top?.kind === 'history' ? <SectionHistory /> : top?.kind === 'versions' ? <Versions /> : top?.kind === 'issue' ? <IssueView id={top.id} no={top.no} />
        : top?.kind === 'item' ? <>{writing && <Composer key={v.draftNo} className="mb-3" />}<ItemDetailView key={top.id} id={top.id} /></> : (
          <>
            <div role="tablist" aria-label={t('v4.column.details')} className="flex gap-1.5 border-b border-line">
              <ZoneTab zone="proposal" id="living-tab-proposal" controls="living-zone" selected={v.zone === 'proposal'} onSelect={() => v.setZone('proposal')} count={here.filter((i) => i.type !== 'question' && active(i)).length} />
              <ZoneTab zone="talk" id="living-tab-talk" controls="living-zone" selected={v.zone === 'talk'} onSelect={() => v.setZone('talk')} count={(discussed ?? 0) + here.filter((i) => i.type === 'question' && active(i)).length} />
            </div>
            <div id="living-zone" role="tabpanel" aria-labelledby={`living-tab-${v.zone}`} className="space-y-3 pt-3">
              <ZoneNotice />
              {writing && <Composer key={v.draftNo} />}
              {v.zone === 'proposal' ? <ProposalList /> : <TalkList />}
            </div>
          </>
        )}
    </Column>
  );
}

function ZoneNotice() {
  const { v } = useL();
  const { t } = useWords();
  const [known, setKnown] = useStoredFlag(`agora_zone_${v.zone}`);
  if (known) return null;
  return (
    <div className={cn('flex items-center gap-2 rounded-sm px-2.5 py-2', v.zone === 'proposal' ? 'bg-ag-zone-proposal-background' : 'bg-ag-zone-talk-background')}>
      <p className="flex-1 ag-reading-help text-ink">{t(v.zone === 'proposal' ? 'v4.zone.proposalNotice' : 'v4.zone.talkNotice')}</p>
      <Button size="sm" variant="ghost" onClick={() => setKnown(true)}>{t('v4.gotIt')}</Button>
    </div>
  );
}

function useFiltered() {
  const { l } = useL();
  return useMemo(() => {
    const x = { me: l.me, supports: l.supports, opinions: l.opinionOn, kept: new Set(l.viewer.marks.filter((m) => m.kind === 'save' && m.target === 'item').map((m) => m.targetId)), adoptable: (i: Item) => i.type === 'improvement' && i.state === 'withdrawn' && !l.why('adopt', i) };
    return (f: Filter, items = l.items) => items.filter((i) => FILTERS[f](i, x));
  }, [l]);
}

function ProposalList() {
  const { l, v } = useL();
  const { t, w, num } = useWords();
  const pick = useFiltered();
  const [more, setMore] = useState(false);
  const block = v.section ? l.blockById.get(v.section) : undefined;
  const scope = !block ? 'all' : v.scope;
  const part = useMemo(() => partsOf(l).find((p) => p.blocks.some((b) => b.id === v.section)), [l, v.section]);
  const inScope = useMemo(() => {
    if (scope === 'all') return l.items;
    const ids = new Set(scope === 'section' ? [v.section] : part?.blocks.map((b) => b.id));
    return l.items.filter((i) => ids.has(i.blockId));
  }, [l.items, scope, v.section, part]);
  const found = v.filter ? pick(v.filter, inScope) : inScope.filter((i) => i.type !== 'question' && active(i));
  const adoptable = v.filter ? [] : pick('adopt', inScope);
  const toggle = (f: Filter) => { if (v.filter !== f) v.setScope(scope === 'section' ? 'all' : scope); else v.setScope('section'); v.setFilter(v.filter === f ? null : f); };
  const { limits, members } = l.rules;

  const roots = found.filter((i) => !(i.parentId && found.some((x) => x.id === i.parentId)));
  const byWeight = (a: Item, b: Item) => b.supportCount - a.supportCount || b.id - a.id;
  const improvements = roots.filter((i) => i.type === 'improvement');
  const done = (i: Item) => ['merged', 'won', 'lost', 'missed', 'withdrawn', 'oDone', 'oMoot'].includes(i.state);
  const groups: [string, Item[]][] = v.filter ? [[t(`living.filter.${v.filter}`), roots]] : [
    [t('living.group.soon'), improvements.filter((i) => i.state === '3d' || i.state === 'queued')],
    [w('fast').word, improvements.filter((i) => i.state === 'collect' && i.path === 'fast' && l.phase === 'open')],
    [t('living.group.vote'), improvements.filter((i) => !done(i) && i.state !== '3d' && i.state !== 'queued' && !(i.state === 'collect' && i.path === 'fast' && l.phase === 'open'))],
    [w('objection').plural, roots.filter((i) => i.type === 'objection' && !done(i))],
    [t('living.group.done'), roots.filter(done)],
  ];
  const chip = (f: 'soon' | 'objection' | 'question' | 'opinion', label: string) => {
    const n = pick(f).length;
    return n > 0 || v.filter === f ? <AttentionChip key={f} kind={f} count={n} pressed={v.filter === f} onClick={() => toggle(f)}>{label}</AttentionChip> : null;
  };

  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('living.attention')}>
        {chip('soon', t('living.attention.soon'))}
        {chip('objection', t('living.attention.objection'))}
        {chip('question', t('living.attention.question'))}
        {l.viewer.member && l.phase !== 'after' && l.phase !== 'vote' && chip('opinion', t('living.attention.opinion'))}
        <Button size="sm" variant="outline" aria-expanded={more || scope !== 'section'} onClick={() => setMore(!more)}><ListFilter aria-hidden />{t('living.filters')}</Button>
      </div>
      {(more || v.filter) && block && (
        <Segmented label={t('living.scope')} value={scope} onChange={v.setScope} options={[{ value: 'section', label: `§${block.code}` }, ...(part?.title ? [{ value: 'article' as const, label: part.title.article ? t('living.scope.article', { n: part.title.article }) : part.title.text.slice(0, 18) }] : []), { value: 'all', label: t('living.whole') }]} />
      )}
      <p className="flex items-start gap-1.5 ag-label-meta text-ink-soft" title={t('living.rulesHint')}><Users className="mt-px size-3.5 shrink-0" aria-hidden />{t('living.rules', { members: num(members), fast: limits.fast, ballot: limits.ballot })}</p>
      {v.filter && <p className="flex items-center gap-2 ag-label-meta text-ink">{t(`living.filter.${v.filter}`)}<LinkButton onClick={() => { v.setFilter(null); v.setScope('section'); }}><X className="size-3.5" aria-hidden />{t('living.filter.clear')}</LinkButton></p>}
      {found.length === 0 && adoptable.length === 0 && <EmptyState>{v.filter ? t('living.empty.filter') : block ? t('living.empty.section', { code: block.code! }) : t('living.empty.all')}</EmptyState>}
      {groups.filter(([, x]) => x.length > 0).map(([title, items]) => <Group key={title} title={title} items={[...items].sort(byWeight)} all={found} />)}
      {adoptable.length > 0 && (
        <div className="space-y-2"><p className="flex items-center gap-1.5 ag-label-group uppercase text-ink-soft"><HeartHandshake className="size-4" aria-hidden />{t('living.group.adopt')} <span>{adoptable.length}</span></p>{adoptable.map((i) => <ItemCard key={i.id} item={i} />)}</div>
      )}
    </>
  );
}

/** Long lists open in steps, so a text with a thousand improvements stays quick. */
function Group({ title, items, all }: { title: string; items: Item[]; all: Item[] }) {
  const { t } = useWords();
  const [n, setN] = useState(12);
  return (
    <div className="space-y-2">
      <GroupLabel count={items.length}>{title}</GroupLabel>
      {items.slice(0, n).map((i) => (
        <div key={i.id} className="space-y-1.5">
          <ItemCard item={i} />
          {i.type === 'improvement' && all.filter((x) => x.parentId === i.id).map((x) => <div key={x.id} className="pl-4"><ItemCard item={x} /></div>)}
        </div>
      ))}
      {items.length > n && <Button size="sm" variant="outline" onClick={() => setN(n + 24)}>{t('living.more', { n: items.length - n })}</Button>}
    </div>
  );
}

export function ItemCard({ item: i, deeper }: { item: Item; deeper?: boolean }) {
  const { l, v } = useL();
  const { t, w, num, many } = useWords();
  const acts = useActs();
  const target = i.targetId ? l.itemById.get(i.targetId) : undefined;
  const block = i.blockId ? l.blockById.get(i.blockId) : undefined;
  const supports = l.supports.has(i.id);
  const canSupport = i.type !== 'question' && ['collect', 'queued', '3d', 'tovote', 'onballot', 'oOpen', 'oPart'].includes(i.state);
  const opinion = FACES.find((f) => f.stance === l.opinionOn.get(i.id));
  const Up = w('support').icon;
  const Hand = w('metoo').icon;
  return (
    <DeliberationCard kind={i.type} code={i.code} chipLabel={i.parentId ? w('variant').word : w(i.type).word} status={<span className="inline-flex flex-wrap items-center gap-2"><StateChip item={i} />{block && block.id !== v.section && <span>§{block.code}</span>}</span>}
      className="transition-colors hover:border-line-strong" data-testid="living-card" data-code={i.code}
      footer={(
        <>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <Supports item={i} />
            {i.type === 'question' && <span className="ag-label-meta text-ink-soft">{many(i.answerCount, 'answer')}</span>}
            {i.type === 'question' && i.metooCount > 0 && <span className="inline-flex items-center gap-1 ag-number-count text-ink-soft" title={w('metoo').word}><Hand className="size-3.5" aria-hidden />{num(i.metooCount)}</span>}
            {i.objections > 0 && <span className="inline-flex items-center gap-1 ag-number-count text-ag-kind-objection-foreground" title={many(i.objections, 'objection')}>{(() => { const I = w('objection').icon; return <I className="size-3.5" aria-hidden />; })()}{i.objections}</span>}
            {target && <span className="ag-label-meta text-ink-soft">{t('living.about', { code: target.code })}</span>}
            {opinion && <opinion.icon className="size-4 text-ink-soft" aria-label={t(opinion.label)} />}
            {i.ownerId === l.me && <span className="ag-label-meta text-ink">{t('living.yours')}</span>}
          </span>
          {canSupport && (
            <Button size="sm" variant="outline" aria-pressed={supports} className={cn('relative z-[1]', supports && 'border-ag-vote-solid bg-ag-zone-proposal-background text-ag-zone-proposal-foreground', !supports && acts.reason('support', i) && 'opacity-60')}
              title={acts.reason(supports ? 'unsupport' : 'support', i) || w('support').meaning} onClick={() => acts.support(i)} data-testid="living-support"><Up aria-hidden />{t(supports ? 'living.supporting' : 'living.support')}</Button>
          )}
        </>
      )}>
      <h3 className="ag-title-card text-ink"><button type="button" className="text-left after:absolute after:inset-0 after:content-['']" onClick={() => v.openItem(i.id, { deeper })}>{titleOf(i)}</button></h3>
      {i.title && <p className="line-clamp-2 ag-reading-help text-ink-soft">{i.excerpt}</p>}
    </DeliberationCard>
  );
}

function TalkList() {
  const { l, v } = useL();
  const { t, w } = useWords();
  const questions = l.items.filter((i) => i.type === 'question' && active(i) && (!v.section || i.blockId === v.section));
  const on = v.section ? { blockId: v.section } : {};
  const { data } = useSection(l.id, v.section);
  return (
    <>
      {questions.length > 0 && <Group title={w('question').plural} items={[...questions].sort((a, b) => Number(a.state === 'qDone') - Number(b.state === 'qDone') || b.metooCount - a.metooCount || b.id - a.id)} all={questions} />}
      <Section title={w('comment').plural} icon={w('comment').icon} className={questions.length === 0 ? 'border-t-0 pt-0' : ''} action={<LinkButton onClick={() => v.compose('write', { itemId: null })}>{t('living.talk.add')}</LinkButton>}>
        <Talk on={on} />
      </Section>
      {v.section && <SourceList sources={data?.sources ?? []} people={data?.people} onAdd={() => v.compose('source', { itemId: null })} />}
    </>
  );
}

/** Σύγκριση: the current text and every improvement on it, one under the other with the changes marked. */
function Compare() {
  const { l, v } = useL();
  const { t, w } = useWords();
  const block = v.section ? l.blockById.get(v.section) : undefined;
  const items = l.itemsOf(v.section).filter((i) => i.type === 'improvement' && !['withdrawn', 'merged'].includes(i.state)).sort((a, b) => b.supportCount - a.supportCount);
  if (!block) return null;
  return (
    <div className="space-y-2">
      <div className="rounded-sm border border-line bg-sunken p-2.5"><p className="ag-label-caption text-ink-soft">{w('current').word} · §{block.code}</p><p className="whitespace-pre-wrap ag-reading-notice text-ink">{block.text}</p></div>
      {items.length === 0 && <EmptyState>{t('living.compare.empty')}</EmptyState>}
      {items.slice(0, 20).map((i) => <CompareCard key={i.id} item={i} text={block.text} />)}
    </div>
  );
}
function CompareCard({ item: i, text }: { item: Item; text: string }) {
  const { l, v } = useL();
  const { data } = useItemDetail(l.id, i.id);
  return (
    <article className="relative overflow-hidden rounded-sm border border-line py-2 pl-3.5 pr-2.5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-ag-kind-improvement-foreground" />
      <p className="flex flex-wrap items-center gap-2"><LinkButton className="ag-number-code" onClick={() => v.openItem(i.id)}>{i.code}</LinkButton><StateChip item={i} /><span className="ml-auto ag-label-meta text-ink-soft">{l.nameOf(i.ownerId)}</span></p>
      <p className="mt-1 ag-reading-notice text-ink">{data ? <Diff from={text} to={data.item.text ?? ''} /> : titleOf(i)}</p>
      <div className="mt-1.5"><Supports item={i} long /></div>
    </article>
  );
}

function SectionHistory() {
  const { l, v } = useL();
  const { t, dateTime } = useWords();
  const { data } = useSection(l.id, v.section);
  const words = useEventWords();
  if (!data) return <p role="status" className="ag-reading-help text-ink-soft">{t('living.loading')}</p>;
  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {data.revisions.map((r, n) => {
          const item = r.itemId ? l.itemById.get(r.itemId) : undefined;
          return (
            <li key={r.rev} className="rounded-sm border border-line p-2.5">
              <p className="flex flex-wrap items-center gap-2"><span className="ag-number-code text-ink">v{r.major}.{r.minor}</span><span className="ag-label-meta text-ink-soft">{dateTime(r.createdAt)}</span>
                {item ? <LinkButton onClick={() => v.openItem(item.id)}>{item.code} · {l.nameOf(item.authorId)}</LinkButton> : <span className="ag-label-meta text-ink-soft">{t(n === data.revisions.length - 1 ? 'living.origin.first' : 'living.origin.vote')}</span>}</p>
              <p className="mt-1 whitespace-pre-wrap ag-reading-notice text-ink">{n < data.revisions.length - 1 ? <Diff from={data.revisions[n + 1].text} to={r.text} /> : r.text}</p>
            </li>
          );
        })}
      </ol>
      <Section title={t('living.changes')}>
        <ul className="space-y-1.5">{data.events.map((e) => <li key={e.id} className="ag-reading-help text-ink"><span className="ag-label-meta text-ink-faint">{dateTime(e.createdAt)}</span> {words(e, data.people)}</li>)}</ul>
      </Section>
      <p className="ag-reading-help text-ink-soft">{t('living.history.note')}</p>
    </div>
  );
}

/** Every version of the text, what each changed, and all that has happened. */
function Versions() {
  const { l, v } = useL();
  const { t, dateTime } = useWords();
  const words = useEventWords();
  const { toast } = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const name = (x: { major: number; minor: number }) => `${x.major}.${x.minor}`;
  const versions = [...l.versions].reverse();
  const before = open ? versions[versions.findIndex((x) => name(x) === open) + 1] : undefined;
  const { data } = useVersionText(l.id, open, before ? name(before) : undefined);
  const history = useInfiniteQuery({ queryKey: historyKey(l.id), queryFn: ({ pageParam }) => fetchHistory(l.id, pageParam), initialPageParam: null as number | null, getNextPageParam: (p) => p.next, staleTime: 15_000 });
  const changed = data?.blocks.filter((b) => b.diff) ?? [];
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast({ title: t('living.version.copied') }); } catch { toast({ variant: 'destructive', title: t('living.notDone'), description: t('living.version.copyNo') }); }
  };
  return (
    <div className="space-y-4">
      <ol className="space-y-1.5">
        {versions.map((x) => {
          const item = x.itemId ? l.itemById.get(x.itemId) : undefined;
          return (
            <li key={name(x)} className="rounded-sm border border-line">
              <button type="button" aria-expanded={open === name(x)} onClick={() => setOpen(open === name(x) ? null : name(x))} className="flex min-h-9 w-full flex-wrap items-center gap-2 px-2.5 py-1.5 text-left hover:bg-paper">
                <span className="ag-number-code text-ink">v{name(x)}</span><span className="ag-label-meta text-ink">{t(`living.version.${x.kind}`)}{item && ` · ${item.code}`}</span><span className="ml-auto ag-label-meta text-ink-faint">{dateTime(x.createdAt)}</span>
              </button>
              {open === name(x) && (
                <div className="space-y-2 border-t border-line p-2.5">
                  {data && changed.length === 0 && <p className="ag-reading-help text-ink-soft">{t('living.version.whole')}</p>}
                  {changed.map((b) => <p key={b.id} className="ag-reading-notice text-ink"><LinkButton className="mr-1.5 ag-number-code" onClick={() => v.chooseSection(b.id, { column: 'text', scroll: true })}>§{b.code}</LinkButton><Diff parts={b.diff!} /></p>)}
                  {data && <Button size="sm" variant="outline" onClick={() => copy(data.text)}>{t('living.version.copy')}</Button>}
                  <p className="break-all ag-label-meta text-ink-faint" title={t('living.version.hashHint')}>SHA-256 {x.textHash}</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <Section title={t('living.changes')}>
        <ul className="space-y-1.5">
          {history.data?.pages.flatMap((p) => p.events.map((e) => (
            <li key={e.id} className="ag-reading-help text-ink"><span className="ag-label-meta text-ink-faint">{dateTime(e.createdAt)}</span>{' '}
              {e.itemId && l.itemById.has(e.itemId) ? <button type="button" className="text-left hover:underline" onClick={() => v.openItem(e.itemId!)}>{words(e, p.people)}</button> : words(e, p.people)}
            </li>
          )))}
        </ul>
        {history.hasNextPage && <Button size="sm" variant="outline" disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>{t('living.talk.older')}</Button>}
      </Section>
    </div>
  );
}
