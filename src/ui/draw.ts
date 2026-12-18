// Pin mode's drawing (features.drawing; the toolbox is draw-ui.ts): the marks in stage coordinates
// (as the page sat at the drawing's start; the overlay moves with the page's scroll), their encoding as
// meta.annotations, and the hidden areas painted into the screenshot's pixels. Pure (no DOM but the canvas in burnHides); mirrors the iOS SDK's
// DrawingModel and DrawAnnotations. "hide" is a redaction: burned into the pixels before upload,
// never sent as a mark.

export type DrawTool = 'arrow' | 'box' | 'pen' | 'highlight' | 'hide';
/** The color menu's defaults (pin mode's color button). */
export type PaletteColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'black' | 'white';
/** The colors meta.annotations carries (the spec's AnnotationMark.color). */
export type AnnotationColor = 'red' | 'yellow' | 'blue' | 'white';
/** A mark's color: one of the defaults, or a custom one (the browser's picker) as `#rrggbb`. */
export type DrawColor = PaletteColor | `#${string}`;

export const DRAW_TOOLS: readonly DrawTool[] = ['arrow', 'box', 'pen', 'highlight', 'hide'];
export const DRAW_COLORS: readonly PaletteColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'black', 'white'];
/** The design's colors (blue is pintiv's, whatever the site's theme). */
export const DRAW_HEX: Readonly<Record<PaletteColor, string>> = {
  red: '#e5342b',
  orange: '#ff9500',
  yellow: '#ffd23f',
  green: '#34c759',
  blue: '#2504fd',
  black: '#11111c',
  white: '#ffffff',
};
const ANNOTATION_COLORS: ReadonlySet<string> = new Set<AnnotationColor>(['red', 'yellow', 'blue', 'white']);
const CUSTOM = /^#[0-9a-f]{6}$/;
/** Whether marks in `c` go as meta.annotations (the server's colors); the others are burned into the pixels. */
export const isAnnotationColor = (c: DrawColor): c is AnnotationColor => ANNOTATION_COLORS.has(c);
/** A color's hex (red for anything unknown). */
export const colorHex = (c: DrawColor): string => (CUSTOM.test(c) ? c : (DRAW_HEX[c as PaletteColor] ?? DRAW_HEX.red));

/** Stroke widths (stage px), the highlight's opacity, the box's corners and the arrow's head. */
export const PEN_WIDTH = 4;
export const ARROW_WIDTH = 4;
export const BOX_WIDTH = 3.5;
export const HIGHLIGHT_WIDTH = 16;
export const HIGHLIGHT_OPACITY = 0.45;
export const BOX_RADIUS = 8;
export const ARROW_HEAD = 16;

/** At most this many marks sent (the server's limit). */
export const MAX_MARKS = 64;
/** At most this many points in all the marks sent together. */
export const MAX_POINTS = 2000;
/** At most this many hidden areas (as many as the iOS review's masks). */
export const MAX_HIDES = 50;
/** A stroke keeps at most this many points while drawn; at the cap every other point goes (ends kept). */
export const MAX_RAW_POINTS = 1000;
/** A stroke's next point is kept only this far (stage px) from the last one. */
export const MIN_STEP = 2;
/** An arrow shorter than this, or a box or hide narrower or lower (stage px), is a stray click. */
export const MIN_LENGTH = 6;

export interface DrawPoint {
  x: number;
  y: number;
}

export interface DrawMark {
  tool: DrawTool;
  color: DrawColor;
  /** Stage coordinates. Arrow (tail, tip), box and hide (two corners): 2 points; pen, highlight: 1+. */
  points: DrawPoint[];
  /**
   * How far the page had scrolled from the marks' frame when this mark was drawn (draw-ui's
   * offset), so it's known where on screen it was drawn. Absent: no scroll.
   */
  drawnAt?: DrawPoint;
}

