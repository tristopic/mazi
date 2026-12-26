/** After a vote: what came out and how (Αποτελέσματα), and the check of it (Έλεγχος): by everyone, by the server, and by drawn members where the community draws. */
import type { ReactNode } from 'react';
import { CircleCheck, Dices, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Column } from '@/components/agora/deliberation';
import { EmptyState, Notice } from '@/components/agora/primitives';
import { CURRENT, STEP, type ChangeBallot, type FinalBallot, type FinalOption, type QuestionCount } from '@shared/living';
import type { BoxCheck, Election, Flag } from './api';
import { useActs } from './acts';
import { Unsent } from './Ballot';
import { useNote } from './kept';
import { setAside } from './told';
import { LinkButton, Section, titleOf, useL, useWords } from './parts';

function Panel({ title, icon, children, className, testid }: { title: string; icon: ReactNode; children: ReactNode; className?: string; testid: string }) {
  const { v } = useL();
  const { t } = useWords();
  return (
    <Column label={title} className={cn('space-y-3 p-4', className)} data-testid={testid} tabIndex={-1} data-keyboard="details">
      <div className="flex items-center gap-1.5">{icon}<h2 className="ag-title-panel text-ink">{title}</h2><Button size="sm" variant="ghost" className="ml-auto" onClick={() => v.openFocus(null)}><X aria-hidden />{t('common.close')}</Button></div>
      {children}
    </Column>
  );
}

export function ResultsPanel({ className }: { className?: string }) {
  const { l } = useL();
  const { t } = useWords();
  const counted = l.elections.filter((e) => e.closedAt && e.result).reverse();
  return (
    <Panel title={t('living.results')} icon={<CircleCheck className="size-[18px] text-yper" aria-hidden />} className={className} testid="living-results">
      {counted.length === 0 ? <EmptyState>{t('living.results.none')}</EmptyState> : counted.map((e) => <Result key={e.no} e={e} />)}
    </Panel>
  );
}

