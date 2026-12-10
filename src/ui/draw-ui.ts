// Pin mode's drawing tools (features.drawing): the toolbox (a floating pill under the bar on a
// computer, a bottom bar on a phone), the drawing surface over the page, and the SVG
// overlay that shows the marks (it stays in the stage after Done). Mirrors the iOS SDK's
// DrawingMode, DrawingViews and DrawingStrings. Every listener catches its own errors.
import type { CoreContext } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import { h, icon } from './dom.ts';
import { DRAW_COLORS, DRAW_HEX, DRAW_TOOLS, rectOf, type DrawColor, type DrawingModel, type DrawMark, type DrawTool } from './draw.ts';

const NS = 'http://www.w3.org/2000/svg';

/** Stroke widths (stage px), the highlight's opacity, the box's corners and the arrow's head. */
export const PEN_WIDTH = 4;
export const ARROW_WIDTH = 4;
export const BOX_WIDTH = 3.5;
export const HIGHLIGHT_WIDTH = 16;
export const HIGHLIGHT_OPACITY = 0.45;
export const BOX_RADIUS = 8;
export const ARROW_HEAD = 16;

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
  color: { red: 'Red', yellow: 'Yellow', blue: 'Blue', white: 'White' } as Record<DrawColor, string>,
} as const;

type Shape = [string, Record<string, string | number>];
const line = (d: string, w: number): Shape => ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }];

/** The bar's "✎ Draw" pencil (the design's pencil icon). */
export const ICON_DRAW: Icon = [16, 16, '0 0 45 45', line('M26.47 7.94L37.06 18.53M2.65 42.35V31.76L31.76 2.65 42.35 13.23 13.24 42.35Z', 4)];
const TOOL_ICONS: Record<DrawTool, Icon> = {
  arrow: [20, 20, '0 0 36 36', line('M2 34L34 2M34 20V2H16', 4)],
  box: [20, 20, '0 0 24 24', ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }]],
  pen: [20, 12, '0 0 40 24', line('M2 22C10 2 16 2 20 14C24 26 32 24 38 2', 4)],
  highlight: [20, 20, '0 0 24 24', ['rect', { x: 2, y: 8, width: 20, height: 8, rx: 4, fill: '#ffd23f', 'fill-opacity': 0.85 }]],
  hide: [20, 20, '0 0 24 24', ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3, fill: 'currentColor' }], ['path', { d: 'M6 16L18 8', stroke: '#070a2b', 'stroke-width': 2, 'stroke-linecap': 'round' }]],
};
const ICON_UNDO: Icon = [20, 18, '0 0 36 32', line('M10 18L2 10 10 2M2 10H22C30 10 34 16 34 20 34 26 30 30 22 30', 4)];

