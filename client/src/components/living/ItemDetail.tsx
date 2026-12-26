/** One contribution in depth: what it changes, its path, how it relates to the others, the arguments, the sources, what people think. */
import { useState, type ReactNode } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, CircleDot, ExternalLink, Flag, HeartHandshake, MessagesSquare, Network, Pencil, PencilLine, Reply, Undo2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, Notice, SupportBar } from '@/components/agora/primitives';
import { useItemDetail, type Living, type Item, type ItemDetail, type People, type Source, type Stance } from './api';
import { useActs } from './acts';
import { useNote } from './kept';
import { useEventWords } from './MapColumn';
import { Diff, FACES, ItemChip, LinkButton, Section, StateChip, Supports, safeUrl, titleOf, useL, useTick, useWords } from './parts';
import { Talk } from './Talk';

export function ItemDetailView({ id }: { id: number }) {
  const { l, v } = useL();
  const { t, w, dateTime } = useWords();
  const { data, error } = useItemDetail(l.id, id);
  const item = l.itemById.get(id);
  const acts = useActs();
  if (!item && data && data.item.cycle < l.cycle) return <EarlierItem data={data} />;
  if (error || (!item && data)) return <EmptyState>{t('living.item.gone')}</EmptyState>;
  if (!item) return <p role="status" className="ag-reading-help text-ink-soft">{t('living.loading')}</p>;
  const mine = item.ownerId === l.me;
  const block = item.blockId ? l.blockById.get(item.blockId) : undefined;
  const target = item.targetId ? l.itemById.get(item.targetId) : undefined;
  const who = l.nameOf(item.authorId, data?.people);
  return (
    <div className="space-y-3" data-testid="living-item" data-code={item.code}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2"><ItemChip item={item} /><StateChip item={item} /></div>
        <h3 className="ag-title-panel text-ink" tabIndex={-1} data-keyboard="details">{titleOf(item, 160)}</h3>
        <p className="ag-label-meta text-ink-soft">
          {t(item.type === 'question' ? 'living.by.question' : item.type === 'objection' ? 'living.by.objection' : 'living.by.improvement')}: {who} · {dateTime(item.createdAt)}
          {item.ownerId !== item.authorId && ` · ${t('living.adoptedBy', { who: l.nameOf(item.ownerId, data?.people) })}`}
          {target && <> · {t('living.on')} <LinkButton onClick={() => v.openItem(target.id, { deeper: true })}>{target.code}</LinkButton></>}
          {!target && block && item.type !== 'improvement' && <> · §{block.code}</>}
        </p>
      </div>
      {item.state === 'needsRebase' && (
        <Notice tone="pending" title={w('needsRebase').word} action={mine ? <Button size="sm" onClick={() => acts.composeFrom('adapt', item)}>{t('living.adapt')}</Button> : undefined}>{w('needsRebase').meaning}</Notice>
      )}
      {item.state === 'withdrawn' && item.type === 'improvement' && !l.why('adopt', item) && (
        <Notice tone="info" title={w('withdrawn').word} action={<Button size="sm" onClick={() => acts.adopt(item)}><HeartHandshake aria-hidden />{w('adopt').word}</Button>}>{w('adopt').meaning}</Notice>
      )}
      {!data ? <p role="status" className="ag-reading-help text-ink-soft">{t('living.loading')}</p>
        : item.type === 'improvement' ? <ImprovementBody item={item} data={data} /> : item.type === 'objection' ? <ObjectionBody item={item} data={data} /> : <QuestionBody item={item} data={data} />}
      {data && item.type !== 'question' && <Opinions item={item} data={data} />}
      {data && <SourceList sources={data.sources} people={data.people} onAdd={() => v.compose('source', { blockId: item.blockId, itemId: item.id })} />}
      <Section title={t('living.inTalk')} icon={MessagesSquare} count={item.commentCount} action={<LinkButton onClick={() => { if (acts.may('comment')) v.compose('write', { blockId: item.blockId, itemId: item.id }); }}>{t('living.talk.add')}</LinkButton>}>
        <Talk on={{ itemId: item.id }} answersOnly={item.type === 'question' ? false : undefined} />
      </Section>
      {data && <Story item={item} data={data} />}
      {mine && !['withdrawn', 'merged', 'won', 'lost'].includes(item.state) && (
        <Section title={t('living.yours')}>
          <div className="flex flex-wrap gap-2">
            {item.type !== 'question' && <Button size="sm" variant="outline" disabled={!!l.why('edit', item)} title={acts.reason('edit', item) || w('edit').meaning} onClick={() => acts.composeFrom('edit', item)}><Pencil aria-hidden />{w('edit').word}</Button>}
            <Button size="sm" variant="outline" disabled={item.type !== 'question' && !!l.why('withdraw', item)} title={w('withdraw').meaning} onClick={() => (item.type === 'question' ? acts.act.mutate({ path: `/items/${item.id}/withdraw`, done: t('living.done.withdrawn') }) : acts.withdraw(item))}><Undo2 aria-hidden />{w('withdraw').word}</Button>
          </div>
        </Section>
      )}
    </div>
  );
}

