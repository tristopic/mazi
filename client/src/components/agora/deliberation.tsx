/**
 * The regions of the v4 deliberation page (Figma page 08 · Περιοχές):
 * Πορεία (the stage path), the three columns, the Κονσόλα (actions grouped
 * by zone), the status bar, and the column switch for phones.
 *
 * They lay out what mazi already has: the stages come from the proposal
 * lifecycle, the structure from the text itself, and the console only offers
 * actions the page can already perform. Nothing here changes a rule.
 */

import type { ReactNode } from 'react';
import { FileText, Layers, Map as MapIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/hooks/use-translation';
import { STATUS_MAP } from '@/lib/proposal-status';
import { macroSteps } from '@/components/ui/LifecycleStepper';
import type { ProposalState } from '@shared/proposal-lifecycle';
import { DeadlinePill, PathStep } from './primitives';

/* ── Πορεία (22:7354) ───────────────────────────────────────────────── */
export function PathBar({
  status,
  track,
  deadline,
  className,
}: {
  status: string;
  track?: string;
  deadline?: string | null;
  className?: string;
}) {
  const { t, locale } = useTranslation();
  const el = locale === 'el';
  const steps = macroSteps(track);
  const current = steps.findIndex((s) => s.states.includes(status as ProposalState));
  const decided = status === 'decided';
  const archived = status === 'archived';
  const entry = STATUS_MAP[status as ProposalState];
  const subLabel = entry ? (el ? entry.greekLabel : entry.englishLabel) : status;

  const ms = deadline ? new Date(deadline).getTime() - Date.now() : NaN;
  const days = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 86_400_000)) : null;
  const date = deadline ? new Date(deadline).toLocaleDateString(el ? 'el-GR' : 'en-GB', { day: 'numeric', month: 'numeric' }) : '';

  const sep = <span aria-hidden className="ag-title-card text-ink-faint">›</span>;

  return (
    <nav
      aria-label={t('proposal.processDetails')}
      className={cn('flex min-h-11 items-center gap-2 overflow-x-auto border-b border-line bg-surface px-3 py-1.5 sm:px-4', className)}
      data-testid="path-bar"
    >
      <ol className="m-0 flex min-w-0 items-center gap-2">
        <li className="flex items-center gap-2">
          <PathStep state={status === 'draft' ? 'now' : 'done'} number={1}>
            <span className={status === 'draft' ? '' : 'max-md:sr-only'}>{el ? STATUS_MAP.draft.greekLabel : STATUS_MAP.draft.englishLabel}</span>
          </PathStep>
        </li>
        {steps.map((step, i) => {
          const done = !archived && (current > i || (decided && i === steps.length - 1));
          const now = !archived && !decided && current === i;
          const label = el ? step.labelEl : step.labelEn;
          return (
            <li key={step.key} className={cn('flex items-center gap-2', !now && !done && 'max-md:hidden')}>
              {sep}
              {now ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong py-0.5 pl-[3px] pr-1">
                  <PathStep state="now" number={i + 2}>{label}</PathStep>
                  {entry && !label.toLowerCase().includes(subLabel.toLowerCase()) && (
                    <span className="inline-flex items-center rounded-full bg-strong px-2.5 py-1 ag-label-chip text-strong-fg max-sm:hidden">{subLabel}</span>
                  )}
                </span>
              ) : (
                <PathStep state={done ? 'done' : 'next'} number={i + 2}>
                  <span className={done ? 'max-md:sr-only' : ''}>{label}</span>
                </PathStep>
              )}
            </li>
          );
        })}
        {archived && (
          <li className="flex items-center gap-2">
            {sep}
            <PathStep state="next" number="–">{subLabel}</PathStep>
          </li>
        )}
      </ol>
      {deadline && days !== null && (
        <DeadlinePill className="ml-auto" tone={days <= 1 ? 'pending' : 'deadline'}>
          {ms > 0 ? (
            <>
              <span className="max-sm:hidden">{t('v4.path.closes', { date })}</span>
              <strong>{t('v4.path.days', { count: days })}</strong>
            </>
          ) : (
            <strong>{t('v4.path.closed')}</strong>
          )}
        </DeadlinePill>
      )}
    </nav>
  );
}

/* ── A column frame (22:7690 / 22:7884 / 22:8015): raised, bordered, radius 4 ── */
export function Column({
  label,
  className,
  children,
  ...rest
}: { label: string; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section aria-label={label} className={cn('min-w-0 rounded-sm border border-line bg-surface', className)} {...rest}>
      {children}
    </section>
  );
}

