/**
 * What the living-text page asks of the server and what it does there.
 *
 * One overview holds the whole page (text, counters, steps, ballot) and is
 * asked for again while the page is open; the details of one contribution, a
 * conversation or the history are fetched when they are opened.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/hooks/use-translation';
import {
  why, type Act, type ChangeBallot, type ChangeResult, type Clock, type FinalBallot, type FinalResult, type IssueState, type ItemState, type ItemType,
  type LivingRules, type Path, type Phase, type QuestionCount, type Refusal, type Viewer,
} from '@shared/living';

export interface Person { name: string; username: string; avatar: string | null }
export type People = Record<number, Person>;

export interface Block { id: number; kind: 'title' | 'chapter' | 'article' | 'heading' | 'text'; code: string | null; article: string | null; marker: string | null; text: string; rev: number }

export interface Item {
  id: number; type: ItemType; code: string; blockId: number | null; targetId: number | null; parentId: number | null; authorId: number; ownerId: number; path: Path;
  title: string | null; excerpt: string; supportCount: number; metooCount: number; answerCount: number; commentCount: number; issues: string[]; needs: number[];
  /** Members behind an objection besides its maker. */
  backers?: number; seatedAt?: string | null;
  windowNo: number; windowEndsAt: string | null; divertedAt: string | null; inWindowNo: number | null; needsRebaseSince: string | null; withdrawnAt: string | null; mergedAt: string | null;
  outcome: 'won' | 'lost' | null; solvedAt: string | null; createdAt: string; rev: number;
  state: ItemState; limit: number; issueStates: IssueState[]; strong: boolean; objections: number;
}

export interface BoxCheck { at: string; ok: boolean; enough: boolean; ballots: number; signatures: number; chain: boolean; recount: boolean }

export interface Election {
  no: number; kind: 'change' | 'final'; cycle: number; ballot: ChangeBallot | FinalBallot; eligible: number; membersUntil: string; opensAt: string; closesAt: string; closedAt: string | null;
  result: { questions: QuestionCount[]; ballots: number; invalid: number; issued?: number; box?: BoxCheck; change?: ChangeResult; final?: FinalResult } | null;
  cast: number | null; mayVote: boolean;
}
export interface Check { id: number; userId: number; dueAt: string; doneAt: string | null; replacedAt: string | null; verdict: 'ok' | 'problem' | null; note: string | null }
export interface Flag { id: number; kind: 'conflict' | 'dispute'; authorId: number; blockA: string | null; blockB: string | null; reason: string; status: 'open' | 'confirmed' | 'rejected'; answer: string | null; supports?: number }
export type Stance = 'pos' | 'neu' | 'neg';
export type MarkKind = 'metoo' | 'useful' | 'follow' | 'save' | 'agree';

export interface Overview {
  proposalId: number; communityId: number; step: number; cycle: number; rules: LivingRules; testPace: boolean;
  openedAt: string | null; tidyAt: string | null; quietAt: string | null; freezeAt: string | null; lockAt: string | null; lockedAt: string | null; stepDueAt: string | null;
  outcome: 'new' | 'fast' | 'none' | 'reject' | 'withdrawn' | 'kept' | null; closedAt: string | null; phase: Phase; version: { major: number; minor: number };
  /** What an earlier round adopted: in force while this one runs. */
  kept?: { electionNo: number; option: 'fast' | 'none'; major: number; minor: number; at: string } | null;
  blocks: Block[]; items: Item[]; talkCounts: Record<number, number>;
  versions: { major: number; minor: number; cycle: number; kind: 'published' | 'fast' | 'ballot' | 'conflict' | 'final'; itemId: number | null; textHash: string; createdAt: string }[];
  elections: Election[]; review: { checks: Check[]; flags: Flag[] } | null;
  /** The confirmed inconsistencies the running final ballot asks about, from a server that sends them. */
  conflicts?: Flag[];
  viewer: {
    id: number | null; member: boolean; supports: { itemId: number; rev: number }[]; marks: { kind: MarkKind; target: 'item' | 'comment' | 'argument' | 'flag'; targetId: number }[];
    opinions: { itemId: number; stance: Stance }[]; checks: { electionNo: number; doneAt: string | null; replacedAt: string | null; dueAt: string }[];
  };
  people: People;
}

