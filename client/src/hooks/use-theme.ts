/**
 * The colour theme as a tiny external store.
 *
 * Not a provider: the theme is read before React mounts (index.html applies
 * it pre-paint from localStorage so the first frame is already the right
 * colour) and written from one control, so a module-level value with
 * subscribers is enough and every component that asks sees the same answer.
 */

import { useSyncExternalStore } from 'react';
import {
  DEFAULT_COLOR_SCHEME,
  DEFAULT_THEME,
  LANDING_FALLBACK_THEME,
  LANDING_LOOK_KEY,
  LANDING_THEMES,
  SCHEMED_THEMES,
  SCHEME_STORAGE_KEY,
  THEME_STORAGE_KEY,
  isAccentTheme,
  isColorScheme,
  landingThemeOf,
  type AccentTheme,
  type ColorScheme,
} from '@shared/theme';

function readStored(): AccentTheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return isAccentTheme(raw) ? raw : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function readScheme(): ColorScheme {
  try {
    const raw = localStorage.getItem(SCHEME_STORAGE_KEY);
    return isColorScheme(raw) ? raw : DEFAULT_COLOR_SCHEME;
  } catch {
    return DEFAULT_COLOR_SCHEME;
  }
}

const systemDark =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

let scheme: ColorScheme = typeof window !== 'undefined' ? readScheme() : DEFAULT_COLOR_SCHEME;
/** The theme painted on the page right now: the chosen one, or a preview. */
let painted: AccentTheme = DEFAULT_THEME;

function isDark(theme: AccentTheme): boolean {
  if (!SCHEMED_THEMES.includes(theme)) return false;
  return scheme === 'dark' || (scheme === 'system' && !!systemDark?.matches);
}

/**
 * The default theme is the bare document; any other sets data-accent. The
 * .dark class rides along only while a theme drawn in both schemes is
 * showing, so the dark tokens never meet a palette that has none.
 */
function applyToDocument(theme: AccentTheme) {
  const root = document.documentElement;
  painted = theme;
  if (theme === DEFAULT_THEME) root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', theme);
  root.classList.toggle('dark', isDark(theme));
}

/** Whether this browser holds a choice (menu or account), not just the default. */
function readChosen(): boolean {
  try {
    return isAccentTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return false;
  }
}

let current: AccentTheme = typeof window !== 'undefined' ? readStored() : DEFAULT_THEME;
let chosen = typeof window !== 'undefined' ? readChosen() : false;
const listeners = new Set<() => void>();

// On the landing page the pre-paint script has already painted the page's
// own look (see useLandingTheme); repainting the stored theme here would
// flash it for a frame before the page takes over.
if (typeof window !== 'undefined') {
  const shown = document.documentElement.getAttribute('data-accent');
  painted = isAccentTheme(shown) ? shown : DEFAULT_THEME;
  if (window.location.pathname !== '/') applyToDocument(current);
}

export function getTheme(): AccentTheme {
  return current;
}

/** Whether this device holds a theme someone picked, rather than the default. */
export function hasChosenTheme(): boolean {
  return chosen;
}

export function setTheme(theme: AccentTheme) {
  // Picking the theme already showing still counts: it turns the default
  // into a choice, which the landing page's random look must then respect.
  if (!isAccentTheme(theme) || (theme === current && chosen)) return;
  current = theme;
  chosen = true;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode or blocked storage: the theme still applies for this page.
  }
  applyToDocument(theme);
  listeners.forEach((l) => l());
}

/**
 * Quick Look: paint the page in a theme without choosing it. Pass null to
 * return to the chosen one. Used by the Appearance gallery on hover, so a
 * member sees teal on the real page before committing to it.
 */
export function previewTheme(theme: AccentTheme | null) {
  applyToDocument(theme ?? current);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => DEFAULT_THEME);
  return { theme, setTheme };
}

export function getColorScheme(): ColorScheme {
  return scheme;
}

/** Light, dark or the device's own, for Agora; kept on this device. */
export function setColorScheme(next: ColorScheme) {
  if (!isColorScheme(next) || next === scheme) return;
  scheme = next;
  try {
    localStorage.setItem(SCHEME_STORAGE_KEY, next);
  } catch {
    // Blocked storage: the scheme still applies for this page.
  }
  applyToDocument(painted);
  listeners.forEach((l) => l());
}

// 'system' follows the device as it changes (an evening switch to dark).
systemDark?.addEventListener?.('change', () => {
  if (scheme === 'system') applyToDocument(painted);
});

export function useColorScheme() {
  const value = useSyncExternalStore(subscribe, getColorScheme, () => DEFAULT_COLOR_SCHEME);
  return { scheme: value, setScheme: setColorScheme };
}

/**
 * The look this visitor gets on the landing page, which comes in navy or
 * spray only. A theme they chose wins (another theme, Agora included, shows
 * as navy there);
 * someone who never chose is dealt one of the two at random, once, and keeps
 * it on later visits. index.html deals it before the first paint, with the
 * same key, so the page never flashes the other look.
 */
let dealt: AccentTheme | null = null;

function dealtLook(): AccentTheme {
  if (dealt) return dealt;
  try {
    const kept = localStorage.getItem(LANDING_LOOK_KEY);
    if (isAccentTheme(kept) && LANDING_THEMES.includes(kept)) return (dealt = kept);
    dealt = LANDING_THEMES[Math.floor(Math.random() * LANDING_THEMES.length)];
    localStorage.setItem(LANDING_LOOK_KEY, dealt);
  } catch {
    dealt = LANDING_FALLBACK_THEME;
  }
  return dealt;
}

export function useLandingTheme(): AccentTheme {
  const choice = useSyncExternalStore(subscribe, () => (chosen ? current : ''), () => '');
  return isAccentTheme(choice) ? landingThemeOf(choice) : dealtLook();
}
