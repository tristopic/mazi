/**
 * The colour tokens of the Agora Design System, by name.
 *
 * Each name is the Figma variable with "/" turned into "-" (surface/canvas →
 * surface-canvas); agora-tokens.css defines it as --ag-<name> with a light and
 * a dark value, and tailwind.config.ts exposes it as the ag-<name> colour.
 * tests/integration/agora-design-tokens.test.ts keeps this list and the CSS
 * in step.
 */

const STATUSES = ['information', 'error', 'pending', 'success', 'warning'] as const;
const TAGS = ['phase', 'kind', 'governance', 'relationship', 'success', 'warning', 'error', 'privacy'] as const;
const KINDS = ['improvement', 'objection', 'question', 'source'] as const;

export const AGORA_COLOR_TOKENS: readonly string[] = [
  'surface-canvas', 'surface-raised', 'surface-subtle', 'surface-hover', 'surface-inverse', 'surface-inverse-raised',
  'border-default', 'border-strong', 'border-inverse',
  'text-primary', 'text-secondary', 'text-tertiary', 'text-inverse', 'text-inverse-muted', 'icon-inverse',
  'action-default', 'state-selected-background', 'state-lock-foreground', 'state-lock-background', 'overlay-scrim',
  ...STATUSES.flatMap((s) => [`status-${s}-foreground`, `status-${s}-background`]),
  ...TAGS.flatMap((t) => [`tag-${t}-background`, `tag-${t}-foreground`]),
  'zone-talk-foreground', 'zone-talk-background', 'zone-talk-border',
  'zone-proposal-foreground', 'zone-proposal-background', 'zone-proposal-border',
  'vote-solid', 'vote-on-solid',
  ...KINDS.flatMap((k) => [`kind-${k}-foreground`, `kind-${k}-background`]),
  'ai-foreground', 'ai-background',
];
