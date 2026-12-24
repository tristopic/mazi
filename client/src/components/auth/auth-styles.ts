/**
 * The institutional idiom of the signed-out pages, in one place.
 *
 * These lived as local constants in auth-page.tsx while it was the only
 * signed-out page. Password reset, address confirmation and unsubscribe are
 * now signed-out pages too, and they are reached at exactly the moments
 * someone is most likely to doubt the message is genuine — a link from an
 * email, in a browser where they are not logged in. A confirmation page that
 * looks nothing like the platform reads as a phishing page.
 *
 * Tokens only, 120ms colour transitions, matching the rest of the platform.
 */

export const EYEBROW =
  "ag-label-caption uppercase text-ink-soft";

export const BUTTON_BASE =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm px-4 ag-label-console transition-[opacity,background-color] duration-[120ms] disabled:cursor-not-allowed disabled:opacity-40";

export const BUTTON_PRIMARY = `${BUTTON_BASE} bg-strong text-strong-fg hover:opacity-90`;

export const BUTTON_SECONDARY = `${BUTTON_BASE} border border-line bg-surface text-ink hover:bg-sunken`;

export const LINK_CLASS =
  "ag-label-link text-kyanos transition-colors duration-[120ms] hover:underline underline-offset-2";

export const INPUT_CLASS =
  "h-[42px] rounded-sm border-line-strong bg-surface ag-reading-comment text-ink placeholder:text-ink-faint transition-colors duration-[120ms] focus-visible:outline-none focus-visible:border-transparent focus-visible:shadow-[inset_0_0_0_2px_hsl(var(--ring))]";

export const CHECKBOX_CLASS =
  "mt-0.5 h-4 w-4 rounded-[2px] border border-ink bg-surface data-[state=checked]:bg-ink data-[state=checked]:text-paper";
