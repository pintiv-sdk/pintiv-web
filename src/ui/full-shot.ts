// A pin's screenshot as sent (D): the full-page render (captureFullPage, after Send, in the
// background) with the drop mapped onto it. The pin, the dragged box and the drawn marks are 0–1
// of the full image; the meta's capture gets the full image's size and scale and the viewport's
// rect within it. A drop with any hide stroke never uses the full page: it sends the frozen
// viewport screenshot with the hides burned in (where they were drawn, nothing to map). Mapping a
// hide onto a later render can't be made sure (content moved within a page of the same size, a
// small fixed element between hit-test samples), and a hide that misses leaks what it covered.
// The page scrolls in pin mode, so the drop is mapped at the scroll it was made at (DropAt),
// with the region under the pin read as it was dropped.
import {
  dropFlagsAt,
  dropPointToImage,
  fullToJpeg,
  layoutFingerprint,
  releaseCanvas,
  sameLayout,
  viewportInImagePx,
  viewportPointToImage,
  type DropFlags,
  type FullCapture,
  type LayoutFingerprint,
} from './capture.ts';
import type { AnnotationMark, Rect } from './draw.ts';
import type { ScreenshotHiding } from '../shared/types.ts';

export interface Pt {
  x: number;
  y: number;
}

/** What was dropped on the frozen viewport, as the Send snapshot keeps it. */
export interface DropShape {
  /** The pin, stage (viewport) CSS px. */
  p: Pt;
  /** The dragged box's corners, stage CSS px, or null. */
  box: [Pt, Pt] | null;
  /** The drawn marks, 0–1 of the viewport (DrawingModel.encode). */
  drawn: readonly AnnotationMark[];
  /**
   * The hide strokes, the viewport capture's canvas px (DrawingModel.hideRects(cap.scale, …)).
   * Any at all: no full page (fullShot gives null).
   */
  hides: readonly Rect[];
  /**
   * Where the drop was made (the page scrolls in pin mode, so the full page, rendered after
   * Send, may be at another scroll). Absent: the drop was made at the render's own scroll.
   */
  at?: DropAt | null;
}

/** The page as the pin was dropped. */
export interface DropAt {
  /** layoutFingerprint as the pin was dropped (its scroll and the main scroller's). */
  layout: LayoutFingerprint;
  /** The region under the pin as it was dropped (dropRegionAt), or null when it couldn't tell. */
  flags: DropFlags | null;
  /**
   * The region under each drawn mark's end (an arrow's head, else its first point), read at Send
   * (viewport CSS px as the pin was dropped). A mark not listed is mapped by the pin's region.
   */
  regions?: readonly { x: number; y: number; flags: DropFlags }[];
}

/** A mark's end matches its region within a pixel (marks are rounded to 4 places on the way). */
const REGION_SLACK = 1;

/** Within half a CSS px (scroll positions can be fractional). */
const SLACK = 0.5;

/**
 * The full render seen from the drop's scroll: its viewport rect moved to where the person
 * was looking as they dropped the pin, and its mapping (DropContext's transform) at that scroll.
 * Null when the drop can't be mapped onto it surely: the page's sizes changed since the drop, it's
 * a shell whose main scroller isn't the same, or the drop's viewport isn't inside the image (a
 * long page cut around a viewport far from the drop's). The caller then sends the viewport
 * screenshot taken as the pin was dropped.
 */
export function fullAtDrop(full: FullCapture, at: DropAt): FullCapture | null {
  const now = full.layout;
  const then = at.layout;
  if (!now || full.mode === 'viewport' || !sameLayout(then, now, false)) return null;
  const v = full.viewport;
  let moved: { x: number; y: number };
  let t = full.drops?.t;
  if (full.mode === 'document') {
    moved = { x: v.x + (then.scrollX - now.scrollX), y: v.y + (then.scrollY - now.scrollY) };
    if (t && t.mode === 'document') t = { ...t, scrollX: then.scrollX, scrollY: then.scrollY };
  } else {
    const a = then.main;
    const b = now.main;
    if (!a || !b || Math.abs(a.x - b.x) > SLACK || Math.abs(a.y - b.y) > SLACK) return null;
    // The shell's viewport is drawn at x 0 whatever the main scroller's sideways scroll.
    moved = { x: v.x, y: v.y + (a.top - b.top) };
    if (t && t.mode === 'shell') t = { ...t, main: { ...t.main, scrollX: a.left, scrollY: a.top } };
  }
  if (![moved.x, moved.y].every(Number.isFinite)) return null;
  if (moved.x < -SLACK || moved.y < -SLACK || moved.x + v.w > full.cssW + SLACK || moved.y + v.h > full.cssH + SLACK) return null;
  return { ...full, viewport: { ...v, x: moved.x, y: moved.y }, drops: full.drops && t ? { ...full.drops, t } : full.drops };
}

