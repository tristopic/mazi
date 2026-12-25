/** Πορεία (v4): the four stages, the steps of the one we are in, when it ends and what is about to enter. */
import { useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DeadlinePill, PathStep } from '@/components/agora/primitives';
import { STAGE_OF_STEP, STEP } from '@shared/living';
import { useL, useTick, useWords } from './parts';
import { STAGES, STEPS } from './lexicon';

/** When a step starts and ends, for those whose dates are known. */
function useStepDates() {
  const { l } = useL();
  const vote = l.elections.filter((e) => e.cycle === l.cycle);
  const change = vote.find((e) => e.kind === 'change');
  const final = [...vote].reverse().find((e) => e.kind === 'final');
  return (step: number): string | null => ({
    [STEP.OPEN]: l.tidyAt, [STEP.TIDY]: l.quietAt, [STEP.LOCK]: l.lockAt, [STEP.CHANGE_VOTE]: change?.closesAt ?? null, [STEP.FINAL_VOTE]: final?.closesAt ?? null,
  } as Record<number, string | null>)[step] ?? (step === l.step ? l.stepDueAt : null);
}

export function Course() {
  const { l, v } = useL();
  const { t, lang, date, dateTime, span } = useWords();
  const [open, setOpen] = useState<number | null>(null);
  const ends = useStepDates();
  useTick();
  const over = !!l.closedAt;
  const stage = over ? 4 : STAGE_OF_STEP[l.step];
  const now = l.clock().getTime();
  const soon = l.items.filter((i) => i.state === '3d' && i.windowEndsAt);
  const nearest = Math.min(...soon.map((i) => new Date(i.windowEndsAt!).getTime()));
  // In the locking step the day that matters is the lock, then the opening of the vote.
  const due = l.step === STEP.LOCK && l.phase !== 'locked' ? l.lockAt : l.stepDueAt;
  const dueWords = l.step === STEP.LOCK ? (l.phase === 'locked' ? 'living.due.voteOpens' : 'living.due.locks') : l.step === STEP.CHANGE_VOTE || l.step === STEP.FINAL_VOTE ? 'living.due.vote' : l.step === STEP.NEW_TEXT || l.step === STEP.CERTIFY ? 'living.due.check' : l.step === STEP.OPEN ? 'living.due.tidy' : 'living.due.closes';
  const left = due ? new Date(due).getTime() - now : 0;

  const dot = (n: number) => {
    const [name] = STEPS[n][lang];
    const state = n < l.step ? 'done' : n === l.step ? 'now' : 'next';
    return (
      <button key={n} type="button" onClick={() => setOpen(open === n ? null : n)} aria-expanded={open === n} aria-current={state === 'now' ? 'step' : undefined}
        aria-label={t('living.course.step', { n: n + 1, name })} title={`${n + 1}. ${name}`}
        className={cn('inline-flex h-7 min-w-7 items-center justify-center gap-1.5 rounded-full px-1.5 ag-label-chip',
          state === 'now' ? 'bg-strong px-2.5 text-strong-fg' : state === 'done' ? 'text-yper' : 'border border-line text-ink-soft', state === 'now' ? 'max-sm:hidden' : 'max-lg:hidden')}>
        {state === 'done' ? <Check className="size-3.5" aria-hidden /> : <span className="ag-number-stage">{n + 1}</span>}
        {state === 'now' && <span className="max-sm:hidden">{name}</span>}
      </button>
    );
  };

  return (
    <div className="border-b border-line bg-surface">
      <nav aria-label={t('living.course.label')} className="flex min-h-11 flex-wrap items-center gap-2 px-3 py-1.5 sm:px-4" data-testid="living-course">
        <ol className="flex min-w-0 items-center gap-2">
          {STAGES[lang].map((name, i) => {
            const state = i < stage ? 'done' : i === stage ? 'now' : 'next';
            const steps = STEPS.map((_, n) => n).filter((n) => STAGE_OF_STEP[n] === i);
            return (
              <li key={name} className={cn('flex items-center gap-2', state === 'next' && 'max-md:hidden', state === 'done' && i < stage - 1 && 'max-md:hidden')}>
                {i > 0 && <ChevronRight className="size-3.5 text-ink-faint max-md:hidden" aria-hidden />}
                {state === 'now' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line-strong py-0.5 pl-[3px] pr-1 max-sm:border-0 max-sm:p-0">
                    <button type="button" className="rounded-full sm:pointer-events-none" aria-expanded={open === l.step} onClick={() => setOpen(open === l.step ? null : l.step)}><PathStep state="now" number={i + 1}>{name}<span className="sm:hidden">· {l.step + 1}</span></PathStep></button>
                    {steps.map(dot)}
                  </span>
                ) : (
                  <button type="button" onClick={() => setOpen(open === steps[0] ? null : steps[0])} aria-expanded={open !== null && steps.includes(open)} className="rounded-full" title={steps.map((n) => `${n + 1}. ${STEPS[n][lang][0]}`).join(' · ')}>
                    <PathStep state={state} number={i + 1}><span className={state === 'done' ? 'max-lg:sr-only' : ''}>{name}</span></PathStep>
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {l.testPace && <span className="rounded-full bg-warn-wash px-2.5 py-1 ag-label-chip text-warn" title={t('living.testPaceHint')}>{t('living.testPace')}</span>}
          {due && !over && (
            <span title={dateTime(due)} className={cn(soon.length > 0 && 'max-sm:hidden')}>
              <DeadlinePill tone={left < 86_400_000 && !l.testPace ? 'pending' : 'deadline'}>
                <span className="max-sm:hidden">{t(dueWords, { date: date(due) })}</span>
                <strong>{left > 0 ? span(left) : t('living.time.now')}</strong>
              </DeadlinePill>
            </span>
          )}
          {over && <DeadlinePill>{t('living.due.over', { date: date(l.closedAt!) })}</DeadlinePill>}
          {soon.length > 0 && (
            <button type="button" className="rounded-full" aria-pressed={v.filter === 'soon'} data-testid="living-soon"
              onClick={() => { v.setTrail([]); v.setZone('proposal'); v.setScope('all'); v.setFilter(v.filter === 'soon' ? null : 'soon'); v.setColumn('details'); }}>
              <DeadlinePill tone="pending"><strong>{soon.length}</strong>{t(soon.length === 1 ? 'living.soon.one' : 'living.soon.many', { when: span(nearest - now) })}</DeadlinePill>
            </button>
          )}
        </div>
      </nav>
      {open !== null && (() => {
        const [name, what, can] = STEPS[open][lang];
        const s = STAGE_OF_STEP[open];
        const end = ends(open);
        return (
          <section aria-label={name} className="grid gap-4 border-t border-line bg-paper px-4 py-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_auto]">
            <div className="space-y-1.5">
              <p className="ag-label-meta text-ink-soft">{s + 1}. {STAGES[lang][s]} · {t('living.course.of', { n: open + 1, total: STEPS.length })} · {open < l.step || over ? t('living.course.done') : open > l.step ? t('living.course.ahead') : t('living.course.now')}</p>
              <p className="ag-title-panel text-ink">{name}</p>
              {end && <p className="ag-label-meta text-ink-soft">{t('living.course.until', { date: dateTime(end) })}</p>}
              <div className="flex flex-wrap gap-1.5">
                {STEPS.map((_, n) => n).filter((n) => STAGE_OF_STEP[n] === s && n !== open).map((n) => (
                  <Button key={n} size="sm" variant="outline" onClick={() => setOpen(n)}>{n + 1}. {STEPS[n][lang][0]}</Button>
                ))}
              </div>
            </div>
            <div><p className="ag-label-caption text-ink-soft">{t('living.course.what')}</p><p className="ag-reading-help text-ink">{what}</p></div>
            <div><p className="ag-label-caption text-ink-soft">{t(open <= l.step ? 'living.course.can' : 'living.course.then')}</p><p className="ag-reading-help text-ink">{can}</p></div>
            <Button size="icon" variant="ghost" aria-label={t('common.close')} onClick={() => setOpen(null)} className="max-md:absolute max-md:right-3"><X aria-hidden /></Button>
          </section>
        );
      })()}
    </div>
  );
}
