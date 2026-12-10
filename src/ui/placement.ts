// Where each pin goes when pin mode opens, pure math: the DOM is read through `PlaceEnv`, so
// every branch is unit-testable without layout. Mirrors the iOS SDK's PinPlacer / PinAnchorMath.
// Coordinates are the stage's: the live page's client coordinates less `origin` (the page
// scrolls under pin mode and the stage starts under the bar, so origin is the stage's top-left).
import type { Pin } from './api.ts';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** An anchor path resolved in the live page. */
export interface Resolved {
  /** Its border box, client coordinates. */
  rect: Rect;
  /** Its scroll offset (scrollLeft, scrollTop), for a scroll container. */
  scroll?: Point;
  /** The part of the viewport its scrolling ancestors leave visible, client coordinates. */
  clip?: Rect;
}

export interface PlaceEnv {
  /** The element an anchor path names, or null. May throw (caught). */
  resolve(path: string): Resolved | null;
  /** The viewport (innerWidth x innerHeight): the size of the screenshot pins' x and y are fractions of. */
  viewport: { w: number; h: number };
  /** The stage's visible size (innerWidth x innerHeight - bar). */
  stage: { w: number; h: number };
  /** The page's scroll offset now (scrollX, scrollY): the 'html' container's. */
  pageScroll: Point;
  /** Subtracted from client coordinates to give stage coordinates (default 0, 0). */
  origin?: Point;
  /**
   * Where the page's viewport (what `viewport` measures) has its top-left, client coordinates
   * (default 0, 0). Pin mode pushes the page below the bar, so its viewport starts there.
   */
  viewportOrigin?: Point;
}

export type PlacementKind = 'anchored' | 'byScroll' | 'byScreen' | 'above' | 'below';

export interface Placement {
  pin: Pin;
  kind: PlacementKind;
  /** Stage coordinates, whole pixels. For a marker: x within the stage, y where the point is (off screen). */
  x: number;
  y: number;
  /** For a marker: the step that found it. */
  via?: 'anchored' | 'byScroll';
}

export interface PlacementCounts {
  count: number;
  anchored: number;
  byScroll: number;
  byScreen: number;
  offscreen: number;
}

/** The most pins placed (the API's page size). */
export const MAX_PINS = 50;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const unit = (n: number): number => (fin(n) ? Math.min(1, Math.max(0, n)) : 0.5);
const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), Math.max(lo, hi));
const usable = (r: Rect | undefined | null): r is Rect =>
  !!r && fin(r.left) && fin(r.top) && fin(r.width) && fin(r.height) && r.width > 0 && r.height > 0;

function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

function resolveSafe(env: PlaceEnv, path: string): Resolved | null {
  try {
    const r = env.resolve(path);
    return r && usable(r.rect) ? r : null;
  } catch {
    return null;
  }
}

/** `p` inside `area` (stage coordinates): `kind` there, else a marker above or below. */
function classify(pin: Pin, p: Point, area: Rect | null, stageW: number, kind: 'anchored' | 'byScroll'): Placement {
  const x = Math.round(clamp(p.x, 0, stageW));
  const y = Math.round(p.y);
  const a = area ?? { left: 0, top: 0, width: 0, height: 0 };
  const right = a.left + a.width;
  const bottom = a.top + a.height;
  if (a.width > 0 && a.height > 0 && p.x >= a.left && p.x <= right && p.y >= a.top && p.y <= bottom) {
    return { pin, kind, x: Math.round(p.x), y };
  }
  // Off to a side only: the nearer edge.
  const above = p.y < a.top || (p.y <= bottom && p.y < a.top + a.height / 2);
  return { pin, kind: above ? 'above' : 'below', x, y, via: kind };
}

/**
 * The pin's x and y as 0–1 of the sender's viewport. A full-page screenshot's pin is 0–1 of the
 * whole image and carries `viewport` (the viewport's rect in it, 0–1 too): mapped back here.
 * Without one (or with an unusable one), x and y are already the viewport's.
 */
export function viewportFraction(pin: Pick<Pin, 'x' | 'y' | 'viewport'>): Point {
  const v = pin.viewport;
  if (v && fin(v.x) && fin(v.y) && fin(v.w) && fin(v.h) && v.w > 0 && v.h > 0 && fin(pin.x) && fin(pin.y)) {
    return { x: unit((pin.x - v.x) / v.w), y: unit((pin.y - v.y) / v.h) };
  }
  return { x: unit(pin.x), y: unit(pin.y) };
}

