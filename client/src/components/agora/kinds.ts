/**
 * One colour, one meaning (Agora rule 1): each kind of contribution has its
 * colour pair and its Lucide icon, exactly as v4 / Τσιπ τύπου draws them
 * (Figma 21:5741). Every class here is written out whole so Tailwind keeps it.
 *
 * A colour never stands alone: wherever one of these appears, the icon or
 * the word appears with it.
 */

import {
  BookOpen,
  CircleHelp,
  FilePenLine,
  MessagesSquare,
  PencilLine,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

export type AgoraKind = 'improvement' | 'objection' | 'question' | 'source' | 'talk' | 'proposal' | 'ai';

export interface KindStyle {
  icon: LucideIcon;
  /** Text and icon colour. */
  fg: string;
  /** Chip background. */
  bg: string;
  /** The 3px stripe on the left of a card, and filled bars. */
  solid: string;
  /** Border in the kind colour. */
  border: string;
  /** i18n key of the kind's name. */
  label: string;
}

export const KIND: Record<AgoraKind, KindStyle> = {
  improvement: {
    icon: PencilLine,
    fg: 'text-ag-kind-improvement-foreground',
    bg: 'bg-ag-kind-improvement-background',
    solid: 'bg-ag-kind-improvement-foreground',
    border: 'border-ag-kind-improvement-foreground',
    label: 'v4.kind.improvement',
  },
  objection: {
    icon: TriangleAlert,
    fg: 'text-ag-kind-objection-foreground',
    bg: 'bg-ag-kind-objection-background',
    solid: 'bg-ag-kind-objection-foreground',
    border: 'border-ag-kind-objection-foreground',
    label: 'v4.kind.objection',
  },
  question: {
    icon: CircleHelp,
    fg: 'text-ag-kind-question-foreground',
    bg: 'bg-ag-kind-question-background',
    solid: 'bg-ag-kind-question-foreground',
    border: 'border-ag-kind-question-foreground',
    label: 'v4.kind.question',
  },
  source: {
    icon: BookOpen,
    fg: 'text-ag-kind-source-foreground',
    bg: 'bg-ag-kind-source-background',
    solid: 'bg-ag-kind-source-foreground',
    border: 'border-ag-kind-source-foreground',
    label: 'v4.kind.source',
  },
  talk: {
    icon: MessagesSquare,
    fg: 'text-ag-zone-talk-foreground',
    bg: 'bg-ag-zone-talk-background',
    solid: 'bg-ag-zone-talk-foreground',
    border: 'border-ag-zone-talk-foreground',
    label: 'v4.kind.talk',
  },
  proposal: {
    icon: FilePenLine,
    fg: 'text-ag-zone-proposal-foreground',
    bg: 'bg-ag-zone-proposal-background',
    solid: 'bg-ag-zone-proposal-foreground',
    border: 'border-ag-zone-proposal-foreground',
    label: 'v4.kind.proposal',
  },
  ai: {
    icon: Sparkles,
    fg: 'text-ag-ai-foreground',
    bg: 'bg-ag-ai-background',
    solid: 'bg-ag-ai-foreground',
    border: 'border-ag-ai-foreground',
    label: 'v4.kind.ai',
  },
};