/** From a round that is over: it cannot be acted on, but a link to it still shows what it was. */
function EarlierItem({ data }: { data: ItemDetail }) {
  const { l } = useL();
  const { t, dateTime } = useWords();
  const { item, base, people } = data;
  return (
    <div className="space-y-3" data-testid="living-item-earlier" data-code={item.code}>
      <Notice tone="lock" title={t('living.item.earlier', { n: item.cycle })}>{t('living.item.earlier.help')}</Notice>
      <div className="space-y-2">
        <ItemChip item={item} />
        <h3 className="ag-title-panel text-ink" tabIndex={-1} data-keyboard="details">{item.title || titleOf({ title: null, excerpt: item.body }, 160)}</h3>
        <p className="ag-label-meta text-ink-soft">{t(item.type === 'question' ? 'living.by.question' : item.type === 'objection' ? 'living.by.objection' : 'living.by.improvement')}: {l.nameOf(item.authorId, people)} · {dateTime(item.createdAt)}</p>
      </div>
      {item.text !== null && item.type === 'improvement' && (
        <div className="rounded-sm bg-sunken p-3"><p className="mb-1 ag-label-caption text-ink-soft">{t('living.whatChanges')}</p><p className="ag-reading-notice text-ink"><Diff from={base?.text ?? ''} to={item.text} /></p></div>
      )}
      {item.body && <p className="whitespace-pre-wrap break-words ag-reading-notice text-ink">{item.body}</p>}
      <Story item={item} data={data} />
    </div>
  );
}

const Box = ({ title, icon, children, className }: { title: ReactNode; icon?: ReactNode; children: ReactNode; className?: string }) => (
  <div className={cn('space-y-2 rounded-lg border border-line bg-surface p-3', className)}><p className="flex items-center gap-1.5 ag-title-card text-ink">{icon}{title}</p>{children}</div>
);

function SupportButton({ item }: { item: Item }) {
  const { l } = useL();
  const before = l.supportedBefore.has(item.id);
  const { t, w } = useWords();
  const acts = useActs();
  const on = l.supports.has(item.id);
  const Up = w('support').icon;
  const no = acts.reason(on ? 'unsupport' : 'support', item);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button variant="outline" aria-pressed={on} disabled={!!no} className={cn(on && 'border-ag-vote-solid bg-ag-zone-proposal-background text-ag-zone-proposal-foreground')} onClick={() => acts.support(item)} data-testid="living-support-main"><Up aria-hidden />{t(on ? 'living.supporting' : 'living.support')}</Button>
      {no && <span className="ag-label-meta text-ink-soft">{no}</span>}
      {before && <span className="w-full ag-reading-help text-warn" data-testid="living-changed-support">{t('living.supportedBefore')}</span>}
    </span>
  );
}

