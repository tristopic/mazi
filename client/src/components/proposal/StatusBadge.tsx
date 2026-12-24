/**
 * The one way a proposal's stage is rendered across every list, feed and
 * detail card.
 *
 * Members see three stages, not the nine lifecycle states behind them: it
 * is being co-drafted, it is being voted on, or it is over (see
 * proposalStageOf). A living text names the step it is in, because what a
 * member can do changes with it. A draft is the author's alone and says so. The finer
 * state still shows where it matters — the stepper on the proposal page.
 */
import { useTranslation } from '@/hooks/use-translation';
import { proposalStageOf, type ProposalStage } from '@shared/proposal-kinds';
import { stepName } from '@/lib/living-steps';

/**
 * One Agora tag per stage (v4 tag tokens; a colour always comes with its
 * word): the phase blue while members shape the text, the vote navy while
 * it is voted on, the quiet privacy grey for a draft and for what is over.
 */
const STAGE_STYLE: Record<ProposalStage, { dot: string; chip: string }> = {
  draft:      { dot: 'bg-current', chip: 'bg-ag-tag-privacy-bg text-ag-tag-privacy-fg' },
  codrafting: { dot: 'bg-current', chip: 'bg-ag-tag-phase-bg text-ag-tag-phase-fg' },
  voting:     { dot: 'bg-current', chip: 'bg-ag-zone-proposal-background text-ag-zone-proposal-foreground' },
  completed:  { dot: 'bg-current', chip: 'bg-ag-tag-privacy-bg text-ag-tag-privacy-fg' },
};

export default function StatusBadge({ status, step, className = '' }: { status: string; step?: number | null; className?: string }) {
  const { t, locale } = useTranslation();
  const stage = proposalStageOf(status);
  const s = STAGE_STYLE[stage];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm py-[3px] pl-1.5 pr-[7px] ag-label-chip ${s.chip} ${className}`}
      data-testid="status-badge"
      data-stage={stage}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {step != null && (stage === 'codrafting' || stage === 'voting') ? stepName(step, locale) : t(`stage.${stage}`)}
    </span>
  );
}
