/**
 * Ψηφοδέλτιο (v4 / Ψηφοδέλτιο): one question for each section with options,
 * answered by putting them in order. The ballot itself is anonymous: this
 * device gets a blind signature as the member and casts the vote without a
 * name, a little later (client/src/lib/anonymous-vote.ts).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CircleCheck, Hourglass, ListOrdered, Package, Send, Users, Vote, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Column } from '@/components/agora/deliberation';
import { EmptyState, Notice } from '@/components/agora/primitives';
import { CURRENT, ballotSizes, buildChangeBallot, encodeBallot, type Answer, type ChangeBallot, type FinalBallot, type FinalOption } from '@shared/living';
import { castPendingBallot, changeBallot, getPendingBallot, getReceipt, getUnsentBallot, requestAnonymousBallot, verifyReceipt, waitLeft } from '@/lib/anonymous-vote';
import { useItemDetail, useVersionText, type Election, type Item, type Living } from './api';
import { dropAnswers, keepAnswers, readAnswers } from './kept';
import { useActs } from './acts';
import { Diff, LinkButton, titleOf, useL, useTick, useWords } from './parts';

/** The ballot as it would be if the text locked now: what a member sees when they try it before the vote. */
export function trialBallot(l: Living): ChangeBallot {
  return buildChangeBallot(
    l.items.filter((i) => i.type === 'improvement' && i.state === 'onballot' && i.blockId).map((i) => ({
      code: i.code, paragraph: l.blockById.get(i.blockId!)!.code!, supportCount: i.supportCount, onBallot: true,
      needs: i.needs.map((n) => l.itemById.get(n)).filter((n) => n && !n.mergedAt).map((n) => n!.code),
    })),
    l.sections.map((b) => b.code!), l.rules.packageSections,
  );
}

/** Each member reads the options in their own order, the same one every time they look. */
function shuffled(n: number, seed: string): number[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
}

type AnyQuestion = ChangeBallot['questions'][number] | FinalBallot['questions'][number];

/**
 * The ballot that can be read or cast now. When its vote ends under the
 * member's hands the panel says so: it neither turns into a trial, nor lets
 * the answers slip into the next vote's ballot.
 */
export function BallotPanel({ className }: { className?: string }) {
  const { l, v } = useL();
  const { t, w, dateTime } = useWords();
  useTick(5_000);
  const last = l.election?.cycle === l.cycle ? l.election : null;
  const over = (e: Election) => !!e.closedAt || (l.phase === 'vote' && new Date(e.closesAt) <= l.clock());
  const running = last && !over(last) && (l.phase === 'locked' || l.phase === 'vote') ? last : null;
  const [opened] = useState(running?.no);
  const ended = l.elections.find((e) => e.no === opened && over(e)) ?? (!running && last && over(last) ? last : undefined);
  const [seen, setSeen] = useState(false);
  if (!ended || (running && seen)) return <BallotForm key={running?.no ?? 'trial'} election={running} className={className} />;
  return (
    <Column label={w('vote').word} className={cn('space-y-3 p-4', className)} data-testid="living-ballot-over">
      <div className="flex items-center"><Button size="sm" variant="ghost" className="ml-auto" onClick={() => v.openFocus(null)}><X aria-hidden />{t('common.close')}</Button></div>
      <Notice tone="lock" title={t('living.ballot.over')}>{t('living.ballot.over.help', { date: dateTime(ended.closesAt) })}</Notice>
      <Unsent election={ended.no} />
      <div className="flex flex-wrap gap-2">
        {ended.closedAt && <Button variant="outline" onClick={() => v.openFocus('results')}>{t('living.results')}</Button>}
        {running && <Button variant="vote" onClick={() => setSeen(true)}>{t('living.ballot.over.next')}</Button>}
      </div>
    </Column>
  );
}

/** A ballot of this device that was still waiting when the vote closed. */
export function Unsent({ election }: { election: number }) {
  const { l } = useL();
  const { t } = useWords();
  useTick(5_000);
  const late = getUnsentBallot(l.id, election);
  if (!late) return null;
  return <Notice tone="pending" title={t(late.change ? 'living.unsent.change' : 'living.unsent')} data-testid="living-unsent">{t(late.change ? 'living.unsent.change.help' : 'living.unsent.help')}</Notice>;
}