function ImprovementBody({ item, data }: { item: Item; data: ItemDetail }) {
  const { l, v } = useL();
  const { t, w, span, dateTime } = useWords();
  const acts = useActs();
  const block = item.blockId ? l.blockById.get(item.blockId) : undefined;
  const entered = item.state === 'merged' || item.state === 'won';
  const from = entered || item.state === 'needsRebase' || !block ? data.base?.text ?? '' : block.text;
  const voting = !(item.path === 'fast' && item.limit === l.rules.limits.fast);
  const Path = w(voting ? 'slow' : 'fast').icon;
  const open = ['collect', 'queued', '3d', 'tovote', 'onballot'].includes(item.state);
  const pro = data.arguments.filter((a) => a.side === 'pro');
  const con = data.arguments.filter((a) => a.side === 'con');
  const objectable = !l.why('object', item);
  useTick(60_000); // «enters in 5 hours»
  return (
    <>
      <div className="rounded-sm bg-sunken p-3">
        <p className="mb-1 flex items-center gap-2 ag-label-caption text-ink-soft">{t('living.whatChanges')}{block && <LinkButton onClick={() => v.setColumn('text')} className="xl:hidden">§{block.code}</LinkButton>}</p>
        <p className="ag-reading-notice text-ink"><Diff from={from} to={data.item.text ?? ''} /></p>
      </div>
      <p className="whitespace-pre-wrap break-words ag-reading-help text-ink"><span className="ag-label-default text-ink-soft">{t('living.why')} </span>{data.item.body}</p>
      {open && (
        <Box title={t('living.route', { path: w(voting ? 'slow' : 'fast').word, n: item.limit })} icon={<Path className="size-[18px] text-ag-kind-improvement-foreground" aria-hidden />}>
          {item.state === '3d' && item.windowEndsAt ? (
            <p className="ag-reading-notice text-warn">{t('living.route.3d', { when: span(new Date(item.windowEndsAt).getTime() - l.clock().getTime()), date: dateTime(item.windowEndsAt) })}</p>
          ) : <Supports item={item} long />}
          <p className="ag-reading-help text-ink-soft">{t(item.seatedAt && voting ? 'living.route.seated' : item.state === '3d' ? (l.rules.objectionBackers ? 'living.route.3d.help' : 'living.route.3d.help.one') : voting ? 'living.route.vote.help' : 'living.route.fast.help', { n: item.seatedAt && voting ? l.rules.limits.fast : item.limit, days: l.rules.windowDays })}</p>
          <div className="flex flex-wrap items-center gap-2">
            <SupportButton item={item} />
            {objectable && <Button variant="outline" onClick={() => v.compose('object', { blockId: item.blockId, itemId: item.id })}>{(() => { const I = w('object').icon; return <I aria-hidden />; })()}{w('object').word}</Button>}
            {!l.why('improve') && voting && <Button variant="ghost" onClick={() => acts.composeFrom('vary', item)}>{(() => { const I = w('vary').icon; return <I aria-hidden />; })()}{w('vary').word}</Button>}
          </div>
        </Box>
      )}
      <Relations item={item} data={data} />
      <Section title={w('argument').plural} icon={w('argument').icon} count={data.arguments.length} action={<LinkButton onClick={() => { if (acts.may('argue', item)) v.compose('argue', { blockId: item.blockId, itemId: item.id }); }}>{t('living.argue.add')}</LinkButton>}>
        {data.arguments.length === 0 ? <EmptyState>{t('living.argue.empty')}</EmptyState> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {([['pro', pro], ['con', con]] as const).map(([side, list]) => (
              <div key={side} className="space-y-1.5">
                <p className={cn('ag-label-default', side === 'pro' ? 'text-yper' : 'text-kata')}>{t(`living.side.${side}`)} {list.length}</p>
                {list.map((a) => {
                  const useful = l.marked('useful', 'argument', a.id);
                  return (
                    <div key={a.id} className="rounded-sm border border-line p-2">
                      <p className="whitespace-pre-wrap break-words ag-reading-help text-ink">{a.body}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 ag-label-meta text-ink-soft">{l.nameOf(a.authorId, data.people)}
                        {a.authorId === l.me ? <LinkButton onClick={() => acts.act.mutate({ method: 'delete', path: `/arguments/${a.id}` })}>{t('living.talk.takeBack')}</LinkButton>
                          : <Button size="sm" variant="ghost" aria-pressed={useful} className={cn('ml-auto', useful && 'bg-sunken')} onClick={() => acts.mark('useful', 'argument', a.id)}>{w('useful').word}{a.usefulCount > 0 && ` ${a.usefulCount}`}</Button>}
                      </p>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

/** What was asked about this one, for whoever is deciding on it. */
const questionsOn = (l: Living, item: Item) => l.items.filter((i) => i.type === 'question' && i.targetId === item.id && i.state !== 'withdrawn');

/** Χάρτης σχέσεων: everything that touches this improvement, each a way in. */
function Relations({ item, data }: { item: Item; data: ItemDetail }) {
  const { l, v } = useL();
  const { t } = useWords();
  const go = (i: Item) => <ItemChip key={i.id} item={i} onClick={() => v.openItem(i.id, { deeper: true })} />;
  const known = (ids: number[]) => ids.map((x) => l.itemById.get(x)).filter((x): x is Item => !!x);
  const against = l.objectionsOn(item.id);
  const rivals = l.itemsOf(item.blockId).filter((i) => i.type === 'improvement' && i.id !== item.id && i.parentId !== item.id && i.id !== item.parentId && ['tovote', 'onballot', 'collect', '3d', 'queued'].includes(i.state));
  const variants = l.items.filter((i) => i.parentId === item.id && i.state !== 'withdrawn');
  const solves = data.solutions.filter((s) => s.improvementId === item.id);
  const asked = questionsOn(l, item);
  const rows: [string, ReactNode[]][] = [
    [t('living.rel.objections'), against.map(go)],
    [t('living.rel.questions'), asked.map((i) => <span key={i.id} className="inline-flex flex-wrap items-center gap-1">{go(i)}<StateChip item={i} /></span>)],
    ...(item.parentId ? [[t('living.rel.parent'), known([item.parentId]).map(go)] as [string, ReactNode[]]] : []),
    [t('living.rel.rivals'), rivals.slice(0, 8).map(go)],
    [t('living.rel.solves'), solves.map((s) => { const o = l.itemById.get(s.objectionId); return o ? <button key={`${s.objectionId}-${s.issueNo}`} type="button" className="ag-reading-help text-ink hover:underline" onClick={() => { v.openItem(o.id, { deeper: true }); }}><span className="ag-number-code text-ag-kind-objection-foreground">{o.code}</span> {o.issues[s.issueNo]}</button> : null; })],
    [t('living.rel.variants'), variants.map(go)],
    ...(item.needs.length ? [[t('living.rel.needs'), known(item.needs).map(go)] as [string, ReactNode[]]] : []),
  ];
  return (
    <div className="space-y-2 rounded-lg bg-sunken p-3">
      <p className="flex items-center gap-1.5 ag-title-card text-ink"><Network className="size-4 text-ink-soft" aria-hidden />{t('living.rel.title')}</p>
      <dl className="space-y-1.5">
        {rows.map(([label, list]) => (
          <div key={label} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] items-start gap-2">
            <dt className="pt-0.5 ag-label-meta text-ink-soft">{label}</dt><dd className="flex flex-wrap gap-1.5 ag-label-meta text-ink-soft">{list.length ? list : t('living.rel.none')}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ObjectionBody({ item, data }: { item: Item; data: ItemDetail }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  const acts = useActs();
  const solved = item.issueStates.filter((s) => s === 'ok').length;
  const asked = questionsOn(l, item);
  const target = item.targetId ? l.itemById.get(item.targetId) : undefined;
  const open = item.state === 'oOpen' || item.state === 'oPart';
  // Made before the 3 days began, or to another wording: it counts in them once its maker says it still stands.
  const confirmable = !!target?.windowEndsAt && item.ownerId === l.me && item.inWindowNo !== target.windowNo && open;
  return (
    <>
      {data.item.body && <p className="whitespace-pre-wrap break-words ag-reading-notice text-ink">{data.item.body}</p>}
      {item.state === 'oMoot' && <Notice tone="lock">{w('oMoot').meaning}</Notice>}
      {confirmable && <Notice tone="pending" action={<Button size="sm" onClick={() => acts.confirm(item)}>{t('living.confirmObjection')}</Button>}>{t('living.confirmObjection.help', { code: target!.code })}</Notice>}
      {open && !!l.rules.objectionBackers && !!target?.windowEndsAt && item.inWindowNo === target.windowNo && item.ownerId !== target.ownerId && (
        <Notice tone={(item.backers ?? 0) >= l.rules.objectionBackers ? 'info' : 'pending'} data-testid="living-backer">{t((item.backers ?? 0) >= l.rules.objectionBackers ? 'living.backer.have' : 'living.backer.need', { code: target.code })}</Notice>
      )}
      <Section title={w('issue').plural} icon={w('issue').icon} action={<span className="ag-label-meta text-ink-soft">{t('living.issues.solved', { n: solved, total: item.issues.length })}</span>}>
        <ul className="space-y-1.5">
          {item.issues.map((text, n) => {
            const s = item.issueStates[n];
            const Icon = s === 'ok' ? CircleCheck : s === 'prop' ? CircleDot : CircleAlert;
            return (
              <li key={n}>
                <button type="button" onClick={() => v.open({ kind: 'issue', id: item.id, no: n })} className="flex min-h-9 w-full items-center gap-2 rounded-sm border border-line px-2.5 py-1.5 text-left hover:bg-paper">
                  <Icon className={cn('size-4 shrink-0', s === 'ok' ? 'text-yper' : s === 'prop' ? 'text-warn' : 'text-kata')} aria-hidden />
                  <span className="min-w-0 flex-1 ag-reading-help text-ink">{text}</span>
                  <span className={cn('ag-label-meta', s === 'ok' ? 'text-yper' : s === 'prop' ? 'text-warn' : 'text-kata')}>{t(`living.issue.${s}`)}</span><ChevronRight className="size-4 text-ink-faint" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="ag-reading-help text-ink-soft">{t('living.issues.note')}</p>
      </Section>
      {asked.length > 0 && <Section title={w('question').plural} icon={w('question').icon} count={asked.length}><span className="flex flex-wrap gap-1.5">{asked.map((i) => <ItemChip key={i.id} item={i} onClick={() => v.openItem(i.id, { deeper: true })} />)}</span></Section>}
      {open && (
        <Box title={t('living.strongAt', { n: item.limit })}>
          <SupportBar value={item.supportCount} max={item.limit} />
          <p className="ag-reading-help text-ink-soft">{t(item.strong ? 'living.strong.yes' : 'living.strong.no', { n: item.limit - item.supportCount })}</p>
          <SupportButton item={item} />
        </Box>
      )}
    </>
  );
}

export function IssueView({ id, no }: { id: number; no: number }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  const acts = useActs();
  const item = l.itemById.get(id);
  const { data } = useItemDetail(l.id, id);
  if (!item) return null;
  const by = data?.solutions.filter((s) => s.objectionId === id && s.issueNo === no).map((s) => l.itemById.get(s.improvementId)).filter((x): x is Item => !!x) ?? [];
  return (
    <div className="space-y-3">
      <div className="space-y-1"><h3 className="ag-title-panel text-ink">{item.issues[no]}</h3><p className="ag-label-meta text-ink-soft">{t('living.issue.of')} <LinkButton onClick={v.back}>{item.code}</LinkButton> · {titleOf(item)}</p></div>
      <Section title={t('living.issue.solvers')} count={by.length}>
        {by.length === 0 ? <EmptyState>{t('living.issue.none')}</EmptyState> : by.map((i) => (
          <button key={i.id} type="button" onClick={() => v.openItem(i.id, { deeper: true })} className="flex w-full flex-wrap items-center gap-2 rounded-sm border border-line p-2.5 text-left hover:bg-paper"><ItemChip item={i} /><StateChip item={i} /><span className="w-full ag-title-card text-ink">{titleOf(i)}</span></button>
        ))}
        {item.blockId && <Button size="sm" variant="outline" title={w('solveIt').meaning} onClick={() => { if (acts.may('improve')) v.compose('improve', { blockId: item.blockId, solves: [{ objectionId: id, issueNo: no }] }); }}><PencilLine aria-hidden />{w('solveIt').word}</Button>}
        <p className="ag-reading-help text-ink-soft">{t('living.issues.note')}</p>
      </Section>
    </div>
  );
}

function QuestionBody({ item, data }: { item: Item; data: ItemDetail }) {
  const { l, v } = useL();
  const { t, w } = useWords();
  const acts = useActs();
  const on = l.marked('metoo', 'item', item.id);
  const mine = item.ownerId === l.me;
  const Hand = w('metoo').icon;
  return (
    <>
      {data.item.quote && <blockquote className="border-l-[3px] border-line-strong pl-3 ag-reading-help text-ink-soft">{data.item.quote}</blockquote>}
      <p className="whitespace-pre-wrap break-words ag-reading-notice text-ink">{data.item.body}</p>
      {item.state !== 'qDone' && item.state !== 'withdrawn' && (
        <Box title={t('living.metoo.title')} icon={<Users className="size-4 text-ink-soft" aria-hidden />}>
          <SupportBar value={item.metooCount} max={item.limit} />
          <p className="ag-reading-help text-ink-soft">{t(item.metooCount >= item.limit ? (item.answerCount ? 'living.metoo.met' : 'living.metoo.must') : 'living.metoo.help', { n: item.limit, count: item.metooCount })}</p>
          {!mine && <Button variant="outline" aria-pressed={on} className={cn(on && 'border-ag-kind-question-foreground bg-ag-kind-question-background text-ag-kind-question-foreground')} onClick={() => acts.mark('metoo', 'item', item.id, item)}><Hand aria-hidden />{w('metoo').word}</Button>}
        </Box>
      )}
      <Section title={w('answer').plural} icon={w('answer').icon} count={item.answerCount}>
        <Talk on={{ itemId: item.id }} answersOnly empty={t('living.answers.empty')} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { if (acts.may('answer', item)) v.compose('answer', { blockId: item.blockId, itemId: item.id }); }}><Reply aria-hidden />{t('living.answer')}</Button>
          {mine && item.state === 'qAns' && <Button size="sm" onClick={() => acts.solved(item)}><CircleCheck aria-hidden />{t('living.solved')}</Button>}
        </div>
      </Section>
    </>
  );
}

function Opinions({ item, data }: { item: Item; data: ItemDetail }) {
  const { l } = useL();
  const { t, w } = useWords();
  const acts = useActs();
  const [reason, setReason, reasonSent] = useNote(l.id, `opinion-${item.id}`, data.opinion?.reason ?? '');
  const say = (stance: Stance) => acts.opinion(item, stance, reason, reasonSent);
  const stance = l.opinionOn.get(item.id);
  const closed = !!l.why('opinion', item);
  return (
    <Section title={w('opinion').word} icon={w('opinion').icon}>
      {!closed && (
        <>
          <div role="group" aria-label={w('opinion').word} className="flex flex-wrap gap-1.5">
            {FACES.map((f) => <Button key={f.stance} variant="outline" aria-pressed={stance === f.stance} className={cn(stance === f.stance && 'border-ag-zone-talk-foreground bg-ag-zone-talk-background text-ag-zone-talk-foreground')} onClick={() => say(f.stance)}><f.icon aria-hidden />{t(f.label)}</Button>)}
          </div>
          {stance && (
            <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); say(stance); }}>
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={t('living.opinion.why')} aria-label={t('living.opinion.why')} className="flex-1" /><Button type="submit" variant="outline" disabled={reason.trim() === (data.opinion?.reason ?? '')}>{t('living.write.save')}</Button>
            </form>
          )}
        </>
      )}
      <p className="ag-reading-help text-ink-soft">{t(stance ? 'living.opinion.note' : 'living.opinion.first')}</p>
      {data.opinions?.map((o) => { const f = FACES.find((x) => x.stance === o.stance)!; return <p key={o.userId} className="flex items-start gap-1.5 ag-reading-help text-ink"><f.icon className="mt-px size-4 shrink-0 text-ink-soft" aria-label={t(f.label)} /><span><span className="ag-title-author">{l.nameOf(o.userId, data.people)}</span> {o.reason}</span></p>; })}
    </Section>
  );
}

export function SourceList({ sources, people, onAdd }: { sources: Source[]; people?: People; onAdd: () => void }) {
  const { l } = useL();
  const { t, w } = useWords();
  const acts = useActs();
  const [challenging, setChallenging] = useState<number | null>(null);
  return (
    <Section title={w('source').plural} icon={w('source').icon} count={sources.length} action={<LinkButton onClick={() => { if (acts.may('source')) onAdd(); }}>{t('living.source.add')}</LinkButton>}>
      {sources.map((s) => {
        const url = safeUrl(s.url);
        return (
          <article key={s.id} className="space-y-1 rounded-sm border border-line border-l-[3px] border-l-ag-kind-source-foreground p-2.5">
            <p className="flex flex-wrap items-baseline gap-x-2"><span className="ag-number-code text-ag-kind-source-foreground">{s.code}</span>
              {url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all ag-title-card text-kyanos underline-offset-2 hover:underline">{s.title}<ExternalLink className="size-3.5 shrink-0" aria-hidden /></a> : <span className="ag-title-card text-ink">{s.title}</span>}</p>
            {s.note && <p className="whitespace-pre-wrap break-words ag-reading-help text-ink">{s.note}</p>}
            {s.challenges.map((c) => <p key={c.userId} className="flex items-start gap-1.5 ag-reading-help text-kata"><Flag className="mt-0.5 size-3.5 shrink-0" aria-hidden /><span>{l.nameOf(c.userId, people)}: {c.reason}</span></p>)}
            <p className="flex flex-wrap items-center gap-2 ag-label-meta text-ink-soft">{l.nameOf(s.addedBy, people)}
              {s.addedBy === l.me ? <LinkButton onClick={() => acts.act.mutate({ method: 'delete', path: `/sources/${s.id}` })}>{t('living.talk.takeBack')}</LinkButton>
                : !s.challenges.some((c) => c.userId === l.me) && <LinkButton onClick={() => { setChallenging(challenging === s.id ? null : s.id); }} aria-expanded={challenging === s.id}>{w('dispute').word}</LinkButton>}</p>
            {challenging === s.id && (
              <Challenge source={s.id} onSent={() => setChallenging(null)} />
            )}
          </article>
        );
      })}
      {sources.length === 0 && <EmptyState>{t('living.source.empty')}</EmptyState>}
    </Section>
  );
}

function Challenge({ source, onSent }: { source: number; onSent: () => void }) {
  const { l } = useL();
  const { t } = useWords();
  const acts = useActs();
  const [reason, setReason, sent] = useNote(l.id, `source-${source}`);
  return (
    <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (acts.may('source')) acts.act.mutateAsync({ path: `/sources/${source}/challenge`, body: { reason } }).then(() => { sent(); onSent(); }, () => { /* said by useAct; the words stay */ }); }}>
      <Textarea rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={t('living.source.challenge')} placeholder={t('living.source.challenge')} /><Button type="submit" size="sm" disabled={!reason.trim() || acts.act.isPending}>{t('living.write.publish')}</Button>
    </form>
  );
}

/** Its own history: every wording and what happened to it. */
function Story({ item, data }: { item: Pick<Item, 'type'>; data: ItemDetail }) {
  const { l } = useL();
  const { t, dateTime } = useWords();
  const words = useEventWords();
  const revisions = data.revisions;
  return (
    <details className="rounded-sm border border-line">
      <summary className="min-h-8 cursor-pointer px-3 py-2 ag-label-default text-ink">{t('living.open.history')}</summary>
      <div className="space-y-2 px-3 pb-3">
        {revisions.length > 1 && item.type === 'improvement' && revisions.slice(0, -1).map((r, n) => (
          <p key={`${r.rev}-${r.why}`} className="ag-reading-help text-ink"><span className="ag-label-meta text-ink-faint">{dateTime(r.createdAt)} · {t(`living.rev.${r.why}`)}</span><br />{r.text !== null && revisions[n + 1].text !== null && <Diff from={revisions[n + 1].text!} to={r.text} />}</p>
        ))}
        <ul className="space-y-1">{data.events.map((e) => <li key={e.id} className="ag-reading-help text-ink"><span className="ag-label-meta text-ink-faint">{dateTime(e.createdAt)}</span> {words(e, data.people)}</li>)}</ul>
        <p className="ag-label-meta text-ink-faint">{l.versionText}</p>
      </div>
    </details>
  );
}
