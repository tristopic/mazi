/**
 * The member's colour theme.
 *
 * Agora, the default, wears the Agora Design System (client/src/styles/
 * agora-tokens.css, docs/AGORA_DESIGN_SYSTEM.md): true greys, Sofia Sans,
 * and a light or a dark scheme. Eight more palettes stay selectable: four
 * from the colours of the MAZI logo set, and four born as design sketches
 * for two audiences — Marble and Parliament for members who want an
 * institution, Spray and Poster for members who want a movement. A theme
 * re-inks the whole interface — the ink family, the paper and line tints,
 * the accent and its wash, the dark ceremony ground — through the tokens in
 * index.css. Yes stays green and no stays red in every theme (Agora takes
 * its status greens and reds), and the ceremony bronze never moves, so no
 * palette can be mistaken for a ballot choice.
 *
 * Shared so the server validates exactly the set the client offers.
 */

export const ACCENT_THEMES = ['agora', 'navy', 'teal', 'burgundy', 'brown', 'marble', 'parliament', 'spray', 'poster'] as const;
export type AccentTheme = (typeof ACCENT_THEMES)[number];

/** Agora is the default look; it is the no-attribute state. */
export const DEFAULT_THEME: AccentTheme = 'agora';

/**
 * The theme every account was created with before Agora existed: the
 * column default in shared/db/users.ts. An account that says 'navy' may
 * never have chosen anything, so ThemeSync does not impose it on a device
 * that holds no choice of its own.
 */
export const LEGACY_DEFAULT_THEME: AccentTheme = 'navy';

/** localStorage key; also read by the pre-paint script in index.html. */
export const THEME_STORAGE_KEY = 'mazi-theme';

export function isAccentTheme(value: unknown): value is AccentTheme {
  return typeof value === 'string' && (ACCENT_THEMES as readonly string[]).includes(value);
}

/** The accent itself, for swatches in the picker. Mirrors --kyanos in index.css. */
export const THEME_SWATCH: Record<AccentTheme, string> = {
  agora: '#333333',
  navy: '#0B4C8C',
  teal: '#1F7A6C',
  burgundy: '#8B2F4A',
  brown: '#8A6530',
  marble: '#8A6420',
  parliament: '#D0AB4F',
  spray: '#C6FF00',
  poster: '#2D3BFF',
};

/** Which themes paint a dark ground; the picker groups by audience, not by this. */
export const DARK_THEMES: readonly AccentTheme[] = ['parliament', 'spray'];

/**
 * Light or dark, for the themes drawn in both (Agora). 'system' follows the
 * device. Kept on the device only; the account stores the theme alone.
 */
export const COLOR_SCHEMES = ['light', 'dark', 'system'] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];
export const DEFAULT_COLOR_SCHEME: ColorScheme = 'light';

/** localStorage key; also read by the pre-paint script in index.html. */
export const SCHEME_STORAGE_KEY = 'mazi-scheme';

/** Themes that come in a light and a dark scheme. */
export const SCHEMED_THEMES: readonly AccentTheme[] = ['agora'];

export function isColorScheme(value: unknown): value is ColorScheme {
  return typeof value === 'string' && (COLOR_SCHEMES as readonly string[]).includes(value);
}

/**
 * The public landing page is designed in two looks only: navy, the ceremony
 * look of the promo film, and spray, the youth look. Any other theme a
 * visitor has picked shows the landing page in navy, without changing their
 * choice for the rest of the app; a visitor who never picked gets one of the
 * two at random (useLandingTheme).
 */
export const LANDING_THEMES: readonly AccentTheme[] = ['navy', 'spray'];

/** The landing look for a theme the landing page is not drawn in. */
export const LANDING_FALLBACK_THEME: AccentTheme = 'navy';

/**
 * localStorage key for the landing look dealt at random to a visitor who
 * never chose a theme; also read by the pre-paint script in index.html.
 */
export const LANDING_LOOK_KEY = 'mazi-landing-look';

export function landingThemeOf(theme: AccentTheme): AccentTheme {
  return LANDING_THEMES.includes(theme) ? theme : LANDING_FALLBACK_THEME;
}