function BallotForm({ election, className }: { election: Election | null; className?: string }) {
  const { l, v } = useL();
  const { t, w, num, date, dateTime } = useWords();
  const open = !!election && l.phase === 'vote';
  const ballot = useMemo<ChangeBallot | FinalBallot>(() => election?.ballot ?? trialBallot(l), [election, l]);
  const questions = ballot.questions as AnyQuestion[];
  const final = election?.kind === 'final';
  const sizes = ballotSizes(questions as { options: string[] }[]);
  // Reading more about an option closes this panel: the answers wait on the device until they are sent (kept.ts).
  const no = election?.no ?? 0;
  const [given, setGiven] = useState(() => ({ no, answers: election ? readAnswers(l.id, no, sizes) : [] }));
  if (given.no !== no) setGiven({ no, answers: election ? readAnswers(l.id, no, sizes) : [] });
  const answers = given.answers;
  const [at, setAt] = useState(0);
  const [editing, setEditing] = useState(false);
  // The ballot is kept on this device, outside React: say when it has changed.
  const [, setSent] = useState(0);
  const q = questions[at] as AnyQuestion | undefined;
  const voted = election ? !!(getPendingBallot(l.id, election.no) ?? getReceipt(l.id, election.no)) : false;

  // Choosing a section in the text brings its question.
  useEffect(() => {
    const code = v.section ? l.blockById.get(v.section)?.code : undefined;
    const i = questions.findIndex((x) => x.kind === 'section' && x.paragraph === code);
    if (i >= 0) setAt(i);
  }, [v.section, l.blockById, questions]);
  // The next question starts at its own beginning, not where the last one was left.
  const head = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current && (head.current?.getBoundingClientRect().top ?? 200) < 120) head.current!.scrollIntoView({ block: 'start' }); moved.current = false; }, [at]);
  const go = (i: number) => {
    moved.current = true;
    setAt(i);
    const next = questions[i];
    if (next?.kind === 'section') { const b = l.sections.find((x) => x.code === next.paragraph); if (b) { v.chooseSection(b.id, { scroll: true }); v.setColumn('details'); } }
  };
  const set = (i: number, a: Answer | undefined) => {
    const next = questions.map((_, n) => (n === i ? a as Answer : answers[n]));
    setGiven({ no, answers: next });
    if (election) keepAnswers(l.id, no, election.closesAt, next);
  };
  const answered = questions.filter((_, i) => answers[i] !== undefined).length;

  return (
    <Column label={w('vote').word} className={cn('p-4', className)} data-testid="living-ballot" tabIndex={-1} data-keyboard="details">
      <div className="flex items-center gap-1.5">
        <Vote className="size-4 text-ag-kind-improvement-foreground" aria-hidden />
        <span className="ag-label-meta text-ink-soft">{t(open ? 'living.ballot.open' : election ? 'living.ballot.locked' : 'living.ballot.trial')}</span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => v.openFocus(null)}><X aria-hidden />{t('common.close')}</Button>
      </div>
      {questions.length === 0 ? <EmptyState className="mt-3">{t('living.ballot.none')}</EmptyState>
        : open && voted && !editing ? <Cast election={election!.no} onChange={() => { setAt(0); setEditing(true); }} /> : (
          <div className="mt-2 space-y-3">
            <h2 ref={head} className="scroll-mt-28 ag-title-section text-ink">{q!.kind === 'section' ? t('living.ballot.q.section', { code: q!.paragraph }) : q!.kind === 'package' ? t('living.ballot.q.package') : q!.kind === 'text' ? t('living.ballot.q.text') : q!.kind === 'followup' ? t('living.ballot.q.followup') : t('living.ballot.q.conflict', { a: `§${q!.a}`, b: `§${q!.b}` })}</h2>
            <p className="ag-label-meta text-ink-soft">
              {open ? t('living.ballot.until', { date: dateTime(election!.closesAt) }) : election ? t('living.ballot.opens', { date: dateTime(election.opensAt) }) : t('living.ballot.trialNote', { version: l.versionText })}
            </p>
            {questions.length > 1 && <Steps n={questions.length} at={at} answers={answers} go={go} label={(i) => { const x = questions[i]; return x.kind === 'section' ? `§${x.paragraph}` : x.kind === 'package' ? w('package').word : String(i + 1); }} />}
            <Question key={at} q={q!} ballot={ballot} answer={answers[at]} onAnswer={(a) => set(at, a)} seed={`${l.me ?? 'guest'}-${l.id}-${election?.no ?? 0}-${at}`} />
            {questions.length > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="outline" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft aria-hidden />{t('living.ballot.previous')}</Button>
                <Button variant="outline" disabled={at === questions.length - 1} onClick={() => go(at + 1)}>{t('living.ballot.next')}<ChevronRight aria-hidden /></Button>
                <span className="ml-auto ag-label-meta text-ink-soft">{t('living.ballot.answered', { n: answered, total: questions.length })}</span>
              </div>
            )}
            {open ? (election!.mayVote
              ? <Submit election={election!.no} closesAt={election!.closesAt} ready={answers.some((a) => a !== undefined)} left={questions.length - answered} choice={() => encodeBallot(election!.no, sizes, questions.map((_, i) => answers[i] ?? null))} onSent={() => { dropAnswers(l.id, no); setGiven({ no, answers: [] }); setEditing(false); setSent((n) => n + 1); }} />
              : <Notice tone="lock">{t(l.me === null ? 'living.signIn' : l.viewer.member ? 'living.ballot.joinedLate' : 'living.ballot.members')}</Notice>)
              : <Notice tone="info">{t(election ? 'living.ballot.notYet' : 'living.ballot.trialOnly')}</Notice>}
            {!final && 'leftOut' in ballot && <LeftOut q={q!} ballot={ballot} />}
          </div>
        )}
      {election && open && (
        <div className="mt-4 space-y-1 border-t border-line pt-3">
          <p className="flex flex-wrap items-center gap-1.5 ag-reading-notice text-ink"><Users className="size-4 text-ink-soft" aria-hidden />{t('living.ballot.turnout', { n: num(election.cast ?? 0), of: num(election.eligible) })}
            {final && l.rules.quorumPct > 0 && ` · ${t('living.ballot.quorum', { n: num(Math.ceil(election.eligible * l.rules.quorumPct / 100)) })}`}
            {final && l.rules.quorumPct > 0 && (election.cast ?? 0) * 100 >= election.eligible * l.rules.quorumPct && <CircleCheck className="size-4 text-yper" aria-label={t('living.ballot.quorumMet')} />}</p>
          <p className="ag-reading-help text-ink-soft">{t('living.ballot.sealed', { date: date(election.closesAt) })}</p>
        </div>
      )}
    </Column>
  );
}

