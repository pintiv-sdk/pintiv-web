// pinHere()/pointOut(): the spread and the prompt that points at the button pin mode came from.
// Pure placement math, for tests.
import type { ViewRect } from '../shared/types.ts';

export interface Size {
  w: number;
  h: number;
}

export interface PromptPlace {
  left: number;
  top: number;
  /** Under `from` (it's in the top half of the viewport) or above it (bottom half). */
  side: 'below' | 'above';
  /** Where the prompt's pointer sits along its width, in px from its left (towards from's centre). */
  arrow: number;
}

const GAP = 10;
const EDGE = 8;
const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(lo, hi), Math.max(lo, v));

/**
 * The prompt beside `from` (its box in stage coordinates, so `barH` lower on screen): under it when
 * its centre is in the top half of the viewport, above it in the bottom half; kept inside the
 * viewport and clear of the bar.
 */
export function promptPlacement(from: ViewRect, size: Size, viewport: Size, barH: number): PromptPlace {
  const cx = from.left + from.width / 2;
  const top = from.top + barH;
  const bottom = top + from.height;
  // Where the button shows on screen decides the half.
  const side: PromptPlace['side'] = top + from.height / 2 < viewport.h / 2 ? 'below' : 'above';
  const left = clamp(cx - size.w / 2, EDGE, viewport.w - size.w - EDGE);
  const y = side === 'below' ? bottom + GAP : top - GAP - size.h;
  const minTop = barH + EDGE;
  return {
    left: Math.round(left),
    top: Math.round(clamp(y, minTop, viewport.h - size.h - EDGE)),
    side,
    arrow: Math.round(clamp(cx - left, 14, size.w - 14)),
  };
}

/** Whether `from`'s centre (stage coordinates: the stage sits barH lower, under the bar) shows in pin mode. */
export function onScreen(from: ViewRect, viewportH: number, barH: number): boolean {
  const cy = from.top + from.height / 2 + barH;
  return cy > barH && cy < viewportH;
}

/** Where the spread starts (stage coordinates), and the radius that covers the stage. */
export function spreadCircle(from: ViewRect | null, stage: Size): { x: number; y: number; r: number } {
  // Clamped into the stage: a button under the bar spreads from the nearest edge.
  const x = from ? Math.min(stage.w, Math.max(0, from.left + from.width / 2)) : stage.w / 2;
  const y = from ? Math.min(stage.h, Math.max(0, from.top + from.height / 2)) : stage.h / 2;
  const r = Math.max(Math.hypot(x, y), Math.hypot(stage.w - x, y), Math.hypot(x, stage.h - y), Math.hypot(stage.w - x, stage.h - y));
  return { x: Math.round(x), y: Math.round(y), r: Math.ceil(r) };
}

export const SPREAD_MS = 300;
/** Decelerating (Material's emphasized decelerate). */
export const SPREAD_EASING = 'cubic-bezier(0.05, 0.7, 0.1, 1)';
