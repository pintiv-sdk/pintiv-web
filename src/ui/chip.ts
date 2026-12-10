// The status chip (the pin's thread, My feedback): the config's status name on a light wash of its
// color. The text starts as the status color itself and, where that reads too faintly (pintiv
// blue on the dark surface, a pale yellow on white), is moved toward white or black, as little as
// needed, until it meets WCAG's 4.5:1 against the wash. As sdk-ios StatusChipContrast.swift, but
// in both light and dark mode. Pure math plus one small DOM builder; never throws.
import type { SdkStatus } from '../shared/types.ts';
import { h } from './dom.ts';

/** The wash: the status color at this alpha over the surface (as on mobile). */
export const WASH_ALPHA = 0.14;
/** WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;
/** The box's surface, light and dark (--pv-surface in src/ui/styles.ts). */
export const SURFACE = { light: '#ffffff', dark: '#1d1b2b' } as const;
/** A malformed color shows as the muted text color (#5b6079). */
const FALLBACK: RGB = [0x5b, 0x60, 0x79];
const SURFACE_RGB: Record<'light' | 'dark', RGB> = { light: [255, 255, 255], dark: [0x1d, 0x1b, 0x2b] };
const STEP = 0.02;

type RGB = [number, number, number];

const HEX = /^#?([0-9a-f]{6})$/i;

function parse(hex: string): RGB | null {
  const m = HEX.exec(typeof hex === 'string' ? hex.trim() : '');
  if (!m?.[1]) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (c: RGB): string => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/** WCAG relative luminance of an sRGB color (channels 0–255). */
function luminance(c: RGB): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** `top` at `alpha` over `bottom` (sRGB source-over). */
const blend = (top: RGB, alpha: number, bottom: RGB): RGB => [
  top[0] * alpha + bottom[0] * (1 - alpha),
  top[1] * alpha + bottom[1] * (1 - alpha),
  top[2] * alpha + bottom[2] * (1 - alpha),
];

/** Rounded to whole channels, as the browser draws a hex color. */
const round = (c: RGB): RGB => c.map((v) => Math.round(Math.min(255, Math.max(0, v)))) as RGB;

/** The WCAG contrast ratio (1–21) of two `#RRGGBB` colors; 1 when either is malformed. */
export function contrastRatio(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return 1;
  return ratio(x, y);
}

function ratio(x: RGB, y: RGB): number {
  const la = luminance(x);
  const lb = luminance(y);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The chip's colors for a status color (`#RRGGBB`) on the box's light or dark surface: `bg`, the
 * wash (opaque), and `fg`, the status color moved toward white or black (whichever reads better)
 * the least that reaches 4.5:1 on `bg`. Both `#rrggbb`. A malformed color uses the muted gray.
 */
export function chipColors(hex: string, dark: boolean): { bg: string; fg: string } {
  const status = parse(hex) ?? FALLBACK;
  const surface = SURFACE_RGB[dark ? 'dark' : 'light'];
  const bg = round(blend(status, WASH_ALPHA, surface));
  const fg0 = round(status);
  if (ratio(fg0, bg) >= MIN_CONTRAST) return { bg: toHex(bg), fg: toHex(fg0) };
  const white: RGB = [255, 255, 255];
  const black: RGB = [0, 0, 0];
  const target = ratio(white, bg) >= ratio(black, bg) ? white : black;
  for (let amount = STEP; amount < 1; amount += STEP) {
    const moved = round(blend(target, amount, status));
    if (ratio(moved, bg) >= MIN_CONTRAST) return { bg: toHex(bg), fg: toHex(moved) };
  }
  return { bg: toHex(bg), fg: toHex(target) };
}

/** The status with this ID in the config's statuses, or null (no chip). */
export function findStatus(statuses: readonly SdkStatus[] | undefined, id: string | null | undefined): SdkStatus | null {
  if (!id || !statuses || typeof statuses[Symbol.iterator] !== 'function') return null;
  const key = id.toLowerCase();
  for (const s of statuses) if (typeof s?.id === 'string' && s.id.toLowerCase() === key) return s;
  return null;
}

/**
 * The chip for `statusId`, or null when it isn't one of the config's statuses. Its light and dark
 * colors are set as CSS variables, so the chip follows prefers-color-scheme live (CHIP_CSS).
 */
export function statusChip(statuses: readonly SdkStatus[] | undefined, statusId: string | null | undefined): HTMLElement | null {
  const s = findStatus(statuses, statusId);
  if (!s || typeof s.name !== 'string' || s.name.length === 0) return null;
  const light = chipColors(s.color, false);
  const dark = chipColors(s.color, true);
  const el = h('span', { class: 'pv-chip', 'aria-label': `Status: ${s.name}`, role: 'img' }, s.name);
  el.style.setProperty('--pv-chip-bg', light.bg);
  el.style.setProperty('--pv-chip-fg', light.fg);
  el.style.setProperty('--pv-chip-bgd', dark.bg);
  el.style.setProperty('--pv-chip-fgd', dark.fg);
  return el;
}

/** The chip's CSS (add it to the shadow root's stylesheet once, beside THREAD_CSS). */
export const CHIP_CSS = `
.pv-chip{flex:none;display:inline-block;max-width:180px;padding:2px 8px;border-radius:6px;font-size:12px;font-weight:500;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--pv-chip-bg);color:var(--pv-chip-fg)}
@media (prefers-color-scheme:dark){.pv-chip{background:var(--pv-chip-bgd);color:var(--pv-chip-fgd)}}
`;