function Steps({ n, at, answers, go, label }: { n: number; at: number; answers: Answer[]; go: (i: number) => void; label: (i: number) => string }) {
  const { t } = useWords();
  return (
    <ol className="flex flex-wrap gap-1" aria-label={t('living.ballot.questions')}>
      {Array.from({ length: n }, (_, i) => (
        <li key={i}><button type="button" onClick={() => go(i)} aria-current={i === at ? 'step' : undefined}
          className={cn('inline-flex h-7 min-w-7 items-center gap-1 rounded-full border px-2 ag-number-code', i === at ? 'border-strong bg-strong text-strong-fg' : answers[i] !== undefined ? 'border-yper bg-yper-wash text-yper' : 'border-line text-ink-soft')}>
          {answers[i] !== undefined && i !== at && <CircleCheck className="size-3.5" aria-label={t('living.ballot.done')} />}{label(i)}
        </button></li>
      ))}
    </ol>
  );
}

function Question({ q, ballot, answer, onAnswer, seed }: { q: AnyQuestion; ballot: ChangeBallot | FinalBallot; answer: Answer | undefined; onAnswer: (a: Answer | undefined) => void; seed: string }) {
  const { l } = useL();
  const { t, w } = useWords();
  const n = q.options.length;
  // The two texts everyone knows keep no fixed place either: position must not steer anyone.
  const order = useMemo(() => shuffled(n, seed), [n, seed]);

  if (q.kind === 'package' || q.kind === 'followup' || q.kind === 'conflict') {
    const chosen = answer ? answer.findIndex((r) => r === 1) : -1;
    const words = (i: number) => (q.kind === 'package' ? t(i === 0 ? 'living.ballot.pkg.whole' : 'living.ballot.pkg.apart') : q.kind === 'followup' ? t(i === 0 ? 'living.ballot.followup.round' : 'living.ballot.followup.archive')
      : i === 0 ? t('living.ballot.conflict.both') : t('living.ballot.conflict.one', { code: i === 1 ? q.a : q.b }));
    return (
      <div className="space-y-2">
        <p className="ag-reading-notice text-ink">{q.kind === 'package' ? t('living.ballot.pkg.help', { codes: q.pkg.split('+').join(' + ') }) : t(q.kind === 'followup' ? 'living.ballot.followup.help' : 'living.ballot.conflict.help')}</p>
        {q.kind === 'conflict' && <ConflictSides a={q.a} b={q.b} />}
        {q.kind === 'package' && 'packages' in ballot && ballot.packages[q.pkg] && <PackageParts parts={ballot.packages[q.pkg]} />}
        <div role="radiogroup" className="space-y-1.5">
          {q.options.map((_, i) => (
            <button key={i} type="button" role="radio" aria-checked={chosen === i} onClick={() => onAnswer(q.options.map((_x, k) => (k === i ? 1 : 0)))}
              className={cn('flex min-h-11 w-full items-center gap-2.5 rounded-sm border px-3 py-2 text-left ag-reading-notice text-ink', chosen === i ? 'border-ag-vote-solid bg-ag-zone-proposal-background' : 'border-line hover:bg-paper')}>
              <span aria-hidden className={cn('size-[18px] shrink-0 rounded-full border-2', chosen === i ? 'border-[6px] border-ag-vote-solid' : 'border-line-strong')} />{words(i)}
            </button>
          ))}
        </div>
        <Abstain on={answer === null} onChange={(on) => onAnswer(on ? null : undefined)} />
      </div>
    );
  }

  const ranks = answer ?? q.options.map(() => 0);
  const place = (i: number, r: number) => {
    const next = [...ranks];
    const other = next.findIndex((x, k) => x === r && k !== i);
    if (other >= 0) next[other] = next[i];
    next[i] = next[i] === r ? 0 : r;
    onAnswer(next.every((x) => x === 0) ? undefined : next);
  };
  const block = q.kind === 'section' ? l.sections.find((b) => b.code === q.paragraph) : undefined;
  const packages = 'packages' in ballot ? ballot.packages : {};
  const unanswered = block ? l.itemsOf(block.id).filter((i) => i.type === 'question' && i.strong) : [];
  const ranked = q.options.map((o, i) => ({ o, r: ranks[i] })).filter((x) => x.r > 0).sort((a, b) => a.r - b.r);
  return (
    <div className="space-y-3">
      {unanswered.map((i) => <Notice key={i.id} tone="info" title={t('living.ballot.unanswered', { code: i.code, n: i.metooCount })}>{titleOf(i, 160)}</Notice>)}
      {q.kind === 'section' && q.options.some((o) => packages[o]) && <Notice tone="info" title={t('living.ballot.pkg.title')}>{t('living.ballot.pkg.note')}</Notice>}
      <p className="ag-reading-notice text-ink">{t(q.kind === 'text' ? 'living.ballot.how.final' : 'living.ballot.how')}{q.kind === 'section' && !!l.rules.minAnswers && l.rules.minAnswers > 1 && ` ${t('living.ballot.minAnswers', { n: l.rules.minAnswers })}`}</p>
      <ol className="space-y-2.5">
        {order.map((i) => (
          <li key={i} className={cn('flex flex-wrap items-start gap-3 rounded-sm border p-3', ranks[i] > 0 ? 'border-2 border-ag-vote-solid p-[11px]' : 'border-line', q.kind === 'section' && packages[q.options[i]] && 'border-l-[5px] border-l-ag-vote-solid', answer === null && 'opacity-60')}>
            <div className="min-w-0 flex-1 basis-56">
              {q.kind === 'section' ? <SectionOption option={q.options[i]} current={block?.text ?? ''} blockCode={q.paragraph} packages={packages} /> : <TextOption option={q.options[i] as FinalOption} />}
            </div>
            <Rank n={n} value={ranks[i]} disabled={answer === null} onChange={(r) => place(i, r)} label={q.options[i] === CURRENT ? w('current').word : q.kind === 'text' ? t(`living.text.${q.options[i]}`) : q.options[i]} />
          </li>
        ))}
      </ol>
      <p className="flex items-start gap-1.5 ag-label-meta text-ink-soft" aria-live="polite"><ListOrdered className="size-4 shrink-0" aria-hidden />
        {answer === null ? t('living.ballot.order.none') : ranked.length ? t('living.ballot.order', { list: ranked.map((x, i) => `${i + 1}. ${x.o === CURRENT ? w('current').word : q.kind === 'text' ? t(`living.text.${x.o}`) : x.o}`).join(', ') }) : t('living.ballot.order.empty')}</p>
      <Abstain on={answer === null} onChange={(on) => onAnswer(on ? null : undefined)} />
    </div>
  );
}

