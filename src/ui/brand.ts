// pintiv's UI follows the project's Branding (the config's `branding`), read each time feedback
// opens. `theme` `light` or `dark` forces pintiv's own UI (in its shadow root) into that scheme;
// `auto`, or no value, follows `prefers-color-scheme`. It never touches the site's own styles.
// Each theme's accent color replaces pintiv's blue in that scheme: pins and the pintiv button,
// primary buttons, links and switches, selection and the drawing tools' selected tool. Text on the
// accent is white or near-black, whichever has more contrast (WCAG); where the accent is text or a
// line on pintiv's surfaces, it's moved toward black or white as little as needed to stay readable.
// Pins and the pintiv button follow pintiv's pin visibility rule (pinEdge): on an accent with under
// 3:1 contrast with white, what is drawn in white on a pin (its border, its hole, a ring, the text
// and mark on it) is dark ink instead, so the pin's color and its edge are always opposites and
// one of them stands out on any page. A null color keeps pintiv's blue. Pure functions, unit-tested; the stylesheet's own colors are
// the fallbacks of the custom properties set here (var(--pv-on,#fff) and the like). SURFACE (the
// sheets' background, light and dark) is the status chips' (chip.ts).
import { SURFACE } from './chip.ts';

/** `light` or `dark` forces pintiv's UI into that scheme; `auto` follows `prefers-color-scheme`. */
export type BrandTheme = 'light' | 'dark' | 'auto';

/** pintiv's blue: the accent when a theme has none. */
export const BLUE = '#2504fd';
export const WHITE = '#ffffff';
/** The dark text on a light accent (the dashboard's Branding preview uses the same). */
export const NEAR_BLACK = '#0a1a1a';

const HEX = /^#[0-9a-f]{6}$/i;

/** `#rrggbb` (lowercase) from the API's `#RRGGBB`, or null for anything else. */
export const hexOrNull = (v: unknown): string | null => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : null);

/** The theme from the API's `branding.theme`: anything but `light` or `dark` is `auto`. */
export const themeOf = (v: unknown): BrandTheme => (v === 'light' || v === 'dark' ? v : 'auto');

/** [r, g, b], 0 to 255. */
export const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** WCAG 2's relative luminance. */
export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = rgb(hex).map((c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2's contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Text and icons on the accent: white or near-black, whichever has more contrast (white on a tie). */
export const onAccent = (accent: string): string => (contrast(WHITE, accent) >= contrast(NEAR_BLACK, accent) ? WHITE : NEAR_BLACK);

/** `a` moved toward `b` by `t` (0: `a`, 1: `b`), per sRGB channel. */
export function mix(a: string, b: string, t: number): string {
  const y = rgb(b);
  return `#${rgb(a)
    .map((c, i) => Math.round(c + ((y[i] ?? c) - c) * t).toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * `color` moved toward black (on light backgrounds) or white (on dark ones), as little as needed,
 * until it has `min` contrast on every background: the accent used as text or a line. At worst
 * black or white (20 steps of 5%).
 */
export function readable(color: string, backgrounds: readonly string[], min: number): string {
  const dark = luminance(backgrounds[0] ?? WHITE) < 0.18;
  const to = dark ? WHITE : '#000000';
  for (let i = 0; i <= 20; i++) {
    const c = mix(color, to, i / 20);
    if (backgrounds.every((bg) => contrast(c, bg) >= min)) return c;
  }
  return to;
}

/**
 * CSS for the theme: `light` declarations for the light scheme, `dark` for the dark one, on
 * `sel`. A forced theme keeps only its own (no media query); `auto` puts each under its
 * `prefers-color-scheme`. An empty side adds nothing (the stylesheet's own colors stay).
 */
export function schemed(sel: string, theme: BrandTheme, light: string, dark: string): string {
  const l = light && `${sel}{${light}}`;
  const d = dark && `${sel}{${dark}}`;
  if (theme === 'light') return l;
  if (theme === 'dark') return d;
  return (l && `@media not all and (prefers-color-scheme:dark){${l}}`) + (d && `@media (prefers-color-scheme:dark){${d}}`);
}


export interface Branding {
  theme: BrandTheme;
  /** The light theme's accent (`#rrggbb`), or null for pintiv's blue. */
  light: string | null;
  /** The dark theme's accent, or null for pintiv's blue. */
  dark: string | null;
}

/** No Branding: follow the browser, in pintiv's blue. */
export const NO_BRANDING: Readonly<Branding> = { theme: 'auto', light: null, dark: null };

/**
 * The config's `branding`, read leniently: an absent or unknown `theme` is `auto`; an absent or
 * invalid color (anything but `#RRGGBB`) is null.
 */
export function brandingOf(raw: unknown): Branding {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...NO_BRANDING };
  const b = raw as Record<string, unknown>;
  return { theme: themeOf(b.theme), light: hexOrNull(b.accentColor), dark: hexOrNull(b.accentColorDark) };
}

/** An organization's referral link: `https://pintiv.com/r/` and 8 characters of its code alphabet (no 0, 1, I, L or O). */
const REFERRAL_URL = /^https:\/\/pintiv\.com\/r\/[2-9A-HJKMNP-Z]{8}$/;

/**
 * `branding.referralUrl` (the config's branding, as sent), the link of the "Powered by
 * pintiv" line under the sheets; null when absent or anything but a referral link (the line stays plain
 * text). Read when feedback opens, so the page-load part stays as small as before. Never throws.
 */
export function referralUrlOf(raw: unknown): string | null {
  try {
    const url = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).referralUrl : null;
    return typeof url === 'string' && REFERRAL_URL.test(url) ? url : null;
  } catch {
    return null;
  }
}

/** The navy of the pin preview card (pin-card.ts), the same in both schemes. */
const INVERSE = '#040838';