export const DRAW_CSS = `
.pvd-svg{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.pvd-surface{position:absolute;inset:0;z-index:3;cursor:crosshair;touch-action:none;pointer-events:auto}
.pvd-box{position:fixed;left:50%;top:calc(68px + env(safe-area-inset-top,0px));transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:6px;max-width:calc(100vw - 16px);overflow-x:auto;background:#070a2b;color:#f6f7fb;border-radius:999px;box-shadow:var(--pv-shadow);pointer-events:auto;z-index:4;animation:pv-pop .14s ease-out}
.pvd-box.pvd-phone{left:0;right:0;top:auto;bottom:0;transform:none;max-width:none;border-radius:20px 20px 0 0;justify-content:center;flex-wrap:wrap;padding:8px 8px calc(8px + env(safe-area-inset-bottom,0px));animation:pv-up .2s ease-out}
.pvd-grp{display:flex;align-items:center;gap:2px}
.pvd-grp[hidden]{display:none}
.pvd-sep{width:1px;height:24px;background:rgba(255,255,255,.2);margin:0 4px}
.pvd-b{all:unset;box-sizing:border-box;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:#f6f7fb;flex:none}
.pvd-b:hover{background:rgba(255,255,255,.12)}
.pvd-b[aria-pressed=true]{background:var(--pv-blue)}
.pvd-b[disabled]{opacity:.4;cursor:default;background:none}
.pvd-sw{width:36px;height:36px}
.pvd-sw i{width:22px;height:22px;border-radius:50%;box-sizing:border-box}
.pvd-sw[aria-pressed=true]{background:none}
.pvd-sw[aria-pressed=true] i{box-shadow:0 0 0 2px #070a2b,0 0 0 4px #fff}
.pvd-done{all:unset;box-sizing:border-box;height:40px;padding:0 16px;border-radius:999px;background:var(--pv-blue);color:#fff;font-weight:600;cursor:pointer;flex:none;margin-left:4px}
.pvd-b:focus-visible,.pvd-done:focus-visible{outline:3px solid #9d8cff;outline-offset:2px}
@media (forced-colors:active){.pvd-b[aria-pressed=true]{outline:2px solid Highlight}}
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
  const color = DRAW_HEX[m.color] ?? DRAW_HEX.red;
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
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0) {
      // The head: two strokes back from the tip, 30° each side of the shaft.
      const head = Math.min(ARROW_HEAD, len / 2);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      for (const side of [Math.PI / 6, -Math.PI / 6]) {
        d += `M${n1(b.x)} ${n1(b.y)}L${n1(b.x - head * Math.cos(ang + side))} ${n1(b.y - head * Math.sin(ang + side))}`;
      }
    }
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
  /** The frozen screenshot's container: marks are drawn over it, in its coordinates. */
  stage: HTMLElement;
  /** pintiv's layer: the toolbox goes in it. */
  layer: HTMLElement;
  phone: boolean;
  /** Kept by the caller for the whole pin mode, so marks persist when the toolbox reopens. */
  model: DrawingModel;
  emit: CoreContext['emit'];
  /** Called once when the toolbox closes (Done, Esc, or close()). */
  onClose: () => void;
  /**
   * How far the page has scrolled since the marks' frame was set: added to each point drawn,
   * so a mark stays on the page where it was drawn. Default none.
   */
  offset?: () => { x: number; y: number };
}

export interface DrawingHandle {
  /** Closes the toolbox (the marks and their overlay stay). Safe to call more than once. */
  close(): void;
  /** The toolbox. */
  el: HTMLElement;
}

/** Opens the drawing toolbox and the drawing surface over the stage. */
export function openDrawing(o: DrawingOptions): DrawingHandle {
  const { stage, layer, phone, model } = o;
  const emit: CoreContext['emit'] = (event, props) => {
    try {
      o.emit(event, props);
    } catch {
      // an event handler's error is the host's, not ours
    }
  };
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void => {
    const safe = (e: Event): void => {
      try {
        fn(e);
      } catch {
        // dropped
      }
    };
    t.addEventListener(type, safe, opts);
    offs.push(() => t.removeEventListener(type, safe, opts));
  };
  let closed = false;
  let svg = drawOverlay(stage, model);

  // The toolbox.
  const live = h('div', { class: 'pv-sr', role: 'status' });
  const toolBtns = new Map<DrawTool, HTMLButtonElement>();
  const tools = h('div', { class: 'pvd-grp' });
  for (const t of DRAW_TOOLS) {
    const b = h('button', { type: 'button', class: 'pvd-b', 'aria-label': DRAW_STRINGS.tool[t], title: DRAW_STRINGS.toolHint[t], 'data-tool': t }, icon(TOOL_ICONS[t]));
    on(b, 'click', () => selectTool(t));
    toolBtns.set(t, b);
    tools.append(b);
  }
  const swatchBtns = new Map<DrawColor, HTMLButtonElement>();
  const colors = h('div', { class: 'pvd-grp', role: 'group', 'aria-label': DRAW_STRINGS.colors });
  for (const c of DRAW_COLORS) {
    const dot = h('i');
    dot.style.background = DRAW_HEX[c];
    if (c === 'white') dot.style.border = '1px solid #8a8fa8';
    const b = h('button', { type: 'button', class: 'pvd-b pvd-sw', 'aria-label': DRAW_STRINGS.color[c], 'data-color': c }, dot);
    on(b, 'click', () => selectColor(c));
    swatchBtns.set(c, b);
    colors.append(b);
  }
  const undoBtn = h('button', { type: 'button', class: 'pvd-b', 'aria-label': DRAW_STRINGS.undo, title: `${DRAW_STRINGS.undo} (Ctrl+Z)`, 'data-act': 'undo' }, icon(ICON_UNDO));
  on(undoBtn, 'click', () => undo());
  const doneBtn = h('button', { type: 'button', class: 'pvd-done', 'data-act': 'done' }, DRAW_STRINGS.done);
  on(doneBtn, 'click', () => close());
  const box = h(
    'div',
    { class: phone ? 'pvd-box pvd-phone' : 'pvd-box', role: 'toolbar', 'aria-label': DRAW_STRINGS.toolbar, 'data-pintiv': 'toolbox' },
    tools,
    h('span', { class: 'pvd-sep', 'aria-hidden': 'true' }),
    colors,
    h('span', { class: 'pvd-sep', 'aria-hidden': 'true' }),
    undoBtn,
    doneBtn,
    live,
  );

  // The drawing surface: takes the stage's pointers while open (pin mode's own handlers never see them).
  const surface = h('div', { class: 'pvd-surface', 'aria-label': DRAW_STRINGS.surface, role: 'img', 'data-pintiv': 'drawing-surface' });

  const sync = (): void => {
    for (const [t, b] of toolBtns) b.setAttribute('aria-pressed', String(t === model.tool));
    for (const [c, b] of swatchBtns) b.setAttribute('aria-pressed', String(c === model.color));
    // Hide is always black: it has no colors.
    colors.hidden = model.tool === 'hide';
    undoBtn.disabled = !model.canUndo;
  };
  function selectTool(t: DrawTool): void {
    model.tool = t;
    sync();
  }
  function selectColor(c: DrawColor): void {
    model.color = c;
    sync();
  }
  function undo(): void {
    if (!model.undo()) return;
    if (svg) renderMarks(svg, model);
    emit('drawUndone');
    live.textContent = '';
    live.textContent = DRAW_STRINGS.undone;
    sync();
    // The button may have just been disabled: keep focus in the toolbox.
    if (undoBtn.disabled && (layer.getRootNode() as Document | ShadowRoot).activeElement === undoBtn) doneBtn.focus({ preventScroll: true });
  }

  // Pointers.
  let pointer: number | null = null;
  let origin = { x: 0, y: 0 };
  let frame = 0;
  const at = (e: PointerEvent): { x: number; y: number } => {
    const w = stage.clientWidth;
    const ht = stage.clientHeight;
    const x = e.clientX - origin.x;
    const y = e.clientY - origin.y;
    let d = { x: 0, y: 0 };
    try {
      d = o.offset?.() ?? d;
    } catch {
      // drawn where the pointer is
    }
    const dx = Number.isFinite(d.x) ? d.x : 0;
    const dy = Number.isFinite(d.y) ? d.y : 0;
    return { x: (w > 0 ? Math.min(w, Math.max(0, x)) : x) + dx, y: (ht > 0 ? Math.min(ht, Math.max(0, y)) : y) + dy };
  };
  const paint = (): void => {
    frame = 0;
    if (svg) renderMarks(svg, model);
  };
  const schedule = (): void => {
    if (frame) return;
    if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(paint);
    else paint();
  };
  const stopFrame = (): void => {
    if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    frame = 0;
  };
  const finish = (keep: boolean): void => {
    if (pointer === null) return;
    try {
      if (surface.hasPointerCapture?.(pointer)) surface.releasePointerCapture(pointer);
    } catch {
      // already released
    }
    pointer = null;
    stopFrame();
    let m: DrawMark | null = null;
    if (keep) m = model.end();
    else model.cancel();
    if (svg) renderMarks(svg, model);
    if (m) emit('drawToolUsed', { tool: m.tool });
    sync();
  };
  on(surface, 'pointerdown', (ev) => {
    const e = ev as PointerEvent;
    e.stopPropagation();
    if (pointer !== null || e.button !== 0 || e.isPrimary === false) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    origin = { x: r.left, y: r.top };
    if (!model.begin(model.tool, model.color, at(e))) return;
    // Where on screen it's drawn: how far the page had scrolled from the marks' frame.
    try {
      const d = o.offset?.();
      if (d && model.current && Number.isFinite(d.x) && Number.isFinite(d.y) && (d.x || d.y)) model.current.drawnAt = { x: d.x, y: d.y };
    } catch {
      // no offset known
    }
    pointer = e.pointerId;
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {
      // not capturable: moves outside the stage are missed
    }
    svg = drawOverlay(stage, model);
  });
  on(surface, 'pointermove', (ev) => {
    const e = ev as PointerEvent;
    e.stopPropagation();
    if (e.pointerId !== pointer) return;
    model.extend(at(e));
    schedule();
  });
  on(surface, 'pointerup', (ev) => {
    const e = ev as PointerEvent;
    e.stopPropagation();
    if (e.pointerId !== pointer) return;
    model.extend(at(e));
    finish(true);
  });
  on(surface, 'pointercancel', (ev) => {
    const e = ev as PointerEvent;
    e.stopPropagation();
    if (e.pointerId === pointer) finish(false);
  });
  for (const type of ['click', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'contextmenu']) {
    // Passive for touches: a stop never needs to cancel a scroll (the surface's touch-action does).
    on(surface, type, (e) => e.stopPropagation(), type === 'touchstart' || type === 'touchend' ? { passive: true } : undefined);
  }

  // Keys, anywhere in pintiv's layer while open: Esc closes the toolbox (not pin mode), Ctrl/Cmd+Z undoes.
  on(layer, 'keydown', (ev) => {
    const e = ev as KeyboardEvent;
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      const t = e.composedPath()[0];
      // Text fields keep their own undo.
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
      e.preventDefault();
      e.stopPropagation();
      undo();
    }
  }, { capture: true });

  function close(): void {
    if (closed) return;
    closed = true;
    try {
      finish(false);
      stopFrame();
      for (const off of offs.splice(0)) off();
      surface.remove();
      box.remove();
      if (svg) renderMarks(svg, model);
    } catch {
      // dropped
    }
    emit('toolboxClosed');
    try {
      o.onClose();
    } catch {
      // dropped
    }
  }

  try {
    sync();
    stage.append(surface);
    layer.append(box);
    emit('toolboxOpened');
    toolBtns.get(model.tool)?.focus({ preventScroll: true });
  } catch {
    close();
  }
  return { close, el: box };
}