/** The two sections as they read now with what the vote changed, why they do not fit, and what the drawn members said. */
function ConflictSides({ a, b }: { a: string; b: string }) {
  const { l, v } = useL();
  const { t } = useWords();
  const round = l.versions.filter((x) => x.cycle === l.cycle);
  const name = (x?: { major: number; minor: number }) => (x ? `${x.major}.${x.minor}` : undefined);
  const before = [...round].reverse().find((x) => x.kind === 'fast' || x.kind === 'published');
  const { data } = useVersionText(l.id, name(round.find((x) => x.kind === 'ballot')) ?? null, name(before));
  const flag = l.conflicts?.find((f) => f.status === 'confirmed' && [f.blockA, f.blockB].includes(a) && [f.blockA, f.blockB].includes(b));
  return (
    <div className="space-y-2" data-testid="living-conflict">
      {[a, b].map((code) => {
        const block = l.sections.find((x) => x.code === code);
        const now = data?.blocks.find((x) => x.code === code);
        return block && (
          <div key={code} className="space-y-1 rounded-sm border border-line bg-sunken p-2.5">
            <p className="flex flex-wrap items-center gap-2 ag-label-meta text-ink-soft"><span className="ag-number-code text-ink">§{code}</span>{t(now?.diff ? 'living.ballot.conflict.changed' : 'living.ballot.conflict.same')}
              <LinkButton className="ml-auto" onClick={() => { v.setReading('now'); v.chooseSection(block.id, { column: 'text', scroll: true }); }}>{t('living.ballot.conflict.read')}</LinkButton></p>
            <p className="whitespace-pre-wrap ag-reading-help text-ink">{now?.diff ? <Diff parts={now.diff} /> : block.text}</p>
          </div>
        );
      })}
      {flag && <Notice tone="info" title={t('living.ballot.conflict.reason', { who: l.nameOf(flag.authorId) })}>{flag.reason}{flag.answer && <span className="mt-1 block">{t('living.ballot.conflict.answer')} {flag.answer}</span>}</Notice>}
    </div>
  );
}

