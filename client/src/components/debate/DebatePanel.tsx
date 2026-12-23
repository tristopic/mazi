/**
 * Debate Panel
 *
 * Threaded discussion attached to a proposal. Top-level threads are sorted
 * by net score (server-side); replies appear nested under their parent.
 * Authenticated members can open a new thread, reply, or up/downvote any
 * existing thread. The proposal status determines whether debate is open;
 * the server returns 409 ('closed') when it is not, surfaced as an inline
 * error.
 */

import { Reply } from 'lucide-react';
import { initials } from '@/lib/initials';
import { EmptyState, Notice } from '@/components/agora/primitives';
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'wouter';
import { ChevronDown, ChevronUp, MessageSquare, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { useTranslation } from '@/hooks/use-translation';
import { isDebateOpen } from '@shared/proposal-lifecycle';

interface ThreadNode {
  id: number;
  proposalId: number;
  authorId: number;
  authorName?: string | null;
  authorUsername?: string | null;
  parentId: number | null;
  content: string;
  upvotes: number | null;
  downvotes: number | null;
  createdAt: string;
  replies: ThreadNode[];
}

interface DebateStats {
  totalThreads: number;
  totalUpvotes: number;
  totalDownvotes: number;
  topContributors: { userId: number; name: string; threadCount: number }[];
}

interface DebatePanelProps {
  proposalId: number;
  /** Omit to leave the composer open — callers that know the phase pass it. */
  proposalStatus?: string;
  allowParticipation?: boolean;
}

const EMPTY_STATS: DebateStats = {
  totalThreads: 0,
  totalUpvotes: 0,
  totalDownvotes: 0,
  topContributors: [],
};

function formatTimestamp(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

export function DebatePanel({ proposalId, proposalStatus, allowParticipation = true }: DebatePanelProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [, navigate] = useLocation();

  // Mirror the server's gate: once the proposal leaves the deliberation
  // states, posting 409s. Offering an enabled composer that always fails is
  // worse than showing none.
  const debateOpen = proposalStatus == null || isDebateOpen(proposalStatus);
  const canParticipate = !!user && debateOpen && allowParticipation;

  const [threads, setThreads] = useState<ThreadNode[]>([]);
  const [stats, setStats] = useState<DebateStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refresh = async () => {
    try {
      const [threadResp, statsResp] = await Promise.all([
        api.get<ThreadNode[]>(`/api/proposals/${proposalId}/debate`),
        api.get<DebateStats>(`/api/proposals/${proposalId}/debate/stats`)
          .catch(() => ({ data: EMPTY_STATS })),
      ]);
      setThreads(threadResp.data ?? []);
      setStats(statsResp.data ?? EMPTY_STATS);
      setError(null);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('debate.loadFailed');
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposalId]);

  const handleNewThread = async (e: FormEvent) => {
    e.preventDefault();
    if (!composerText.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/api/proposals/${proposalId}/debate`, { content: composerText.trim() });
      setComposerText('');
      setComposerOpen(false);
      await refresh();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('debate.postFailed');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (parentId: number, content: string) => {
    await api.post(`/api/proposals/${proposalId}/debate`, { content, parentId });
    await refresh();
  };

  const handleVote = async (threadId: number, direction: 'up' | 'down') => {
    try {
      await api.post(`/api/debate/${threadId}/vote`, { direction });
      await refresh();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('debate.voteFailed');
      setError(message);
    }
  };

  return (
    <div className="space-y-4" data-testid="debate-panel">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 ag-label-meta text-ink-soft">
          <span className="flex items-center gap-1.5 ag-title-card text-ink">
            <MessageSquare className="size-4 text-ag-zone-talk-foreground" aria-hidden="true" />
            {t('debate.title')}
          </span>
          <span data-testid="debate-thread-count">
            {t('debate.threadCount', { count: stats.totalThreads })}
          </span>
          <span className="flex items-center gap-1">
            <ThumbsUp className="w-3.5 h-3.5" />
            {stats.totalUpvotes}
          </span>
          <span className="flex items-center gap-1">
            <ThumbsDown className="w-3.5 h-3.5" />
            {stats.totalDownvotes}
          </span>
        </div>
        {user ? (
          <div className="flex items-center gap-2">
            {!debateOpen && (
              <span className="ag-label-meta text-ink-soft" data-testid="debate-closed-notice">
                {t('debate.closedNotice')}
              </span>
            )}
            <Button
              variant={composerOpen ? 'outline' : 'default'}
              size="sm"
              onClick={() => setComposerOpen((v) => !v)}
              disabled={!debateOpen || !allowParticipation}
              title={debateOpen ? undefined : t('debate.closedNotice')}
              data-testid="debate-new-thread-toggle"
            >
              {composerOpen ? t('debate.cancel') : t('debate.newThread')}
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => navigate('/auth')}>
            {t('debate.loginToParticipate')}
          </Button>
        )}
      </div>

      {composerOpen && canParticipate && (
        <div className="rounded-sm border border-ag-zone-talk-border bg-surface p-2.5">
            <form onSubmit={handleNewThread} className="space-y-2">
              <Textarea
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder={t('debate.threadPlaceholder')}
                rows={4}
                data-testid="debate-new-thread-input"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setComposerOpen(false);
                    setComposerText('');
                  }}
                >
                  {t('debate.cancel')}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting || !composerText.trim()}
                  data-testid="debate-new-thread-submit"
                >
                  {submitting ? t('general.loading') : t('debate.post')}
                </Button>
              </div>
            </form>
        </div>
      )}

      {error && (
        <Notice tone="error" data-testid="debate-error">{error}</Notice>
      )}

      {loading ? (
        <p className="ag-reading-help text-ink-soft">{t('general.loading')}</p>
      ) : threads.length === 0 ? (
        <div data-testid="debate-empty"><EmptyState>{t('debate.empty')}</EmptyState></div>
      ) : (
        <div className="divide-y divide-line" data-testid="debate-thread-list">
          {threads.map((thread) => (
            <ThreadCard
              key={thread.id}
              thread={thread}
              canParticipate={canParticipate}
              onVote={handleVote}
              onReply={handleReply}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface ThreadCardProps {
  thread: ThreadNode;
  canParticipate: boolean;
  onVote: (threadId: number, direction: 'up' | 'down') => Promise<void>;
  onReply: (parentId: number, content: string) => Promise<void>;
  depth?: number;
}

function ThreadCard({ thread, canParticipate, onVote, onReply, depth = 0 }: ThreadCardProps) {
  const { t } = useTranslation();
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const submitReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onReply(thread.id, replyText.trim());
      setReplyText('');
      setReplyOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const upvotes = thread.upvotes ?? 0;
  const downvotes = thread.downvotes ?? 0;
  const author = thread.authorName ?? thread.authorUsername ?? t('proposal.userWithId', { id: thread.authorId });
  // v4 / Σχόλιο: a reply sits on the discussion's brown rail.
  const indentClass = depth > 0 ? 'ml-4 border-l-2 border-ag-zone-talk-border pl-2.5' : '';

  return (
    <div className={indentClass} data-testid={`debate-thread-${thread.id}`}>
      <div className="flex flex-col gap-1 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sunken ag-label-face text-ink-soft" aria-hidden="true">
            {initials(author)}
          </span>
          <span className="ag-title-author text-ink">{author}</span>
          <span className="ag-label-meta text-ink-faint">{formatTimestamp(thread.createdAt)}</span>
        </div>
        <p className="m-0 whitespace-pre-wrap ag-reading-comment text-ink">{thread.content}</p>
        <div className="flex flex-wrap items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canParticipate}
            onClick={() => onVote(thread.id, 'up')}
            data-testid={`debate-upvote-${thread.id}`}
            aria-label="upvote"
          >
            <ThumbsUp />
            {upvotes}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canParticipate}
            onClick={() => onVote(thread.id, 'down')}
            data-testid={`debate-downvote-${thread.id}`}
            aria-label="downvote"
          >
            <ThumbsDown />
            {downvotes}
          </Button>
          <span className="px-1 ag-number-count text-ink-soft" data-testid={`debate-score-${thread.id}`}>
            {upvotes - downvotes}
          </span>
          {canParticipate && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setReplyOpen((v) => !v)}
              data-testid={`debate-reply-toggle-${thread.id}`}
            >
              <Reply />
              {t('debate.reply')}
            </Button>
          )}
          {thread.replies.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCollapsed((v) => !v)}
              data-testid={`debate-collapse-${thread.id}`}
            >
              {collapsed ? <ChevronDown /> : <ChevronUp />}
              {thread.replies.length}
            </Button>
          )}
        </div>

        {replyOpen && canParticipate && (
          <form onSubmit={submitReply} className="mt-1 space-y-2">
            <Textarea
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={t('debate.replyPlaceholder')}
              rows={3}
              data-testid={`debate-reply-input-${thread.id}`}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setReplyOpen(false);
                  setReplyText('');
                }}
              >
                {t('debate.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting || !replyText.trim()}
                data-testid={`debate-reply-submit-${thread.id}`}
              >
                {submitting ? t('general.loading') : t('debate.post')}
              </Button>
            </div>
          </form>
        )}
      </div>

      {!collapsed && thread.replies.length > 0 && (
        <div className="space-y-1">
          {thread.replies.map((reply) => (
            <ThreadCard
              key={reply.id}
              thread={reply}
              canParticipate={canParticipate}
              onVote={onVote}
              onReply={onReply}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default DebatePanel;
