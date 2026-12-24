/**
 * The page of a living text (v4 / Οθόνη διαβούλευσης): the top bar with its
 * tools, the course, the three columns, the console and the state of it all.
 * Everything on it comes from one overview (api.ts) and from where the reader
 * is (view.ts).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BookA, Check, CloudOff, Keyboard, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/hooks/use-toast';
import AppShell, { type BreadcrumbItem } from '@/components/layout/AppShell';
import { ColumnSwitch, StatusBar } from '@/components/agora/deliberation';
import { EmptyState, Notice } from '@/components/agora/primitives';
import { normalizeCode } from '@shared/living';
import { useLiving } from './api';
import { BallotPanel } from './Ballot';
import { Console } from './Console';
import { Course } from './Course';
import { ResultsPanel, ReviewPanel } from './Decision';
import { DetailsColumn } from './Details';
import { Lexicon, Welcome } from './LexiconPanel';
import { MapColumn } from './MapColumn';
import { LivingContext, Segmented, useL, useStoredFlag, useWords } from './parts';
import { TextColumn } from './TextColumn';
import { useView } from './view';

// Side columns stop under the top bar and above the console, and scroll on their own.
const SIDE = 'xl:sticky xl:top-[68px] xl:max-h-[calc(100dvh-68px-136px)] xl:overflow-y-auto';

export function LivingWorkspace({ id, title, breadcrumb, meta, community }: {
  id: number; title: string; breadcrumb: BreadcrumbItem[];
  /** Who wrote it, sharing and the author's acts, under the title of the text. */
  meta: ReactNode;
  community: { name: string; href: string };
}) {
  const { data: l, error, isLoading, refetch } = useLiving(id);
  const v = useView(id, l);
  const { t } = useWords();
  const value = useMemo(() => (l ? { l, v } : null), [l, v]);
  const [welcomed, setWelcomed] = useStoredFlag('agora_welcome');
  const opened = useRef(false);

  // ?item=… opens that contribution once, as notifications link to it; from
  // then on the address follows the reader, so a link can be copied anywhere.
  useEffect(() => {
    if (!l || opened.current) return;
    opened.current = true;
    const wanted = new URLSearchParams(window.location.search);
    const item = Number(wanted.get('item'));
    if (item && l.itemById.has(item)) v.openItem(item);
    else if (wanted.get('tab') === 'vote' && l.phase === 'vote') v.openFocus('ballot');
  }, [l, v]);
  useEffect(() => {
    if (!opened.current) return;
    const url = new URL(window.location.href);
    if (v.itemId) url.searchParams.set('item', String(v.itemId)); else url.searchParams.delete('item');
    window.history.replaceState(window.history.state, '', url);
  }, [v.itemId]);

  if (!value) {
    return (
      <AppShell breadcrumb={breadcrumb} workspace={{ title, code: `#${id}` }}>
        <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6">
          {isLoading || !error ? <p role="status" className="ag-reading-notice text-ink-soft">{t('living.loading')}</p>
            : <><EmptyState>{t('living.loadFailed')}</EmptyState><Button variant="outline" onClick={() => refetch()}>{t('living.retry')}</Button></>}
        </div>
      </AppShell>
    );
  }
  return (
    <LivingContext.Provider value={value}>
      <AppShell breadcrumb={breadcrumb} workspace={{ title, code: `#${id}`, tools: <Tools /> }}>
        <Body title={title} meta={meta} community={community} lost={!!error} />
        <Lexicon />
        <Welcome open={!welcomed && value.l.viewer.id !== null} onClose={() => setWelcomed(true)} />
      </AppShell>
    </LivingContext.Provider>
  );
}

