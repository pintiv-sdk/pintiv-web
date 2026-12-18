// pinHere()/pointOut(): the spread and the prompt that points at the button pin mode came from.
// Pure placement math, for tests.
import type { ButtonPosition, ViewRect } from '../shared/types.ts';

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

/** The button's disc: 56 px. */
const DISC = 56;
/** The chooser's gap above the button, and its arrow's half width. */
const POP_GAP = 16;
const ARROW = 8;

/**
 * Where the chooser and the My feedback popover sit (their CSS custom properties, set on pintiv's
 * layer): above the button, on its corner's side, the arrow at the disc's centre. Absent or
 * partial, the default corner and offsets (bottom-right, 24 px in): right 24, bottom 96, arrow 44.
 * With the window's height `vh` (the button may be moved up the page): below
 * the button when its disc's middle is in the window's top half (`--pv-pop-t`, the arrow on top),
 * and its height kept to the room on that side.
 */
export function popoverPlace(p: Readonly<ButtonPosition> | undefined, vh?: number): Record<string, string> {
  const left = p?.corner === 'bottom-left';
  const x = p?.x ?? 24;
  const y = p?.y ?? 24;
  const pop = `${x}px`;
  const arrow = `${x + DISC / 2 - ARROW}px`;
  const room = (n: number): string => `${Math.max(160, Math.round(n))}px`;
  const fit: Record<string, string> =
    vh === undefined || !Number.isFinite(vh)
      ? {}
      : popBelow(y, vh)
        ? {
            '--pv-pop-b': 'auto',
            '--pv-pop-t': `${vh - y + POP_GAP}px`,
            '--pv-pop-h': room(y - POP_GAP - 24),
            '--pv-arr-b': 'auto',
            '--pv-arr-t': `${vh - y + POP_GAP - ARROW}px`,
          }
        : { '--pv-pop-t': 'auto', '--pv-pop-h': room(vh - y - DISC - POP_GAP - 24), '--pv-arr-t': 'auto' };
  return {
    '--pv-pop-l': left ? pop : 'auto',
    '--pv-pop-r': left ? 'auto' : pop,
    '--pv-pop-b': `${y + DISC + POP_GAP}px`,
    // Kept inside the window, 8 px from its far side.
    '--pv-pop-mw': `${x + 8}px`,
    '--pv-arr-l': left ? arrow : 'auto',
    '--pv-arr-r': left ? 'auto' : arrow,
    '--pv-arr-b': `${y + DISC + ARROW}px`,
    ...fit,
  };
}

/** Whether the popover opens below a button `y` px from the bottom of a window `vh` tall (its disc's middle in the top half). */
export const popBelow = (y: number, vh: number): boolean => y + DISC / 2 > vh / 2;