function Result({ e }: { e: Election }) {
  const { l, v } = useL();
  const aside = setAside(e, l.elections);
  const { t, w, num, dateTime } = useWords();
  const r = e.result!;
  const name = (kind: string, o: string) => (kind === 'text' ? t(`living.text.${o}`) : o === CURRENT ? w('current').word : o.split('+').join(' + '));
  const pct = e.eligible ? Math.round((r.ballots / e.eligible) * 100) : 0;
  return (
    <section className="space-y-3 rounded-lg border border-line p-3">
      <div>
        <h3 className="ag-title-card text-ink">{t(e.kind === 'change' ? 'living.result.change' : 'living.result.final')}{l.cycle > 1 && ` · ${t('living.result.round.n', { n: e.cycle })}`}</h3>
        <p className="ag-label-meta text-ink-soft">{dateTime(e.closedAt!)} · {t('living.result.turnout', { n: num(r.ballots), of: num(e.eligible), pct })}{r.invalid > 0 && ` · ${t('living.result.invalid', { n: r.invalid })}`}</p>
      </div>
      <Unsent election={e.no} />
      {r.box ? <Box box={r.box} repeats={e.kind === 'final' && !l.closedAt && l.election?.no === e.no} /> : r.issued !== undefined && <Notice tone="error" title={t('living.result.tooMany')} data-testid="living-too-many">{t('living.result.tooMany.help', { n: num(r.ballots + r.invalid), of: num(r.issued) })}</Notice>}
      {aside ? <Notice tone="lock" title={t('living.result.aside')}>{t('living.result.aside.help')}</Notice> : r.final && <FinalWords e={e} />}
      <ol className="space-y-2">
        {(e.ballot.questions as (ChangeBallot | FinalBallot)['questions'][number][]).map((q, i) => {
          const count = r.questions[i];
          if (q.kind === 'section') {
            const won = r.change?.winners[q.paragraph];
            const block = l.sections.find((b) => b.code === q.paragraph);
            const item = won && won !== CURRENT ? l.itemByCode.get(('packages' in e.ballot && e.ballot.packages[won]?.[q.paragraph]) || won) : undefined;
            return (
              <li key={i} className="rounded-sm border border-line p-2.5">
                <p className="flex flex-wrap items-center gap-2">
                  {block ? <LinkButton className="ag-number-code" onClick={() => v.chooseSection(block.id, { column: 'text', scroll: true })}>§{q.paragraph}</LinkButton> : <span className="ag-number-code">§{q.paragraph}</span>}
                  <span className={cn('ag-title-card', won === CURRENT ? 'text-ink' : 'text-yper')}>{r.change?.few?.includes(q.paragraph) ? t('living.result.few', { n: num(count?.answered ?? 0), need: num(l.rules.minAnswers ?? 0) }) : won === CURRENT ? t('living.result.stays') : t('living.result.won', { what: name('section', won ?? '') })}</span>
                </p>
                {item && <p className="mt-0.5 ag-reading-help text-ink"><LinkButton onClick={() => v.openItem(item.id)}>{item.code}</LinkButton> {titleOf(item, 120)}</p>}
                <Pairs count={count} names={q.options.map((o) => name('section', o))} />
              </li>
            );
          }
          if (q.kind === 'package') {
            const s = r.change?.split.find((x) => x.pkg === q.pkg);
            // Asked in advance of everyone; only a package that won in part needed the answer.
            return s ? <li key={i} className="rounded-sm border border-line p-2.5 ag-reading-help text-ink">{t(s.kept ? 'living.result.pkg.kept' : 'living.result.pkg.apart', { code: q.pkg.split('+').join(' + ') })}<Pairs count={count} names={[t('living.ballot.pkg.whole'), t('living.ballot.pkg.apart')]} /></li> : null;
          }
          if (q.kind === 'text') return <li key={i} className="rounded-sm border border-line p-2.5"><p className="ag-title-card text-ink">{t('living.ballot.q.text')}</p><Pairs count={count} names={q.options.map((o) => name('text', o))} /></li>;
          const keep = q.kind === 'conflict' ? r.final?.conflicts.find((c) => c.a === q.a && c.b === q.b)?.keep : undefined;
          return (
            <li key={i} className="rounded-sm border border-line p-2.5">
              <p className="ag-title-card text-ink">{q.kind === 'followup' ? t('living.ballot.q.followup') : t('living.ballot.q.conflict', { a: `§${q.a}`, b: `§${q.b}` })}</p>
              {keep && q.kind === 'conflict' && <p className="ag-reading-help text-ink">{keep === 'both' ? t('living.ballot.conflict.both') : t('living.ballot.conflict.one', { code: q[keep] })}</p>}
              {q.kind === 'followup' && r.final && !aside && <p className="ag-reading-help text-ink">{r.final.next !== 'round' && r.final.adopted !== 'reject' ? t('living.result.followup.unused') : t(r.final.next === 'round' ? 'living.ballot.followup.round' : 'living.ballot.followup.archive')}</p>}
              <Pairs count={count} names={q.kind === 'followup' ? [t('living.ballot.followup.round'), t('living.ballot.followup.archive')] : [t('living.ballot.conflict.both'), `§${q.a}`, `§${q.b}`]} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function FinalWords({ e }: { e: Election }) {
  const { l } = useL();
  const { t } = useWords();
  const f = e.result!.final!;
  const text = (o: FinalOption) => t(`living.text.${o}`);
  const adopted = f.adopted !== 'reject';
  const note = (ok: boolean, words: string) => <li className="flex items-start gap-1.5">{ok ? <CircleCheck className="mt-px size-4 shrink-0 text-yper" aria-hidden /> : <TriangleAlert className="mt-px size-4 shrink-0 text-warn" aria-hidden />}<span>{words}</span></li>;
  return (
    <div className={cn('space-y-2 rounded-lg p-3', adopted ? 'bg-yper-wash' : 'bg-sunken')}>
      <p className={cn('ag-title-card', adopted ? 'text-yper' : 'text-ink')}>{adopted ? t('living.result.adopted', { what: text(f.adopted) }) : t(f.next === 'round' ? 'living.result.round' : l.kept && l.kept.electionNo < e.no ? 'living.result.kept' : 'living.result.noText')}</p>
      <ul className="space-y-1 ag-reading-help text-ink">
        {note(true, t('living.result.first', { what: text(f.first) }))}
        {l.rules.quorumPct > 0 && note(f.quorumMet, t(f.quorumMet ? 'living.result.quorum.yes' : 'living.result.quorum.no', { pct: Math.round(f.turnoutPct * 10) / 10, need: l.rules.quorumPct }))}
        {adopted && f.adopted !== f.first && note(false, t('living.result.instead'))}
        {(f.first !== 'reject' || adopted) && note(f.majorityMet, t(f.majorityMet ? 'living.result.majority.yes' : 'living.result.majority.no', { yes: f.versusReject[0], no: f.versusReject[1] }))}
      </ul>
    </div>
  );
}

/** What the server checked of the ballot box, in the words of someone who wants to know if it holds. */
function Box({ box, repeats }: { box: BoxCheck; repeats: boolean }) {
  const { l } = useL();
  const { t, num, dateTime } = useWords();
  const line = (ok: boolean, name: string, info?: Record<string, string>) => (
    <li className="flex items-start gap-1.5">{ok ? <CircleCheck className="mt-px size-4 shrink-0 text-yper" aria-hidden /> : <TriangleAlert className="mt-px size-4 shrink-0 text-kata" aria-hidden />}<span>{t(`living.box.${name}${ok ? '' : '.no'}`, info)}</span></li>
  );
  return (
    <Notice tone={box.ok ? 'success' : 'error'} title={t(box.ok ? 'living.box.ok' : 'living.box.bad')} data-testid="living-box">
      <ul className="space-y-1">
        {line(box.enough, 'enough', { n: num(box.ballots), of: num(box.signatures) })}
        {line(box.chain, 'chain')}
        {line(box.recount, 'recount')}
      </ul>
      {!box.ok && repeats && <p className="mt-1">{t('living.box.repeat')}</p>}
      <p className="mt-1 ag-label-meta">{t('living.box.at', { date: dateTime(box.at) })} · <a className="underline" href={`/verify?proposal=${l.id}`}>{t('living.box.verify')}</a></p>
    </Notice>
  );
}

/** Every pair of options against each other: all that is needed to work the result out again. */
function Pairs({ count, names }: { count: QuestionCount | undefined; names: string[] }) {
  const { t, num } = useWords();
  if (!count) return null;
  const rows = names.flatMap((a, i) => names.slice(i + 1).map((b, k) => { const j = i + 1 + k; const x = count.pairs[i][j]; const y = count.pairs[j][i]; return x >= y ? { a, b, x, y } : { a: b, b: a, x: y, y: x }; }));
  return (
    <details className="mt-1.5">
      <summary className="min-h-7 cursor-pointer py-1 ag-label-meta text-kyanos">{t('living.result.how')} · {t('living.result.answered', { n: num(count.answered), none: num(count.noPosition) })}</summary>
      <table className="w-full border-collapse ag-reading-help text-ink">
        <caption className="sr-only">{t('living.result.pairs')}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.a}/${r.b}`} className="border-t border-line">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">{t(r.x === r.y ? 'living.result.tie' : 'living.result.over', { a: r.a, b: r.b })}</th>
              <td className="whitespace-nowrap py-1.5 text-right ag-number-count">{num(r.x)} – {num(r.y)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function ReviewPanel({ className }: { className?: string }) {
  const { l, v } = useL();
  const { t, w, dateTime } = useWords();
  const acts = useActs();
  const certify = l.step === STEP.CERTIFY;
  const checks = l.review?.checks ?? [];
  const flags = (l.review?.flags ?? []).filter((f) => f.kind === (certify ? 'dispute' : 'conflict'));
  const mine = checks.find((c) => c.userId === l.me && !c.replacedAt);
  const [note, setNote, noteSent] = useNote(l.id, `check-${l.election?.no ?? 0}`);
  const say = (verdict: 'ok' | 'problem') => acts.act.mutateAsync({ path: '/verdict', body: { verdict, note }, done: t('living.review.thanks') }).then(noteSent, () => { /* said by useAct; the words stay */ });
  const waiting = !certify && flags.some((f) => f.status === 'open');
  // Where the community does not draw, nobody is waited for.
  const draws = certify ? l.rules.drawnCount : l.rules.drawnText;
  const box = certify ? l.election?.result?.box : undefined;
  return (
    <Panel title={t(certify ? 'living.review.count' : 'living.review.text')} icon={<ShieldCheck className="size-[18px] text-ag-kind-improvement-foreground" aria-hidden />} className={className} testid="living-review">
      <p className="ag-reading-notice text-ink">{t(certify ? 'living.review.count.help' : 'living.review.text.help', { n: l.rules.limits.ballot })}{draws && ` ${t(certify ? 'living.review.count.drawn' : 'living.review.text.drawn')}`}</p>
      {box && <Box box={box} repeats={!l.closedAt} />}
      {draws && mine && !mine.doneAt && (
        <form className="space-y-2.5 rounded-lg bg-warn-wash p-3" onSubmit={(e) => e.preventDefault()}>
          <p className="flex items-center gap-1.5 ag-title-card text-warn"><Dices className="size-[18px]" aria-hidden />{t('living.review.yourTurn', { date: dateTime(mine.dueAt) })}</p>
          <p className="ag-reading-help text-ink">{t(certify ? 'living.review.count.do' : 'living.review.text.do')}</p>
          <label className="block space-y-1"><span className="ag-label-default text-ink">{t('living.review.note')}</span><Textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {waiting && <p className="ag-label-meta text-ink">{t('living.review.answerFirst')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={waiting || acts.act.isPending} onClick={() => say('ok')} data-testid="living-verdict-ok"><CircleCheck aria-hidden />{t('living.review.ok')}</Button>
            <Button type="button" variant="outline" disabled={!note.trim() || acts.act.isPending} onClick={() => say('problem')}><TriangleAlert aria-hidden />{t('living.review.problem')}</Button>
          </div>
        </form>
      )}
      {(draws || checks.length > 0) && <Section title={t('living.review.drawn')} icon={Dices} count={checks.filter((c) => !c.replacedAt).length}>
        {checks.length === 0 && <EmptyState>{t('living.review.nobody')}</EmptyState>}
        <ul className="space-y-1.5">
          {checks.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2 rounded-sm border border-line px-2.5 py-1.5">
              <span className="ag-title-author text-ink">{l.nameOf(c.userId)}</span>
              <span className={cn('ml-auto ag-label-meta', c.verdict === 'ok' ? 'text-yper' : c.verdict === 'problem' ? 'text-kata' : 'text-ink-soft')}>{c.replacedAt ? t('living.review.replaced') : c.verdict ? t(`living.review.${c.verdict}`) : t('living.review.until', { date: dateTime(c.dueAt) })}</span>
              {c.note && <p className="w-full ag-reading-help text-ink">{c.note}</p>}
            </li>
          ))}
        </ul>
        <p className="ag-reading-help text-ink-soft">{t('living.review.drawnHelp')}</p>
      </Section>}
      <Section title={w(certify ? 'dispute' : 'conflict').plural} icon={w(certify ? 'dispute' : 'conflict').icon} count={flags.length} action={!acts.reason(certify ? 'dispute' : 'flag') ? <LinkButton onClick={() => { v.setTrail([]); v.compose(certify ? 'dispute' : 'conflict', { blockId: null, itemId: null }); }}>{t(certify ? 'living.dispute' : 'living.conflict')}</LinkButton> : undefined}>
        {flags.length === 0 && <EmptyState>{t(certify ? 'living.review.noDisputes' : 'living.review.noConflicts')}</EmptyState>}
        {certify && flags.length > 0 && <p className="ag-reading-help text-ink-soft">{t('living.review.disputes.help')}</p>}
        {flags.map((f) => <FlagView key={f.id} f={f} mine={!!draws && !!mine && f.kind === 'conflict'} />)}
      </Section>
    </Panel>
  );
}

function FlagView({ f, mine }: { f: Flag; mine: boolean }) {
  const { l, v } = useL();
  const { t } = useWords();
  const acts = useActs();
  const conflict = f.kind === 'conflict';
  const need = l.rules.limits.ballot;
  const [supports, agreed] = [f.supports ?? 0, l.marked('agree', 'flag', f.id)];
  const state = !conflict ? 'said' : f.status === 'open' ? (supports >= need ? 'enough' : 'count') : l.step > STEP.NEW_TEXT ? (f.status === 'confirmed' ? 'asked' : 'notAsked') : f.status;
  const no = acts.reason('flag');
  const [answer, setAnswer, answerSent] = useNote(l.id, `flag-${f.id}`);
  const say = (confirm: boolean) => acts.act.mutateAsync({ path: `/flags/${f.id}`, body: { confirm, answer } }).then(answerSent, () => { /* said by useAct; the words stay */ });
  const go = (code: string | null) => { const b = l.sections.find((x) => x.code === code); return b ? <LinkButton className="ag-number-code" onClick={() => v.chooseSection(b.id, { column: 'text', scroll: true })}>§{code}</LinkButton> : null; };
  return (
    <article className="space-y-1.5 rounded-sm border border-line p-2.5">
      <p className="flex flex-wrap items-center gap-2 ag-label-meta text-ink-soft">{f.kind === 'conflict' && <>{go(f.blockA)} – {go(f.blockB)}</>}<span>{l.nameOf(f.authorId)}</span>
        <span className={cn('ml-auto', state === 'enough' || state === 'asked' || state === 'confirmed' ? 'text-kata' : state === 'count' ? 'text-warn' : 'text-ink-soft')} data-testid="living-flag-state">{t(`living.flag.${state}`, { n: supports, need })}</span></p>
      <p className="whitespace-pre-wrap break-words ag-reading-help text-ink">{f.reason}</p>
      {f.answer && <p className="border-l-2 border-line pl-2 ag-reading-help text-ink">{f.answer}</p>}
      {conflict && l.step === STEP.NEW_TEXT && !no && (
        <Button size="sm" variant="outline" aria-pressed={agreed} disabled={acts.act.isPending} data-testid="living-flag-support" className={cn(agreed && 'border-ag-vote-solid bg-ag-zone-proposal-background text-ag-zone-proposal-foreground')}
          onClick={() => acts.act.mutate({ path: `/conflicts/${f.id}/support`, body: { on: !agreed } })}>{t(agreed ? 'living.flag.supporting' : 'living.flag.support')}</Button>
      )}
      {mine && f.status === 'open' && (
        <form className="space-y-1.5" onSubmit={(e) => e.preventDefault()}>
          <label className="block space-y-1"><span className="ag-label-default text-ink">{t('living.flag.answer')}</span><Textarea rows={2} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} data-testid="living-flag-answer" /></label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={!answer.trim() || acts.act.isPending} onClick={() => say(true)}>{t('living.flag.confirm')}</Button>
            <Button type="button" size="sm" variant="outline" disabled={!answer.trim() || acts.act.isPending} onClick={() => say(false)}>{t('living.flag.reject')}</Button>
          </div>
        </form>
      )}
    </article>
  );
}
