/**
 * Σύνταξη (v4 / Composer): one frame for everything a member writes. An
 * improvement is written on the text, right under its paragraph; the rest
 * next to what it is about. What is written is kept as a draft on this
 * device until it is sent or thrown away.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bell, CloudOff, History, Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { KindChip, Notice } from '@/components/agora/primitives';
import type { AgoraKind } from '@/components/agora/kinds';
import { mergeWords } from '@shared/living';
import { useAct, type ActRequest, type Item } from './api';
import { Diff, titleOf, useL, useWords } from './parts';
import type { Draft, Intent } from './view';

const FRAME: Record<Intent, { zone: 'proposal' | 'talk'; kind: AgoraKind; term: Parameters<ReturnType<typeof useWords>['w']>[0] }> = {
  improve: { zone: 'proposal', kind: 'improvement', term: 'improvement' }, vary: { zone: 'proposal', kind: 'improvement', term: 'variant' },
  adapt: { zone: 'proposal', kind: 'improvement', term: 'improvement' }, edit: { zone: 'proposal', kind: 'improvement', term: 'edit' },
  object: { zone: 'proposal', kind: 'objection', term: 'objection' }, ask: { zone: 'talk', kind: 'question', term: 'question' },
  write: { zone: 'talk', kind: 'talk', term: 'comment' }, answer: { zone: 'talk', kind: 'question', term: 'answer' },
  argue: { zone: 'talk', kind: 'talk', term: 'argument' }, source: { zone: 'talk', kind: 'source', term: 'source' },
  conflict: { zone: 'proposal', kind: 'objection', term: 'conflict' }, dispute: { zone: 'proposal', kind: 'objection', term: 'dispute' },
};

function request(d: Draft, item?: Item): ActRequest {
  const on = d.itemId ? { itemId: d.itemId } : d.blockId ? { blockId: d.blockId } : {};
  const target = d.itemId ? { targetId: d.itemId } : { blockId: d.blockId };
  switch (d.intent) {
    case 'improve': case 'vary':
      return { path: '/improvements', body: { blockId: d.blockId, text: d.text, baseRev: d.base!.rev, title: d.title, body: d.body, path: d.path, variantOf: d.intent === 'vary' ? d.itemId : null, needs: d.needs, solves: d.solves } };
    case 'adapt': return { method: 'patch', path: `/items/${d.itemId}`, body: { text: d.text, baseRev: d.base!.rev, title: d.title, body: d.body } };
    case 'edit': return { method: 'patch', path: `/items/${d.itemId}`, body: item?.type === 'improvement' ? { text: d.text, baseRev: d.base!.rev, title: d.title, body: d.body } : { body: d.body, ...(item?.type === 'objection' ? { title: d.title } : {}) } };
    case 'object': { const issues = d.issues.split('\n').map((x) => x.trim()).filter(Boolean); return { path: '/objections', body: { ...target, title: d.title, body: d.body, issues: issues.length ? issues : [d.title.trim()] } }; }
    case 'ask': return { path: '/questions', body: { ...target, body: d.body } };
    case 'write': return { path: '/comments', body: { ...on, parentId: d.parentId, body: d.body } };
    case 'answer': return { path: '/comments', body: { ...on, body: d.body, answer: true } };
    case 'argue': return { path: `/items/${d.itemId}/arguments`, body: { side: d.side, body: d.body } };
    case 'source': return { path: '/sources', body: { ...on, title: d.title, url: d.url, note: d.body } };
    case 'conflict': return { path: '/conflicts', body: { a: d.title, b: d.other, reason: d.body } };
    case 'dispute': return { path: '/disputes', body: { reason: d.body } };
  }
}

/** What is still missing, as the key of a sentence; null when it can be sent. */
function missing(d: Draft, item?: Item): string | null {
  const wording = d.intent === 'improve' || d.intent === 'vary' || d.intent === 'adapt' || (d.intent === 'edit' && item?.type === 'improvement');
  if (wording) {
    if (d.intent !== 'adapt' && d.intent !== 'edit' && d.text.trim() === d.base!.text.trim()) return 'living.write.noChange';
    return d.body.trim() ? null : 'living.write.why';
  }
  if (d.intent === 'object' || (d.intent === 'edit' && item?.type === 'objection')) return d.title.trim() ? null : 'living.write.what';
  if (d.intent === 'source') return !d.title.trim() ? 'living.write.title' : d.url && !/^https?:\/\/\S+$/i.test(d.url) ? 'living.write.url' : null;
  if (d.intent === 'conflict' && (!d.title || !d.other || d.title === d.other)) return 'living.write.twoSections';
  return d.body.trim() ? null : 'living.write.body';
}