export interface ShotMeta {
  pin: { x: number; y: number };
  box: [[number, number], [number, number]] | null;
  width: number;
  height: number;
  scale: number;
  viewport?: { x: number; y: number; w: number; h: number } | null;
  /** The hiding level the image was masked at (`meta.screenshotHiding`). */
  hiding?: ScreenshotHiding;
}

/** Looks up the region under a viewport point (dropFlagsAt on the live page), or null for none. */
export type Locate = (x: number, y: number) => DropFlags | null;

/**
 * The pin, box and marks as 0–1 of the full image (vw x vh: the viewport the drop was made on).
 * With `locate`, each is mapped by the region it was dropped on (a fixed header or an app shell's
 * sidebar isn't shifted by the scroll): the pin and the box by the pin's, a mark by its end's
 * (an arrow's head, else its first point).
 */
export function mapDropToFull(
  full: Pick<FullCapture, 'cssW' | 'cssH' | 'viewport' | 'drops'>,
  vw: number,
  vh: number,
  d: Pick<DropShape, 'p' | 'box' | 'drawn'>,
  locate?: Locate,
): { pin: { x: number; y: number }; box: [[number, number], [number, number]] | null; marks: AnnotationMark[] } {
  const c = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
  const at = (flags: DropFlags | null, x: number, y: number): [number, number] => {
    if (!locate) {
      const q = viewportPointToImage(full, x, y);
      return [q.x, q.y];
    }
    const q = dropPointToImage(full, x, y, flags);
    return [c(q.x / full.cssW), c(q.y / full.cssH)];
  };
  const where = (x: number, y: number): DropFlags | null => (locate ? locate(x, y) : null);
  const pf = where(d.p.x, d.p.y);
  const [px, py] = at(pf, d.p.x, d.p.y);
  const box = d.box ? ([at(pf, d.box[0].x, d.box[0].y), at(pf, d.box[1].x, d.box[1].y)] as [[number, number], [number, number]]) : null;
  const marks = d.drawn.map((m) => {
    const key = m.kind === 'arrow' ? m.points[m.points.length - 1] : m.points[0];
    const f = key ? where(key[0] * vw, key[1] * vh) : null;
    return { ...m, points: m.points.map(([x, y]) => at(f, x * vw, y * vh)) };
  });
  return { pin: { x: px, y: py }, box, marks };
}

/**
 * The full-page JPEG and its meta. Null (the caller then sends the viewport screenshot) when the
 * drop has hide strokes (they're burned into the viewport screenshot only), or no JPEG fits
 * maxBytes.
 */
export async function fullShot(
  full: FullCapture,
  view: { viewportW: number; viewportH: number },
  d: DropShape,
  maxBytes: number,
): Promise<{ blob: Blob; shot: ShotMeta; marks: AnnotationMark[] } | null> {
  let encoded: HTMLCanvasElement | null = null;
  try {
    if (d.hides.length) return null;
    let mapped: ReturnType<typeof mapDropToFull>;
    let seen: FullCapture = full;
    if (d.at) {
      // The drop's scroll, and its region as it was dropped (the page may have scrolled since).
      const at = fullAtDrop(full, d.at);
      if (!at) return null;
      seen = at;
      const flags = d.at.flags;
      const regions = d.at.regions ?? [];
      const locate: Locate = (x, y) => regions.find((r) => Math.abs(r.x - x) <= REGION_SLACK && Math.abs(r.y - y) <= REGION_SLACK)?.flags ?? flags;
      mapped = mapDropToFull(at, view.viewportW, view.viewportH, d, at.drops && (flags || regions.length) ? locate : undefined);
    } else {
      const c = full.drops;
      // The live page as it was rendered: regions can be hit-tested on it.
      const live = c ? layoutFingerprint(c.doc, c.exclude) : null;
      const cache = new Map<Element, DropFlags>();
      const locate: Locate | undefined = c && sameLayout(full.layout, live) ? (x, y) => dropFlagsAt(c, x, y, cache) : undefined;
      mapped = mapDropToFull(full, view.viewportW, view.viewportH, d, locate);
    }
    const out = await fullToJpeg(full, maxBytes);
    if (!out) return null;
    if (out.full.canvas !== full.canvas) encoded = out.full.canvas;
    const f = out.full;
    return {
      blob: out.blob,
      marks: mapped.marks,
      shot: { pin: mapped.pin, box: mapped.box, width: f.width, height: f.height, scale: f.scale, viewport: viewportInImagePx({ ...f, viewport: seen.viewport }), hiding: full.hiding },
    };
  } catch {
    return null;
  } finally {
    // The scaled-down copy encoded here: its pixels go now (the full render is the caller's).
    releaseCanvas(encoded);
  }
}
