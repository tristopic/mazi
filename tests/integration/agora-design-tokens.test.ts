/**
 * The Agora Design System (client/src/styles/agora-tokens.css) against its
 * own rules (docs/AGORA_DESIGN_SYSTEM.md):
 *
 *   - every colour token exists in light (:root) and in dark (.dark), and
 *     the Tailwind list in agora-colors.ts names exactly those tokens;
 *   - rule 1: every neutral is a true grey, R = G = B;
 *   - rule 6: every text-on-ground pairing the system offers reaches 4.5:1,
 *     in light and in dark;
 *   - the shadcn HSL triplets index.css gives the Agora theme are the Agora
 *     hex values, so a hand conversion cannot drift from Figma.
 *
 * Reads the CSS as text: no browser, no database.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGORA_COLOR_TOKENS } from '../../client/src/styles/agora-colors';

const root = path.resolve(__dirname, '..', '..');
const tokensCss = readFileSync(path.join(root, 'client/src/styles/agora-tokens.css'), 'utf8');
const indexCss = readFileSync(path.join(root, 'client/src/index.css'), 'utf8');

type Rgb = [number, number, number];

/** The declarations of the first rule whose selector text is exactly `selector`. */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const light = block(tokensCss, ':root');
const dark = block(tokensCss, '.dark');