/** What a package changes, section by section. */
function PackageParts({ parts }: { parts: Record<string, string> }) {
  const { l } = useL();
  return (
    <ul className="space-y-2" data-testid="living-package">
      {Object.entries(parts).map(([p, code]) => {
        const it = l.itemByCode.get(code); const b = l.sections.find((x) => x.code === p);
        return it && b ? <li key={p} className="space-y-1 rounded-sm border border-line bg-sunken p-2.5"><p className="flex flex-wrap items-center gap-2"><span className="ag-number-code text-ink">§{p}</span><span className="ag-number-code text-ag-kind-improvement-foreground">{code}</span><span className="ag-title-card text-ink">{titleOf(it)}</span></p><OptionText item={it} from={b.text} /></li> : null;
      })}
    </ul>
  );
}

function Abstain({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const { w } = useWords();
  const x = w('abstain');
  return <Button variant="outline" aria-pressed={on} title={x.meaning} className={cn(on && 'border-line-strong bg-sunken')} onClick={() => onChange(!on)}><x.icon aria-hidden />{x.word}</Button>;
}

/** Places as buttons while they fit, as a list when a question has many options. */
function Rank({ n, value, disabled, onChange, label }: { n: number; value: number; disabled?: boolean; onChange: (r: number) => void; label: string }) {
  const { t } = useWords();
  if (n > 5) {
    return (
      <select aria-label={t('living.ballot.placeOf', { what: label })} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) || value)} className="h-9 rounded-sm border border-line-strong bg-surface px-2 ag-number-code text-ink">
        <option value={0}>–</option>{Array.from({ length: n }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
    );
  }
  return (
    <div role="group" aria-label={t('living.ballot.placeOf', { what: label })} className="flex gap-1">
      {Array.from({ length: n }, (_, i) => i + 1).map((r) => (
        <button key={r} type="button" aria-pressed={value === r} disabled={disabled} onClick={() => onChange(r)} aria-label={t('living.ballot.place', { n: r })}
          className={cn('inline-flex size-8 items-center justify-center rounded-sm border ag-number-count', value === r ? 'border-ag-vote-solid bg-ag-vote-solid text-ag-vote-on-solid' : 'border-line-strong bg-surface text-ink hover:bg-sunken')}>{r}</button>
      ))}
    </div>
  );
}