/** One mark as meta.annotations carries it (spec: AnnotationMark). */
export interface AnnotationMark {
  kind: 'arrow' | 'box' | 'pen' | 'highlight';
  color: AnnotationColor;
  /** [x, y], 0 to 1 of the screenshot, 4 places. */
  points: [number, number][];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const isTwoPoint = (t: DrawTool): boolean => t === 'arrow' || t === 'box' || t === 'hide';
const finite = (p: DrawPoint | null | undefined): p is DrawPoint => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** The rect between two corners. */
export function rectOf(a: DrawPoint, b: DrawPoint): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Whether a finished mark is meant (not a stray click). */
export function isMeant(m: DrawMark): boolean {
  const a = m.points[0];
  const b = m.points[m.points.length - 1];
  if (!a || !b) return false;
  if (m.tool === 'arrow') return Math.hypot(b.x - a.x, b.y - a.y) >= MIN_LENGTH;
  if (m.tool === 'box' || m.tool === 'hide') return Math.abs(b.x - a.x) >= MIN_LENGTH && Math.abs(b.y - a.y) >= MIN_LENGTH;
  return m.points.length >= 2;
}

/** Every other point, the first and the last kept. */
export function halved<T>(points: T[]): T[] {
  if (points.length <= 2) return points;
  const out: T[] = [];
  for (let i = 0; i < points.length - 1; i += 2) out.push(points[i] as T);
  out.push(points[points.length - 1] as T);
  return out;
}

/** `count` points (2 at least) evenly spaced by index along `points`, the first and the last kept. */
export function evenlySpaced<T>(points: T[], count: number): T[] {
  const n = Math.max(2, Math.floor(count));
  if (points.length <= n) return points;
  const step = (points.length - 1) / (n - 1);
  const out: T[] = [];
  for (let i = 0; i < n - 1; i++) out.push(points[Math.min(points.length - 1, Math.round(i * step))] as T);
  out.push(points[points.length - 1] as T);
  return out;
}

const r4 = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 10_000) / 10_000;
const total = (marks: AnnotationMark[]): number => marks.reduce((n, m) => n + m.points.length, 0);

/**
 * Marks as the server accepts them: non-finite points dropped, the rest clamped to 0..1 and rounded
 * to 4 places; arrow and box exactly 2 points (first and last; zero-length or flat: dropped); pen
 * and highlight with repeated points merged and 2 at least (fewer: dropped); the first MAX_MARKS
 * kept; then, over MAX_POINTS in all, the longest strokes are thinned first (each stroke over a
 * common length keeps that many points, evenly spaced, ends kept); then the newest marks that still
 * don't fit are dropped. Pure and bounded.
 */
export function capAnnotations(marks: readonly AnnotationMark[]): AnnotationMark[] {
  const kept: AnnotationMark[] = [];
  for (const m of marks) {
    if (kept.length >= MAX_MARKS) break;
    if (!m || !Array.isArray(m.points)) continue;
    let pts: [number, number][] = [];
    for (const p of m.points) {
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const q: [number, number] = [r4(p[0]), r4(p[1])];
      const last = pts[pts.length - 1];
      if (last && last[0] === q[0] && last[1] === q[1]) continue;
      pts.push(q);
    }
    if (m.kind === 'arrow' || m.kind === 'box') {
      const a = pts[0];
      const b = pts[pts.length - 1];
      if (!a || !b || pts.length < 2) continue;
      if (m.kind === 'box' ? a[0] === b[0] || a[1] === b[1] : a[0] === b[0] && a[1] === b[1]) continue;
      pts = [a, b];
    } else {
      if (pts.length < 2) continue;
      if (pts.length > MAX_POINTS) pts = evenlySpaced(pts, MAX_POINTS);
    }
    kept.push({ kind: m.kind, color: m.color, points: pts });
  }
  if (total(kept) > MAX_POINTS) {
    // The longest strokes first: the largest length L such that every stroke cut to L fits.
    const isStroke = (m: AnnotationMark): boolean => m.kind === 'pen' || m.kind === 'highlight';
    const fixed = kept.reduce((n, m) => n + (isStroke(m) ? 0 : m.points.length), 0);
    const fits = (len: number): boolean => kept.reduce((n, m) => n + (isStroke(m) ? Math.min(m.points.length, len) : 0), fixed) <= MAX_POINTS;
    let lo = 2;
    let hi = MAX_POINTS;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(mid)) lo = mid;
      else hi = mid - 1;
    }
    for (const m of kept) if (isStroke(m) && m.points.length > lo) m.points = evenlySpaced(m.points, lo);
  }
  while (kept.length > 0 && total(kept) > MAX_POINTS) kept.pop();
  return kept;
}

/** Whether `tool` is in the given set (for input from the DOM). */
export const isDrawTool = (v: unknown): v is DrawTool => typeof v === 'string' && (DRAW_TOOLS as readonly string[]).includes(v);
export const isDrawColor = (v: unknown): v is DrawColor => typeof v === 'string' && ((DRAW_COLORS as readonly string[]).includes(v) || CUSTOM.test(v));

/**
 * The marks drawn in one pin mode (marks and hidden areas, in order), the mark being drawn, and the
 * chosen tool and color. Bounded: MAX_MARKS marks, MAX_HIDES hidden areas, MAX_RAW_POINTS per stroke.
 */
export class DrawingModel {
  tool: DrawTool = 'arrow';
  color: DrawColor = 'red';
  private list: DrawMark[] = [];
  private cur: DrawMark | null = null;

  /** Every finished mark, hidden areas included, in the order drawn. */
  get marks(): readonly DrawMark[] {
    return this.list;
  }

  /** The mark being drawn, until end() or cancel(). */
  get current(): DrawMark | null {
    return this.cur;
  }