export function Composer({ className }: { className?: string }) {
  const { l, v } = useL();
  const { t, w, num } = useWords();
  const act = useAct(l.id);
  const { toast } = useToast();
  // Each letter is drawn here and nowhere else; `v.write` keeps it on the device a moment later.
  const [d, setD] = useState<Draft>(v.draft!);
  const item = d.itemId ? l.itemById.get(d.itemId) : undefined;
  const block = d.blockId ? l.blockById.get(d.blockId) : undefined;
  const frame = d.intent === 'edit' && item ? { ...FRAME.edit, kind: item.type as AgoraKind } : FRAME[d.intent];
  const { write } = v;
  const latest = useRef(d);
  const set = useCallback((change: Partial<Draft>) => { latest.current = { ...latest.current, ...change }; setD(latest.current); write(latest.current); }, [write]);
  // Two taps in a row arrive before the button has had time to turn off.
  const sending = useRef(false);
  const [tried, setTried] = useState(false);
  const first = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const uid = useId();
  const gap = missing(d, item);
  const wording = !!d.base && (['improve', 'vary', 'adapt'].includes(d.intent) || (d.intent === 'edit' && item?.type === 'improvement'));
  const stale = wording && block && d.base!.rev < block.rev;

  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    // Opened from the foot of a long page, it appears at its head: go there.
    const r = box.current?.getBoundingClientRect();
    if (r && (r.bottom < 120 || r.top > window.innerHeight - 200)) box.current!.scrollIntoView({ block: 'start' });
  }, []);

  const send = () => {
    if (sending.current) return;
    if (gap) { setTried(true); return; }
    sending.current = true;
    // Not a callback of mutate(): that is dropped when the writer has already moved on.
    act.mutateAsync({ ...request(d, item), ...(d.intent === 'conflict' || d.intent === 'dispute' ? { done: t('living.done.flagged') } : {}) }).then((made) => {
      const still = v.sent(d);
      // A flag lives in the panel of the check, where it will be answered.
      if (still && (d.intent === 'conflict' || d.intent === 'dispute')) { v.openFocus('review'); return; }
      if (item && typeof made?.supportCount === 'number' && made.supportCount < item.supportCount) toast({ title: t('living.done.askedAgain') });
      if (!still || !['improve', 'vary', 'object', 'ask'].includes(d.intent) || !made?.id) return;
      if (d.blockId) v.setTrail([{ kind: 'item', id: made.id }]);
      v.setZone(d.intent === 'ask' ? 'talk' : 'proposal');
      if (window.innerWidth >= 1280 || d.intent === 'ask' || d.intent === 'object') v.setColumn('details');
    }, () => { sending.current = false; /* said by useAct; the draft stays */ });
  };
  const label = (text: ReactNode, forId: string, hint?: ReactNode) => (
    <label htmlFor={`${uid}-${forId}`} className="block space-y-0.5">
      <span className="ag-label-default text-ink">{text}</span>
      {hint && <span className="block ag-reading-help text-ink-soft">{hint}</span>}
    </label>
  );
  const body = (text: string, hint?: string, options: { rows?: number; max?: number; first?: boolean } = {}) => (
    <div className="space-y-1.5">
      {label(text, 'body', hint)}
      <Textarea id={`${uid}-body`} ref={options.first ? first : undefined} rows={options.rows ?? 3} maxLength={options.max ?? 4000} value={d.body} onChange={(e) => set({ body: e.target.value })} />
    </div>
  );
  const title = (text: string, hint: string | undefined, max: number, isFirst = false) => (
    <div className="space-y-1.5">
      {label(text, 'title', hint)}
      <Input id={`${uid}-title`} ref={isFirst ? first : undefined} maxLength={max} value={d.title} onChange={(e) => set({ title: e.target.value })} />
    </div>
  );

  const fields = (() => {
    if (wording) return <Wording d={d} set={set} item={item} first={first} uid={uid} label={label} title={title} body={body} />;
    switch (d.intent) {
      case 'object': return (
        <>
          {item?.state === '3d' && <Notice tone="pending">{t(l.rules.objectionBackers ? 'living.write.inWindow' : 'living.write.inWindow.one', { code: item.code, n: l.rules.limits.ballot })}</Notice>}
          {title(t('living.write.object.title'), undefined, 160, true)}
          {body(t('living.write.object.why'), t('living.write.named'))}
          <div className="space-y-1.5">
            {label(t('living.write.issues'), 'issues', t('living.write.issues.hint'))}
            <Textarea id={`${uid}-issues`} rows={3} value={d.issues} maxLength={4000} onChange={(e) => set({ issues: e.target.value })} placeholder={t('living.write.issues.example')} />
          </div>
        </>
      );
      case 'edit': return <>{item?.type === 'objection' && title(t('living.write.object.title'), undefined, 160, true)}{body(t(item?.type === 'question' ? 'living.write.ask' : 'living.write.object.why'))}</>;
      case 'ask': return body(t('living.write.ask'), t('living.write.ask.hint'), { first: true, max: 2000 });
      case 'write': return body(t('living.write.comment'), t('living.write.comment.hint'), { first: true });
      case 'answer': return body(t('living.write.answer'), t('living.write.answer.hint'), { first: true });
      case 'argue': return (
        <>
          <div role="group" aria-label={w('argue').word} className="inline-flex gap-1.5">
            {(['pro', 'con'] as const).map((s) => <Button key={s} type="button" variant="outline" aria-pressed={d.side === s} className={cn(d.side === s && (s === 'pro' ? 'border-yper bg-yper-wash text-yper' : 'border-kata bg-kata-wash text-kata'))} onClick={() => set({ side: s })}>{t(`living.side.${s}`)}</Button>)}
          </div>
          {body(t('living.write.argue'), undefined, { first: true, max: 1000 })}
        </>
      );
      case 'source': return (
        <>
          {title(t('living.write.source.title'), undefined, 200, true)}
          <div className="space-y-1.5">{label(t('living.write.source.url'), 'url')}<Input id={`${uid}-url`} type="url" inputMode="url" placeholder="https://" value={d.url} maxLength={1000} onChange={(e) => set({ url: e.target.value.trim() })} /></div>
          {body(t('living.write.source.note'), undefined, { max: 2000 })}
        </>
      );
      case 'conflict': return (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['title', 'other'] as const).map((k) => (
              <div key={k} className="space-y-1.5">
                {label(t(k === 'title' ? 'living.write.conflict.a' : 'living.write.conflict.b'), k)}
                <select id={`${uid}-${k}`} value={d[k]} onChange={(e) => set({ [k]: e.target.value })} className="h-[38px] w-full rounded-sm border border-line-strong bg-surface px-2 ag-reading-notice text-ink">
                  <option value="">{t('living.write.choose')}</option>
                  {l.sections.map((b) => <option key={b.id} value={b.code!}>§{b.code} · {b.text.slice(0, 60)}</option>)}
                </select>
              </div>
            ))}
          </div>
          {body(t('living.write.conflict.why'), undefined, { max: 2000 })}
        </>
      );
      case 'dispute': return body(t('living.write.dispute'), t('living.write.named'), { first: true, max: 2000 });
    }
  })();

  const about = d.parentId ? t('living.write.about.reply') : item ? `${w(item.type).word} ${item.code}: ${titleOf(item, 60)}` : block ? `§${block.code}` : t('living.whole');
  return (
    <form
      ref={box}
      onSubmit={(e) => { e.preventDefault(); send(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); v.closeDraft(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }}
      aria-label={w(frame.term).word} data-testid="living-composer" data-intent={d.intent}
      className={cn('scroll-mt-28 overflow-hidden rounded-sm border border-t-[3px] bg-surface', frame.zone === 'proposal' ? 'border-ag-zone-proposal-border border-t-ag-vote-solid' : 'border-ag-zone-talk-border border-t-ag-zone-talk-foreground', className)}
    >
      <div className={cn('flex items-center gap-2 py-1.5 pl-3 pr-1.5', frame.zone === 'proposal' ? 'bg-ag-zone-proposal-background' : 'bg-ag-zone-talk-background')}>
        <span className={cn('ag-label-caption', frame.zone === 'proposal' ? 'text-ag-zone-proposal-foreground' : 'text-ag-zone-talk-foreground')}>{w(frame.zone === 'proposal' ? 'zoneProposal' : 'zoneTalk').word}</span>
        <KindChip kind={frame.kind} label={w(frame.term).word} />
        <Button type="button" size="icon" variant="outline" className="ml-auto" aria-label={t('common.close')} onClick={v.closeDraft}><X aria-hidden /></Button>
      </div>
      <div className="space-y-3.5 p-3">
        <p className="ag-label-meta text-ink-soft">{t('living.write.for', { what: about })}{wording && d.base ? ` · ${t('living.write.onRev', { n: d.base.rev })}` : ''}{d.from ? ` · ${t('living.write.from', { code: d.from })}` : ''}</p>
        {stale && <Stale d={d} set={set} current={block!} />}
        {fields}
        <p className="flex items-start gap-1.5 ag-reading-help text-ink-soft"><Bell className="mt-0.5 size-3.5 shrink-0" aria-hidden />{t(frame.zone === 'proposal' ? 'living.write.public' : 'living.write.publicTalk')}</p>
        {(d.intent === 'edit' || d.intent === 'adapt') && item?.type === 'improvement' && item.supportCount > 0 && <Notice tone="pending">{t(item.supportCount === 1 ? 'living.write.supportsOne' : 'living.write.supports', { n: item.supportCount })}</Notice>}
        {act.isPaused && <p role="status" className="flex items-start gap-1.5 ag-reading-notice text-warn"><CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />{t('living.offline.waits')}</p>}
        {tried && gap && <p role="alert" className="ag-reading-notice text-kata">{t(gap)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={act.isPending} data-testid="living-send"><Send aria-hidden />{t(act.isPending ? 'living.write.sending' : d.intent === 'edit' || d.intent === 'adapt' ? 'living.write.save' : 'living.write.publish')}</Button>
          <Button type="button" variant="outline" onClick={v.closeDraft}>{t('living.write.later')}</Button>
          <Button type="button" variant="ghost" onClick={() => v.sent(d)}>{t('living.write.discard')}</Button>
          {d.body.length > 3500 && <span className="ml-auto ag-label-meta text-ink-soft">{num(4000 - d.body.length)}</span>}
        </div>
      </div>
    </form>
  );
}

/** The paragraph changed while someone was writing on it. */
function Stale({ d, set, current }: { d: Draft; set: (c: Partial<Draft>) => void; current: { rev: number; text: string } }) {
  const { t } = useWords();
  const merged = useMemo(() => mergeWords(d.base!.text, current.text, d.text), [d.base, d.text, current.text]);
  return (
    <div role="alert" className="space-y-2 rounded-lg bg-warn-wash p-3">
      <p className="flex items-center gap-1.5 ag-title-card text-warn"><History className="size-4" aria-hidden />{t('living.stale.title')}</p>
      <p className="ag-reading-notice text-ink"><Diff from={d.base!.text} to={current.text} /></p>
      <p className="ag-reading-help text-ink">{t(merged === null ? 'living.stale.clash' : 'living.stale.fits')}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => set({ base: { rev: current.rev, text: current.text }, text: merged ?? d.text })}>{t(merged === null ? 'living.stale.onNew' : 'living.stale.adapt')}</Button>
    </div>
  );
}

/** The other improvements as a list to choose from; a long text has thousands, so it is not drawn at every letter. */
const Others = memo(function Others({ items, chosen }: { items: Item[]; chosen: number[] }) {
  const { l } = useL();
  return <>{items.filter((o) => !chosen.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.code} · §{l.blockById.get(o.blockId!)?.code} · {titleOf(o, 50)}</option>)}</>;
});

