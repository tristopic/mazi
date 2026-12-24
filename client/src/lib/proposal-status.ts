import type { ProposalState } from '@shared/proposal-lifecycle';
import { PROPOSAL_STATES } from '@shared/proposal-lifecycle';
import { STEP } from '@shared/living/rules';

export interface StatusEntry {
  icon: string;
  greekLabel: string;
  englishLabel: string;
  nextAction: string;
}

export const STATUS_MAP: Record<ProposalState, StatusEntry> = {
  draft: {
    icon: '📝',
    greekLabel: 'Σχέδιο',
    englishLabel: 'Draft',
    nextAction: 'Submit for review',
  },
  review: {
    icon: '🔍',
    greekLabel: 'Εξέταση',
    englishLabel: 'Review',
    nextAction: 'Waiting for LLM validation',
  },
  author_review: {
    icon: '✏️',
    greekLabel: 'Ανάθεση Συγγραφέα',
    englishLabel: 'Author Review',
    nextAction: 'Review and revise',
  },
  community_signal: {
    icon: '📢',
    greekLabel: 'Συνδιαμόρφωση & Τροπολογίες',
    englishLabel: 'Deliberation & Amendments',
    nextAction: 'Vote on amendments',
  },
  final_review: {
    icon: '🤖',
    greekLabel: 'Τελικό Κείμενο',
    englishLabel: 'Final Text Review',
    nextAction: 'Author accepts the AI-merged text',
  },
  sortition_synthesis: {
    icon: '🎲',
    greekLabel: 'Κλήρωση',
    englishLabel: 'Sortition',
    nextAction: 'Sortition body deliberating',
  },
  voting: {
    icon: '🗳️',
    greekLabel: 'Ψηφοφορία',
    englishLabel: 'Voting',
    nextAction: 'Cast your vote',
  },
  decided: {
    icon: '✅',
    greekLabel: 'Απόφαση',
    englishLabel: 'Decided',
    nextAction: 'View result',
  },
  archived: {
    icon: '📦',
    greekLabel: 'Αρχειοθετημένο',
    englishLabel: 'Archived',
    nextAction: '',
  },
};

export const ORDERED_STATES: ProposalState[] = [...PROPOSAL_STATES];

export function getStatusForProposal(proposal: { status: string }): StatusEntry {
  return STATUS_MAP[proposal.status as ProposalState] ?? STATUS_MAP.draft;
}

export function getStatusLabelForLocale(status: string, locale: 'el' | 'en'): string {
  const entry = STATUS_MAP[status as ProposalState];
  if (!entry) return status;
  return locale === 'el' ? entry.greekLabel : entry.englishLabel;
}

/** What a card's button says: the thing a member can do there now. */
export function cardActionKey(p: { status?: string; livingStep?: number | null }): string {
  if (p.status === 'decided' || p.status === 'archived') return 'activity.results';
  if (p.status === 'voting') return 'activity.vote';
  if (p.livingStep != null) {
    return p.livingStep < STEP.LOCK ? 'activity.improve' : p.livingStep === STEP.NEW_TEXT ? 'activity.newText' : 'activity.open';
  }
  return p.status === 'community_signal' ? 'activity.discuss' : 'activity.open';
}