  /** The hidden areas, in stage coordinates. */
  get hides(): Rect[] {
    const out: Rect[] = [];
    for (const m of this.list) {
      const a = m.points[0];
      const b = m.points[m.points.length - 1];
      if (m.tool === 'hide' && a && b) out.push(rectOf(a, b));
    }
    return out;
  }

  get canUndo(): boolean {
    return this.list.length > 0;
  }

  get markCount(): number {
    return this.list.filter((m) => m.tool !== 'hide').length;
  }

  get hideCount(): number {
    return this.list.length - this.markCount;
  }

  /** Whether `tool` can start a new mark (its cap isn't reached). */
  canStart(tool: DrawTool): boolean {
    return tool === 'hide' ? this.hideCount < MAX_HIDES : this.markCount < MAX_MARKS;
  }

  /** A press at `p`: a new mark starts (false, and nothing starts, at the cap or a bad point). */
  begin(tool: DrawTool, color: DrawColor, p: DrawPoint): boolean {
    this.cur = null;
    if (!isDrawTool(tool) || !isDrawColor(color) || !finite(p) || !this.canStart(tool)) return false;
    const q = { x: p.x, y: p.y };
    this.cur = { tool, color, points: isTwoPoint(tool) ? [q, { ...q }] : [q] };
    return true;
  }

  /** The pointer moved: a two-point mark's end follows it; a stroke gains a point (thinned at the cap). */
  extend(p: DrawPoint): void {
    const m = this.cur;
    if (!m || !finite(p)) return;
    const q = { x: p.x, y: p.y };
    if (isTwoPoint(m.tool)) {
      m.points[1] = q;
      return;
    }
    const last = m.points[m.points.length - 1];
    if (last && Math.hypot(q.x - last.x, q.y - last.y) < MIN_STEP) return;
    if (m.points.length >= MAX_RAW_POINTS) m.points = halved(m.points);
    m.points.push(q);
  }

  /** The pointer lifted: the mark is kept and returned, unless it's too small to be meant. */
  end(): DrawMark | null {
    const m = this.cur;
    this.cur = null;
    if (!m || !isMeant(m) || !this.canStart(m.tool)) return null;
    this.list.push(m);
    return m;
  }

  /** The stroke was taken away (pointercancel, the toolbox closed): nothing is kept. */
  cancel(): void {
    this.cur = null;
  }

  /** Removes the last mark (a hidden area too). False when there's none. */
  undo(): boolean {
    if (this.list.length === 0) return false;
    this.list.pop();
    return true;
  }

  /**
   * A copy whose finished marks are moved by (dx, dy) (marks are kept where they were drawn on
   * the page; a send reads them as they sat in the viewport when the pin was dropped).
   */
  shifted(dx: number, dy: number): DrawingModel {
    const out = new DrawingModel();
    out.tool = this.tool;
    out.color = this.color;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return out;
    out.list = this.list.map((m) => ({ ...m, points: m.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }));
    return out;
  }

  /**
   * A copy with only the marks that touch the `w` × `h` area (the drop's viewport); every
   * hidden area is kept whatever its place (a hide is never dropped).
   */
  within(w: number, h: number): DrawingModel {
    const out = new DrawingModel();
    out.tool = this.tool;
    out.color = this.color;
    out.list = this.list.filter((m) => m.tool === 'hide' || m.points.some((p) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h));
    return out;
  }

  /** Adds a hidden area as it is (no cap: a hide is never left out). */
  addHide(r: Rect): void {
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) return;
    this.list.push({ tool: 'hide', color: 'red', points: [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }] });
  }

  /** Forgets every mark (a new pin mode). */
  clear(): void {
    this.list = [];
    this.cur = null;
  }

  /**
   * The marks the server's colors can't carry (orange, green, black, a custom color): burned into
   * the screenshot's pixels instead (paintMarks), in stage coordinates. Never a hide.
   */
  get painted(): DrawMark[] {
    return this.list.filter((m) => m.tool !== 'hide' && !isAnnotationColor(m.color));
  }

  /** The marks for meta.annotations (never a hide, nor a painted one), 0 to 1 of a stage `stageW` × `stageH`, capped. */
  encode(stageW: number, stageH: number): AnnotationMark[] {
    if (!(stageW > 0 && stageH > 0 && Number.isFinite(stageW) && Number.isFinite(stageH))) return [];
    const raw: AnnotationMark[] = [];
    for (const m of this.list) {
      if (m.tool === 'hide' || !isAnnotationColor(m.color)) continue;
      raw.push({ kind: m.tool, color: m.color, points: m.points.map((p) => [p.x / stageW, p.y / stageH]) });
    }
    return capAnnotations(raw);
  }

  /**
   * The hidden areas in the screenshot's pixels (stage px × scale), grown outward to whole pixels
   * with a 1 px margin as the capture's masks are. Pass the capture's scale for both (cap.scale), or
   * canvas.width / stageW and canvas.height / stageH.
   */
  hideRects(scaleX: number, scaleY: number): Rect[] {
    if (!(scaleX > 0 && scaleY > 0 && Number.isFinite(scaleX) && Number.isFinite(scaleY))) return [];
    return this.hides.map((r) => {
      const x = Math.floor(r.x * scaleX) - 1;
      const y = Math.floor(r.y * scaleY) - 1;
      return { x, y, w: Math.ceil((r.x + r.w) * scaleX) + 1 - x, h: Math.ceil((r.y + r.h) * scaleY) + 1 - y };
    });
  }
}

