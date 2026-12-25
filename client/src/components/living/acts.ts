/** Acts that need a look at the contribution first, or that the console, the cards and the details all offer. */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { reasonWords, type Act, type Refusal } from '@shared/living';
import { useAct, type Item, type ItemDetail, type MarkKind, type Stance } from './api';
import { useL, useWords } from './parts';
import type { Intent } from './view';

/** Every act a member can do from more than one place. Refusals are said before anything is sent. */
export function useActs() {
  const { l, v } = useL();
  const { t, lang } = useWords();
  const client = useQueryClient();
  const { toast } = useToast();
  const act = useAct(l.id);

  /** True when it may be done; otherwise says why not. */
  const may = useCallback((what: Act, item?: Item | null): boolean => {
    const no = l.me === null ? 'signIn' : l.why(what, item);
    if (!no) return true;
    toast({ title: t('living.notNow'), description: no === 'signIn' ? t('living.signIn') : reasonWords(no, lang) });
    return false;
  }, [l, lang, t, toast]);
  const reason = (what: Act, item?: Item | null): string => {
    const no: Refusal | 'signIn' = l.me === null ? 'signIn' : l.why(what, item);
    return no === '' ? '' : no === 'signIn' ? t('living.signIn') : reasonWords(no, lang);
  };

  /** Start writing from an existing contribution: a variant, an edit, an adaptation. */
  const composeFrom = useCallback(async (intent: Extract<Intent, 'vary' | 'adapt' | 'edit'>, item: Item) => {
    const detail = await client.fetchQuery<ItemDetail>({ queryKey: ['living', l.id, 'item', item.id], queryFn: async () => (await api.get<ItemDetail>(`/api/deliberations/${l.id}/items/${item.id}`)).data, staleTime: 10_000 });
    const { text, title, body } = detail.item;
    v.compose(intent, { blockId: item.blockId, itemId: item.id, text: text ?? '', ...(intent === 'vary' ? { path: 'vote' as const } : { title: title ?? '', body }) });
  }, [client, l.id, v]);

  return {
    act, may, reason, composeFrom,
    // With the version that was on the screen: a support is for those words and no others.
    support: (item: Item) => { if (may(l.supports.has(item.id) ? 'unsupport' : 'support', item)) act.mutate({ path: `/items/${item.id}/support`, body: { on: !l.supports.has(item.id), rev: item.rev } }); },
    withdraw: (item: Item) => { if (may('withdraw', item) && window.confirm(t('living.confirm.withdraw', { code: item.code }))) act.mutate({ path: `/items/${item.id}/withdraw`, done: t('living.done.withdrawn') }); },
    adopt: (item: Item) => { if (may('adopt', item)) act.mutate({ path: `/items/${item.id}/adopt`, done: t('living.done.adopted', { code: item.code }) }); },
    confirm: (item: Item) => act.mutate({ path: `/items/${item.id}/confirm`, done: t('living.done.confirmed') }),
    solved: (item: Item) => { if (may('solve', item)) act.mutate({ path: `/items/${item.id}/solved`, done: t('living.done.solved') }); },
    opinion: (item: Item, stance: Stance, reasonText = '', sent?: () => void) => { if (may('opinion', item)) act.mutateAsync({ path: `/items/${item.id}/opinion`, body: { stance, reason: reasonText } }).then(() => sent?.(), () => { /* said by useAct */ }); },
    mark: (kind: MarkKind, target: 'item' | 'comment' | 'argument', targetId: number, item?: Item | null) => {
      if (kind === 'metoo' ? !may('metoo', item) : !may('comment')) return;
      act.mutate({ path: '/marks', body: { kind, target, targetId, on: !l.marked(kind, target, targetId) } });
    },
  };
}
