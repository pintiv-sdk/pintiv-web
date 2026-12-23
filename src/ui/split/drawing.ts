// The drawing surface (features.drawing): over the page while one of the bar's drawing tools is
// picked, a drag draws a mark with the model's tool and color (the tools are the bar's, tools.ts;
// the overlay that shows the marks, and the surface's options, are draw-ui.ts). Every listener
// catches its own errors.
//
// A chunk of its own (pintiv-drawing.js; split.ts), loaded the first time a drawing tool is
// picked: it imports nothing at run time, and gets the UI's helpers from use().
import type { CoreContext } from '../../shared/types.ts';
import type { DrawMark, DrawPoint } from '../draw.ts';
import type { DrawingHandle, DrawingOptions } from '../draw-ui.ts';
import type { Kit } from '../drawing-split.ts';

export type { DrawingHandle, DrawingOptions } from '../draw-ui.ts';

let guard: Kit['guard'];
let h: Kit['h'];
let DRAW_STRINGS: Kit['DRAW_STRINGS'];
let drawOverlay: Kit['drawOverlay'];
let renderMarks: Kit['renderMarks'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ guard, h, DRAW_STRINGS, drawOverlay, renderMarks } = k);
}

/**
 * The drawing surface over the stage, while one of the bar's drawing tools is picked: a drag draws a
 * mark with the model's tool and color. The tools themselves are the bar's (tools.ts).
 */
export function openDrawing(o: DrawingOptions): DrawingHandle {
  const { stage, layer, model } = o;
  const emit: CoreContext['emit'] = (event, props) => {
    try {
      o.emit(event, props);
    } catch {
      // an event handler's error is the host's, not ours
    }
  };
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void => {
    const safe = guard('draw', fn);
    t.addEventListener(type, safe, opts);
    offs.push(() => t.removeEventListener(type, safe, opts));
  };
  let closed = false;
  let svg = drawOverlay(stage, model);
  const live = h('div', { class: 'pv-sr', role: 'status' });

  // The drawing surface: takes the stage's pointers while open (pin mode's own handlers never see them).
  const surface = h('div', { class: 'pvd-surface', 'aria-label': DRAW_STRINGS.surface, role: 'img', 'data-pintiv': 'drawing-surface' }, live);

  function undo(): boolean {
    if (!model.undo()) return false;
    svg = drawOverlay(stage, model);
    emit('drawUndone');
    live.textContent = '';
    live.textContent = DRAW_STRINGS.undone;
    return true;
  }

  // Pointers.
  let pointer: number | null = null;
  let origin = { x: 0, y: 0 };
  let start: DrawPoint = { x: 0, y: 0 };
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
    if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(guard('draw', paint));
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
    if (!m) return;
    emit('drawToolUsed', { tool: m.tool });
    try {
      o.onMark?.(m, start);
    } catch {
      // the mark stays
    }
  };
  on(surface, 'pointerdown', (ev) => {
    const e = ev as PointerEvent;
    e.stopPropagation();
    if (pointer !== null || e.button !== 0 || e.isPrimary === false) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    origin = { x: r.left, y: r.top };
    start = { x: e.clientX, y: e.clientY };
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

  // Ctrl/Cmd+Z, anywhere in pintiv's layer but a text field, undoes the last mark.
  on(layer, 'keydown', (ev) => {
    const e = ev as KeyboardEvent;
    if (e.isComposing || e.keyCode === 229) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      const t = e.composedPath()[0];
      // Text fields keep their own undo.
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
      e.preventDefault();
      e.stopPropagation();
      if (undo()) o.onUndo?.();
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
      if (svg) renderMarks(svg, model);
    } catch {
      // dropped
    }
    try {
      o.onClose?.();
    } catch {
      // dropped
    }
  }

  try {
    stage.append(surface);
  } catch {
    close();
  }
  return { close, undo, el: surface };
}