/** Paints each rect solid black into `canvas` (as the capture paints its masks). False on failure. */
export function burnHides(canvas: HTMLCanvasElement, rects: readonly Rect[]): boolean {
  try {
    if (rects.length === 0) return true;
    const g = canvas.getContext('2d');
    if (!g) return false;
    // Whatever was painted before (a mark's scale or opacity), a hide is burned in full, solid black.
    if (typeof g.setTransform === 'function') g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    for (const r of rects) g.fillRect(r.x, r.y, r.w, r.h);
    return true;
  } catch {
    return false;
  }
}

/** The arrow's head: two strokes back from the tip `b`, 30° each side of the shaft from `a`. */
export function arrowHead(a: DrawPoint, b: DrawPoint): [DrawPoint, DrawPoint] | null {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(len > 0)) return null;
  const head = Math.min(ARROW_HEAD, len / 2);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const side = (s: number): DrawPoint => ({ x: b.x - head * Math.cos(ang + s), y: b.y - head * Math.sin(ang + s) });
  return [side(Math.PI / 6), side(-Math.PI / 6)];
}

/**
 * Paints `marks` (stage px; never a hide) into `canvas` at `scale` canvas px per stage px, drawn as
 * the overlay draws them. The pixels are what's uploaded: used for the colors meta.annotations can't
 * carry. False on failure.
 */
export function paintMarks(canvas: HTMLCanvasElement, marks: readonly DrawMark[], scale: number): boolean {
  try {
    if (marks.length === 0) return true;
    if (!(scale > 0 && Number.isFinite(scale))) return false;
    const g = canvas.getContext('2d');
    if (!g) return false;
    g.save();
    try {
      g.scale(scale, scale);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const m of marks.slice(0, MAX_MARKS)) {
        const pts = m.points.filter(finite);
        const a = pts[0];
        const b = pts[pts.length - 1];
        if (!a || !b || m.tool === 'hide') continue;
        g.strokeStyle = colorHex(m.color);
        g.globalAlpha = m.tool === 'highlight' ? HIGHLIGHT_OPACITY : 1;
        g.beginPath();
        if (m.tool === 'box') {
          const r = rectOf(a, b);
          const rx = Math.min(BOX_RADIUS, r.w / 2, r.h / 2);
          g.lineWidth = BOX_WIDTH;
          if (typeof g.roundRect === 'function') g.roundRect(r.x, r.y, r.w, r.h, rx);
          else g.rect(r.x, r.y, r.w, r.h);
        } else if (m.tool === 'arrow') {
          g.lineWidth = ARROW_WIDTH;
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
          for (const s of arrowHead(a, b) ?? []) {
            g.moveTo(b.x, b.y);
            g.lineTo(s.x, s.y);
          }
        } else {
          g.lineWidth = m.tool === 'highlight' ? HIGHLIGHT_WIDTH : PEN_WIDTH;
          const line = pts.length === 1 ? [a, a] : pts.slice(0, MAX_RAW_POINTS);
          line.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
        }
        g.stroke();
      }
    } finally {
      g.restore();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The screenshot to upload: `canvas` itself when there's nothing to hide or paint, else a copy
 * with the painted marks (`paint`, at `scale`) and then the hidden areas burned in (a hide always
 * wins over a mark; the frozen screenshot on screen stays as it is, so undo still works). Null when
 * the copy can't be made: the caller must then not upload (fail closed).
 */
export function burnedCopy(canvas: HTMLCanvasElement, rects: readonly Rect[], paint: { marks: readonly DrawMark[]; scale: number } | null = null): HTMLCanvasElement | null {
  try {
    const marks = paint?.marks ?? [];
    if (rects.length === 0 && marks.length === 0) return canvas;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const g = copy.getContext('2d');
    if (!g) return null;
    g.drawImage(canvas, 0, 0);
    // A mark that can't be painted is left out (the comment still goes); a hide that can't be
    // burned sends nothing.
    if (paint && marks.length) paintMarks(copy, marks, paint.scale);
    return burnHides(copy, rects) ? copy : null;
  } catch {
    return null;
  }
}
