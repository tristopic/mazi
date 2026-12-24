/**
 * v4 / Κάρτα (Figma 21:6126) and v4 / Καρτέλα ζώνης (21:6356).
 *
 * The card carries one contribution (improvement, objection, question,
 * source, or a proposal in a list): kind chip and status, title, a short
 * body, and a footer, with a 3px stripe in the kind colour down the left.
 * The zone tab switches the details column between Πρόταση (what changes or
 * judges the text) and Συζήτηση (what we say to each other).
 */

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/hooks/use-translation';
import { KIND, type AgoraKind } from './kinds';
import { KindChip } from './primitives';

export function DeliberationCard({
  kind,
  code,
  chipLabel,
  status,
  title,
  body,
  footer,
  className,
  children,
  ...rest
}: {
  kind: AgoraKind;
  code?: string | null;
  chipLabel?: string;
  status?: ReactNode;
  title?: ReactNode;
  body?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children?: ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <article
      className={cn('relative flex flex-col gap-1.5 overflow-hidden rounded-sm border border-line bg-surface py-[9px] pl-[13px] pr-2.5', className)}
      {...rest}
    >
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px]', KIND[kind].solid)} />
      <div className="flex flex-wrap items-center gap-1.5">
        <KindChip kind={kind} code={code} label={chipLabel} />
        {status ? <span className="ag-label-meta text-ink-soft">{status}</span> : null}
      </div>
      {title ? <h3 className="ag-title-card m-0 text-ink">{title}</h3> : null}
      {body ? <div className="ag-reading-help text-ink-soft [&_p]:mb-0">{body}</div> : null}
      {children}
      {footer ? <div className="mt-0.5 flex min-h-7 flex-wrap items-center justify-between gap-2">{footer}</div> : null}
    </article>
  );
}

export type Zone = 'proposal' | 'talk';

const ZONE = {
  proposal: {
    on: 'border-ag-zone-proposal-border bg-ag-zone-proposal-background text-ag-zone-proposal-foreground',
    label: 'v4.zone.proposal',
  },
  talk: {
    on: 'border-ag-zone-talk-border bg-ag-zone-talk-background text-ag-zone-talk-foreground',
    label: 'v4.zone.talk',
  },
} as const;

/** One zone tab; use inside an element with role="tablist". */
export function ZoneTab({
  zone,
  count,
  selected,
  onSelect,
  controls,
  id,
}: {
  zone: Zone;
  count?: number;
  selected: boolean;
  onSelect: () => void;
  controls?: string;
  id?: string;
}) {
  const { t } = useTranslation();
  const Icon = KIND[zone].icon;
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={controls}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-t-md border border-b-0 py-2 pl-2.5 pr-3 transition-colors',
        selected ? ZONE[zone].on : 'border-line bg-paper text-ink-soft hover:text-ink',
      )}
      data-testid={`zone-tab-${zone}`}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="ag-title-zone-tab">{t(ZONE[zone].label)}</span>
      {count !== undefined ? <span className="ag-number-count">{count}</span> : null}
    </button>
  );
}
