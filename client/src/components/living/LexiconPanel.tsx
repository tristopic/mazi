/** Λεξικό: every word of the page and what it means, read from the same place the page takes it. */
import { useMemo, useState } from 'react';
import { BookA } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/agora/primitives';
import { STAGE_OF_STEP } from '@shared/living';
import { LEXICON, STAGES, STEPS, term, type TermKey } from './lexicon';
import { useL, useWords } from './parts';

const plain = (s: string) => s.toLocaleLowerCase('el').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ς/g, 'σ');

export function Lexicon() {
  const { v } = useL();
  const { t, lang } = useWords();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const wanted = plain(q.trim());
    const hit = (...x: (string | undefined)[]) => !wanted || plain(x.filter(Boolean).join(' ')).includes(wanted);
    return [
      ...(Object.keys(LEXICON) as (keyof typeof LEXICON)[]).map((g) => ({
        id: g as string, title: t(`living.lexicon.${g}`),
        rows: (Object.keys(LEXICON[g]) as TermKey[]).map((k) => ({ key: k as string, ...term(k, lang) })).filter((x) => hit(x.word, x.plural, x.meaning, x.code)),
      })),
      { id: 'steps', title: t('living.lexicon.steps'), rows: STEPS.map((s, i) => ({ key: `step-${i}`, icon: null, code: String(i + 1), word: s[lang][0], meaning: `${s[lang][1]} ${s[lang][2]}`, plural: STAGES[lang][STAGE_OF_STEP[i]] as string })).filter((x) => hit(x.word, x.meaning)) },
    ].filter((g) => g.rows.length > 0);
  }, [q, lang, t]);

  return (
    <Dialog open={v.lexicon !== null} onOpenChange={(o) => { if (!o) { v.setLexicon(null); setQ(''); } }}>
      <DialogContent onCloseAutoFocus={(e) => { e.preventDefault(); v.opener.current?.focus({ preventScroll: true }); v.opener.current = null; }} className="living flex max-h-[min(860px,92dvh)] w-[min(960px,96vw)] max-w-none flex-col gap-3 bg-surface p-4 sm:p-5" data-testid="living-lexicon">
        <DialogTitle className="flex items-center gap-2 pr-10 ag-title-section text-ink"><BookA className="size-5 text-ink-soft" aria-hidden />{t('living.lexicon.title')}</DialogTitle>
        <DialogDescription className="ag-reading-help text-ink-soft">{t('living.lexicon.help')}</DialogDescription>
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('living.lexicon.search')} aria-label={t('living.lexicon.search')} />
        {!q && <nav aria-label={t('living.lexicon.title')} className="flex flex-wrap gap-1.5">{groups.map((g) => <Button key={g.id} size="sm" variant="outline" onClick={() => document.getElementById(`lexicon-${g.id}`)?.scrollIntoView({ block: 'start' })}>{g.title}</Button>)}</nav>}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1" tabIndex={0} role="region" aria-label={t('living.lexicon.title')}>
          {groups.length === 0 && <EmptyState>{t('living.lexicon.none', { q })}</EmptyState>}
          {groups.map((g) => (
            <section key={g.id} id={`lexicon-${g.id}`}>
              <h3 className="mb-1.5 ag-label-group uppercase text-ink-soft">{g.title}</h3>
              <dl className="divide-y divide-line border-y border-line">
                {g.rows.map((x) => (
                  <div key={x.key} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[220px_minmax(0,1fr)]">
                    <dt className="flex items-start gap-2">
                      {x.icon ? <x.icon className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-hidden /> : <span className="w-4 shrink-0 ag-number-stage text-ink-soft">{x.code}</span>}
                      <span><span className="ag-title-term text-ink">{x.word}</span>{x.icon ? x.code && <span className="ml-2 ag-number-code text-ink-soft">{x.code}</span> : <span className="block ag-label-meta text-ink-soft">{x.plural}</span>}</span>
                    </dt>
                    <dd className="ag-reading-definition text-ink">{x.meaning}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The first time someone opens such a page: what is where, in four lines. */
export function Welcome({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { v } = useL();
  const { t } = useWords();
  const go = (simple: boolean) => { v.setSimple(simple); onClose(); };
  const tone = ['bg-sunken text-ink', 'bg-ag-zone-talk-background text-ag-zone-talk-foreground', 'bg-ag-zone-proposal-background text-ag-zone-proposal-foreground', 'bg-sunken text-ink'];
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="living max-h-[92dvh] w-[min(560px,94vw)] max-w-none gap-4 overflow-y-auto bg-surface p-5 sm:p-6" data-testid="living-welcome">
        <div className="space-y-1 pr-8"><p className="ag-label-caption uppercase text-ink-soft">{t('living.welcome.caption')}</p><DialogTitle className="ag-title-section text-ink">{t('living.welcome.title')}</DialogTitle></div>
        <ol className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <li key={n} className="flex gap-3"><span aria-hidden className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full ag-number-stage ${tone[n - 1]}`}>{n}</span><p className="ag-reading-notice text-ink"><strong>{t(`living.welcome.${n}.title`)}</strong> {t(`living.welcome.${n}`)}</p></li>
          ))}
        </ol>
        <DialogDescription className="ag-reading-help text-ink-soft">{t('living.welcome.equal')}</DialogDescription>
        <div className="flex flex-wrap gap-2"><Button onClick={() => go(true)} data-testid="living-welcome-go">{t('living.welcome.simple')}</Button><Button variant="outline" onClick={() => go(false)}>{t('living.welcome.full')}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
