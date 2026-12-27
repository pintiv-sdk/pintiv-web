// A phone's sheet closes with a swipe down on its grab handle or its header, as its × does. The
// sheet follows the finger (the CSS `translate` property, so a transform of its own, such as the
// keyboard dock's, stays), and on release it closes when pulled past a third of its height or
// flicked down; else it slides back. Only the handle and the header start a swipe (they take
// `touch-action: none`), so scrolling inside the messages is never blocked. With reduced motion it
// closes and slides back at once. Nothing here throws into the page: the caller's `wrap` (its
// diagnostics guard) holds each handler. It imports nothing, so the one chunk that uses it carries it.

/** Past this share of the sheet's height, a release closes it. */
export const SWIPE_SHARE = 1 / 3;
/** A release this fast downwards (px per ms) is a flick: it closes. */
export const SWIPE_FLICK = 0.5;

/** Whether a release closes the sheet: pulled down `dy` px of `height`, at `v` px/ms (pure). */
export function swipeCloses(dy: number, height: number, v: number): boolean {
  if (!(dy > 0)) return false;
  return dy >= height * SWIPE_SHARE || (v >= SWIPE_FLICK && dy >= 24);
}

/**
 * Wires the swipe on `sheet`: a press that starts in one of `from` (its handle and its header, not on
 * a button in them) and moves down drags the sheet; `onClose` (wrapped by the caller too) runs once
 * it is swiped away. Its listeners are on the sheet itself, so they go with it.
 */
export function sheetSwipe(
  sheet: HTMLElement,
  from: (Element | null)[],
  onClose: () => void,
  wrap: (fn: (e: PointerEvent) => void) => (e: PointerEvent) => unknown,
): void {
  // The pointer, where it went down, how far down it is now, and its last move (for a flick).
  let id: number | null = null;
  let x0 = 0;
  let y0 = 0;
  let dy = 0;
  let drag = false;
  let done = false;
  let last = { y: 0, t: 0, v: 0 };
  const s = sheet.style;
  const calm = (): boolean => {
    try {
      return matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  };
  // With reduced motion the UI's stylesheet turns every transition off: it moves at once.
  const move = (y: number, anim: boolean): void => {
    s.transition = anim ? 'translate .2s ease-out' : 'none';
    s.translate = y ? `0 ${y}px` : '';
  };
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = null;
    if (!drag) return;
    drag = false;
    const h = sheet.offsetHeight;
    // A cancel (the browser took the gesture) slides back.
    if (e.type === 'pointerup' && swipeCloses(dy, h, e.timeStamp - last.t < 100 ? last.v : 0)) {
      done = true;
      move(h, true);
      setTimeout(onClose, calm() ? 0 : 200);
    } else move(0, true);
  };
  const on = (type: string, fn: (e: PointerEvent) => void): void => sheet.addEventListener(type, wrap(fn) as EventListener);
  on('pointerdown', (e) => {
    const t = e.target as Element;
    if (done || id !== null || !e.isPrimary || e.button > 0 || !from.some((f) => f?.contains(t)) || t.closest('button')) return;
    id = e.pointerId;
    x0 = e.clientX;
    y0 = e.clientY;
    dy = 0;
    last = { y: y0, t: e.timeStamp, v: 0 };
  });
  on('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const d = e.clientY - y0;
    // Down more than sideways, past a few px: a swipe (a tap stays a tap).
    // (A touch stays captured by the sheet it began on, so the finger is followed off it too.)
    if (!drag && (d < 8 || Math.abs(e.clientX - x0) > d)) return;
    drag = true;
    const dt = e.timeStamp - last.t;
    if (dt > 0) last = { y: e.clientY, t: e.timeStamp, v: (e.clientY - last.y) / dt };
    dy = Math.max(0, d);
    move(dy, false);
  });
  on('pointerup', end);
  on('pointercancel', end);
}