function hex(value: string): Rgb {
  const m = value.match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error(`not a hex colour: ${value}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hsl(triplet: string): Rgb {
  const [h, s, l] = triplet.replace(/%/g, '').split(/\s+/).map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SCHEMES = { light, dark } as const;
const color = (scheme: Record<string, string>, name: string) => hex(scheme[`--ag-${name}`]);

/** Text (or icon) token → the grounds it is meant to sit on. */
const PAIRS: [string, string[]][] = [
  ...['text-primary', 'text-secondary', 'text-tertiary', 'action-default'].map(
    (fg) => [fg, ['surface-canvas', 'surface-raised', 'surface-subtle', 'surface-hover', 'state-selected-background']] as [string, string[]],
  ),
  ['text-inverse', ['surface-inverse', 'surface-inverse-raised']],
  ['text-inverse-muted', ['surface-inverse', 'surface-inverse-raised']],
  ['icon-inverse', ['surface-inverse', 'surface-inverse-raised']],
  ['state-lock-foreground', ['state-lock-background']],
  ['vote-on-solid', ['vote-solid']],
  ...['information', 'error', 'pending', 'success', 'warning'].map(
    (s) => [`status-${s}-foreground`, [`status-${s}-background`, 'surface-raised', 'surface-canvas']] as [string, string[]],
  ),
  ...['phase', 'kind', 'governance', 'relationship', 'success', 'warning', 'error', 'privacy'].map(
    (t) => [`tag-${t}-fg`, [`tag-${t}-bg`]] as [string, string[]],
  ),
  ...['talk', 'proposal'].map((z) => [`zone-${z}-foreground`, [`zone-${z}-background`, 'surface-raised', 'surface-canvas']] as [string, string[]]),
  ...['improvement', 'objection', 'question', 'source'].map(
    (k) => [`kind-${k}-foreground`, [`kind-${k}-background`, 'surface-raised', 'surface-canvas']] as [string, string[]],
  ),
  ['ai-foreground', ['ai-background', 'surface-raised', 'surface-canvas']],
];

const NEUTRAL = /^(surface|border|text|icon|action|state)-|^tag-privacy-/;

/** The Figma export (client/src/styles/agora-tokens.figma.json), the source of truth. */
const figma = JSON.parse(readFileSync(path.join(root, 'client/src/styles/agora-tokens.figma.json'), 'utf8')) as {
  light: Record<string, { hex: string }>;
  dark: Record<string, { hex: string }>;
  textStyles: { name: string; style: string; size: number; lineHeight: number; letterSpacingPct: number }[];
};

describe('Agora design tokens', () => {
  it('equals the Figma export, value for value, in light and in dark', () => {
    const mismatches: string[] = [];
    for (const [scheme, values] of Object.entries(SCHEMES)) {
      const exported = figma[scheme as 'light' | 'dark'];
      expect(Object.keys(exported).length, scheme).toBe(64);
      for (const [name, { hex: want }] of Object.entries(exported)) {
        if (name === 'overlay/scrim') continue; // black at 45% / 60%: an rgb() with alpha here
        const got = values[`--ag-${name.replace('/', '-')}`];
        if (got?.toUpperCase() !== want.toUpperCase()) mismatches.push(`${scheme} ${name}: css ${got} figma ${want}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('has one ag-* class per Figma text style, with its size, line height and weight', () => {
    const weights: Record<string, number> = { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800 };
    expect(figma.textStyles.length).toBe(32);
    for (const style of figma.textStyles) {
      const cls = `.ag-${style.name.replace('/', '-')}`;
      const m = tokensCss.match(new RegExp(`\\${cls}\\s*\\{([^}]*)\\}`));
      expect(m, cls).toBeTruthy();
      const body = m![1];
      expect(body, cls).toContain(`font-weight: ${weights[style.style]}`);
      expect(body, cls).toContain(`font-size: ${style.size / 16}rem`);
      expect(body, cls).toContain(`line-height: ${style.lineHeight / 16}rem`);
      if (style.letterSpacingPct) expect(body, cls).toContain(`letter-spacing: ${style.letterSpacingPct / 100}em`);
    }
  });

  it('defines every colour token in light and in dark, and nothing the Tailwind list misses', () => {
    for (const name of AGORA_COLOR_TOKENS) {
      expect(light[`--ag-${name}`], `light --ag-${name}`).toBeTruthy();
      expect(dark[`--ag-${name}`], `dark --ag-${name}`).toBeTruthy();
    }
    const colourTokens = Object.keys(light).filter((k) => /^(#|rgb)/.test(light[k]));
    expect(colourTokens.map((k) => k.slice('--ag-'.length)).sort()).toEqual([...AGORA_COLOR_TOKENS].sort());
    expect(Object.keys(dark).sort()).toEqual(colourTokens.sort());
  });

  it('keeps every neutral a true grey (rule 1)', () => {
    for (const [scheme, values] of Object.entries(SCHEMES)) {
      for (const name of AGORA_COLOR_TOKENS.filter((n) => NEUTRAL.test(n))) {
        const value = values[`--ag-${name}`];
        if (!value.startsWith('#')) continue; // the scrim is black at an alpha
        const [r, g, b] = hex(value);
        expect(r === g && g === b, `${scheme} ${name} ${value}`).toBe(true);
      }
    }
  });

  it('gives every text pairing at least 4.5:1 in light and in dark (rule 6)', () => {
    const failures: string[] = [];
    for (const [scheme, values] of Object.entries(SCHEMES)) {
      for (const [fg, grounds] of PAIRS) {
        for (const bg of grounds) {
          const ratio = contrast(color(values, fg), color(values, bg));
          if (ratio < 4.5) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('maps the shadcn tokens of the Agora theme onto the Agora values', () => {
    const agoraLight = block(indexCss, '  :root:not([data-accent]),\n  [data-accent="agora"]');
    const agoraDark = block(indexCss, '  .dark:not([data-accent]),\n  .dark [data-accent="agora"]');
    const expected: Record<string, string> = {
      '--background': 'surface-canvas',
      '--foreground': 'text-primary',
      '--card': 'surface-raised',
      '--popover': 'surface-raised',
      '--primary': 'surface-inverse',
      '--accent': 'action-default',
      '--secondary': 'surface-subtle',
      '--muted': 'surface-subtle',
      '--muted-foreground': 'text-tertiary',
      '--destructive': 'status-error-foreground',
      '--border': 'border-default',
      '--input': 'border-strong',
      '--ring': 'zone-proposal-foreground',
      '--chart-1': 'vote-solid',
    };
    const SHADCN = /^--(background|foreground|card|popover|primary|accent|secondary|muted|destructive|border|input|ring)(-foreground)?$|^--chart-\d$|^--sidebar-/;
    const shadcnKeys = (values: Record<string, string>) => Object.keys(values).filter((k) => SHADCN.test(k)).sort();
    // The dark block repeats every triplet the light one sets (its selector
    // outranks .dark), so no light value is left behind in dark.
    expect(shadcnKeys(agoraDark)).toEqual(shadcnKeys(agoraLight));
    expect(shadcnKeys(agoraLight).length).toBeGreaterThan(30);
    for (const [scheme, shadcn, tokens] of [['light', agoraLight, light], ['dark', agoraDark, dark]] as const) {
      for (const [variable, token] of Object.entries(expected)) {
        const got = hsl(shadcn[variable]);
        const want = color(tokens, token);
        got.forEach((channel, i) => expect(Math.abs(channel - want[i]), `${scheme} ${variable} ≈ ${token}`).toBeLessThanOrEqual(2));
      }
      for (const [fg, bg] of [
        ['--foreground', '--background'], ['--card-foreground', '--card'], ['--popover-foreground', '--popover'],
        ['--primary-foreground', '--primary'], ['--accent-foreground', '--accent'], ['--secondary-foreground', '--secondary'],
        ['--muted-foreground', '--muted'], ['--muted-foreground', '--card'], ['--muted-foreground', '--background'],
        ['--destructive-foreground', '--destructive'], ['--sidebar-foreground', '--sidebar-background'],
      ]) {
        const ratio = contrast(hsl(shadcn[fg]), hsl(shadcn[bg]));
        expect(ratio, `${scheme} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('Agora as the default theme', async () => {
  const theme = await import('../../shared/theme');
  const indexHtml = readFileSync(path.join(root, 'client/index.html'), 'utf8');

  it('is the first and default theme; the other eight stay selectable', () => {
    expect(theme.ACCENT_THEMES[0]).toBe('agora');
    expect(theme.DEFAULT_THEME).toBe('agora');
    expect(theme.THEME_SWATCH.agora).toBe('#333333');
    expect(theme.ACCENT_THEMES).toEqual(['agora', 'navy', 'teal', 'burgundy', 'brown', 'marble', 'parliament', 'spray', 'poster']);
    expect(theme.isAccentTheme('agora')).toBe(true); // the server validates with this
  });

  it('keeps the landing page in its two looks', () => {
    expect(theme.landingThemeOf('agora')).toBe('navy');
    expect(theme.landingThemeOf('spray')).toBe('spray');
  });

  it('agrees with the pre-paint script in index.html', () => {
    expect(indexHtml).toContain(`localStorage.getItem('${theme.THEME_STORAGE_KEY}')`);
    expect(indexHtml).toContain(`localStorage.getItem('${theme.SCHEME_STORAGE_KEY}')`);
    expect(indexHtml).toContain(`maziTheme !== '${theme.DEFAULT_THEME}'`);
    expect(theme.COLOR_SCHEMES).toEqual(['light', 'dark', 'system']);
    expect(theme.DEFAULT_COLOR_SCHEME).toBe('light');
  });
});