function SectionOption({ option, current, blockCode, packages }: { option: string; current: string; blockCode: string; packages: ChangeBallot['packages'] }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  if (option === CURRENT) {
    const I = w('current').icon;
    return <div className="space-y-1"><p className="inline-flex items-center gap-1 rounded-sm bg-sunken px-1.5 py-[3px] ag-label-chip text-ink"><I className="size-3.5" aria-hidden />{w('current').word}</p><p className="ag-title-card text-ink">{t('living.ballot.noChange')}</p><p className="whitespace-pre-wrap ag-reading-help text-ink-soft">{current}</p></div>;
  }
  const parts = packages[option];
  const here = l.itemByCode.get(parts?.[blockCode] ?? option);
  if (!here) return <p className="ag-title-card text-ink">{option}</p>;
  const strong = l.objectionsOn(here.id).filter((o) => o.strong);
  return (
    <div className="space-y-1.5">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className={cn('inline-flex items-center gap-1 rounded-sm px-1.5 py-[3px]', 'bg-ag-kind-improvement-background text-ag-kind-improvement-foreground')}>{parts && <Package className="size-3.5" aria-hidden />}<span className="ag-label-chip">{w(parts ? 'package' : here.parentId ? 'variant' : 'improvement').word}</span><span className="ag-number-code">{option.split('+').join(' + ')}</span></span>
        <span className="ag-title-card text-ink">{titleOf(here)}</span>
      </p>
      <OptionText item={here} from={current} />
      {parts && Object.entries(parts).filter(([p]) => p !== blockCode).map(([p, code]) => {
        const it = l.itemByCode.get(code); const b = l.sections.find((x) => x.code === p);
        return it && b ? <div key={p} className="border-l-2 border-line pl-2"><p className="ag-label-meta text-ink-soft">{t('living.ballot.pkg.with', { code: p, item: code })}</p><OptionText item={it} from={b.text} /></div> : null;
      })}
      {strong.map((o) => <p key={o.id} className="ag-label-meta text-kata">{t('living.ballot.strong', { code: o.code, n: o.supportCount })}: {titleOf(o)}</p>)}
      <LinkButton onClick={() => v.openItem(here.id)}>{t('living.ballot.more')}</LinkButton>
    </div>
  );
}

function OptionText({ item, from }: { item: Item; from: string }) {
  const { l } = useL();
  const { data } = useItemDetail(l.id, item.id);
  return <p className="ag-reading-help text-ink">{data ? <Diff from={from} to={data.item.text ?? ''} /> : item.excerpt}</p>;
}

function TextOption({ option }: { option: FinalOption }) {
  const { v } = useL();
  const { t } = useWords();
  const read = { new: 'now', fast: 'before', none: 'original', reject: null } as const;
  const mode = read[option];
  return (
    <div className="space-y-1">
      <p className="ag-title-card text-ink">{t(`living.text.${option}`)}</p>
      <p className="ag-reading-help text-ink-soft">{t(`living.text.${option}.help`)}</p>
      {mode && <LinkButton onClick={() => { v.setReading(mode); v.setColumn('text'); }}>{t('living.text.read')}</LinkButton>}
    </div>
  );
}

function LeftOut({ q, ballot }: { q: AnyQuestion; ballot: ChangeBallot }) {
  const { l } = useL();
  const { t } = useWords();
  if (q.kind !== 'section') return null;
  const block = l.sections.find((b) => b.code === q.paragraph);
  const missed = l.itemsOf(block?.id ?? null).filter((i) => i.type === 'improvement' && ((i.state === 'missed' && !ballot.leftOut.some((x) => x.code.split('+').includes(i.code))) || (!l.lockedAt && i.state === 'collect' && i.path === 'vote')));
  const broken = ballot.leftOut.filter((x) => block && x.code.split('+').some((c) => l.itemByCode.get(c)?.blockId === block.id));
  if (!missed.length && !broken.length) return null;
  return <p className="ag-reading-help text-ink-soft">{t('living.ballot.leftOut', { list: [...missed.map((i) => `${i.code} (${i.supportCount}/${i.limit})`), ...broken.map((x) => `${x.code} (${t(`living.ballot.leftOut.${x.reason}`)})`)].join(', ') })}</p>;
}

