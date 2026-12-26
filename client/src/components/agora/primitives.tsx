/**
 * The small v4 components (Figma page 06 · Βασικά and 07 · Διαβούλευση),
 * built from their node specs in the 1 Dec export. Sizes, paddings and text
 * styles follow the specs; neutral surfaces use the theme tokens (--surface,
 * --line, --ink…), so the pieces also sit right in the other themes, and the
 * meaning colours come from the Agora tokens.
 */

import type { ReactNode } from 'react';
import {
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Hand,
  Hourglass,
  Info,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/hooks/use-translation';
import { KIND, type AgoraKind } from './kinds';

/* ── Τσιπ τύπου (21:5741): kind colour + icon + name, optional code ── */
export function KindChip({
  kind,
  code,
  label,
  className,
}: {
  kind: AgoraKind;
  code?: string | null;
  /** Overrides the kind's own name. */
  label?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const k = KIND[kind];
  const Icon = k.icon;
  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-sm py-[3px] pl-1.5 pr-[7px]', k.bg, k.fg, className)}
      data-kind={kind}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="ag-label-chip">{label ?? t(k.label)}</span>
      {code ? <span className="ag-number-code">{code}</span> : null}
    </span>
  );
}

/* ── Μετρητής (21:5775): icon + number, in the kind colour ── */
const COUNTER_EXTRA = {
  pending: { icon: Hourglass, fg: 'text-warn' },
  neutral: { icon: CircleDot, fg: 'text-ink-soft' },
} as const;

export function Counter({
  kind,
  value,
  label,
  className,
}: {
  kind: 'improvement' | 'objection' | 'question' | keyof typeof COUNTER_EXTRA;
  value: number | string;
  /** Read out to screen readers in place of the bare number. */
  label?: string;
  className?: string;
}) {
  const style = kind in COUNTER_EXTRA ? COUNTER_EXTRA[kind as keyof typeof COUNTER_EXTRA] : KIND[kind as AgoraKind];
  const Icon = style.icon;
  return (
    <span className={cn('inline-flex items-center gap-[3px]', style.fg, className)} aria-label={label} title={label}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="ag-number-count" aria-hidden={label ? true : undefined}>{value}</span>
    </span>
  );
}

/* ── Ειδοποίηση (21:5839): phase or state message ── */
type NoticeTone = 'info' | 'lock' | 'pending' | 'success' | 'error';
const NOTICE: Record<NoticeTone, { icon: LucideIcon; box: string; icon_: string }> = {
  info: { icon: Info, box: 'bg-ag-status-information-background', icon_: 'text-ag-status-information-foreground' },
  lock: { icon: Lock, box: 'bg-ag-state-lock-background', icon_: 'text-ag-state-lock-foreground' },
  pending: { icon: Hourglass, box: 'bg-warn-wash', icon_: 'text-warn' },
  success: { icon: CircleCheck, box: 'bg-yper-wash', icon_: 'text-yper' },
  error: { icon: CircleAlert, box: 'bg-kata-wash', icon_: 'text-kata' },
};

export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
  ...rest
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  /** A trailing control, e.g. «Το κατάλαβα». */
  action?: ReactNode;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  const n = NOTICE[tone];
  const Icon = n.icon;
  return (
    <div className={cn('flex items-start gap-2.5 rounded-lg py-3 pl-3 pr-3.5 text-ink', n.box, className)} {...rest}>
      <Icon className={cn('mt-px size-5 shrink-0', n.icon_)} aria-hidden />
      {/* Where the words would be squeezed, the control goes under them. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-2">
        <div className="min-w-0 flex-1 basis-56 space-y-0.5">
          {title ? <p className="ag-title-card mb-0">{title}</p> : null}
          {children ? <div className="ag-reading-notice [&_p]:mb-0">{children}</div> : null}
        </div>
        {action ? <div className="max-w-full shrink-0">{action}</div> : null}
      </div>
    </div>
  );
}

/* ── Χάπι προθεσμίας (21:5862): deadline, or what is about to enter ── */
export function DeadlinePill({
  tone = 'deadline',
  children,
  className,
}: {
  tone?: 'deadline' | 'pending';
  children: ReactNode;
  className?: string;
}) {
  const pending = tone === 'pending';
  const Icon = pending ? Hourglass : CalendarClock;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border py-[5px] pl-2.5 pr-3',
        pending ? 'border-warn bg-warn-wash text-warn' : 'border-line bg-surface text-ink-soft',
        className,
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="ag-label-meta inline-flex items-baseline gap-1 [&_strong]:ag-number-deadline [&_strong]:text-ink">{children}</span>
    </span>
  );
}

/* ── Μπάρα στήριξης (21:5877): support towards a threshold ── */
export function SupportBar({
  value,
  max,
  message,
  className,
}: {
  value: number;
  max: number;
  message?: ReactNode;
  className?: string;
}) {
  const reached = max > 0 && value >= max;
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span
        className="relative h-1.5 w-[120px] shrink-0 overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <span
          className={cn('absolute inset-y-0 left-0 rounded-full', reached ? 'bg-yper' : 'bg-ag-kind-improvement-foreground')}
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="ag-number-count text-ink">{value}/{max}</span>
      {message ? <span className="ag-label-meta text-ink-soft">{message}</span> : null}
    </span>
  );
}

/* ── Βήμα πορείας (21:5895): done · now · next ── */
export function PathStep({
  state,
  number,
  children,
  className,
}: {
  state: 'done' | 'now' | 'next';
  number?: number | string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-2 rounded-full py-1 pl-1.5 pr-3 ag-label-tab',
        state === 'done' && 'bg-yper-wash text-yper',
        state === 'now' && 'bg-strong text-strong-fg',
        state === 'next' && 'border border-line bg-surface text-ink-soft',
        className,
      )}
      aria-current={state === 'now' ? 'step' : undefined}
    >
      {state === 'done' ? (
        <CircleCheck className="size-5 shrink-0" aria-hidden />
      ) : (
        <span
          className={cn(
            'inline-flex size-[22px] shrink-0 items-center justify-center rounded-full ag-number-stage',
            state === 'now' ? 'bg-surface text-ink' : 'border border-line-strong text-ink-soft',
          )}
        >
          {number}
        </span>
      )}
      {children}
    </span>
  );
}

