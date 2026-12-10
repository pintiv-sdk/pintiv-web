// The page scrolls while pin mode is on. Wheel, trackpad, scrollbars and touch drags go to the
// page itself (pin mode's stage lets pointers through and takes clicks at the window); this file
// holds what pintiv does itself: the keys that scroll while focus is in pintiv's layer, the wheel
// over the drawing surface (which has to take the pointer, so a drag draws), and telling a click
// on a scrollbar (the page's) from a click that drops a pin. Pure where it can be; never throws.

/** Arrow keys scroll by this much (CSS px), as browsers do. */
export const ARROW_STEP = 40;
/** Page Up / Page Down / Space scroll by this share of what's visible (browsers keep some overlap). */
export const PAGE_SHARE = 0.875;
/** A wheel's "line" (deltaMode 1), CSS px. */
export const LINE_PX = 40;

export type Axis = 'x' | 'y';

/** What a key does to a scroller: by (dx, dy), or to its start or end. Null: it doesn't scroll. */
export type KeyScroll = { by: { x: number; y: number } } | { to: 'start' | 'end' };

/**
 * The scroll a key asks for, browser-like: arrows by ARROW_STEP, Page Up/Down and Space (Shift:
 * up) by PAGE_SHARE of `visibleH` (the scroller's height less what pintiv's bar covers), Home and
 * End to the start and the end. Modifier keys (Ctrl, Meta, Alt) never scroll: they're shortcuts.
 */
export function keyScroll(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>, visibleH: number): KeyScroll | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const page = Math.max(ARROW_STEP, Math.round((Number.isFinite(visibleH) ? visibleH : 0) * PAGE_SHARE));
  switch (e.key) {
    case 'ArrowDown':
      return { by: { x: 0, y: ARROW_STEP } };
    case 'ArrowUp':
      return { by: { x: 0, y: -ARROW_STEP } };
    case 'ArrowRight':
      return { by: { x: ARROW_STEP, y: 0 } };
    case 'ArrowLeft':
      return { by: { x: -ARROW_STEP, y: 0 } };
    case 'PageDown':
      return { by: { x: 0, y: page } };
    case 'PageUp':
      return { by: { x: 0, y: -page } };
    case ' ':
    case 'Spacebar':
      return { by: { x: 0, y: e.shiftKey ? -page : page } };
    case 'Home':
      return { to: 'start' };
    case 'End':
      return { to: 'end' };
    default:
      return null;
  }
}

/** A wheel event's deltas in CSS px (lines and pages turned into px). */
export function wheelPx(e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>, pageH: number): { x: number; y: number } {
  const k = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? Math.max(1, Number.isFinite(pageH) ? pageH : 0) : 1;
  const n = (v: number): number => (Number.isFinite(v) ? v * k : 0);
  return { x: n(e.deltaX), y: n(e.deltaY) };
}

/** The scrolling element of the document (what scrollBy on the window moves). */
function rootScroller(doc: Document): Element {
  return doc.scrollingElement ?? doc.documentElement;
}

/** Whether `el` can scroll along `axis` (in direction `dir`, when given: -1 back, 1 forward). */
export function canScroll(el: Element, axis: Axis, dir: -1 | 0 | 1 = 0): boolean {
  try {
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    const root = el === rootScroller(doc);
    const size = axis === 'y' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    if (!(size > 1)) return false;
    if (!root) {
      const cs = win?.getComputedStyle(el);
      const ov = axis === 'y' ? cs?.overflowY : cs?.overflowX;
      if (!ov || !/auto|scroll|overlay/.test(ov)) return false;
    } else if (win) {
      // The document scrolls unless the root or the body hides its overflow.
      const hidden = (e: Element | null): boolean => !!e && /hidden|clip/.test((axis === 'y' ? win.getComputedStyle(e).overflowY : win.getComputedStyle(e).overflowX) ?? '');
      if (hidden(doc.documentElement) || hidden(doc.body)) return false;
    }
    const pos = axis === 'y' ? el.scrollTop : el.scrollLeft;
    if (dir < 0) return pos > 0.5;
    if (dir > 0) return pos < size - 0.5;
    return true;
  } catch {
    return false;
  }
}

