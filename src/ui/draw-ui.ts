// Pin mode's drawing (features.drawing): the SVG overlay that shows the marks (it stays in the
// stage while the tools change), the bar's drawing strings and icons, and the drawing surface's
// options. The surface itself, over the page while one of the bar's drawing tools is picked (the
// bar is tools.ts), is its own chunk (split/drawing.ts), loaded the first time a drawing tool is
// picked. Mirrors the iOS SDK's DrawingViews and DrawingStrings. Every listener catches its own errors.
import type { CoreContext } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import {
  ARROW_WIDTH, arrowHead, BOX_RADIUS, BOX_WIDTH, colorHex, HIGHLIGHT_OPACITY, HIGHLIGHT_WIDTH, PEN_WIDTH, rectOf, type DrawingModel, type DrawMark, type DrawPoint, type DrawTool,
} from './draw.ts';

export { ARROW_HEAD, ARROW_WIDTH, BOX_RADIUS, BOX_WIDTH, HIGHLIGHT_OPACITY, HIGHLIGHT_WIDTH, PEN_WIDTH } from './draw.ts';

const NS = 'http://www.w3.org/2000/svg';

export const DRAW_STRINGS = {
  toolbar: 'Drawing tools',
  colors: 'Colors',
  undo: 'Undo',
  done: 'Done',
  surface: 'Drawing area',
  undone: 'Mark removed',
  tool: { arrow: 'Arrow', box: 'Box', pen: 'Pen', highlight: 'Highlight', hide: 'Hide' } as Record<DrawTool, string>,
  toolHint: {
    arrow: 'Drag from the tail to the tip.',
    box: 'Drag from one corner to the other.',
    pen: 'Draw freely.',
    highlight: 'Draw over what matters.',
    hide: 'Drag over an area to black it out of the screenshot.',
  } as Record<DrawTool, string>,
} as const;

type Shape = [string, Record<string, string | number>];
const line = (d: string, w: number): Shape => ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }];

export const TOOL_ICONS: Record<DrawTool, Icon> = {
  arrow: [20, 20, '0 0 36 36', line('M2 34L34 2M34 20V2H16', 4)],
  box: [20, 20, '0 0 24 24', ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }]],
  pen: [20, 12, '0 0 40 24', line('M2 22C10 2 16 2 20 14C24 26 32 24 38 2', 4)],
  highlight: [20, 20, '0 0 24 24', ['rect', { x: 2, y: 8, width: 20, height: 8, rx: 4, fill: '#ffd23f', 'fill-opacity': 0.85 }]],
  hide: [20, 20, '0 0 24 24', ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3, fill: 'currentColor' }], ['path', { d: 'M6 16L18 8', stroke: '#070a2b', 'stroke-width': 2, 'stroke-linecap': 'round' }]],
};
export const ICON_UNDO: Icon = [20, 18, '0 0 36 32', line('M10 18L2 10 10 2M2 10H22C30 10 34 16 34 20 34 26 30 30 22 30', 4)];

export const DRAW_CSS = `
.pvd-svg{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.pvd-surface{position:absolute;inset:0;z-index:3;cursor:crosshair;touch-action:none;pointer-events:auto}
`;

const svgEl = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const n1 = (v: number): number => Math.round(v * 10) / 10;

/** One mark's SVG element (stage coordinates). Null when it has no points. */
export function markElement(m: DrawMark): SVGElement | null {
  const a = m.points[0];
  const b = m.points[m.points.length - 1];
  if (!a || !b) return null;
  const color = colorHex(m.color);
  const base = { fill: 'none', stroke: color, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-tool': m.tool };
  if (m.tool === 'hide') {
    const r = rectOf(a, b);
    return svgEl('rect', { x: n1(r.x), y: n1(r.y), width: n1(r.w), height: n1(r.h), fill: '#000', 'data-tool': 'hide' });
  }
  if (m.tool === 'box') {
    const r = rectOf(a, b);
    const rx = n1(Math.min(BOX_RADIUS, r.w / 2, r.h / 2));
    return svgEl('rect', { ...base, x: n1(r.x), y: n1(r.y), width: n1(r.w), height: n1(r.h), rx, ry: rx, 'stroke-width': BOX_WIDTH });
  }
  if (m.tool === 'arrow') {
    let d = `M${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}`;
    // The head: two strokes back from the tip, 30° each side of the shaft.
    for (const s of arrowHead(a, b) ?? []) d += `M${n1(b.x)} ${n1(b.y)}L${n1(s.x)} ${n1(s.y)}`;
    return svgEl('path', { ...base, d, 'stroke-width': ARROW_WIDTH });
  }
  const pts = (m.points.length === 1 ? [a, a] : m.points).map((p) => `${n1(p.x)},${n1(p.y)}`).join(' ');
  return m.tool === 'highlight'
    ? svgEl('polyline', { ...base, points: pts, 'stroke-width': HIGHLIGHT_WIDTH, 'stroke-opacity': HIGHLIGHT_OPACITY })
    : svgEl('polyline', { ...base, points: pts, 'stroke-width': PEN_WIDTH });
}

/** Redraws every finished mark (and the one being drawn) into `svg`. */
export function renderMarks(svg: SVGSVGElement, model: DrawingModel): void {
  try {
    const els: SVGElement[] = [];
    for (const m of model.marks) {
      const el = markElement(m);
      if (el) els.push(el);
    }
    const cur = model.current;
    const el = cur && markElement(cur);
    if (el) {
      el.setAttribute('data-current', '');
      els.push(el);
    }
    svg.replaceChildren(...els);
  } catch {
    // never into the page
  }
}

/**
 * The marks' overlay in `stage` (created once, then reused), redrawn from `model`. It stays after
 * the toolbox closes; it goes with the stage. Call it again after anything rebuilds the stage.
 */
export function drawOverlay(stage: HTMLElement, model: DrawingModel): SVGSVGElement | null {
  try {
    let svg = stage.querySelector<SVGSVGElement>(':scope > svg.pvd-svg');
    if (!svg) {
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'pvd-svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.setAttribute('data-pintiv', 'drawing');
      stage.append(svg);
    }
    renderMarks(svg, model);
    return svg;
  } catch {
    return null;
  }
}

export interface DrawingOptions {
  /** The stage over the page: marks are drawn over it, in its coordinates. */
  stage: HTMLElement;
  /** pintiv's layer: Ctrl/Cmd+Z there undoes. */
  layer: HTMLElement;
  /** Kept by the caller for the whole pin mode, so marks persist while tools change. */
  model: DrawingModel;
  emit: CoreContext['emit'];
  /**
   * A mark was kept (a drag released): `start` is where its drag began, in client px (pin mode drops
   * the comment's pin there when no field is open).
   */
  onMark?: (m: DrawMark, start: DrawPoint) => void;
  /** Ctrl/Cmd+Z undid a mark (the bar's Undo state follows). */
  onUndo?: () => void;
  /** Called once when the surface goes (close()). */
  onClose?: () => void;
  /**
   * How far the page has scrolled since the marks' frame was set: added to each point drawn,
   * so a mark stays on the page where it was drawn. Default none.
   */
  offset?: () => { x: number; y: number };
}

export interface DrawingHandle {
  /** Takes the drawing surface away (the marks and their overlay stay). Safe to call more than once. */
  close(): void;
  /** Removes the last mark (Undo in the bar). False when there was none. */
  undo(): boolean;
  /** The surface over the stage. */
  el: HTMLElement;
}
