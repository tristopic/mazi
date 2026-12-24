/** The small pieces every column of the living text uses. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Frown, Meh, Smile, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/hooks/use-translation';
import { KindChip, SupportBar } from '@/components/agora/primitives';
import { diffWords, type DiffPart, type ItemType } from '@shared/living';
import type { Item, Living, Stance } from './api';
import { term, type TermKey } from './lexicon';
import type { View } from './view';

export const LivingContext = createContext<{ l: Living; v: View } | null>(null);
export function useL() {
  const x = useContext(LivingContext);
  if (!x) throw new Error('useL outside the living workspace');
  return x;
}

/** Translation plus the two things these screens always need: the lexicon and dates. */
export function useWords() {
  const { t, locale } = useTranslation();
  return useMemo(() => {
    const lang = locale === 'en' ? 'en' : 'el';
    const tag = lang === 'en' ? 'en-GB' : 'el-GR';
    return {
      t, lang: lang as 'el' | 'en',
      w: (k: TermKey) => term(k, lang),
      /** «1 βελτίωση», «4 βελτιώσεις». */
      many: (n: number, k: TermKey) => `${n.toLocaleString(tag)} ${(n === 1 ? term(k, lang).word : term(k, lang).plural).toLocaleLowerCase(tag)}`,
      num: (n: number) => n.toLocaleString(tag),
      date: (d: string | Date) => new Date(d).toLocaleDateString(tag, { day: 'numeric', month: 'numeric' }),
      dateTime: (d: string | Date) => new Date(d).toLocaleString(tag, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
      /** How long until, or since: days while there are two or more, then hours, then minutes. */
      span: (ms: number) => {
        const m = Math.max(0, Math.round(Math.abs(ms) / 60_000));
        if (m >= 2880) return t('living.time.days', { n: Math.round(m / 1440) });
        if (m >= 120) return t('living.time.hours', { n: Math.round(m / 60) });
        return m < 1 ? t('living.time.now') : t(m === 1 ? 'living.time.minute' : 'living.time.minutes', { n: m });
      },
    };
  }, [t, locale]);
}

/** Re-renders while time passes, so countdowns move. */
export function useTick(ms = 15_000) {
  const [, set] = useState(0);
  useEffect(() => { const x = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(x); }, [ms]);
}

/** Track changes: what goes out struck in red, what comes in underlined in green; read out as such. */
export function Diff({ from, to, parts, className }: { from?: string; to?: string; parts?: DiffPart[]; className?: string }) {
  const { t } = useWords();
  const shown = useMemo(() => parts ?? diffWords(from ?? '', to ?? ''), [parts, from, to]);
  return (
    <span className={cn('whitespace-pre-wrap break-words', className)}>
      {shown.map((p, i) => p.op === 'same' ? <span key={i}>{p.text}</span>
        : p.op === 'del' ? <del key={i} className="text-kata decoration-1"><span className="sr-only">{t('living.diff.out')} </span>{p.text}</del>
        : <ins key={i} className={cn('font-semibold text-yper decoration-1 underline-offset-2', shown[i - 1]?.op === 'del' && !/\s$/.test(shown[i - 1].text) && 'ml-1')}><span className="sr-only">{t('living.diff.in')} </span>{p.text}</ins>)}
      {to === '' && <span className="ml-1 ag-label-meta text-kata">{t('living.diff.gone')}</span>}
    </span>
  );
}

export function StateChip({ item, className }: { item: Pick<Item, 'state' | 'strong' | 'type' | 'windowEndsAt'>; className?: string }) {
  const { w, t, span } = useWords();
  const { l } = useL();
  const s = item.state;
  const x = w(s as TermKey);
  const tone = s === '3d' || s === 'queued' || s === 'needsRebase' || s === 'oPart' ? 'text-warn'
    : s === 'merged' || s === 'won' || s === 'oDone' || s === 'qDone' || s === 'qAns' ? 'text-yper'
    : s === 'oOpen' ? 'text-kata' : 'text-ink-soft';
  return (
    <>
      <span className={cn('inline-flex items-center gap-1 ag-label-meta', tone, className)} title={x.meaning}>
        <x.icon className="size-3.5 shrink-0" aria-hidden />
        {s === '3d' && item.windowEndsAt ? t('living.entersIn', { when: span(new Date(item.windowEndsAt).getTime() - l.clock().getTime()) }) : x.word}
      </span>
      {item.strong && item.type === 'objection' && (
        <span className="inline-flex items-center gap-1 ag-label-meta text-kata" title={w('strong').meaning}>
          {(() => { const I = w('strong').icon; return <I className="size-3.5" aria-hidden />; })()}{w('strong').word}
        </span>
      )}
    </>
  );
}

const KIND_OF: Record<ItemType, 'improvement' | 'objection' | 'question'> = { improvement: 'improvement', objection: 'objection', question: 'question' };

export function ItemChip({ item, onClick }: { item: Pick<Item, 'type' | 'code' | 'parentId'>; onClick?: () => void }) {
  const { w } = useWords();
  const chip = <KindChip kind={KIND_OF[item.type]} code={item.code} label={item.parentId ? w('variant').word : w(item.type).word} />;
  return onClick ? <button type="button" onClick={onClick} className="rounded-sm hover:underline">{chip}</button> : chip;
}

/** Its own title, or the start of its words. */
export const titleOf = (i: Pick<Item, 'title' | 'excerpt'>, max = 90) => {
  if (i.title) return i.title;
  const s = i.excerpt.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};

export function Supports({ item, long }: { item: Item; long?: boolean }) {
  const { t } = useWords();
  if (item.type === 'question' || !['collect', 'queued', '3d', 'tovote', 'onballot', 'oOpen', 'oPart', 'needsRebase', 'missed'].includes(item.state)) return null;
  const left = item.limit - item.supportCount;
  return <SupportBar value={item.supportCount} max={item.limit} message={long && left > 0 && item.state !== 'missed' ? t(left === 1 ? 'living.needsOne' : 'living.needsMore', { n: left }) : undefined} />;
}

export const FACES: { stance: Stance; icon: LucideIcon; label: string }[] = [
  { stance: 'pos', icon: Smile, label: 'living.opinion.pos' },
  { stance: 'neu', icon: Meh, label: 'living.opinion.neu' },
  { stance: 'neg', icon: Frown, label: 'living.opinion.neg' },
];

export function Section({ title, icon: Icon, count, action, children, className }: { title?: ReactNode; icon?: LucideIcon; count?: number; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('space-y-2 border-t border-line pt-3', className)}>
      {title && (
        <div className="flex min-h-7 items-center gap-1.5">
          {Icon && <Icon className="size-4 shrink-0 text-ink-soft" aria-hidden />}
          <h4 className="ag-label-group uppercase text-ink-soft">{title}</h4>
          {count !== undefined && <span className="ag-number-count text-ink-faint">{count}</span>}
          {action && <span className="ml-auto">{action}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function LinkButton({ children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cn('inline-flex items-center gap-1 rounded-sm ag-label-link text-kyanos underline-offset-2 hover:underline', className)} {...rest}>{children}</button>;
}

export function Segmented<T extends string>({ value, options, onChange, label, className }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex gap-0.5 rounded-md border border-line bg-surface p-0.5', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cn('min-h-[30px] rounded-sm px-2.5 ag-label-tab-small', value === o.value ? 'bg-sunken text-ink' : 'text-ink-soft hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Links in a source open elsewhere and say nothing about where the reader came from. */
export const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);

/** Something said once on this device: a hint that was read, a welcome that was seen. */
export function useStoredFlag(key: string): [boolean, (v: boolean) => void] {
  const [on, set] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return true; } });
  useEffect(() => { try { set(localStorage.getItem(key) === '1'); } catch { set(true); } }, [key]);
  return [on, (v) => { set(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private window */ } }];
}
