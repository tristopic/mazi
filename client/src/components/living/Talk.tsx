/** Συζήτηση: comments as a tree of three levels, newest conversation first. */
import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { CornerDownRight, Ellipsis, PencilLine, Reply, ThumbsUp, TriangleAlert, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/agora/primitives';
import { fetchTalk, talkKey, type Comment, type People } from './api';
import { useActs } from './acts';
import { Composer } from './Composer';
import { useL, useWords } from './parts';

export function useTalk(id: number, on: { itemId?: number; blockId?: number }) {
  return useInfiniteQuery({
    queryKey: talkKey(id, on), queryFn: ({ pageParam }) => fetchTalk(id, on, pageParam), initialPageParam: null as number | null, getNextPageParam: (p) => p.next, staleTime: 10_000,
  });
}

export function Talk({ on, answersOnly, empty }: { on: { itemId?: number; blockId?: number }; answersOnly?: boolean; empty?: string }) {
  const { l } = useL();
  const { t } = useWords();
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage, isLoading } = useTalk(l.id, on);
  const { roots, under, people } = useMemo(() => {
    const all = data?.pages.flatMap((p) => p.comments) ?? [];
    const children = new Map<number, Comment[]>();
    for (const c of all) if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
    return { roots: all.filter((c) => !c.parentId && (answersOnly === undefined || (c.kind === 'answer') === answersOnly)), under: children, people: Object.assign({}, ...(data?.pages.map((p) => p.people) ?? [])) as People };
  }, [data, answersOnly]);
  if (isLoading) return <p className="ag-reading-help text-ink-soft" role="status">{t('living.loading')}</p>;
  // What was taken back and has no replies left leaves nothing to show.
  const shown = roots.filter((c) => c.body !== null || (under.get(c.id) ?? []).length > 0);
  if (shown.length === 0) return <EmptyState>{empty ?? t('living.talk.empty')}</EmptyState>;
  return (
    <div className="space-y-2">
      <ul className="space-y-2">{shown.map((c) => <CommentView key={c.id} c={c} under={under} people={people} />)}</ul>
      {hasNextPage && <Button size="sm" variant="outline" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>{t('living.talk.older')}</Button>}
    </div>
  );
}

function CommentView({ c, under, people }: { c: Comment; under: Map<number, Comment[]>; people: People }) {
  const { l, v } = useL();
  const { t, w, dateTime } = useWords();
  const acts = useActs();
  const replies = under.get(c.id) ?? [];
  const useful = l.marked('useful', 'comment', c.id);
  const own = c.authorId === l.me;
  const [all, setAll] = useState(false);
  const canImprove = !!c.blockId && !l.why('improve');
  const canObject = !!c.blockId && (!c.itemId || l.itemById.get(c.itemId)?.type === 'improvement') && !l.why('object', c.itemId ? l.itemById.get(c.itemId) : undefined);
  const replying = v.draft?.intent === 'write' && v.draft.parentId === c.id;
  const target = c.itemId ? l.itemById.get(c.itemId) : undefined;
  return (
    <li className={cn(c.depth === 1 ? 'rounded-sm border border-line bg-surface p-2.5' : 'border-l-2 border-line pl-2.5')} id={`comment-${c.id}`}>
      <p className="flex flex-wrap items-baseline gap-x-2">
        {c.depth > 1 && <CornerDownRight className="size-3.5 self-center text-ink-faint" aria-hidden />}
        <span className="ag-title-author text-ink">{l.nameOf(c.authorId, people)}</span>
        <span className="ag-label-meta text-ink-faint">{dateTime(c.createdAt)}</span>
        <span className="ml-auto ag-number-code text-ink-faint">{c.code}</span>
      </p>
      <p className={cn('mt-0.5 whitespace-pre-wrap break-words ag-reading-comment', c.body === null ? 'italic text-ink-faint' : 'text-ink')}>{c.body ?? t('living.talk.withdrawn')}</p>
      {c.body !== null && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1">
          <Button size="sm" variant="ghost" onClick={() => { if (acts.may('comment')) v.compose('write', { blockId: c.blockId, itemId: c.itemId, parentId: c.id }); }}><Reply aria-hidden />{t('living.talk.reply')}</Button>
          {!own && <Button size="sm" variant="ghost" aria-pressed={useful} className={cn(useful && 'bg-sunken')} title={w('useful').meaning} onClick={() => acts.mark('useful', 'comment', c.id)}><ThumbsUp aria-hidden />{w('useful').word}{c.usefulCount > 0 && ` ${c.usefulCount}`}</Button>}
          {own && c.usefulCount > 0 && <span className="px-1.5 ag-label-meta text-ink-soft">{w('useful').word} {c.usefulCount}</span>}
          {(!v.simple || all) && canImprove && (
            <Button size="sm" variant="ghost" title={w('toImprovement').meaning} onClick={() => v.compose('improve', { blockId: c.blockId, body: c.body!, from: c.code })}><PencilLine aria-hidden />{w('toImprovement').word}</Button>
          )}
          {(!v.simple || all) && canObject && (
            <Button size="sm" variant="ghost" title={w('toObjection').meaning} onClick={() => v.compose('object', { blockId: c.blockId, itemId: target?.id ?? null, body: c.body!, from: c.code })}><TriangleAlert aria-hidden />{w('toObjection').word}</Button>
          )}
          {v.simple && !all && (canImprove || canObject) && <Button size="sm" variant="ghost" aria-label={t('living.moreActs', { list: [canImprove && w('toImprovement').word, canObject && w('toObjection').word].filter(Boolean).join(', ') })} onClick={() => setAll(true)}><Ellipsis aria-hidden /></Button>}
          {own && <Button size="sm" variant="ghost" onClick={() => acts.act.mutate({ method: 'delete', path: `/comments/${c.id}` })}><Undo2 aria-hidden />{t('living.talk.takeBack')}</Button>}
        </div>
      )}
      {replying && <Composer key={v.draftNo} className="mt-2" />}
      {replies.length > 0 && <ul className="mt-2 space-y-2">{replies.map((r) => <CommentView key={r.id} c={r} under={under} people={people} />)}</ul>}
    </li>
  );
}