/** The dark ink that replaces white on a light pin: pintiv's navy. */
export const INK = INVERSE;

/**
 * pintiv's pin visibility rule (WCAG 2.2's 3:1 for marks): true when `accent` has under 3:1 contrast
 * with white (WCAG relative luminance), so white on a pin in it would disappear on a white page.
 * Exactly 3:1 is enough.
 */
export const needsDarkEdge = (accent: string): boolean => contrast(WHITE, accent) < 3;

/**
 * The edge color of a pin in `accent`: dark ink under 3:1 with white, white otherwise. Its border,
 * the hole in the dropped pin, a badge's ring, and the text and mark on it, and the pintiv button's
 * ring and mark. The soft shadow under a pin stays either way.
 */
export const pinEdge = (accent: string): string => (needsDarkEdge(accent) ? INK : WHITE);
/** How strongly the accent tints the selected and hovered backgrounds (--pv-soft, --pv-tile) over the surface. */
const SOFT = { light: 0.08, dark: 0.14 } as const;
const TILE = { light: 0.08, dark: 0.2 } as const;

const MEDIA_DARK = '@media (prefers-color-scheme:dark){';

/**
 * `css` with its dark-scheme rules (`@media (prefers-color-scheme:dark){…}`) for `theme`: kept
 * under their media query (`auto`), applied always (`dark`) or dropped (`light`). The rest is kept
 * as is, in order, so the cascade is the same as the matching scheme's.
 */
export function forceTheme(css: string, theme: BrandTheme): string {
  if (theme === 'auto') return css;
  let out = '';
  let at = 0;
  for (let i = css.indexOf(MEDIA_DARK); i >= 0; i = css.indexOf(MEDIA_DARK, at)) {
    const open = i + MEDIA_DARK.length;
    let depth = 1;
    let j = open;
    for (; j < css.length && depth > 0; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
    }
    // Unbalanced (never in pintiv's own sheets): keep the rest as it is.
    if (depth > 0) break;
    out += css.slice(at, i) + (theme === 'dark' ? css.slice(open, j - 1) : '');
    at = j;
  }
  return out + css.slice(at);
}

/**
 * One scheme's custom properties for `accent` on `surface` (empty for none: the stylesheet's own
 * colors stay). --pv-blue the accent's fills; --pv-on the text and icons on them; --pv-rgb its
 * channels for translucent fills; --pv-hover a hovered fill and --pv-onh the text on it; --pv-soft, --pv-tile and
 * --pv-tint the accent's light tints over the surface (selected chips, switches on, tiles);
 * --pv-link and --pv-atext the accent as text there (4.5:1); --pv-ring focus rings and lines on the
 * surface (3:1); --pv-inv on the navy card (3:1). The pins over the page (pinEdge()): --pv-pe what's
 * drawn in white on a pin (dropped pin's backing and hole, your pins' ring, text and mark on a filled
 * badge and the markers); --pv-pk the filled badges' and markers' ring (the accent itself, or the ink
 * on a light accent); --pv-pf the fill of the others' pins (white, or the ink) and --pv-onw their
 * number (the accent readable on white, 4.5:1, or the accent itself on the ink).
 */
export function schemeVars(accent: string | null, scheme: 'light' | 'dark'): string {
  if (!accent) return '';
  const surface = SURFACE[scheme];
  const soft = mix(surface, accent, SOFT[scheme]);
  const tile = mix(surface, accent, TILE[scheme]);
  const text = readable(accent, [surface, soft, tile], 4.5);
  const hover = mix(accent, '#000000', 0.15);
  const dark = needsDarkEdge(accent);
  return (
    `--pv-blue:${accent};--pv-on:${onAccent(accent)};--pv-rgb:${rgb(accent).join()};--pv-hover:${hover};--pv-onh:${onAccent(hover)};` +
    `--pv-soft:${soft};--pv-tile:${tile};--pv-tint:${soft};--pv-link:${text};--pv-atext:${text};` +
    `--pv-ring:${readable(accent, [surface], 3)};--pv-inv:${readable(accent, [INVERSE], 3)};` +
    `--pv-pe:${pinEdge(accent)};--pv-pk:${dark ? INK : accent};--pv-pf:${dark ? INK : WHITE};--pv-onw:${dark ? accent : readable(accent, [WHITE], 4.5)}`
  );
}

/**
 * The pintiv button's custom properties for `accent` (core/button.ts): the disc (and its shadow,
 * mixed from it), the mark on it and the disc's ring (both the pin's edge color, pinEdge(): the
 * ink on a light accent, white otherwise), and the ring and mark on the white disc while on and its
 * focus ring (the accent readable on white, 3:1). The page load sets the first two from the
 * config's buttonColors before this loads (core/pintiv.ts).
 */
export function buttonVars(accent: string | null): string {
  if (!accent) return '';
  return `--pv-a:${accent};--pv-ao:${pinEdge(accent)};--pv-aw:${readable(accent, [WHITE], 3)}`;
}

/**
 * The stylesheet that brands pintiv's layer and its button: each scheme's accent under its
 * scheme (both under `prefers-color-scheme` for `auto`; only the forced one's otherwise), and a
 * forced theme's `color-scheme` (scrollbars and form controls in pintiv's UI). Empty without
 * Branding, so pintiv looks as it always has.
 */
export function brandCss(b: Branding): string {
  const scheme = b.theme === 'auto' ? '' : `.pv-layer{color-scheme:${b.theme}}`;
  return (
    scheme +
    schemed('.pv-layer', b.theme, schemeVars(b.light, 'light'), schemeVars(b.dark, 'dark')) +
    schemed('.pv-launch', b.theme, buttonVars(b.light), buttonVars(b.dark))
  );
}
