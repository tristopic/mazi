/**
 * Proposal Detail Page — Full workspace with tabs:
 * Overview, Debate, Amendments, Sortition, Votes
 * 
 * Integrates: NextActionPanel, DebatePanel, AmendmentsPanel,
 * SortitionPanel, VotePanel
 */

import { ReadableText } from '@/components/proposal/ReadableText';
import { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { AuthorDelete } from '@/components/living/AuthorDelete';
import { LivingWorkspace } from '@/components/living/LivingWorkspace';
import { useCommunityMembership } from '@/hooks/use-community-membership';
import { CommunityJoinAction } from '@/components/community/CommunityJoinAction';
import { type ProposalActionTarget } from '@/components/proposal/NextActionPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MessageSquare, FileText, Trash2, Mic, Pencil, Loader2, ChevronDown, Check, Map as MapIcon, Pilcrow, PencilLine, SquareCheck, BarChart3, Sparkles } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { Input } from '@/components/ui/input';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import AppShell from '@/components/layout/AppShell';
import ShareButton from '@/components/ShareButton';
import NextActionPanel from '@/components/proposal/NextActionPanel';
import { DebatePanel } from '@/components/debate/DebatePanel';
import { AmendmentsPanel } from '@/components/proposal/AmendmentsPanel';
import { SortitionPanel } from '@/components/proposal/SortitionPanel';
import { MediaStudioPanel } from '@/components/proposal/MediaStudioPanel';
import { ProposalMediaPreview } from '@/components/proposal/ProposalMediaPreview';
import VotePanel, { type VoteResults } from '@/components/voting/VotePanel';
import StatusBadge from '@/components/proposal/StatusBadge';
import { useTranslation } from '@/hooks/use-translation';
import { AIValidationBadge } from '@/components/proposal/AIValidationBadge';
import { kindAllowsDeliberation, kindCollectsOptions, proposalKindOf } from '@shared/proposal-kinds';
import { articleSectionsFor } from '@shared/statute-articles';
import { OptionCollectionPanel } from '@/components/proposal/OptionCollectionPanel';
import { textArticles } from '@/components/proposal/ReadableText';
import { cn } from '@/lib/utils';
import { Notice } from '@/components/agora/primitives';
import { ZoneTab, type Zone } from '@/components/agora/cards';
import { Column, ColumnSwitch, ConsoleBar, ConsoleGroup, MapRow, PathBar, StatusBar, type ColumnKey } from '@/components/agora/deliberation';

interface Proposal {
  id: number;
  question: string;
  solution: string;
  status: string;
  authorId: number;
  authorName?: string | null;
  authorUsername?: string | null;
  communityId: number;
  communityName?: string;
  createdAt: string;
  llmScore?: string | null;
  llmFeedback?: string | null;
  llmValidationRound?: number | null;
  finalText?: string | null;
  category?: string;
  /** 'anonymous' (default for new proposals) | 'pseudonymous' (transparent ratification) */
  votingMode?: string;
  /** 'deliberation' (amendments + final_review) | 'vote' (straight to ballot) */
  track?: string;
  /** 'decision' | 'statute' | 'election' | 'poll' — see shared/proposal-kinds.ts */
  kind?: string;
}

interface FinalReviewData {
  proposalId: number;
  status: string;
  /** Rejected amendments that members support: questions of the vote. */
  asked?: { id: number; text: string }[];
  /** Whether this community and this installation write with AI. */
  mayRefine?: boolean;
  finalText: string;
  ballotOptions: Array<{ id: string; label: string }> | null;
  alternatives: Array<{ id: number; optionId: string; text: string }>;
  authorAcceptedFinalAt?: string | null;
  authorRefineInstruction?: string | null;
}

export default function ProposalDetailPage() {
  const [location, setLocation] = useLocation();
  const proposalId = location.split('/').pop();
  const { t, locale } = useTranslation();
  const search = useSearch();
  const { user } = useAuth();
  const { toast } = useToast();

  const [proposal, setProposal] = useState<Proposal | null>(null);
  const membership = useCommunityMembership(proposal?.communityId ?? 0);
  const [loadError, setLoadError] = useState<number | null>(null);
  const [participationTab, setParticipationTab] = useState(() => new URLSearchParams(window.location.search).get('tab') === 'media' ? 'media' : 'debate');
  // The details column's zone (v4): Πρόταση holds what changes or judges the
  // text (amendments, the ballot), Συζήτηση what we say (threads, media).
  // ?tab=amendments opens Πρόταση; ?tab=debate and ?tab=media open Συζήτηση.
  const [zone, setZone] = useState<Zone>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'debate' || tab === 'media' ? 'talk' : 'proposal';
  });
  // On a phone one column shows at a time (Εναλλαγή στηλών).
  const [column, setColumn] = useState<ColumnKey>('text');
  const [selectedPart, setSelectedPart] = useState('text');
  const [hintsSeen, setHintsSeen] = useState<Record<Zone, boolean>>(() => {
    try { return { proposal: false, talk: false, ...JSON.parse(localStorage.getItem('mazi-v4-zone-hints') || '{}') }; } catch { return { proposal: false, talk: false }; }
  });
  const dismissHint = (z: Zone) => {
    const next = { ...hintsSeen, [z]: true };
    setHintsSeen(next);
    try { localStorage.setItem('mazi-v4-zone-hints', JSON.stringify(next)); } catch { /* the hint just returns next visit */ }
  };
  useEffect(() => {
    const tab = new URLSearchParams(search).get('tab');
    if (tab === 'media' || tab === 'amendments' || tab === 'debate') {
      if (tab !== 'amendments') setParticipationTab(tab);
      setZone(tab === 'amendments' ? 'proposal' : 'talk');
    }
    if (tab === 'media' && proposal) window.requestAnimationFrame(() => document.getElementById('proposal-participation')?.scrollIntoView({ block: 'start' }));
  }, [search, proposal?.id]);
  const [finalReview, setFinalReview] = useState<FinalReviewData | null>(null);
  const [finalReviewLoading, setFinalReviewLoading] = useState(false);
  const [acceptingFinal, setAcceptingFinal] = useState(false);
  const [refining, setRefining] = useState(false);
  const [refineInstruction, setRefineInstruction] = useState('');
  const [loading, setLoading] = useState(true);
  const [finalizing, setFinalizing] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [revalidating, setRevalidating] = useState(false);
  const [revalidateError, setRevalidateError] = useState<string | null>(null);
  const [initialSolutionOpen, setInitialSolutionOpen] = useState<boolean | null>(null);
  const [pendingAmendments, setPendingAmendments] = useState(0);
  const [sortitionRevisions, setSortitionRevisions] = useState<
    Array<{ id: number; text: string; authorName: string }>
  >([]);

  useEffect(() => {
    if (!proposalId) return;
    let cancelled = false;
    setLoading(true);
    setProposal(null);
    setFinalReview(null);
    setBallotCount(null);
    setLoadError(null);
    api.get<Proposal>(`/api/proposals/${proposalId}`)
      .then((response) => { if (!cancelled) setProposal(response.data); })
      .catch((error) => { if (!cancelled) setLoadError(error instanceof ApiError ? error.status : 500); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [proposalId]);

  useEffect(() => {
    if (!proposalId) return;
    api
      .get<Array<{ id: number; text: string; authorName: string }>>(
        `/api/proposals/${proposalId}/sortition-amendments`,
      )
      .then((resp) => setSortitionRevisions(resp.data))
      .catch(() => setSortitionRevisions([]));
  }, [proposalId]);

  useEffect(() => {
    setInitialSolutionOpen(null);
  }, [proposalId, proposal?.status]);

  // An amendment the author never judges is dropped by the merge, so the
  // author needs to see the count without opening the tab.
  const userIsProposalAuthor = !!user && !!proposal && user.id === proposal.authorId;
  useEffect(() => {
    if (!proposalId || !userIsProposalAuthor || proposal?.status !== 'community_signal') {
      setPendingAmendments(0);
      return;
    }
    let cancelled = false;
    api.get<Array<{ parentAmendmentId?: number | null; authorDecision?: string | null }>>(
      `/api/proposals/${proposalId}/amendments`,
    )
      .then((resp) => {
        if (cancelled) return;
        setPendingAmendments(
          resp.data.filter((a) => a.parentAmendmentId == null && !a.authorDecision).length,
        );
      })
      .catch(() => { if (!cancelled) setPendingAmendments(0); });
    return () => { cancelled = true; };
  }, [proposalId, userIsProposalAuthor, proposal?.status]);

  // While LLM validation is in flight the proposal sits in 'review' for
  // ~10–15s. Poll every 3s so the page reflects the post-validation status
  // (author_review, voting, or draft) without the user needing to refresh.
  useEffect(() => {
    if (!proposalId || proposal?.status !== 'review') return;
    const interval = setInterval(() => {
      api.get<Proposal>(`/api/proposals/${proposalId}`)
        .then((resp) => setProposal(resp.data))
        .catch(() => { /* transient; next tick will retry */ });
    }, 3000);
    return () => clearInterval(interval);
  }, [proposalId, proposal?.status]);

  // final_review: fetch the AI-merged text and the ballot alternatives.
  // If the endpoint fails we fall back to proposal.finalText for display.
  useEffect(() => {
    if (!proposalId || !kindAllowsDeliberation(proposalKindOf(proposal?.kind))) return;
    if (proposal?.status !== 'final_review' && !(proposal?.status === 'community_signal' && proposal?.track !== 'vote')) return;
    let cancelled = false;
    setFinalReviewLoading(true);
    api.get<FinalReviewData>(`/api/proposals/${proposalId}/final-review`)
      .then((resp) => { if (!cancelled) setFinalReview(resp.data); })
      .catch(() => { if (!cancelled) setFinalReview(null); })
      .finally(() => { if (!cancelled) setFinalReviewLoading(false); });
    return () => { cancelled = true; };
  }, [proposalId, proposal?.status]);

  const handleAcceptFinalReview = async () => {
    if (!proposalId || acceptingFinal) return;
    setAcceptingFinal(true);
    try {
      await api.post(`/api/proposals/${proposalId}/final-review/accept`);
      if (proposal?.status === 'community_signal') {
        const fr = await api.get<FinalReviewData>(`/api/proposals/${proposalId}/final-review`);
        setFinalReview(fr.data);
        return;
      }
      const resp = await api.get<Proposal>(`/api/proposals/${proposalId}`);
      setProposal(resp.data);
    } catch (error) {
      toast({
        title: t('proposal.final_review_accept_failed') || 'Η έναρξη της ψηφοφορίας απέτυχε.',
        description: error instanceof ApiError ? error.message : undefined,
        variant: 'destructive',
      });
      // 409 = the proposal already left final_review elsewhere — resync.
      if (error instanceof ApiError && error.status === 409) {
        api.get<Proposal>(`/api/proposals/${proposalId}`)
          .then((resp) => setProposal(resp.data))
          .catch(() => { /* keep current view */ });
      }
    } finally {
      setAcceptingFinal(false);
    }
  };

  const handleRefineFinalReview = async () => {
    const instruction = refineInstruction.trim();
    if (!proposalId || refining || instruction.length < 3) return;
    setRefining(true);
    try {
      const resp = await api.post<{ finalText: string }>(
        `/api/proposals/${proposalId}/final-review/refine`,
        { instruction },
      );
      const newText = resp.data.finalText;
      setFinalReview((prev) => (prev ? { ...prev, finalText: newText } : prev));
      setProposal((prev) => (prev ? { ...prev, finalText: newText } : prev));
      setRefineInstruction('');
    } catch (error) {
      const message =
        error instanceof ApiError && error.status === 503
          ? (t('proposal.final_review_ai_unavailable') || 'Η βελτίωση μέσω AI δεν είναι διαθέσιμη.')
          : error instanceof ApiError
            ? error.message
            : (t('proposal.final_review_refine_failed') || 'Η βελτίωση απέτυχε.');
      toast({ title: message, variant: 'destructive' });
    } finally {
      setRefining(false);
    }
  };

  const handleFinalize = async () => {
    if (!proposalId || finalizing) return;
    setFinalizing(true);
    try {
      const resp = await api.post<{ proposal: Proposal }>(`/api/proposals/${proposalId}/finalize`);
      setProposal(resp.data.proposal);
    } catch (error) {
      setVoteError(error instanceof ApiError ? error.message : t('proposal.finalizeFailed'));
    } finally {
      setFinalizing(false);
    }
  };

  // Ballots cast so far: an open vote nobody has voted in can still be
  // deleted by its author (the server also counts anonymous ballots that are
  // signed but not yet cast).
  const [ballotCount, setBallotCount] = useState<number | null>(null);
  const handleVoteResults = useCallback((r: VoteResults) => setBallotCount(r.ballotCount ?? r.total), []);

  const handleProposalAdvanced = (newStatus: string) => {
    if (proposal) {
      setProposal({ ...proposal, status: newStatus });
    }
  };

  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [draftSubmitError, setDraftSubmitError] = useState<string | null>(null);

  // Draft → review: the endpoint runs the LLM validation synchronously and
  // returns the proposal in its post-validation state.
  const handleSubmitDraft = async () => {
    if (!proposalId || submittingDraft) return;
    setSubmittingDraft(true);
    setDraftSubmitError(null);
    try {
      const resp = await api.post<Proposal>(`/api/proposals/${proposalId}/submit`);
      setProposal(resp.data);
    } catch (error) {
      setDraftSubmitError(error instanceof ApiError ? error.message : t('proposal.submitFailed'));
    } finally {
      setSubmittingDraft(false);
    }
  };

  const handleRevalidate = async () => {
    if (!proposalId || revalidating) return;
    setRevalidating(true);
    setRevalidateError(null);
    try {
      const resp = await api.post<{ proposal: Proposal }>(`/api/proposals/${proposalId}/revalidate`);
      setProposal(resp.data.proposal);
    } catch (error) {
      setRevalidateError(error instanceof ApiError ? error.message : t('proposal.revalidationFailed'));
    } finally {
      setRevalidating(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center min-h-[40vh]">{t('general.loading')}</div>
      </AppShell>
    );
  }

  if (!proposal) {
    return (
      <AppShell>
        <div className="mx-auto max-w-xl rounded-2xl border border-line bg-surface p-6" role="alert"><h1 className="text-2xl font-semibold text-ink">{t(loadError === 403 ? 'proposal.membersOnlyTitle' : 'proposal.notFound')}</h1><p className="mt-3 text-base leading-relaxed text-ink-soft">{t(loadError === 403 ? 'proposal.membersOnlyHelp' : loadError === 404 ? 'proposal.notFoundHelp' : 'proposal.loadError')}</p><Link href="/communities" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-kyanos px-4 text-sm font-semibold text-accent-foreground">{t('communities.discover')}</Link></div>
      </AppShell>
    );
  }

  const userIsAuthor = !!user && user.id === proposal.authorId;
  const canParticipate = !!user && (membership.status === 'member' || userIsAuthor);
  const scrollTo = (id: string) => window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const navigateToAction = (target: ProposalActionTarget) => {
    if (target === 'debate' || target === 'amendments' || target === 'media') changeParticipationTab(target);
    if (target === 'vote') { setZone('proposal'); setColumn('details'); }
    if (target === 'options' || target === 'finalReview') setColumn('text');
    const id = target === 'vote' ? 'proposal-ballot' : target === 'options' ? 'proposal-options' : target === 'finalReview' ? 'proposal-final-review' : target === 'amendments' ? 'proposal-amendments' : 'proposal-participation';
    scrollTo(id);
  };
  const changeParticipationTab = (tab: string) => {
    if (tab !== 'amendments') setParticipationTab(tab);
    setZone(tab === 'amendments' ? 'proposal' : 'talk');
    setColumn('details');
    const url = new URL(window.location.href); url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  };
  /** A row in the Δομή column: select it, show its column, bring it into view. */
  const openPart = (part: string, target: { column: ColumnKey; id: string; zone?: Zone }) => {
    setSelectedPart(part);
    if (target.zone) setZone(target.zone);
    setColumn(target.column);
    scrollTo(target.id);
  };
  // Displayed merged text during final_review: the endpoint's copy wins,
  // proposal.finalText is the fallback if the fetch failed.
  const finalReviewText = finalReview?.finalText ?? proposal.finalText ?? '';
  const finalReviewAlternatives = finalReview?.alternatives ?? [];
  // Direct-vote proposals carry none of the deliberation apparatus: the
  // ballot IS the page. Vote front and center, no amendments tab, no
  // sortition/AI-validation widgets, no "final text" copy.
  const isDirectVote = proposal.track === 'vote';
  const kind = proposalKindOf(proposal.kind);
  // Co-drafting an election or a poll collects its options instead of
  // amending a text: it gets the list and the ballot in the main column, and
  // none of the amendment/final-text/AI-score apparatus.
  const collectsOptions = !isDirectVote && kindCollectsOptions(kind);
  const isTextCodrafting = !isDirectVote && !collectsOptions;
  // A poll or an election may be nothing but its question and options.
  const hasText = proposal.solution.trim() !== '';
  const hasDistinctFinalText = !!proposal.finalText
    && proposal.finalText.trim() !== proposal.solution.trim();
  const initialSolutionExpanded = initialSolutionOpen
    ?? !(proposal.status === 'voting' && hasDistinctFinalText);

  const isVotingStage = ['voting', 'decided', 'archived'].includes(proposal.status);
  const articles = hasText ? textArticles(proposal.solution) : [];
  const textLabel = hasDistinctFinalText
    ? t('proposal.initialSolution')
    : kind === 'decision' ? t('proposal.proposedSolution') : t(`proposal.form_text_${kind}`);
  const communityName = proposal.communityName || membership.community?.name || t('proposal.communityWithId', { id: proposal.communityId });
  const showsFinalText = proposal.status !== 'final_review' && proposal.status !== 'community_signal' && !!proposal.finalText && proposal.finalText.trim() !== proposal.solution.trim();
  const showsFinalReview = proposal.status === 'final_review' || (proposal.status === 'community_signal' && finalReviewText.trim() !== '');
  const showsOptions = collectsOptions && proposal.status === 'community_signal';
  const partLabels: Record<string, string> = {
    text: textLabel,
    final: t('v4.map.finalText'),
    review: t('proposal.final_review_title') || t('v4.map.finalText'),
    options: t('v4.map.ballot'),
    ballot: t('v4.map.ballot'),
    amendments: t('v4.map.improvements'),
    talk: t('v4.map.discussion'),
  };
  const targetLabel = partLabels[selectedPart] ?? articles.find((a) => `article-${a.id}` === selectedPart)?.text ?? textLabel;

  const authorActions = (
    <>
      {userIsAuthor && proposal.status === 'draft' && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setLocation(`/proposals/${proposal.id}/edit`)}
          data-testid="proposal-edit"
        >
          <Pencil />
          {t('proposal.edit') || 'Edit'}
        </Button>
      )}
      {userIsAuthor && (!['voting', 'decided', 'archived'].includes(proposal.status)
        || (proposal.status === 'voting' && ballotCount === 0)) && (
        <Button
          size="sm"
          variant="ghost"
          className="text-kata hover:bg-kata-wash"
          data-testid="proposal-delete"
          onClick={async () => {
            const confirmKey = proposal.status === 'voting' ? 'proposal.deleteVoteConfirm' : 'proposal.deleteConfirm';
            if (!window.confirm(t(confirmKey) || 'Να διαγραφεί η πρόταση;')) return;
            try {
              await apiRequest('DELETE', `/api/proposals/${proposal.id}`);
              setLocation('/home');
            } catch (err: any) {
              // Once members have voted, withdrawing is refused too: do not offer it.
              if (err instanceof ApiError && err.code === 'votingBegun') return alert(err.message);
              // Others contributed — deletion refused; offer withdrawal
              // (archives the proposal, keeps everyone's work).
              const msg = err instanceof Error ? err.message : String(err);
              if (/409/.test(msg) || /συνεισφέρει|withdraw/i.test(msg)) {
                const offer = t('proposal.withdrawOffer')
                  || 'Άλλα μέλη έχουν συνεισφέρει (τροπολογίες/συζήτηση/στήριξη), οπότε η πρόταση δεν διαγράφεται. Να αποσυρθεί; Θα αρχειοθετηθεί και οι συνεισφορές τους θα διατηρηθούν.';
                if (window.confirm(offer)) {
                  try {
                    await apiRequest('POST', `/api/proposals/${proposal.id}/withdraw`);
                    window.location.reload();
                  } catch (werr) {
                    alert(werr instanceof Error ? werr.message : String(werr));
                  }
                }
                return;
              }
              alert(msg);
            }
          }}
        >
          <Trash2 />
          {proposal.status === 'draft' || proposal.status === 'voting'
            ? (t('proposal.delete') || 'Διαγραφή')
            : (t('proposal.deleteOrWithdraw') || 'Διαγραφή / Απόσυρση')}
        </Button>
      )}
    </>
  );

  // A text open to everyone's improvements has a page of its own; until it is
  // published it is still a draft like any other.
  if (proposal.track === 'living' && proposal.status !== 'draft') {
    const written = new Date(proposal.createdAt);
    return (
      <LivingWorkspace
        key={proposal.id}
        id={proposal.id}
        title={proposal.question}
        breadcrumb={[
          { label: t('home.proposals'), href: '/proposals' },
          { label: communityName, href: `/communities/${proposal.communityId}` },
        ]}
        community={{ name: communityName, href: `/communities/${proposal.communityId}` }}
        meta={(
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 ag-label-meta text-ink-soft">
            <span>
              {t(`proposal.kind_${kind}`)} · {t('proposal.by')} <span className="text-ink">{proposal.authorName || proposal.authorUsername || t('proposal.userWithId', { id: proposal.authorId })}</span> · <time dateTime={written.toISOString()}>{written.toLocaleDateString(locale === 'el' ? 'el-GR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
            </span>
            <span className="flex items-center gap-1">
              <ShareButton url={`/proposals/${proposal.id}`} title={proposal.question} text={proposal.solution ?? undefined} iconOnly size="sm" variant="ghost" />
              {userIsAuthor && !isVotingStage && <AuthorDelete admin={!!user?.isAdmin} />}
            </span>
          </div>
        )}
      />
    );
  }

  // Sticky columns stop under the top bar and above the console.
  const stickyColumn = 'xl:sticky xl:top-[68px] xl:max-h-[calc(100dvh-68px-96px)] xl:overflow-y-auto';

  return (
    <AppShell
      breadcrumb={[
        { label: t('home.proposals'), href: '/proposals' },
        { label: communityName, href: `/communities/${proposal.communityId}` },
      ]}
      workspace={{ title: proposal.question, code: `#${proposal.id}` }}
    >
      <div className="flex min-h-[calc(100dvh-60px)] flex-col bg-paper">
        <PathBar status={proposal.status} track={proposal.track} deadline={(proposal as any).phaseDeadline} />

        <div
          className={cn(
            'grid flex-1 items-start gap-2 p-2 sm:gap-3 sm:p-3',
            isVotingStage ? 'xl:grid-cols-[240px_minmax(0,1fr)_492px]' : 'xl:grid-cols-[240px_minmax(0,1fr)_420px]',
          )}
        >
          {/* ── Δομή (v4 / Στήλη Χάρτη) ── */}
          <Column
            label={t('v4.column.map')}
            className={cn('p-2.5', stickyColumn, column !== 'map' && 'max-xl:hidden')}
            data-testid="column-map"
          >
            <div className="mb-2 flex items-center gap-1.5">
              <MapIcon className="size-4 text-ink-soft" aria-hidden />
              <h2 className="m-0 ag-title-card text-ink">{t('v4.column.map')}</h2>
              <span className="ml-auto ag-label-meta text-ink-faint">
                {articles.length > 0 ? t('v4.map.articles', { count: articles.length }) : ''}
              </span>
            </div>
            <ul className="m-0 list-none space-y-px p-0">
              {hasText && (
                <MapRow selected={selectedPart === 'text'} onClick={() => openPart('text', { column: 'text', id: 'proposal-text' })}>
                  {textLabel}
                </MapRow>
              )}
              {articles.map((a) => (
                <MapRow
                  key={a.id}
                  number={a.number}
                  selected={selectedPart === `article-${a.id}`}
                  onClick={() => {
                    if (initialSolutionOpen === false) setInitialSolutionOpen(true);
                    openPart(`article-${a.id}`, { column: 'text', id: `solution-${a.id}` });
                  }}
                >
                  {a.text.replace(/^(Άρθρο|Article)\s+\d+\.?\s*/i, '') || a.text}
                </MapRow>
              ))}
              {showsFinalText && (
                <MapRow selected={selectedPart === 'final'} onClick={() => openPart('final', { column: 'text', id: 'merged-final-text-section' })}>
                  {partLabels.final}
                </MapRow>
              )}
              {showsFinalReview && (
                <MapRow selected={selectedPart === 'review'} onClick={() => openPart('review', { column: 'text', id: 'proposal-final-review' })}>
                  {partLabels.review}
                </MapRow>
              )}
              {showsOptions && (
                <MapRow selected={selectedPart === 'options'} onClick={() => openPart('options', { column: 'text', id: 'proposal-options' })}>
                  {partLabels.options}
                </MapRow>
              )}
            </ul>
            <div className="mt-3 border-t border-line pt-2">
              <ul className="m-0 list-none space-y-px p-0">
                {isVotingStage && (
                  <MapRow selected={selectedPart === 'ballot'} onClick={() => openPart('ballot', { column: 'details', id: 'proposal-ballot', zone: 'proposal' })}>
                    {partLabels.ballot}
                  </MapRow>
                )}
                {isTextCodrafting && (
                  <MapRow selected={selectedPart === 'amendments'} onClick={() => openPart('amendments', { column: 'details', id: 'proposal-amendments', zone: 'proposal' })}>
                    {partLabels.amendments}
                  </MapRow>
                )}
                <MapRow selected={selectedPart === 'talk'} onClick={() => openPart('talk', { column: 'details', id: 'proposal-participation', zone: 'talk' })}>
                  {partLabels.talk}
                </MapRow>
              </ul>
            </div>
          </Column>

          {/* ── Κείμενο (v4 / Στήλη Κειμένου) ── */}
          <Column
            label={t('v4.column.text')}
            className={cn('flex flex-col gap-1.5 px-3 pb-2.5 pt-3.5 sm:px-5', column !== 'text' && 'max-xl:hidden')}
            data-testid="column-text"
          >
            <p className="m-0 ag-label-crumb text-ink-faint">
              #{proposal.id} › {t(`proposal.kind_${kind}`)}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 ag-label-meta text-ink-soft">
              <span>
                {t('proposal.by')} <span className="text-ink">{proposal.authorName || proposal.authorUsername || t('proposal.userWithId', { id: proposal.authorId })}</span> · <time dateTime={proposal.createdAt}>{new Date(proposal.createdAt).toLocaleString(locale === 'el' ? 'el-GR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
              </span>
              <Link href={`/communities/${proposal.communityId}`} className="text-ink underline-offset-2 hover:underline">{communityName}</Link>
              <StatusBadge status={proposal.status} />
              <Badge variant="outline" data-testid="proposal-kind-badge">
                {t(`proposal.kind_${kind}`)}
              </Badge>
              {proposal.category && <Badge variant="secondary">{proposal.category}</Badge>}
              <span className="ml-auto flex items-center gap-1">
                <ShareButton
                  url={`/proposals/${proposal.id}`}
                  title={proposal.question}
                  text={proposal.solution ?? undefined}
                  iconOnly
                  size="sm"
                  variant="ghost"
                />
                {authorActions}
              </span>
            </div>

            {/* The text, paragraph by paragraph (v4 / Παράγραφος). During an
                active vote the distinct final text is primary, so the initial
                one folds. */}
            <section id="proposal-text" className="mt-2 scroll-mt-36">
              {hasText && (
                <Collapsible
                  open={initialSolutionExpanded}
                  onOpenChange={setInitialSolutionOpen}
                  data-testid="initial-solution"
                >
                  <CollapsibleTrigger
                    className="flex w-full items-center justify-between gap-4 rounded-sm py-1 text-left"
                    data-testid="initial-solution-toggle"
                  >
                    <span className="min-w-0">
                      <span className="block ag-title-section text-ink">{textLabel}</span>
                      {hasDistinctFinalText && (
                        <span className="mt-0.5 block ag-reading-help text-ink-soft">
                          {t('proposal.initialSolutionContext')}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${initialSolutionExpanded ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent data-testid="initial-solution-content">
                    <ReadableText text={proposal.solution} outline idPrefix="solution" className="pb-4 pt-2" />
                  </CollapsibleContent>
                </Collapsible>
              )}

              {sortitionRevisions.length > 0 && (
                <div className="mt-4 space-y-3 rounded-sm border border-line p-3">
                  <div>
                    <h3 className="m-0 ag-title-card text-ink">{t('proposal.sortitionRevisions')}</h3>
                    <p className="m-0 ag-reading-help text-ink-soft">{t('proposal.sortitionRevisionsHint')}</p>
                  </div>
                  {sortitionRevisions.map((r, i) => (
                    <div key={r.id} className="border-l-[3px] border-ag-tag-governance-fg pl-3">
                      <div className="ag-label-meta text-ink-soft">
                        {t('proposal.sortitionRevisionLabel', { n: i + 1 })} · {r.authorName}
                      </div>
                      <ReadableText text={r.text} size="sm" idPrefix={`revision-${r.id}`} />
                    </div>
                  ))}
                </div>
              )}

              {/* Merged final text (voting/decided/…) — during final_review the
                  dedicated section below owns this display, so skip it here.
                  This is also what keeps the merged proposal.finalText visible
                  for option-ballot proposals once voting starts. */}
              {showsFinalText && (
                <div id="merged-final-text-section" className="mt-6 scroll-mt-36 space-y-2 border-t border-line pt-4" data-testid="merged-final-text">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="m-0 ag-title-section text-ink">{t('proposal.mergedFinalText') || 'Τελικό κείμενο (μετά τις τροπολογίες)'}</h2>
                    {userIsAuthor && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            await apiRequest('POST', `/api/proposals/${proposal.id}/merge`);
                            window.location.reload();
                          } catch {}
                        }}
                      >
                        {t('proposal.regenerateMerge') || 'Επανεκτέλεση συγχώνευσης'}
                      </Button>
                    )}
                  </div>
                  <ReadableText text={proposal.finalText!} outline idPrefix="final" />
                </div>
              )}

              <div className="mt-4">
                <ProposalMediaPreview proposalId={proposal.id} />
              </div>
            </section>

            {/* Final review — the AI-merged vote-ready text. Everyone sees the
                text and the ballot alternatives; the author additionally gets
                accept + AI-refine controls. */}
            {showsFinalReview && (
              <section id="proposal-final-review" className="mt-6 scroll-mt-36 border-t border-line pt-4" data-testid="final-review-section">
                <h2 className="m-0 mb-2 ag-title-section text-ink">
                  {t('proposal.final_review_title') || 'Τελικό κείμενο προς ψηφοφορία'}
                </h2>
                <Notice tone="info" className="mb-3">
                  {t('proposal.final_review_note')}
                </Notice>
                {finalReviewLoading ? (
                  <p className="ag-reading-help text-ink-soft">{t('general.loading')}</p>
                ) : (
                  <div data-testid="final-review-text">
                    <ReadableText text={finalReviewText} outline idPrefix="final-review" />
                  </div>
                )}

                {finalReviewAlternatives.length > 0 && (
                  <div className="mt-4 space-y-2" data-testid="final-review-alternatives">
                    <h3 className="m-0 ag-title-card text-ink">
                      {t('proposal.final_review_alternatives_title') || 'Εναλλακτικές στην ψηφοφορία'}
                    </h3>
                    {finalReviewAlternatives.map((alt, i) => (
                      <Collapsible key={alt.id} className="rounded-sm border border-line bg-surface">
                        <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left ag-title-author text-ink hover:bg-paper">
                          <span>{(t('proposal.final_review_alternative_label') || 'Εναλλακτική') + ` ${i + 1}`}</span>
                          <ChevronDown className="h-4 w-4 shrink-0 text-ink-soft" />
                        </CollapsibleTrigger>
                        <CollapsibleContent className="px-3 pb-3">
                          <ReadableText text={alt.text} size="sm" idPrefix={`alternative-${alt.id}`} />
                        </CollapsibleContent>
                      </Collapsible>
                    ))}
                    <div className="rounded-sm border border-line px-3 py-2 ag-reading-help text-ink-soft">
                      {t('proposal.final_review_status_quo') || 'Καμία αλλαγή'}
                    </div>
                  </div>
                )}

                {!!finalReview?.asked?.length && (
                  <div className="mt-4 space-y-2" data-testid="final-review-asked">
                    <h3 className="m-0 ag-title-card text-ink">{t('proposal.final_review_asked_title')}</h3>
                    <p className="m-0 ag-reading-help text-ink-soft">{t('proposal.final_review_asked_help')}</p>
                    {finalReview.asked.map((a) => <p key={a.id} className="m-0 whitespace-pre-wrap rounded-sm border border-line bg-surface px-3 py-2 ag-reading-notice text-ink">{a.text}</p>)}
                  </div>
                )}

                {userIsAuthor && (
                  <div className="mt-4 space-y-3 rounded-sm border border-line p-3" data-testid="final-review-author-actions">
                    {proposal.status === 'community_signal' && finalReview?.authorAcceptedFinalAt ? (
                      <Badge variant="secondary" data-testid="final-review-accepted-badge">
                        {t('proposal.final_review_accepted_badge') || 'Αποδεχθήκατε το τρέχον κείμενο — η ψηφοφορία ανοίγει στη λήξη της συνδιαμόρφωσης'}
                      </Badge>
                    ) : (
                      <Button
                        className="w-full sm:w-auto"
                        disabled={acceptingFinal || refining || finalReviewLoading}
                        onClick={handleAcceptFinalReview}
                        data-testid="final-review-accept"
                      >
                        {acceptingFinal && <Loader2 className="animate-spin" />}
                        {proposal.status === 'community_signal'
                          ? (t('proposal.final_review_accept_live') || 'Αποδοχή τελικού κειμένου')
                          : (t('proposal.final_review_accept') || 'Αποδοχή & έναρξη ψηφοφορίας')}
                      </Button>
                    )}
                    {finalReview?.mayRefine && <div className="space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={refineInstruction}
                          onChange={(e) => setRefineInstruction(e.target.value)}
                          placeholder={t('proposal.final_review_refine_placeholder') || 'π.χ. Κάνε τη διατύπωση της παραγράφου 2 πιο συγκεκριμένη'}
                          maxLength={500}
                          disabled={refining}
                          data-testid="final-review-refine-input"
                        />
                        <Button
                          variant="outline"
                          className="shrink-0"
                          disabled={refining || acceptingFinal || refineInstruction.trim().length < 3}
                          onClick={handleRefineFinalReview}
                          data-testid="final-review-refine"
                        >
                          {refining ? <Loader2 className="animate-spin" /> : <Sparkles className="text-ag-ai-foreground" />}
                          {t('proposal.final_review_refine_button') || 'Βελτίωση με AI'}
                        </Button>
                      </div>
                      <p className="m-0 ag-label-meta text-ink-faint">
                        {t('proposal.final_review_ai_only_caption') || 'Το τελικό κείμενο τροποποιείται μόνο μέσω AI — οι ενσωματωμένες τροπολογίες προστατεύονται.'}
                      </p>
                    </div>}
                  </div>
                )}
              </section>
            )}

            {/* An election or a poll building its list: the list is the page */}
            {showsOptions && <section id="proposal-options" className="mt-6 scroll-mt-36 border-t border-line pt-4"><OptionCollectionPanel proposalId={proposal.id} kind={kind as 'election' | 'poll'} allowParticipation={canParticipate} /></section>}
          </Column>

          {/* ── Λεπτομέρειες (v4 / Στήλη Λεπτομερειών) ── */}
          <Column
            label={t('v4.column.details')}
            className={cn('p-2.5', stickyColumn, column !== 'details' && 'max-xl:hidden')}
            data-testid="column-details"
          >
            <div role="tablist" aria-label={t('v4.column.details')} className="flex items-end gap-1 border-b border-line">
              <ZoneTab zone="proposal" selected={zone === 'proposal'} onSelect={() => setZone('proposal')} id="zone-tab-proposal" controls="zone-panel" />
              <ZoneTab zone="talk" selected={zone === 'talk'} onSelect={() => setZone('talk')} id="zone-tab-talk" controls="zone-panel" />
            </div>

            <div
              id="zone-panel"
              role="tabpanel"
              aria-labelledby={zone === 'proposal' ? 'zone-tab-proposal' : 'zone-tab-talk'}
              className="space-y-2.5 pt-2.5"
            >
              {!hintsSeen[zone] && (
                <div className={cn('flex items-center gap-2 rounded-sm py-2 pl-2.5 pr-2', zone === 'proposal' ? 'bg-ag-zone-proposal-background' : 'bg-ag-zone-talk-background')}>
                  <p className="m-0 flex-1 ag-reading-help text-ink">{t(zone === 'proposal' ? 'v4.zone.proposalNotice' : 'v4.zone.talkNotice')}</p>
                  <Button size="sm" variant="ghost" onClick={() => dismissHint(zone)}>
                    <Check />
                    {t('v4.gotIt')}
                  </Button>
                </div>
              )}

              {zone === 'proposal' ? (
                <>
                  <NextActionPanel status={proposal.status} proposalId={proposal.id} userIsAuthor={userIsAuthor} communityId={proposal.communityId} canParticipate={canParticipate} kind={kind} onNavigate={navigateToAction} onSubmitDraft={handleSubmitDraft} submittingDraft={submittingDraft} draftSubmitError={draftSubmitError} />
                  {/* While the LLM is scoring (status='review'), tell the user what's
                      happening — the page polls every 3s and updates itself. */}
                  {proposal.status === 'review' && (
                    <div className="flex items-center gap-2.5 rounded-lg bg-ag-ai-background py-3 pl-3 pr-3.5 ag-reading-notice text-ink" data-testid="proposal-validation-banner">
                      <Sparkles className="size-5 shrink-0 text-ag-ai-foreground" aria-hidden />
                      <span>{t('proposal.validating')}</span>
                    </div>
                  )}
                  {/* Unjudged amendments are silently dropped from the merge — the
                      one failure in this flow that a user cannot see coming. */}
                  {pendingAmendments > 0 && (
                    <Notice
                      tone="pending"
                      data-testid="pending-amendments-banner"
                      action={
                        <Button size="sm" asChild>
                          <a href={`/proposals/${proposal.id}/amendments/review`}>
                            {t('proposal.pendingAmendmentsAction')}
                          </a>
                        </Button>
                      }
                    >
                      {t('proposal.pendingAmendmentsWarning', { count: pendingAmendments })}
                    </Notice>
                  )}

                  {/* The ballot (v4 / Πάνελ ψηφοδελτίου sits in this column). */}
                  {isVotingStage && (
                    <section id="proposal-ballot" className="scroll-mt-36" data-testid="direct-vote-panel">
                      <VotePanel
                        proposalId={proposal.id}
                        proposalStatus={proposal.status}
                        proposalAuthorId={proposal.authorId}
                        votingMode={proposal.votingMode}
                        phaseDeadline={(proposal as any).phaseDeadline}
                        articleBallot={(proposal as any).articleBallot}
                        communityId={proposal.communityId}
                        canParticipate={canParticipate}
                        joinAction={<CommunityJoinAction communityId={proposal.communityId} />}
                        onVoteResultsChange={handleVoteResults}
                        onProposalAdvanced={handleProposalAdvanced}
                      />
                      {voteError && (
                        <div className="mt-2 text-center ag-reading-help text-kata">{voteError}</div>
                      )}
                    </section>
                  )}

                  {!canParticipate && <div className="rounded-sm border border-line bg-surface p-3"><p className="mb-2 ag-reading-help text-ink-soft">{t('proposal.joinToParticipate')}</p><CommunityJoinAction communityId={proposal.communityId} /></div>}

                  {isTextCodrafting && (
                    <section id="proposal-amendments" className="scroll-mt-36">
                      <AmendmentsPanel
                        proposalId={proposal.id}
                        proposalStatus={proposal.status}
                        userIsAuthor={userIsAuthor}
                        allowParticipation={canParticipate}
                        articles={articleSectionsFor(kind, proposal.solution ?? '')}
                      />
                    </section>
                  )}

                  {/* Sortition is dormant: the panel appears only while a jury is
                      actually convened (manual dispute path), never as a "skipped"
                      explainer on ordinary proposals. */}
                  {isTextCodrafting && proposal.status === 'sortition_synthesis' && (
                    <SortitionPanel
                      proposalId={proposal.id}
                      proposalStatus={proposal.status}
                    />
                  )}

                  {isTextCodrafting && <details className="rounded-sm border border-line bg-surface px-3 py-1"><summary className="flex min-h-9 cursor-pointer items-center gap-2 ag-title-author text-ink"><Sparkles className="size-4 text-ag-ai-foreground" aria-hidden />{t('proposal.validationDetails')}</summary><div className="pb-2 pt-2">{(() => {
                    const numericScore = proposal.llmScore != null ? Number(proposal.llmScore) : null;
                    const score = Number.isFinite(numericScore) ? (numericScore as number) : null;
                    if (score === null) {
                      return userIsAuthor ? (
                        <div className="rounded-sm border border-line p-3">
                          <h4 className="mb-1 ag-title-card text-ink">{t('proposal.llmValidation')}</h4>
                          <p className="mb-3 ag-reading-help text-ink-soft">{t('proposal.llmNotYetValidated')}</p>
                          <Button size="sm" onClick={handleRevalidate} disabled={revalidating} data-testid="proposal-revalidate-empty">
                            {revalidating ? t('proposal.revalidating') : t('proposal.requestRevalidation')}
                          </Button>
                          {revalidateError && (
                            <p className="mt-2 ag-label-meta text-kata">{revalidateError}</p>
                          )}
                        </div>
                      ) : null;
                    }
                    return (
                      <div data-testid="proposal-llm-validation">
                        <AIValidationBadge
                          score={score}
                          feedback={proposal.llmFeedback || undefined}
                          onDisagree={userIsAuthor ? handleRevalidate : undefined}
                        />
                        {revalidateError && (
                          <p className="mt-2 ag-label-meta text-kata">{revalidateError}</p>
                        )}
                      </div>
                    );
                  })()}</div></details>}
                </>
              ) : (
                /* Participation — what we say to each other */
                <section id="proposal-participation" className="scroll-mt-36">
                  {!canParticipate && <div className="mb-2.5 rounded-sm border border-line bg-surface p-3"><p className="mb-2 ag-reading-help text-ink-soft">{t('proposal.joinToParticipate')}</p><CommunityJoinAction communityId={proposal.communityId} /></div>}
                  <Tabs value={participationTab === 'media' ? 'media' : 'debate'} onValueChange={changeParticipationTab}>
                    <TabsList>
                      <TabsTrigger value="debate">
                        <MessageSquare aria-hidden="true" />
                        {t('workspace.tabs.debate')}
                      </TabsTrigger>
                      <TabsTrigger value="media">
                        <Mic aria-hidden="true" />
                        {t('media.tabLabel')}
                      </TabsTrigger>
                    </TabsList>
                    <TabsContent value="debate">
                      <DebatePanel proposalId={proposal.id} proposalStatus={proposal.status} allowParticipation={canParticipate} />
                    </TabsContent>
                    <TabsContent value="media">
                      <MediaStudioPanel proposalId={proposal.id} userIsAuthor={userIsAuthor} communityId={proposal.communityId} canParticipate={canParticipate} />
                    </TabsContent>
                  </Tabs>
                </section>
              )}
            </div>
          </Column>
        </div>

        {/* ── Κονσόλα (v4 / Γραμμή Κονσόλας): the actions, by zone ── */}
        <div className="sticky bottom-0 z-20">
          <ConsoleBar
            target={
              <>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-line bg-surface px-2 py-1 ag-label-meta text-ink">
                  <Pilcrow className="size-3.5" aria-hidden />
                  <span className="ag-number-code">#{proposal.id}</span>
                </span>
                <span className="min-w-0 truncate ag-label-meta text-ink-soft">{targetLabel}</span>
              </>
            }
          >
            <ConsoleGroup zone="talk" title={t('v4.zone.talk')} hint={t('v4.zone.talkHint')} className="flex-1 lg:flex-none">
              <Button variant="outline" onClick={() => { changeParticipationTab('debate'); scrollTo('proposal-participation'); }} data-testid="console-comment">
                <MessageSquare />
                <span className="max-sm:hidden">{t('v4.console.writeComment')}</span>
                <span className="sm:hidden">{t('v4.console.comment')}</span>
              </Button>
              <Button variant="outline" size="icon" aria-label={t('media.tabLabel')} title={t('media.tabLabel')} onClick={() => { changeParticipationTab('media'); scrollTo('proposal-participation'); }}>
                <Mic />
              </Button>
            </ConsoleGroup>
            {isTextCodrafting && ['draft', 'author_review', 'community_signal'].includes(proposal.status) && (
              <ConsoleGroup zone="proposal" title={t('v4.zone.proposal')} hint={t('v4.zone.proposalHint')} className="flex-1 lg:flex-none">
                <Button variant="outline" onClick={() => navigateToAction('amendments')} data-testid="console-propose-change">
                  <PencilLine />
                  <span className="max-sm:hidden">{t('v4.console.proposeChange')}</span>
                  <span className="sm:hidden">{t('v4.console.proposeChangeShort')}</span>
                </Button>
              </ConsoleGroup>
            )}
            {isVotingStage && (
              <ConsoleGroup zone="vote" title={t('v4.console.vote')}>
                <Button variant="vote" onClick={() => navigateToAction('vote')} data-testid="console-vote">
                  {proposal.status === 'voting' ? <SquareCheck /> : <BarChart3 />}
                  {proposal.status === 'voting' ? t('v4.console.goVote') : t('v4.console.seeResults')}
                </Button>
              </ConsoleGroup>
            )}
            <ConsoleGroup zone="me" title={t('v4.console.forMe')} className="max-sm:hidden">
              <ShareButton
                url={`/proposals/${proposal.id}`}
                title={proposal.question}
                text={proposal.solution ?? undefined}
                iconOnly
              />
            </ConsoleGroup>
          </ConsoleBar>
          <ColumnSwitch value={column} onChange={setColumn} />
        </div>

        {/* ── Μπάρα κατάστασης ── */}
        <StatusBar
          end={
            <Button size="sm" variant="outline" asChild>
              <Link href="/walkthrough">
                <FileText />
                {t('nav.help')}
              </Link>
            </Button>
          }
        >
          <StatusBadge status={proposal.status} />
          <span className="ag-number-code text-ink-soft">#{proposal.id}</span>
          <span className="max-sm:hidden">{t('v4.status.updated', { date: new Date((proposal as any).updatedAt ?? proposal.createdAt).toLocaleDateString(locale === 'el' ? 'el-GR' : 'en-GB') })}</span>
        </StatusBar>
      </div>
    </AppShell>
  );
}