export interface LivingEvent { id: number; type: string; actorId: number | null; itemId: number | null; blockId: number | null; data: Record<string, any>; createdAt: string }
export interface Source { id: number; code: string; blockId: number | null; itemId: number | null; title: string; url: string | null; note: string | null; addedBy: number; challenges: { userId: number; reason: string; createdAt: string }[]; createdAt: string }
export interface Argument { id: number; side: 'pro' | 'con'; authorId: number; body: string; usefulCount: number; createdAt: string }
export interface ItemDetail {
  item: { id: number; title: string | null; body: string; quote: string | null; text: string | null; baseRev: number | null; rev: number; cycle: number; type: ItemType; code: string; parentId: number | null; authorId: number; createdAt: string };
  base: { rev: number; text: string } | null;
  solutions: { objectionId: number; issueNo: number; improvementId: number }[];
  revisions: { rev: number; text: string | null; body: string; why: 'made' | 'edited' | 'carried' | 'adapted' | 'adopted'; createdAt: string }[];
  arguments: Argument[]; sources: Source[]; events: LivingEvent[];
  opinion: { stance: Stance; reason: string } | null; opinions: { userId: number; stance: Stance; reason: string }[] | null; people: People;
}
export interface SectionDetail { revisions: { rev: number; text: string; major: number; minor: number; itemId: number | null; createdAt: string }[]; sources: Source[]; events: LivingEvent[]; people: People }
export interface Comment { id: number; code: string; itemId: number | null; blockId: number | null; parentId: number | null; depth: number; kind: 'comment' | 'answer'; authorId: number; body: string | null; usefulCount: number; createdAt: string }

const base = (id: number) => `/api/deliberations/${id}`;
const key = (id: number, ...rest: unknown[]) => ['living', id, ...rest];
const get = <T,>(url: string) => async () => (await api.get<T>(url)).data;

/** How far this device's clock is from the server's, for each text. Apart from the page itself, so that an answer that says «nothing changed» draws nothing again. */
const offsets = new Map<number, number>();

export function useOverview(id: number) {
  return useQuery({
    queryKey: key(id, 'overview'), staleTime: 5_000,
    // When nothing has changed the browser gives back the page it holds, so
    // the time is read from the answer and not from the page.
    queryFn: async (): Promise<Overview> => {
      const { data: { now, ...page }, headers } = await api.get<Overview & { now: string }>(base(id));
      offsets.set(id, new Date(headers.get('date') ?? now).getTime() - Date.now());
      return page;
    },
    refetchInterval: (q) => (q.state.data?.closedAt ? false : q.state.data?.testPace ? 5_000 : 20_000), refetchOnWindowFocus: true,
  });
}
export const useItemDetail = (id: number, itemId: number | null) =>
  useQuery({ queryKey: key(id, 'item', itemId), queryFn: get<ItemDetail>(`${base(id)}/items/${itemId}`), enabled: !!itemId, staleTime: 10_000 });
export const useSection = (id: number, blockId: number | null) =>
  useQuery({ queryKey: key(id, 'section', blockId), queryFn: get<SectionDetail>(`${base(id)}/sections/${blockId}`), enabled: !!blockId, staleTime: 10_000 });
export const useVersionText = (id: number, version: string | null, from?: string) =>
  useQuery({
    queryKey: key(id, 'text', version, from), enabled: !!version, staleTime: Infinity,
    queryFn: get<{ text: string; blocks: (Block & { diff: { op: 'same' | 'add' | 'del'; text: string }[] | null })[] }>(`${base(id)}/text/${version}${from ? `?from=${from}` : ''}`),
  });
export const talkKey = (id: number, on: { itemId?: number; blockId?: number }) => key(id, 'talk', on.itemId ?? null, on.blockId ?? null);
export const fetchTalk = (id: number, on: { itemId?: number; blockId?: number }, before?: number | null) => {
  const q = new URLSearchParams();
  if (on.itemId) q.set('itemId', String(on.itemId)); else if (on.blockId) q.set('blockId', String(on.blockId));
  if (before) q.set('before', String(before));
  return get<{ comments: Comment[]; next: number | null; people: People }>(`${base(id)}/talk?${q}`)();
};
export const historyKey = (id: number) => key(id, 'history');
export const fetchHistory = (id: number, before?: number | null) => get<{ events: LivingEvent[]; next: number | null; people: People }>(`${base(id)}/history${before ? `?before=${before}` : ''}`)();

const onlineNow = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const onlineChanges = (tell: () => void) => { window.addEventListener('online', tell); window.addEventListener('offline', tell); return () => { window.removeEventListener('online', tell); window.removeEventListener('offline', tell); }; };
/** Whether this device has a connection at all. */
export const useOnline = () => useSyncExternalStore(onlineChanges, onlineNow, () => true);

export interface ActRequest { path: string; body?: unknown; method?: 'post' | 'patch' | 'delete'; done?: string }

/** Any act: sends it, says what happened, and brings the page up to date whether it was accepted or refused. */
export function useAct(id: number) {
  const client = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: async ({ path, body, method = 'post' }: ActRequest) => {
      const url = `${base(id)}${path}`;
      return (await (method === 'delete' ? api.delete<any>(url) : api[method]<any>(url, body ?? {}))).data;
    },
    // Without a connection it waits here and is sent when one returns: say so, or it looks stuck.
    onMutate: () => { if (!onlineNow()) toast({ title: t('living.offline.waits') }); },
    onSuccess: (_, { done }) => { if (done) toast({ title: done }); },
    onError: (e) => {
      // A dropped connection says so; a refusal comes with its reason.
      toast({ variant: 'destructive', title: t('living.notDone'), description: e instanceof ApiError ? e.message : t('living.offline') });
    },
    onSettled: () => client.invalidateQueries({ queryKey: key(id) }),
  });
}