/* ── Τσιπ προσοχής (21:6191): what needs attention now; pressed = filter ── */
const ATTENTION = {
  soon: { icon: Hourglass, off: 'border-warn bg-warn-wash text-warn', on: 'border-warn bg-warn text-surface' },
  objection: {
    icon: KIND.objection.icon,
    off: 'border-ag-kind-objection-foreground bg-ag-kind-objection-background text-ag-kind-objection-foreground',
    on: 'border-ag-kind-objection-foreground bg-ag-kind-objection-foreground text-surface',
  },
  question: {
    icon: KIND.question.icon,
    off: 'border-ag-kind-question-foreground bg-ag-kind-question-background text-ag-kind-question-foreground',
    on: 'border-ag-kind-question-foreground bg-ag-kind-question-foreground text-surface',
  },
  opinion: {
    icon: Hand,
    off: 'border-ag-zone-talk-foreground bg-ag-zone-talk-background text-ag-zone-talk-foreground',
    on: 'border-ag-zone-talk-foreground bg-ag-zone-talk-foreground text-surface',
  },
} as const;

export function AttentionChip({
  kind,
  count,
  pressed,
  onClick,
  children,
  className,
}: {
  kind: keyof typeof ATTENTION;
  count: number;
  pressed?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const a = ATTENTION[kind];
  const Icon = a.icon;
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? !!pressed : undefined}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-[5px] rounded-full border pl-[9px] pr-2.5 transition-colors',
        pressed ? a.on : a.off,
        className,
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="ag-label-default">{children}</span>
      <span className="ag-number-deadline">{count}</span>
    </Tag>
  );
}

/* ── Κενή κατάσταση (23:10790) ── */
export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2 rounded-sm border border-line p-2.5 text-ink-faint', className)}>
      <CircleDot className="size-4 shrink-0" aria-hidden />
      <p className="ag-reading-help mb-0 flex-1">{children}</p>
    </div>
  );
}

/* ── Πλήκτρο (21:5686): a keyboard shortcut ── */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded-sm border border-line-strong bg-surface px-[5px] py-[3px] ag-number-kbd text-ink-soft">
      {children}
    </kbd>
  );
}

/* ── Section caption: label/group, uppercase as the details column uses it ── */
export function GroupLabel({ children, count, className }: { children: ReactNode; count?: number; className?: string }) {
  return (
    <p className={cn('mb-0 ag-label-group uppercase text-ink-soft', className)}>
      {children}
      {count !== undefined ? <span className="ml-1.5">{count}</span> : null}
    </p>
  );
}