/** Ask for the signature, keep the ballot here, and let it go when it is due. */
function Submit({ election, closesAt, ready, left, choice, onSent }: { election: number; closesAt: string; ready: boolean; left: number; choice: () => string; onSent: () => void }) {
  const { l } = useL();
  const { t } = useWords();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const { may } = useActs();
  const send = async () => {
    if (!may('comment') && l.me === null) return;
    setBusy(true);
    try {
      const opensFor = new Date(closesAt).getTime() - l.clock().getTime();
      if (!changeBallot(l.id, election, choice())) await requestAnonymousBallot(l.id, choice(), { election, opensFor });
      onSent();
    } catch (e) {
      const signed = e instanceof ApiError && e.code === 'signed';
      toast({ variant: 'destructive', title: t('living.notDone'), description: signed ? t('living.ballot.signedElsewhere') : e instanceof ApiError ? e.message : t('living.offline') });
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-1.5">
      <Button variant="vote" size="lg" className="w-full" disabled={!ready || busy} onClick={send} data-testid="living-vote"><Send aria-hidden />{t(busy ? 'living.ballot.sending' : 'living.ballot.send')}</Button>
      <p className="ag-reading-help text-ink-soft">{left > 0 && ready ? t(left === 1 ? 'living.ballot.leftOne' : 'living.ballot.left', { n: left }) : t('living.ballot.secret')}</p>
    </div>
  );
}

/** After sending: waiting its turn, then counted, and always open to change. */
function Cast({ election, onChange }: { election: number; onChange: () => void }) {
  const { l } = useL();
  const { t, dateTime } = useWords();
  const client = useQueryClient();
  const [checked, setChecked] = useState<null | 'found' | 'missing'>(null);
  const [failed, setFailed] = useState(false);
  useTick(1000);
  const waiting = getPendingBallot(l.id, election);
  const receipt = getReceipt(l.id, election);
  const wait = waiting ? Math.ceil(waitLeft(waiting) / 1000) : 0;
  const due = !!waiting && wait === 0;
  useEffect(() => {
    if (!due || !waiting) return;
    let off = false;
    const go = () => castPendingBallot(waiting).then(() => { if (!off) { setFailed(false); client.invalidateQueries({ queryKey: ['living', l.id, 'overview'] }); } }).catch(() => { if (!off) setFailed(true); });
    go();
    const again = setInterval(go, 10_000);
    return () => { off = true; clearInterval(again); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, waiting?.token, waiting?.choice]);

  const box = (tone: 'pending' | 'success', icon: ReactNode, title: string, body: ReactNode) => <div role="status" className={cn('space-y-2 rounded-lg p-3.5', tone === 'pending' ? 'bg-warn-wash' : 'bg-yper-wash')}><p className={cn('flex items-center gap-1.5 ag-title-card', tone === 'pending' ? 'text-warn' : 'text-yper')}>{icon}{title}</p>{body}</div>;
  return (
    <div className="mt-3 space-y-3" data-testid="living-cast" data-state={waiting ? 'waiting' : 'cast'}>
      {waiting ? box('pending', <Hourglass className="size-5" aria-hidden />, failed ? t('living.cast.retry') : wait > 0 ? t('living.cast.wait', { time: `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}` }) : t('living.cast.sending'), <p className="ag-reading-notice text-ink">{t(failed ? 'living.cast.retry.help' : 'living.cast.wait.help')}</p>)
        : receipt && box('success', <CircleCheck className="size-5" aria-hidden />, t('living.cast.done'), (
          <>
            <p className="ag-reading-notice text-ink">{t('living.cast.done.help', { date: dateTime(receipt.castAt) })}</p>
            <p className="ag-label-meta text-ink">{t('living.cast.code')} <span className="ag-number-code">{receipt.rowHash.slice(0, 12)}</span></p>
            <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={async () => { const r = await verifyReceipt(l.id, receipt.token).catch(() => null); if (r) setChecked(r.found ? 'found' : 'missing'); }}>{t('living.cast.verify')}</Button>{checked && <span className={cn('ag-label-meta', checked === 'found' ? 'text-yper' : 'text-kata')} role="status">{t(`living.cast.${checked}`)}</span>}</div>
          </>
        ))}
      <Button variant="outline" onClick={onChange} data-testid="living-change-vote">{t('living.cast.change')}</Button>
      <p className="ag-reading-help text-ink-soft">{t('living.cast.change.help')}</p>
    </div>
  );
}
