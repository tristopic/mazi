/**
 * Κονσόλα (v4 / Κονσόλα): what can be done to whatever the reader is on, in
 * two colours: what is said (Συζήτηση) and what changes or judges the text
 * (Πρόταση). An act that is not possible now stays, and says why.
 */
import { useEffect, useState } from 'react';
import { Ellipsis, Flag, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { ConsoleBar, ConsoleGroup, type ConsoleZone } from '@/components/agora/deliberation';
import { Key } from '@/components/agora/primitives';
import { STEP } from '@shared/living';
import { useActs } from './acts';
import type { Item } from './api';
import { FACES, ItemChip, titleOf, useL, useWords } from './parts';

interface Do {
  id: string;
  icon: LucideIcon;
  label: string;
  /** What it does, for the line under the console and the tooltip. */
  help: string;
  /** Why it cannot be done now; empty when it can. */
  no: string;
  run: () => void;
  pressed?: boolean;
  /** A letter on the keyboard, by its place on the keys, so it is the same in Greek and in Latin. */
  key?: [code: string, shown: string];
  /** Shown with its icon only. */
  bare?: boolean;
  /** Waits behind «⋯». */
  more?: boolean;
  solid?: boolean;
  testid?: string;
}
interface Group { zone: ConsoleZone; title: string; hint?: string; acts: Do[] }

function useConsole(): Group[] {
  const { l, v } = useL();
  const { t, w } = useWords();
  const a = useActs();
  const item: Item | null = v.itemId ? l.itemById.get(v.itemId) ?? null : null;
  const block = v.section;
  const place = { blockId: item ? item.blockId : block, itemId: item?.id ?? null };
  const pick = t('living.pick.section');
  const from = (k: Parameters<typeof w>[0]) => ({ icon: w(k).icon, label: w(k).word, help: w(k).meaning });
  const opinionable = item && item.type !== 'question';
  const improvable = block ?? item?.blockId ?? null;
  const objectable = item ? item.type === 'improvement' : !!block;

  const talk: Do[] = [
    ...FACES.map((f): Do => ({
      id: `opinion-${f.stance}`, icon: f.icon, label: t(f.label), help: t('living.opinion.note'), bare: true, pressed: !!item && l.opinionOn.get(item.id) === f.stance,
      no: opinionable ? a.reason('opinion', item) : t('living.pick.opinion'), run: () => a.opinion(item!, f.stance),
    })),
    { ...from('write'), id: 'write', key: ['KeyX', 'Χ'], no: a.reason('comment'), run: () => v.compose('write', place), testid: 'living-do-write' },
    item?.type === 'question'
      ? { ...from('answer'), id: 'answer', label: t('living.answer'), key: ['KeyR', 'Ρ'], no: a.reason('answer', item), run: () => v.compose('answer', place) }
      : { ...from('ask'), id: 'ask', key: ['KeyR', 'Ρ'], no: item || block ? a.reason('question', item) : pick, run: () => v.compose('ask', place), testid: 'living-do-ask' },
    ...(item?.type === 'question' && item.ownerId !== l.me ? [{ ...from('metoo'), id: 'metoo', no: a.reason('metoo', item), pressed: l.marked('metoo', 'item', item.id), run: () => a.mark('metoo', 'item', item.id, item) } as Do] : []),
    ...(item?.type === 'improvement' ? [{ ...from('argue'), id: 'argue', more: true, no: a.reason('argue', item), run: () => v.compose('argue', place) } as Do] : []),
    { ...from('addSource'), id: 'source', more: true, no: item || block ? a.reason('source') : pick, run: () => v.compose('source', place) },
  ];

  const supporting = !!item && l.supports.has(item.id);
  const proposal: Do[] = [
    { ...from('support'), id: 'support', key: ['KeyS', 'Σ'], label: t(supporting ? 'living.supporting' : 'living.support'), pressed: supporting, testid: 'living-do-support',
      no: opinionable ? a.reason('support', supporting ? null : item) : t(item ? 'living.pick.metoo' : 'living.pick.support'), run: () => a.support(item!) },
    { ...from('improve'), id: 'improve', key: ['KeyB', 'Β'], label: t('v4.console.proposeChange'), no: improvable ? a.reason('improve') : pick, run: () => v.compose('improve', { blockId: improvable, itemId: null }), testid: 'living-do-improve' },
    { ...from('object'), id: 'object', key: ['KeyE', 'Ε'], label: t('living.object'), no: objectable ? a.reason('object', item) : item ? t('living.pick.object') : pick, run: () => v.compose('object', place), testid: 'living-do-object' },
    ...(item?.type === 'improvement' && item.limit === l.rules.limits.ballot ? [{ ...from('vary'), id: 'vary', more: true, no: a.reason('improve'), run: () => { void a.composeFrom('vary', item); } } as Do] : []),
    ...(item?.state === 'withdrawn' && item.type === 'improvement' ? [{ ...from('adopt'), id: 'adopt', more: true, no: a.reason('adopt', item), run: () => a.adopt(item) } as Do] : []),
    ...(item && item.ownerId === l.me && item.state === 'needsRebase' ? [{ ...from('edit'), id: 'adapt', label: t('living.adapt'), no: a.reason('adapt', item), run: () => { void a.composeFrom('adapt', item); } } as Do] : []),
    ...(l.step === STEP.NEW_TEXT ? [{ ...from('conflict'), id: 'conflict', no: a.reason('flag'), run: () => v.compose('conflict', { blockId: null, itemId: null, title: block ? l.blockById.get(block)?.code ?? '' : '' }) } as Do] : []),
    ...(l.step === STEP.CERTIFY ? [{ ...from('dispute'), id: 'dispute', no: a.reason('dispute'), run: () => v.compose('dispute', { blockId: null, itemId: null }) } as Do] : []),
  ];

  const e = l.election;
  const voting = l.phase === 'vote' && e && !e.closedAt;
  const hasBallot = voting || (!l.closedAt && l.items.some((i) => i.state === 'onballot'));
  const vote: Do[] = hasBallot ? [{
    ...from('vote'), id: 'vote', key: ['KeyV', 'Ω'], solid: true, no: '', testid: 'living-do-vote',
    label: t(voting ? (e.mayVote ? 'living.vote' : 'living.ballot.see') : 'living.ballot.preview'), run: () => v.openFocus('ballot'),
  }] : l.elections.some((x) => x.closedAt) ? [{ id: 'results', icon: w('decision').icon, label: t('living.results'), help: t('living.results.help'), no: '', run: () => v.openFocus('results') }] : [];

  const me: Do[] = [
    { ...from('follow'), id: 'follow', bare: true, no: item ? a.reason('comment') : t('living.pick.item'), pressed: !!item && l.marked('follow', 'item', item.id), run: () => a.mark('follow', 'item', item!.id, item) },
    { ...from('save'), id: 'save', bare: true, no: item ? a.reason('comment') : t('living.pick.item'), pressed: !!item && l.marked('save', 'item', item.id), run: () => a.mark('save', 'item', item!.id, item) },
    { ...from('compare'), id: 'compare', bare: true, no: improvable ? '' : pick, run: () => v.open({ kind: 'compare' }) },
    { ...from('history'), id: 'history', bare: true, no: '', run: () => v.open({ kind: improvable ? 'history' : 'versions' }) },
    { ...from('report'), icon: Flag, id: 'report', bare: true, no: item ? '' : t('living.pick.item'), run: () => {
      const url = `${window.location.origin}/proposals/${l.id}?item=${item!.id}`;
      window.open(`/report-content?url=${encodeURIComponent(url)}`, '_blank', 'noopener');
    } },
  ];

  return [
    { zone: 'talk', title: w('zoneTalk').word, hint: t('living.zone.talk.hint'), acts: talk },
    { zone: 'proposal', title: w('zoneProposal').word, hint: t('living.zone.proposal.hint'), acts: proposal },
    ...(vote.length ? [{ zone: 'vote' as const, title: t('v4.console.vote'), acts: vote }] : []),
    { zone: 'me', title: w('zoneMe').word, acts: me },
  ];
}

export function Console() {
  const { l, v } = useL();
  const { t, w } = useWords();
  const { toast } = useToast();
  const groups = useConsole();
  const [more, setMore] = useState<ConsoleZone | null>(null);
  const [over, setOver] = useState<Do | null>(null);
  const item = v.itemId ? l.itemById.get(v.itemId) : undefined;
  const block = v.section ? l.blockById.get(v.section) : undefined;

  const run = (x: Do) => { if (x.no) toast({ title: `${x.label}: ${t('living.notHere')}`, description: x.no }); else x.run(); };

  // Shortcuts are off until the reader turns them on, so no key ever does something unexpected.
  useEffect(() => {
    if (!v.keys) return;
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || v.lexicon !== null) return;
      if ((e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable],[role=dialog]')) return;
      if (e.key === '?') { e.preventDefault(); v.setLexicon(''); return; }
      if (e.code === 'Slash') { e.preventDefault(); document.getElementById('living-code')?.focus(); return; }
      const x = groups.flatMap((g) => g.acts).find((d) => d.key?.[0] === e.code);
      if (x) { e.preventDefault(); run(x); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  if (v.focus === 'ballot') {
    return <ConsoleBar><p className="flex items-center gap-2 ag-reading-notice text-ink-soft">{t('living.console.ballot')}</p><Button variant="outline" className="ml-auto" onClick={() => v.openFocus(null)}><X aria-hidden />{t('common.close')}</Button></ConsoleBar>;
  }

  const button = (x: Do) => (
    <Button key={x.id} variant={x.solid ? 'vote' : 'outline'} aria-disabled={!!x.no || undefined} aria-pressed={x.pressed} data-testid={x.testid}
      aria-label={x.bare ? x.label : undefined} title={x.no || x.help} aria-keyshortcuts={v.keys && x.key ? x.key[0].slice(3) : undefined}
      onClick={() => run(x)} onMouseEnter={() => setOver(x)} onFocus={() => setOver(x)} onMouseLeave={() => setOver(null)} onBlur={() => setOver(null)}
      className={cn('gap-1.5 px-2.5 ag-label-console', x.bare && 'w-[34px] px-0', x.no && 'border-dashed bg-transparent text-ink-soft', x.pressed && 'border-line-strong bg-sunken')}>
      <x.icon aria-hidden />{!x.bare && x.label}{v.keys && x.key && <Key>{x.key[1]}</Key>}
    </Button>
  );

  return (
    <ConsoleBar target={item ? <><ItemChip item={item} /><span className="truncate ag-label-meta text-ink-soft">{titleOf(item, 60)}</span></>
      : block ? <><span className="ag-number-code text-ink">§{block.code}</span><span className="truncate ag-label-meta text-ink-soft">{block.text.slice(0, 60)}</span></>
      : <span className="ag-label-meta text-ink-soft">{t('living.whole')}</span>}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-stretch gap-2">
          {groups.map((g) => {
            const first = g.acts.filter((x) => !x.more);
            const rest = g.acts.filter((x) => x.more);
            const open = more === g.zone;
            const faces = first.filter((x) => x.id.startsWith('opinion-'));
            return (
              <ConsoleGroup key={g.zone} zone={g.zone} title={g.title} hint={g.hint} className={cn(g.zone === 'me' && (v.simple || !l.viewer.member) && 'max-lg:hidden', g.zone === 'talk' && 'max-sm:w-full', g.zone === 'proposal' && 'max-sm:w-full')}>
                {faces.length > 0 && <span className={cn('flex gap-1.5', !item && 'max-sm:hidden')} role="group" aria-label={w('opinion').word}>{faces.map(button)}</span>}
                {first.filter((x) => !faces.includes(x)).map(button)}
                {rest.length > 0 && (open || !v.simple) && rest.map(button)}
                {rest.length > 0 && v.simple && <Button variant="ghost" className="w-[34px] px-0" aria-expanded={open} aria-label={t('living.moreActs', { list: rest.map((x) => x.label).join(', ') })} title={rest.map((x) => x.label).join(' · ')} onClick={() => setMore(open ? null : g.zone)}>{open ? <X aria-hidden /> : <Ellipsis aria-hidden />}</Button>}
              </ConsoleGroup>
            );
          })}
        </div>
        {!v.simple && <p className="min-h-4 truncate ag-label-meta text-ink-soft max-lg:hidden" aria-live="off">{over ? <><strong className="text-ink">{over.label}</strong>: {over.no || over.help}</> : t('living.console.hint')}</p>}
      </div>
    </ConsoleBar>
  );
}