/* ── Γραμμή Χάρτη (21:6445): a row in the structure column ── */
export function MapRow({
  number,
  selected,
  onClick,
  children,
  meta,
}: {
  number?: ReactNode;
  selected?: boolean;
  onClick: () => void;
  children: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex min-h-7 w-full items-center gap-1.5 rounded-[2px] px-1.5 py-[5px] text-left transition-colors',
          selected ? 'bg-kyanos-wash' : 'hover:bg-paper',
        )}
      >
        {number !== undefined && <span className="w-4 shrink-0 ag-number-count text-ink-faint">{number}</span>}
        <span className="min-w-0 flex-1 ag-title-author text-ink">{children}</span>
        {meta}
      </button>
    </li>
  );
}

/* ── Γραμμή Κονσόλας (22:7592) and Ομάδα κονσόλας (21:6323) ───────────── */
export type ConsoleZone = 'talk' | 'proposal' | 'vote' | 'me';

const GROUP: Record<ConsoleZone, { box: string; caption: string }> = {
  talk: { box: 'border-ag-zone-talk-border bg-ag-zone-talk-background', caption: 'text-ag-zone-talk-foreground' },
  proposal: { box: 'border-ag-zone-proposal-border bg-ag-zone-proposal-background', caption: 'text-ag-zone-proposal-foreground' },
  vote: { box: 'border-line bg-surface', caption: 'text-ink-soft' },
  me: { box: 'border-line bg-surface', caption: 'text-ink-soft' },
};

export function ConsoleGroup({
  zone,
  title,
  hint,
  children,
  className,
  caption,
}: {
  zone: ConsoleZone;
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  /** Keep the caption on narrow screens too. */
  caption?: boolean;
}) {
  const g = GROUP[zone];
  return (
    <div role="group" aria-label={title} className={cn('flex min-w-0 flex-col gap-1 rounded-md border-2 px-2 pb-1.5 pt-1', g.box, className)}>
      <p className={cn('m-0 flex items-baseline gap-1.5', !caption && 'max-lg:sr-only')}>
        <span className={cn('ag-label-caption', g.caption)}>{title}</span>
        {hint && <span className="ag-label-meta text-ink-soft max-xl:hidden">{hint}</span>}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

export function ConsoleBar({ target, children }: { target?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div
      role="region"
      aria-label={t('v4.console.label')}
      className="sticky bottom-0 z-20 border-t border-line bg-surface px-3 py-2 sm:px-4"
      data-testid="console-bar"
    >
      <div className="flex flex-wrap items-stretch gap-2 lg:flex-nowrap">
        {target && (
          <div className="flex min-w-0 items-center gap-2 max-lg:w-full lg:w-[168px] lg:shrink-0 lg:flex-col lg:items-start lg:justify-center lg:gap-1">
            <span className="ag-label-caption uppercase text-ink-soft">{t('v4.console.for')}</span>
            <span className="flex w-full min-w-0 items-center gap-1.5">{target}</span>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/* ── Μπάρα κατάστασης (22:7595) ─────────────────────────────────────── */
export function StatusBar({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex min-h-[38px] items-center gap-2 border-t border-line bg-paper px-4 py-1" data-testid="status-bar">
      <div className="flex min-w-0 items-center gap-2 ag-label-meta text-ink-soft">{children}</div>
      {end && <div className="ml-auto flex items-center gap-2">{end}</div>}
    </div>
  );
}

/* ── Εναλλαγή στηλών (22:7683): one column at a time on a phone ── */
export type ColumnKey = 'map' | 'text' | 'details';

export function ColumnSwitch({ value, onChange }: { value: ColumnKey; onChange: (c: ColumnKey) => void }) {
  const { t } = useTranslation();
  const items: { key: ColumnKey; icon: typeof MapIcon; label: string }[] = [
    { key: 'map', icon: MapIcon, label: t('v4.column.mapTab') },
    { key: 'text', icon: FileText, label: t('v4.column.text') },
    { key: 'details', icon: Layers, label: t('v4.column.details') },
  ];
  return (
    <div role="tablist" aria-label={t('v4.column.switch')} className="grid grid-cols-3 gap-2 border-t border-line bg-surface px-2 py-2 xl:hidden" data-testid="column-switch">
      {items.map(({ key, icon: Icon, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            'inline-flex h-11 items-center justify-center gap-2 rounded-sm border ag-label-console',
            value === key ? 'border-line-strong bg-kyanos-wash text-ink' : 'border-line bg-surface text-ink-soft',
          )}
        >
          <Icon className="size-[18px]" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