function Body({ title, meta, community, lost }: { title: string; meta: ReactNode; community: { name: string; href: string }; lost: boolean }) {
  const { l, v } = useL();
  const { t } = useWords();
  const hidden = (c: typeof v.column) => v.column !== c && 'max-xl:hidden';
  const side = cn(SIDE, hidden('details'));
  // On a phone a new column starts at its top, unless the reader was sent to a place in the text.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (window.innerWidth < 1280 && !v.goTo.current) window.scrollTo({ top: 0 });
  }, [v.column, v.focus, v.goTo]);

  return (
    <div className="living flex min-h-[calc(100dvh-60px)] flex-col bg-paper" data-testid="living" data-step={l.step}>
      <Course />
      {lost && <p role="status" className="flex items-center gap-2 bg-warn-wash px-4 py-2 ag-reading-help text-warn"><CloudOff className="size-4" aria-hidden />{t('living.lost')}</p>}
      {!l.viewer.member && !l.closedAt && (
        <div className="px-2 pt-2 sm:px-3 sm:pt-3">
          <Notice tone="info" title={t('living.guest')} action={<Button size="sm" asChild><a href={l.me === null ? `/auth?returnTo=${encodeURIComponent(`/proposals/${l.id}`)}` : community.href}>{t(l.me === null ? 'living.signInButton' : 'living.join', { name: community.name })}</a></Button>}>{t(l.me === null ? 'living.guest.signIn' : 'living.guest.join', { name: community.name })}</Notice>
        </div>
      )}
      <div className={cn('grid flex-1 items-start gap-2 p-2 sm:gap-3 sm:p-3', v.focus ? 'xl:grid-cols-[240px_minmax(0,1fr)_492px]' : 'xl:grid-cols-[240px_minmax(0,1fr)_420px]')}>
        <MapColumn className={cn(SIDE, hidden('map'))} />
        <TextColumn title={title} meta={meta} className={cn(hidden('text'))} />
        {v.focus === 'ballot' ? <BallotPanel className={side} /> : v.focus === 'results' ? <ResultsPanel className={side} /> : v.focus === 'review' ? <ReviewPanel className={side} /> : <DetailsColumn className={side} />}
      </div>
      <div className="sticky bottom-0 z-20">
        <Console />
        <ColumnSwitch value={v.column} onChange={v.setColumn} />
        <div className="max-xl:hidden"><StatusBar end={<span className="ag-number-code text-ink-soft">{l.versionText}</span>}>
        <Check className="size-4 text-yper" aria-hidden /><span>{t(v.draft ? 'living.status.draft' : 'living.status.saved')}</span>
        </StatusBar></div>
      </div>
    </div>
  );
}

/** In the top bar: find a code, open the lexicon, choose how much to see. */
function Tools() {
  const { l, v } = useL();
  const { t } = useWords();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const find = (raw: string) => {
    const section = l.sections.find((b) => b.code === raw.trim().replace(/^§\s*/, ''));
    if (section) { v.chooseSection(section.id, { column: 'text', scroll: true }); setOpen(false); return true; }
    // Written as people write it: «β24», «B-024», «E 8».
    const code = normalizeCode(raw);
    const known = code ? l.itemByCode.get(code) : undefined;
    if (known) { v.openItem(known.id); setOpen(false); return true; }
    toast({ title: t('living.find.none', { code: raw.trim() }) });
    return false;
  };
  const form = (inputId: string, wide?: boolean) => (
    <form role="search" className={cn('relative', wide ? 'w-full' : 'w-[210px] 2xl:w-[260px]')} onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement; if (input.value.trim() && find(input.value)) { input.value = ''; input.blur(); } }}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden />
      <input id={inputId} name="code" type="search" autoComplete="off" aria-label={t('living.find')} placeholder={t('living.find.example')} className="h-[34px] w-full rounded-sm border border-line bg-surface pl-8 pr-2 ag-reading-help text-ink placeholder:text-ink-faint" />
    </form>
  );
  const button = 'inline-flex h-[34px] items-center justify-center gap-1.5 rounded-sm border border-line text-ink transition-colors duration-[120ms] hover:bg-sunken';
  return (
    <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
      <span className="hidden items-center gap-1.5 rounded-sm border border-line px-2 py-1 2xl:inline-flex" title={t('living.version.hint')}><span className="ag-number-code text-ink">{l.versionText}</span><span className="ag-label-meta text-ink-soft">{t(l.closedAt ? 'living.version.over' : l.lockedAt ? 'living.version.locked' : 'living.version.live')}</span></span>
      <span className="hidden xl:block">{form('living-code')}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><button type="button" className={cn(button, 'w-[34px] xl:hidden')} aria-label={t('living.find')}><Search className="size-[18px]" aria-hidden /></button></PopoverTrigger>
        <PopoverContent align="end" className="w-[min(92vw,320px)] border-line p-3">{form('living-code-small', true)}</PopoverContent>
      </Popover>
      <button type="button" className={cn(button, 'w-[34px] lg:w-auto lg:px-2.5')} onClick={() => v.setLexicon('')} aria-label={t('living.lexicon.title')} data-testid="living-open-lexicon"><BookA className="size-[18px]" aria-hidden /><span className="hidden ag-label-tab-small lg:inline">{t('living.lexicon.short')}</span></button>
      <Segmented label={t('living.view')} value={v.simple ? 'simple' : 'full'} onChange={(x) => v.setSimple(x === 'simple')} className="hidden lg:inline-flex" options={[{ value: 'simple', label: t('living.view.simple'), title: t('living.view.simple.help') }, { value: 'full', label: t('living.view.full'), title: t('living.view.full.help') }]} />
      <button type="button" className={cn(button, 'hidden w-[34px] lg:inline-flex', v.keys && 'bg-sunken')} aria-pressed={v.keys} aria-label={t('living.keys')} title={t('living.keys.help')} onClick={() => v.setKeys(!v.keys)}><Keyboard className="size-[18px]" aria-hidden /></button>
    </div>
  );
}