/** One pin's placement: the target, then the scroll container, then the screenshot's point. */
export function placePin(pin: Pin, env: PlaceEnv): Placement {
  const vw = fin(env.viewport.w) && env.viewport.w > 0 ? env.viewport.w : 0;
  const vh = fin(env.viewport.h) && env.viewport.h > 0 ? env.viewport.h : 0;
  const sw = fin(env.stage.w) && env.stage.w > 0 ? env.stage.w : 0;
  const sh = fin(env.stage.h) && env.stage.h > 0 ? env.stage.h : 0;
  const o = env.origin;
  const ox = o && fin(o.x) ? o.x : 0;
  const oy = o && fin(o.y) ? o.y : 0;
  const stage: Rect = { left: 0, top: 0, width: sw, height: sh };
  const toStage = (r: Rect): Rect => ({ left: r.left - ox, top: r.top - oy, width: r.width, height: r.height });
  const visible = (clip: Rect | undefined): Rect | null => (usable(clip) ? intersect(toStage(clip), stage) : stage);
  const vo = env.viewportOrigin;
  const vx = vo && fin(vo.x) ? vo.x : 0;
  const vy = vo && fin(vo.y) ? vo.y : 0;
  const f = viewportFraction(pin);
  // The screenshot's point, in stage coordinates (the viewport's point less the stage's origin).
  const shot: Point = { x: f.x * vw + vx - ox, y: f.y * vh + vy - oy };
  const anchor = pin.anchor;
  if (anchor && typeof anchor.target === 'string') {
    const scroll = anchor.scroll;
    // A pin on a scroll container's empty space targets the container: step 3 places it exactly.
    const gap = !!scroll && scroll.container === anchor.target;
    // 1 and 2: the target.
    const t = gap ? null : resolveSafe(env, anchor.target);
    if (t) {
      const r = toStage(t.rect);
      const p = { x: r.left + unit(anchor.offset?.x) * r.width, y: r.top + unit(anchor.offset?.y) * r.height };
      return classify(pin, p, visible(t.clip), sw, 'anchored');
    }
    // 3: the scroll container, by how far it scrolled since the drop.
    if (scroll && typeof scroll.container === 'string' && fin(scroll.offset?.x) && fin(scroll.offset?.y)) {
      let current: Point | null = null;
      let area: Rect | null = stage;
      if (scroll.container === 'html') {
        current = { x: fin(env.pageScroll.x) ? env.pageScroll.x : 0, y: fin(env.pageScroll.y) ? env.pageScroll.y : 0 };
      } else {
        const c = resolveSafe(env, scroll.container);
        const cs = c?.scroll;
        if (c && cs && fin(cs.x) && fin(cs.y)) {
          current = { x: cs.x, y: cs.y };
          // Container-relative: visible only inside the container (and what clips it).
          const own = intersect(toStage(c.rect), stage);
          const clip = visible(c.clip);
          area = own && clip ? intersect(own, clip) : null;
        }
      }
      if (current) {
        const p = { x: shot.x + (scroll.offset.x - current.x), y: shot.y + (scroll.offset.y - current.y) };
        return classify(pin, p, area, sw, 'byScroll');
      }
    }
  }
  // 4: the screenshot's x and y, kept on the stage (the screenshot's bottom strip is under the bar's height).
  return { pin, kind: 'byScreen', x: Math.round(clamp(shot.x, 0, sw)), y: Math.round(clamp(shot.y, 0, sh)) };
}

/** Every pin's placement (at most MAX_PINS), in the given order. Never throws. */
export function placePins(pins: readonly Pin[], env: PlaceEnv): Placement[] {
  const out: Placement[] = [];
  for (const pin of pins.slice(0, MAX_PINS)) {
    try {
      out.push(placePin(pin, env));
    } catch {
      out.push({ pin, kind: 'byScreen', x: 0, y: 0 });
    }
  }
  return out;
}

/** The pinsShown event's counts. */
export function counts(placements: readonly Placement[]): PlacementCounts {
  const c: PlacementCounts = { count: placements.length, anchored: 0, byScroll: 0, byScreen: 0, offscreen: 0 };
  for (const p of placements) {
    if (p.kind === 'above' || p.kind === 'below') c.offscreen++;
    else c[p.kind]++;
  }
  return c;
}

/** The off-screen pins, nearest the stage's edge first (then by number). */
export function markerGroups(placements: readonly Placement[]): { above: Pin[]; below: Pin[] } {
  const by = (kind: 'above' | 'below'): Pin[] =>
    placements
      .filter((p) => p.kind === kind)
      .sort((a, b) => (kind === 'above' ? b.y - a.y : a.y - b.y) || a.pin.number - b.pin.number)
      .map((p) => p.pin);
  return { above: by('above'), below: by('below') };
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/**
 * Pins win: how far `control` must slide horizontally (the least distance, ties to the right) so it
 * covers none of `pins`, staying within `bounds`' left and right. 0 when it covers none, or when no
 * clear spot exists. Touching edges count as clear.
 */
export function slideAside(control: Rect, pins: readonly Rect[], bounds: Rect): number {
  if (![control, bounds].every((r) => fin(r.left) && fin(r.top) && fin(r.width) && fin(r.height))) return 0;
  const inBand = pins.filter(
    (p) => fin(p.left) && fin(p.top) && fin(p.width) && fin(p.height) && p.top < control.top + control.height && control.top < p.top + p.height,
  );
  if (!inBand.some((p) => overlaps(p, control))) return 0;
  const low = bounds.left;
  const high = bounds.left + bounds.width - control.width;
  if (high < low) return 0;
  const candidates = [low, high];
  for (const p of inBand) candidates.push(p.left + p.width, p.left - control.width);
  let best: number | null = null;
  for (const c of candidates) {
    if (c < low || c > high) continue;
    const moved = { ...control, left: c };
    if (inBand.some((p) => overlaps(p, moved))) continue;
    const d = Math.abs(c - control.left);
    if (best === null || d < Math.abs(best - control.left) || (d === Math.abs(best - control.left) && c > best)) best = c;
  }
  return best === null ? 0 : best - control.left;
}
