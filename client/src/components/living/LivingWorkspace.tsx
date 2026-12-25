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
import { useLiving, useOnline } from './api';
import { BallotPanel } from './Ballot';
import { Console } from './Console';
import { Course } from './Course';
import { ResultsPanel, ReviewPanel } from './Decision';
import { DetailsColumn } from './Details';
import { Lexicon, Welcome } from './LexiconPanel';
import { MapColumn } from './MapColumn';
import { tidyAnswers } from './kept';
import { LivingContext, Segmented, useL, useStoredFlag, useWords } from './parts';
import { TextColumn } from './TextColumn';
import { useView } from './view';

// Side columns stop under the top bar and above the console, and scroll on
// their own. What stands above and below them is measured (Body): with the
// course over them they are lower, and their last button must still be seen.
const SIDE = 'xl:sticky xl:top-[68px] xl:max-h-[max(280px,calc(100dvh-var(--living-above,120px)-var(--living-below,136px)-12px))] xl:overflow-y-auto';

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
  // then on the address follows the reader (view.ts), so a link can be copied
  // anywhere and the browser's Back undoes one step at a time.
  useEffect(() => {
    if (!l || opened.current) return;
    opened.current = true;
    v.begin(() => {
      const wanted = new URLSearchParams(window.location.search);
      const item = Number(wanted.get('item'));
      // One that is not here may belong to an earlier round: its page says so.
      if (Number.isInteger(item) && item > 0) v.openItem(item);
      else if (wanted.get('tab') === 'vote' && l.phase === 'vote') v.openFocus('ballot');
    });
  }, [l, v]);
  // How someone meant to vote does not outlive the election.
  const elections = l?.elections;
  useEffect(() => { if (l && elections) tidyAnswers(l.clock(), { proposalId: id, elections: elections.filter((e) => e.closedAt).map((e) => e.no) }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, elections]);
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · ${t('brand.name')}`;
    return () => { document.title = before; };
  }, [title, t]);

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
  const online = useOnline();
  const hidden = (c: typeof v.column) => v.column !== c && 'max-xl:hidden';
  const side = cn(SIDE, hidden('details'));
  // On a phone a new column starts at its top, unless the reader was sent to a place in the text.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (window.innerWidth < 1280 && !v.goTo.current) window.scrollTo({ top: 0 });
  }, [v.column, v.focus, v.goTo]);

  // How much stands above and below the columns: see SIDE. The same height is
  // kept free under whatever the keyboard moves to.
  const box = useRef<HTMLDivElement>(null);
  const above = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      if (!box.current || !above.current || !below.current) return;
      const foot = below.current.offsetHeight;
      // Once the course has scrolled away, the top bar is what they stop under.
      const now = `${Math.max(68, Math.round(above.current.getBoundingClientRect().bottom) + 12)}px`;
      if (box.current.style.getPropertyValue('--living-above') !== now) box.current.style.setProperty('--living-above', now);
      box.current.style.setProperty('--living-below', `${foot}px`);
      root.style.scrollPaddingBottom = `${foot + 8}px`;
    };
    window.addEventListener('scroll', measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(above.current!); watch.observe(below.current!);
    return () => { watch.disconnect(); window.removeEventListener('scroll', measure); root.style.scrollPaddingBottom = ''; };
  }, []);

  // What the keyboard is given shows its frame to those who use one, not after a tap.
  useEffect(() => {
    const on = (e: Event) => { if (box.current) { if (e.type === 'keydown') box.current.dataset.keys = ''; else delete box.current.dataset.keys; } };
    window.addEventListener('keydown', on, true); window.addEventListener('pointerdown', on, true);
    return () => { window.removeEventListener('keydown', on, true); window.removeEventListener('pointerdown', on, true); };
  }, []);

  // What had the keyboard is gone (a composer closed, a card opened): give it
  // to what took its place, not to the top of the page.
  const began = useRef(false);
  useEffect(() => {
    if (!began.current) { began.current = true; return; }
    if (v.lexicon !== null || (document.activeElement && document.activeElement !== document.body)) return;
    const seen = (e: Element | null | undefined): e is HTMLElement => e instanceof HTMLElement && e.isConnected && e.getClientRects().length > 0;
    const panel = v.column === 'details' || window.innerWidth >= 1280 ? document.querySelector('[data-keyboard="details"]') : null;
    const to = [v.draft ? null : v.opener.current, v.trail.length || v.focus ? panel : null, v.section ? document.querySelector(`#section-${v.section} button`) : null, panel].find(seen);
    v.opener.current = null;
    to?.focus({ preventScroll: true });
  }, [v.trail, v.focus, v.draft, v.lexicon, v.section, v.column, v.opener]);

  return (
    <div ref={box} className="living flex min-h-[calc(100dvh-60px)] flex-col bg-paper [&:not([data-keys])_[data-keyboard]]:!outline-none [&:not([data-keys])_[data-keyboard]:focus]:!shadow-none" data-testid="living" data-step={l.step}
      onClickCapture={(e) => { if (Date.now() < v.calm.current) { e.preventDefault(); e.stopPropagation(); } }}>
      <div ref={above}>
      <Course />
      {lost || !online ? <p role="status" className="flex items-center gap-2 bg-warn-wash px-4 py-2 ag-reading-help text-warn"><CloudOff className="size-4" aria-hidden />{t('living.lost')}</p> : null}
      {!l.viewer.member && !l.closedAt && (
        <div className="px-2 pt-2 sm:px-3 sm:pt-3">
          <Notice tone="info" title={t('living.guest')} action={<Button size="sm" asChild><a href={l.me === null ? `/auth?returnTo=${encodeURIComponent(`/proposals/${l.id}${window.location.search}`)}` : community.href}>{t(l.me === null ? 'living.signInButton' : 'living.join', { name: community.name })}</a></Button>}>{t(l.me === null ? 'living.guest.signIn' : 'living.guest.join', { name: community.name })}</Notice>
        </div>
      )}
      </div>
      <div className={cn('grid flex-1 items-start gap-2 p-2 sm:gap-3 sm:p-3', v.focus ? 'xl:grid-cols-[240px_minmax(0,1fr)_492px]' : 'xl:grid-cols-[240px_minmax(0,1fr)_420px]')}>
        <MapColumn className={cn(SIDE, hidden('map'))} />
        <TextColumn title={title} meta={meta} className={cn(hidden('text'))} />
        {v.focus === 'ballot' ? <BallotPanel className={side} /> : v.focus === 'results' ? <ResultsPanel className={side} /> : v.focus === 'review' ? <ReviewPanel className={side} /> : <DetailsColumn className={side} />}
      </div>
      <div ref={below} className="sticky bottom-0 z-20">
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
    // Comments and sources have codes too, but they are found under what they are about.
    toast({ title: t('living.find.none', { code: raw.trim() }), ...(code && /^(Σ|Πη)-/.test(code) ? { description: t('living.find.notThese') } : {}) });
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