// ─── What the page works out from the overview ───────────────────────────

const at = (d: string | null) => (d ? new Date(d) : null);

export interface Living extends Overview {
  id: number;
  me: number | null;
  /** The server's time now: this device's clock may be wrong. */
  clock: () => Date;
  itemById: Map<number, Item>;
  itemByCode: Map<string, Item>;
  blockById: Map<number, Block>;
  sections: Block[];
  itemsOf: (blockId: number | null) => Item[];
  objectionsOn: (itemId: number) => Item[];
  supports: Set<number>;
  /** Supported once, in words that have changed since: that support no longer counts. */
  supportedBefore: Set<number>;
  opinionOn: Map<number, Stance>;
  marked: (kind: MarkKind, target: 'item' | 'comment' | 'argument' | 'flag', id: number) => boolean;
  /** Why an act is not possible now, '' when it is. The server asks the same function. */
  why: (act: Act, item?: Item | null) => Refusal;
  election: Election | null;
  nameOf: (id: number | null | undefined, extra?: People) => string;
  versionText: string;
}

export function useLiving(id: number): { data: Living | undefined; error: Error | null; isLoading: boolean; refetch: () => void } {
  const { data: o, error, isLoading, refetch } = useOverview(id);
  const data = useMemo<Living | undefined>(() => {
    if (!o) return undefined;
    const clock = () => new Date(Date.now() + (offsets.get(id) ?? 0));
    const me = o.viewer.id;
    const byBlock = new Map<number | null, Item[]>();
    const against = new Map<number, Item[]>();
    for (const i of o.items) {
      byBlock.set(i.blockId, [...(byBlock.get(i.blockId) ?? []), i]);
      if (i.type === 'objection' && i.targetId && !i.withdrawnAt) against.set(i.targetId, [...(against.get(i.targetId) ?? []), i]);
    }
    const itemById = new Map(o.items.map((i) => [i.id, i]));
    const supports = new Set(o.viewer.supports.filter((s) => itemById.get(s.itemId)?.rev === s.rev).map((s) => s.itemId));
    const supportedBefore = new Set(o.viewer.supports.map((s) => s.itemId).filter((x) => itemById.has(x) && !supports.has(x)));
    const marks = new Set(o.viewer.marks.map((m) => `${m.kind}/${m.target}/${m.targetId}`));
    const openObjections = o.items.filter((i) => i.type === 'objection' && i.ownerId === me && (i.state === 'oOpen' || i.state === 'oPart')).length;
    const openImprovements = o.items.filter((i) => i.type === 'improvement' && i.ownerId === me && !i.withdrawnAt && !i.mergedAt && !i.outcome).length;
    const openQuestions = o.items.filter((i) => i.type === 'question' && i.ownerId === me && !i.withdrawnAt && !i.solvedAt && i.answerCount === 0).length;
    const inWindow = (it: Item) => { const on = it.type === 'objection' && it.targetId ? itemById.get(it.targetId) : undefined; return !!on?.windowEndsAt && it.inWindowNo === on.windowNo; };
    const viewerOf = (it?: Item | null): Viewer => ({
      member: o.viewer.member, isMaker: !!it && it.ownerId === me, supports: !!it && supports.has(it.id),
      objects: !!it && (against.get(it.id) ?? []).some((x) => x.ownerId === me), openObjections, openImprovements, openQuestions,
    });
    return {
      ...o, id, me, clock, itemById, itemByCode: new Map(o.items.map((i) => [i.code, i])), blockById: new Map(o.blocks.map((b) => [b.id, b])),
      sections: o.blocks.filter((b) => b.code), itemsOf: (b) => byBlock.get(b) ?? [], objectionsOn: (i) => against.get(i) ?? [],
      supports, supportedBefore, opinionOn: new Map(o.viewer.opinions.map((x) => [x.itemId, x.stance])), marked: (k, target, x) => marks.has(`${k}/${target}/${x}`),
      why: (act, it) => why(
        act, { step: o.step, now: clock(), quietAt: at(o.quietAt), freezeAt: at(o.freezeAt), lockAt: at(o.lockAt) } satisfies Clock, viewerOf(it),
        it ? { type: it.type, state: it.state, withdrawnAt: at(it.withdrawnAt), inWindow: inWindow(it) } : null, o.rules, !!o.closedAt,
      ),
      election: o.elections[o.elections.length - 1] ?? null,
      nameOf: (x, extra) => { const p = x ? extra?.[x] ?? o.people[x] : undefined; return p?.name || p?.username || '—'; },
      versionText: `v${o.version.major}.${o.version.minor}`,
    };
  }, [o, id]);
  return { data, error: error as Error | null, isLoading, refetch };
}