function Wording({ d, set, item, first, uid, label, title, body }: {
  d: Draft; set: (c: Partial<Draft>) => void; item?: Item; first: React.Ref<HTMLTextAreaElement>; uid: string;
  label: (text: ReactNode, forId: string, hint?: ReactNode) => ReactNode; title: (text: string, hint: string | undefined, max: number) => ReactNode; body: (text: string, hint?: string) => ReactNode;
}) {
  const { l } = useL();
  const { t, w } = useWords();
  const block = l.blockById.get(d.blockId!)!;
  const [advanced, setAdvanced] = useState(d.needs.length > 0 || d.solves.length > 0);
  const { limits, windowDays, packageSections } = l.rules;
  // Issues this wording could solve: of objections on this section that still stand.
  const issues = useMemo(() => l.itemsOf(d.blockId).filter((i) => i.type === 'objection' && (i.state === 'oOpen' || i.state === 'oPart')), [l, d.blockId]);
  const others = useMemo(() => l.items.filter((i) => i.type === 'improvement' && i.blockId !== d.blockId && ['collect', 'tovote', 'onballot', '3d', 'queued'].includes(i.state)), [l, d.blockId]);
  const fast = l.phase === 'open' && d.needs.length === 0;
  const path = fast ? d.path : 'vote';
  const solves = (o: number, n: number) => d.solves.some((s) => s.objectionId === o && s.issueNo === n);
  return (
    <>
      <div className="space-y-1.5">
        {label(d.intent === 'vary' ? t('living.write.variantOf', { code: item!.code }) : t('living.write.wording', { code: block.code! }), 'text', t('living.write.wording.hint'))}
        <Textarea id={`${uid}-text`} ref={first} rows={Math.min(12, Math.max(3, Math.ceil(d.text.length / 70) + 1))} maxLength={20_000} value={d.text} onChange={(e) => set({ text: e.target.value })} className="ag-reading-notice" data-testid="living-wording" />
        <div className="flex flex-wrap gap-3">
          <Button type="button" size="sm" variant="ghost" onClick={() => set({ text: d.base!.text })} disabled={d.text === d.base!.text}>{t('living.write.reset')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => set({ text: '' })} disabled={!d.text}>{t('living.write.remove')}</Button>
        </div>
      </div>
      <div className="rounded-sm bg-sunken px-3 py-2.5" aria-live="polite">
        <p className="mb-1 ag-label-caption text-ink-soft">{t('living.whatChanges')}</p>
        <p className="ag-reading-notice text-ink">{d.text.trim() === d.base!.text.trim() ? <span className="text-ink-soft">{t('living.write.nothingYet')}</span> : <Diff from={d.base!.text} to={d.text.trim()} />}</p>
      </div>
      {body(t('living.write.whyChange'), t('living.write.named'))}
      {title(t('living.write.shortTitle'), t('living.write.shortTitle.hint'), 160)}
      {(d.intent === 'improve') && (
        <fieldset className="space-y-2">
          <legend className="mb-1.5 ag-label-default text-ink">{t('living.path.ask')}</legend>
          {(['fast', 'vote'] as const).map((p) => {
            const off = p === 'fast' && !fast;
            return (
              <label key={p} className={cn('flex cursor-pointer items-start gap-2.5 rounded-sm border px-3 py-2.5', path === p ? 'border-ag-vote-solid bg-ag-zone-proposal-background' : 'border-line bg-surface', off && 'cursor-not-allowed opacity-60')}>
                <input type="radio" name={`${uid}-path`} value={p} checked={path === p} disabled={off} onChange={() => set({ path: p })} className="mt-0.5 size-[18px] shrink-0 accent-ag-vote-solid" />
                <span className="space-y-0.5">
                  <span className="block ag-title-card text-ink">{w(p === 'fast' ? 'fast' : 'slow').word}</span>
                  <span className="block ag-reading-help text-ink-soft">
                    {off ? t(d.needs.length ? 'living.path.fast.package' : 'living.path.fast.late') : p === 'fast' ? t('living.path.fast', { n: limits.fast, days: windowDays }) : t('living.path.vote', { n: limits.ballot, code: block.code! })}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {(d.intent === 'improve' || d.intent === 'vary') && (issues.length > 0 || others.length > 0) && (
        <details open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)} className="rounded-sm border border-line">
          <summary className="min-h-8 cursor-pointer px-3 py-2 ag-label-default text-ink">{t('living.write.links')}</summary>
          <div className="space-y-3 px-3 pb-3">
            {issues.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="ag-label-default text-ink">{t('living.write.solves')}</legend>
                {issues.flatMap((o) => o.issues.map((text, n) => (
                  <label key={`${o.id}-${n}`} className="flex min-h-7 cursor-pointer items-start gap-2 ag-reading-help text-ink">
                    <input type="checkbox" checked={solves(o.id, n)} className="mt-0.5 size-4 accent-ag-vote-solid" onChange={(e) => set({ solves: e.target.checked ? [...d.solves, { objectionId: o.id, issueNo: n }] : d.solves.filter((s) => s.objectionId !== o.id || s.issueNo !== n) })} />
                    <span><span className="ag-number-code text-ag-kind-objection-foreground">{o.code}</span> {text}</span>
                  </label>
                )))}
              </fieldset>
            )}
            {others.length > 0 && (
              <div className="space-y-1.5">
                {label(t('living.write.needs'), 'needs', t('living.write.needs.hint', { n: packageSections }))}
                <select id={`${uid}-needs`} value="" onChange={(e) => { const n = Number(e.target.value); if (n) set({ needs: [...new Set([...d.needs, n])] }); }} disabled={d.needs.length + 1 >= packageSections} className="h-[38px] w-full rounded-sm border border-line-strong bg-surface px-2 ag-reading-notice text-ink disabled:opacity-60">
                  <option value="">{t('living.write.choose')}</option>
                  {advanced && <Others items={others} chosen={d.needs} />}
                </select>
                <span className="flex flex-wrap gap-1.5">
                  {d.needs.map((n) => <Button key={n} type="button" size="sm" variant="outline" onClick={() => set({ needs: d.needs.filter((x) => x !== n) })}>{l.itemById.get(n)?.code}<X aria-hidden /><span className="sr-only">{t('living.write.unlink')}</span></Button>)}
                </span>
              </div>
            )}
          </div>
        </details>
      )}
    </>
  );
}