/**
 * The scroller under a viewport point that can move along `axis` in `dir` (pintiv's host skipped):
 * the nearest scrollable ancestor of the page's element there, else the document. Null when
 * nothing can.
 */
export function scrollerAt(doc: Document, x: number, y: number, exclude: Element | null, axis: Axis, dir: -1 | 0 | 1): Element | null {
  try {
    let hit: Element | null = null;
    if (typeof doc.elementsFromPoint === 'function' && Number.isFinite(x) && Number.isFinite(y)) {
      for (const h of doc.elementsFromPoint(x, y)) {
        if (exclude && (h === exclude || exclude.contains(h))) continue;
        hit = h;
        break;
      }
    }
    const root = rootScroller(doc);
    for (let a: Element | null = hit; a && a !== root && a !== doc.documentElement && a !== doc.body; a = a.parentElement) {
      if (canScroll(a, axis, dir)) return a;
    }
    return canScroll(root, axis, dir) ? root : null;
  } catch {
    return null;
  }
}

/**
 * Moves `el` by a KeyScroll (smoothly, unless the person asked for reduced motion). The document's
 * scroller is moved through the window, as the browser's own keys do.
 */
export function applyScroll(el: Element, s: KeyScroll, smooth: boolean): void {
  try {
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    const behavior = (smooth ? 'smooth' : 'instant') as ScrollBehavior;
    const root = el === rootScroller(doc);
    if ('by' in s) {
      if (root && win) win.scrollBy({ left: s.by.x, top: s.by.y, behavior });
      else el.scrollBy({ left: s.by.x, top: s.by.y, behavior });
      return;
    }
    const top = s.to === 'start' ? 0 : el.scrollHeight;
    if (root && win) win.scrollTo({ left: win.scrollX, top, behavior });
    else el.scrollTo({ left: el.scrollLeft, top, behavior });
  } catch {
    // not scrolled
  }
}

/**
 * Whether a pointer press at (x, y) on `target` is on a scrollbar (the page's own, or a scroll
 * container's): it then goes to the page, and drops no pin. Classic scrollbars only: an overlay
 * scrollbar (macOS's default) takes no room, so it can't be told from the content under it.
 */
export function onScrollbar(target: EventTarget | null, x: number, y: number): boolean {
  try {
    if (!(target instanceof Element)) return false;
    const doc = target.ownerDocument;
    const html = doc.documentElement;
    // The window's scrollbars sit outside the root's client area.
    const vw = html.clientWidth;
    const vh = html.clientHeight;
    if ((target === html || target === doc.body) && ((vw > 0 && x >= vw) || (vh > 0 && y >= vh))) return true;
    if (target === html) return false;
    const r = target.getBoundingClientRect();
    const right = r.left + target.clientLeft + target.clientWidth;
    const bottom = r.top + target.clientTop + target.clientHeight;
    const insideX = x >= r.left && x <= r.right;
    const insideY = y >= r.top && y <= r.bottom;
    const vBar = target.clientWidth > 0 && target.scrollHeight > target.clientHeight && x > right && x <= r.right - (parseFloat(getStyle(target, 'border-right-width')) || 0) && insideY;
    const hBar = target.clientHeight > 0 && target.scrollWidth > target.clientWidth && y > bottom && y <= r.bottom - (parseFloat(getStyle(target, 'border-bottom-width')) || 0) && insideX;
    return vBar || hBar;
  } catch {
    return false;
  }
}

function getStyle(el: Element, prop: string): string {
  try {
    return el.ownerDocument.defaultView?.getComputedStyle(el).getPropertyValue(prop) || '0';
  } catch {
    return '0';
  }
}
