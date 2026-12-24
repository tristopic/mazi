/** Κείμενο (v4 / Στήλη Κειμένου): the living text, paragraph by paragraph. */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GitBranch, History, Layers, Lock, PencilLine } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Column } from '@/components/agora/deliberation';
import { Notice } from '@/components/agora/primitives';
import { STEP } from '@shared/living';
import { useItemDetail, useSection, useVersionText, type Block } from './api';
import { Diff, LinkButton, Segmented, useL, useWords } from './parts';
import { ON_TEXT, type Reading } from './view';
import { Composer } from './Composer';
import { Tallies, tally } from './MapColumn';

/** Which version each way of reading shows, and which one its changes are measured from. */
function useReading(): { modes: Reading[]; version: string | null; from: string | undefined; hasNew: boolean } {
  const { l, v } = useL();
  const round = l.versions.filter((x) => x.cycle === l.cycle);
  const name = (x?: { major: number; minor: number }) => (x ? `${x.major}.${x.minor}` : undefined);
  const first = name(round[0]);
  const voted = round.find((x) => x.kind === 'ballot');
  const before = name([...round].reverse().find((x) => x.kind === 'fast' || x.kind === 'published'));
  const hasNew = !!voted;
  const modes: Reading[] = hasNew ? ['now', 'before', 'original'] : ['now', 'original', 'origin'];
  const version = v.reading === 'original' ? first : v.reading === 'before' ? before : hasNew && v.reading === 'now' ? name(l.version) : null;
  return { modes, version: version ?? null, from: hasNew && v.reading === 'now' ? before : undefined, hasNew };
}

export function TextColumn({ title, meta, className }: { title: string; meta?: ReactNode; className?: string }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  const { modes, version, from, hasNew } = useReading();
  const { data: old } = useVersionText(l.id, version, from);
  const oldById = useMemo(() => new Map(old?.blocks.map((b) => [b.id, b])), [old]);
  const box = useRef<HTMLDivElement>(null);

  // What this reader has on screen. A change that enters meanwhile is announced, never swapped in under their eyes.
  const [shown, setShown] = useState<Record<number, Block>>(() => Object.fromEntries(l.blocks.map((b) => [b.id, b])));
  useEffect(() => {
    setShown((s) => {
      const fresh = l.blocks.filter((b) => !s[b.id]);
      return fresh.length ? { ...s, ...Object.fromEntries(fresh.map((b) => [b.id, b])) } : s;
    });
  }, [l.blocks]);
  // Which revisions were read, for «changed since last time» on the next visit.
  const since = useRef(v.seen);
  useEffect(() => { v.setSeen(Object.fromEntries(l.sections.map((b) => [b.id, shown[b.id]?.rev ?? b.rev]))); /* once per change of what is shown */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  useEffect(() => {
    if (!v.goTo.current || v.column !== 'text' && window.innerWidth < 1280) return;
    const el = document.getElementById(`section-${v.goTo.current}`);
    v.goTo.current = null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 120 || r.bottom > window.innerHeight - 160) el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [v.section, v.column, v.trail, v.draft, v.goTo]);

  const modeLabel: Record<Reading, string> = { now: t(hasNew ? 'living.reading.new' : 'living.reading.now'), original: t('living.reading.original'), origin: t('living.reading.origin'), before: t('living.reading.before') };

  return (
    <Column label={t('v4.column.text')} className={cn('px-3 pb-6 pt-3.5 sm:px-5', className)} data-testid="column-text">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="ag-title-section text-ink">{title}</h2>
          {meta}
        </div>
        <Segmented label={t('living.reading.label')} value={v.reading} onChange={(r) => { v.setReading(r); }} options={modes.map((m) => ({ value: m, label: modeLabel[m] }))} />
      </div>
      <PhaseNote />
      <div ref={box} className="mt-3" data-testid="living-text">
        {l.blocks.map((b) => {
          if (b.kind !== 'text') return <Heading key={b.id} block={b} />;
          const then = version ? oldById.get(b.id) : undefined;
          return (
            <Paragraph key={b.id} block={shown[b.id] ?? b} latest={b} override={version ? then?.text ?? (old ? '' : b.text) : undefined} diff={then?.diff ?? undefined}
              newSince={(since.current[b.id] ?? b.rev) < (shown[b.id]?.rev ?? b.rev)} onShowNew={() => setShown((s) => ({ ...s, [b.id]: b }))} />
          );
        })}
      </div>
      {v.reading === 'original' && <p className="mt-4 ag-reading-help text-ink-soft">{w('version').meaning}</p>}
    </Column>
  );
}

function Heading({ block: b }: { block: Block }) {
  if (b.kind === 'title') return <h3 className="mt-2 text-center ag-title-section text-ink">{b.text}</h3>;
  if (b.kind === 'chapter') return <h3 className="mt-8 ag-label-group uppercase text-ink-soft">{b.text}</h3>;
  return <h3 id={`section-${b.id}`} className="mb-1 mt-7 ag-title-panel text-ink">{b.text}</h3>;
}

const Paragraph = memo(function Paragraph({ block, latest, override, diff, newSince, onShowNew }: {
  block: Block; latest: Block; override?: string; diff?: { op: 'same' | 'add' | 'del'; text: string }[]; newSince: boolean; onShowNew: () => void;
}) {
  const { l, v } = useL();
  const { t, num } = useWords();
  const selected = v.section === block.id;
  const items = l.itemsOf(block.id);
  const c = useMemo(() => tally(items), [items]);
  const total = items.length + (l.talkCounts[block.id] ?? 0);
  const changed = latest.rev > block.rev;
  const writing = selected && v.draft && ON_TEXT.includes(v.draft.intent) && v.draft.blockId === block.id;
  const item = selected && v.itemId ? l.itemById.get(v.itemId) : undefined;
  const preview = item?.type === 'improvement' && !['merged', 'won', 'withdrawn', 'lost'].includes(item.state) && override === undefined && !writing ? item : undefined;
  const text = override ?? block.text;

  return (
    <>
      <div
        id={`section-${block.id}`} data-section={block.code} aria-current={selected ? 'true' : undefined}
        className={cn('group relative grid grid-cols-[44px_minmax(0,1fr)_auto] gap-x-2 rounded-sm border px-2 py-2.5 sm:grid-cols-[52px_minmax(0,1fr)_auto]',
          selected ? 'border-line-strong bg-sunken' : 'border-transparent hover:bg-paper', c.soon > 0 && !selected && 'border-l-[3px] border-l-ag-kind-improvement-foreground')}
      >
        <button type="button" onClick={() => v.chooseSection(selected && !v.itemId ? null : block.id)} aria-pressed={selected}
          className={cn('self-start rounded-[2px] text-left ag-number-paragraph-code after:absolute after:inset-0 after:content-[""]', selected ? 'text-ink' : 'text-ink-soft')} aria-label={t('living.section.choose', { code: block.code! })}>
          §{block.code}
        </button>
        <div className="min-w-0">
          {preview ? <ItemWording itemId={preview.id} code={preview.code} /> : (
            <p className={cn('whitespace-pre-wrap break-words ag-reading-paragraph text-ink', !text && 'text-ink-faint')}>
              {block.marker && <span className="mr-1.5 text-ink-soft">{block.marker}</span>}
              {diff ? <Diff parts={diff} /> : text || t('living.section.removed')}
            </p>
          )}
          {v.reading === 'origin' && <Origin block={block} />}
          {(changed || newSince) && v.reading === 'now' && (
            <p className="relative z-[1] mt-1.5 flex flex-wrap items-center gap-2 ag-label-meta text-warn">
              <History className="size-4 shrink-0" aria-hidden />
              {t(changed ? 'living.changed.now' : 'living.changed.since')}
              {changed && <LinkButton onClick={onShowNew}>{t('living.changed.show')}</LinkButton>}
              <LinkButton onClick={() => { v.chooseSection(block.id); v.open({ kind: 'history' }); }}>{t('living.changed.what')}</LinkButton>
            </p>
          )}
        </div>
        <span className="flex flex-col items-end gap-0.5 self-start pt-1">
          <Tallies c={c} stacked />
          {total > 0 && <span className="ag-number-count text-ink-faint" title={t('living.section.total', { n: total })}>{num(total)}</span>}
          {l.lockedAt && l.step <= STEP.CHANGE_VOTE && <Lock className="size-3.5 text-ink-faint" aria-label={t('living.locked')} />}
        </span>
      </div>
      {writing && <Composer key={`${v.draft!.intent}-${v.draft!.itemId}`} className="mb-3 mt-1" />}
      {selected && !writing && !v.itemId && override === undefined && !l.why('improve') && (
        <div className="mb-2 flex flex-wrap gap-1.5 px-2 pt-1.5 xl:hidden">
          <Button size="sm" variant="outline" onClick={() => v.compose('improve', { blockId: block.id })}><PencilLine aria-hidden />{t('v4.console.proposeChange')}</Button>
        </div>
      )}
    </>
  );
});

/** A chosen improvement is shown in the text itself, as tracked changes. */
function ItemWording({ itemId, code }: { itemId: number; code: string }) {
  const { l, v } = useL();
  const { t } = useWords();
  const { data } = useItemDetail(l.id, itemId);
  const item = l.itemById.get(itemId);
  const block = item?.blockId ? l.blockById.get(item.blockId) : undefined;
  return (
    <>
      <p className="relative z-[1] mb-1 flex flex-wrap items-center gap-2 ag-label-meta text-ag-kind-improvement-foreground">
        <PencilLine className="size-4 shrink-0" aria-hidden />{t('living.ifPasses', { code })}
        <LinkButton onClick={() => v.chooseSection(item!.blockId)}>{t('living.showCurrent')}</LinkButton>
      </p>
      <p className="ag-reading-paragraph text-ink">
        {data && block ? <Diff from={item!.state === 'needsRebase' ? data.base?.text ?? block.text : block.text} to={data.item.text ?? ''} /> : block?.text}
      </p>
    </>
  );
}

function Origin({ block }: { block: Block }) {
  const { l, v } = useL();
  const { t, date } = useWords();
  const { data } = useSection(l.id, block.rev > 1 ? block.id : null);
  if (block.rev === 1) return <p className="mt-1 inline-flex items-center gap-1 ag-label-meta text-ink-faint"><Layers className="size-3.5" aria-hidden />{t('living.origin.first')}</p>;
  const last = data?.revisions[0];
  const item = last?.itemId ? l.itemById.get(last.itemId) : undefined;
  return last ? (
    <p className="relative z-[1] mt-1 flex flex-wrap items-center gap-1.5 ag-label-meta text-ink-soft">
      <GitBranch className="size-3.5" aria-hidden />v{last.major}.{last.minor} · {date(last.createdAt)}
      {item && <LinkButton onClick={() => v.openItem(item.id)}>{item.code} · {l.nameOf(item.authorId)}</LinkButton>}
    </p>
  ) : null;
}

/** What the present step means for someone who is reading. */
function PhaseNote() {
  const { l, v } = useL();
  const { t, w } = useWords();
  const e = l.election;
  const mayVote = e && e.mayVote && !e.closedAt && (l.step === STEP.CHANGE_VOTE || l.step === STEP.FINAL_VOTE);
  const button = (label: string, focus: 'ballot' | 'review' | 'results', variant: 'vote' | 'outline' = 'outline') => <Button size="sm" variant={variant} onClick={() => v.openFocus(focus)}>{label}</Button>;
  const drawn = l.viewer.checks.some((c) => c.electionNo === e?.no && !c.doneAt && !c.replacedAt);
  const note = (() => {
    if (l.closedAt) {
      return l.outcome === 'withdrawn' ? { title: t('living.note.withdrawn'), tone: 'lock' as const }
        : { tone: l.outcome === 'reject' ? 'lock' as const : 'success' as const, title: t(`living.outcome.${l.outcome}`), body: t('living.note.closed'), action: button(t('living.results'), 'results') };
    }
    switch (l.phase) {
      case 'quiet': return { tone: 'info' as const, title: w('quiet').word, body: t('living.note.quiet') };
      case 'frozen': return { tone: 'lock' as const, title: t('living.note.frozen.title'), body: t('living.note.frozen') };
      case 'locked': return { tone: 'lock' as const, title: t('living.note.locked.title', { version: l.versionText }), body: t(e && !e.closedAt ? 'living.note.locked' : 'living.note.lockedNoBallot'), action: e && !e.closedAt ? button(t('living.ballot.preview'), 'ballot') : undefined };
      case 'vote': return {
        tone: 'info' as const, title: t(l.step === STEP.CHANGE_VOTE ? 'living.note.changeVote.title' : 'living.note.finalVote.title'), body: t(l.step === STEP.CHANGE_VOTE ? 'living.note.changeVote' : 'living.note.finalVote'),
        action: button(t(mayVote ? 'living.vote' : 'living.ballot.see'), 'ballot', mayVote ? 'vote' : 'outline'),
      };
      case 'after': return l.step === STEP.NEW_TEXT
        ? { tone: 'info' as const, title: `${w('newText').word} ${l.versionText}`, body: t(drawn ? 'living.note.newText.drawn' : 'living.note.newText'), action: <span className="flex flex-wrap gap-1.5">{button(t(drawn ? 'living.review.do' : 'living.review.see'), 'review')}{button(t('living.results'), 'results')}</span> }
        : { tone: 'info' as const, title: t('living.note.certify.title'), body: t(drawn ? 'living.note.certify.drawn' : 'living.note.certify'), action: <span className="flex flex-wrap gap-1.5">{button(t(drawn ? 'living.review.do' : 'living.review.see'), 'review')}{button(t('living.results'), 'results')}</span> };
    }
    return null;
  })();
  if (!note) return null;
  return <Notice className="mt-3" tone={note.tone} title={note.title} action={note.action} data-testid="living-note">{note.body}</Notice>;
}
