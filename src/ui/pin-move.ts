// Moving your own pin: the new pin before Send (its field and its element's outline follow it,
// and on release it points at the element under it), and a pin you sent, in pin mode (it saves
// right away, with Undo). Only yours move: the server answers anything else as missing. Here: the
// words, the math (pure), the drag (a press that moves MOVE_DRAG_MIN px or more), the tip and the
// "Pin moved" toast (Send's toast, field.ts). Nothing here throws into the page: listeners go
// through guard(). Kept small: it's in pin mode's part, under its budget.
import type { FracRect, PinAnchor } from './api.ts';
import type { WebAnchor } from './anchor.ts';
import { guard } from './diagnostics.ts';
import { h } from './dom.ts';
import { sentToast, UNDO_MS, type Toast } from './field.ts';

export const PIN_MOVE_TEXT = {
  /** The new pin, before Send. */
  tipNew: 'Drag to move your pin',
  /** A pin you sent, in pin mode. */
  tipMine: 'Your pin · Drag to move',
  moved: 'Pin moved',
  undoLabel: 'Undo: put your pin back',
  failed: "Couldn't move your pin. Try again.",
  undoFailed: "Couldn't undo. Try again.",
  undone: 'Pin put back',
} as const;

/** How far a press must move before it's a drag (CSS px): less is a click. */
export const MOVE_DRAG_MIN = 4;
/** Shift + an arrow key moves the pin by this many CSS px. */
export const KEY_STEP = 8;
/** The keys' move saves this long after the last press. */
export const KEY_SAVE_MS = 1000;

export interface Point {
  x: number;
  y: number;
}

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Shift + an arrow key (no other modifier): its move in CSS px; else null. */
export function keyMove(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): Point | null {
  const k = e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey ? KEYS[e.key] : undefined;
  return k ? { x: k[0] * KEY_STEP, y: k[1] * KEY_STEP } : null;
}

const fin = (n: number, or: number): number => (Number.isFinite(n) ? n : or);
const unit = (n: number): number => Math.round(Math.min(1, Math.max(0, n)) * 10_000) / 10_000;

/**
 * A sent pin's new spot on its screenshot after it moved (dx, dy) CSS px on the page, as 0–1 of the
 * screenshot (four decimals): the screenshot stays as it was taken. A viewport screenshot's pin
 * moves by dx / vw of its width; a full-page one's (`viewport`: the sender's viewport within it)
 * by that much of the viewport's share of it. `off`: the spot is outside what the screenshot
 * shows; x and y are then its nearest edge.
 */
export function movedSpot(pin: { x: number; y: number; viewport: FracRect | null }, dx: number, dy: number, vw: number, vh: number): { x: number; y: number; off: boolean } {
  const v = pin.viewport;
  const x = fin(pin.x, 0.5) + (fin(dx, 0) / (vw > 0 ? vw : 1)) * (v ? v.w : 1);
  const y = fin(pin.y, 0.5) + (fin(dy, 0) / (vh > 0 ? vh : 1)) * (v ? v.h : 1);
  return { x: unit(x), y: unit(y), off: x < 0 || x > 1 || y < 0 || y > 1 };
}

/**
 * A pin's new anchor, built where it was let go, with its scroll offset as `prev`'s (the scroll its
 * screenshot was taken at) when it's in the same scroll container: the pin's spot on its
 * screenshot and its place in the scrolled content then still agree.
 */
export function keepScroll(next: WebAnchor | null, prev: PinAnchor | WebAnchor | null): WebAnchor | null {
  const s = next?.scroll;
  const p = prev?.scroll;
  return next && s && p && s.container === p.container ? { ...next, scroll: { ...s, offset: { ...p.offset } } } : next;
}

/**
 * The new pin's anchor built now, with the page's scroll as it was when the pin was dropped (the
 * screenshot's): the page scrolled (dx, dy) since, so its scroll offset is that much less.
 */
export function scrollAtDrop(a: WebAnchor | null, dx: number, dy: number): WebAnchor | null {
  const s = a?.scroll;
  if (!a || !s || s.container !== 'html' || (!dx && !dy)) return a;
  const at = (n: number): number => Math.max(0, Math.round(n * 100) / 100);
  return { ...a, scroll: { ...s, offset: { x: at(s.offset.x - dx), y: at(s.offset.y - dy) } } };
}

export interface DragHandlers {
  /** The press became a drag (it moved MOVE_DRAG_MIN px or more). */
  onStart: () => void;
  /** The pointer, during the drag (client px). */
  onMove: (p: Point) => void;
  /** Let go: where (client px). */
  onEnd: (p: Point) => void;
  /** Cancelled (the pointer was lost, or Esc): put it back. */
  onCancel: () => void;
}

/**
 * Follows a press from `start`: nothing until it moves MOVE_DRAG_MIN px (a click stays a click),
 * then onStart, onMove and onEnd or onCancel. Returns a function that stops it
 * (cancelling a drag under way). Listeners are on the window, removed when it ends. The pointer is
 * captured to `capture` (pintiv's own element), so the release lands on pintiv, never on the page
 * (whose pointerup pin mode swallows); a mouse move with no button down ends a drag whose release
 * was lost all the same.
 */
export function followDrag(start: PointerEvent, handlers: DragHandlers, capture?: Element | null): () => void {
  const win = start.view ?? window;
  const id = start.pointerId;
  let dragging = false;
  let done = false;
  let last: Point = { x: start.clientX, y: start.clientY };
  const offs: (() => void)[] = [];
  const stop = (end?: Point): void => {
    if (done) return;
    done = true;
    for (const off of offs) off();
    try {
      if (capture?.hasPointerCapture?.(id)) capture.releasePointerCapture(id);
    } catch {
      // gone already
    }
    if (dragging) {
      if (end) handlers.onEnd(end);
      else handlers.onCancel();
    }
  };
  const on = (type: string, fn: (e: PointerEvent & KeyboardEvent) => void): void => {
    const g = guard('pins', (e: Event) => {
      if (!done && (e.type === 'keydown' || (e as PointerEvent).pointerId === id)) fn(e as PointerEvent & KeyboardEvent);
    });
    win.addEventListener(type, g, true);
    offs.push(() => win.removeEventListener(type, g, true));
  };
  try {
    capture?.setPointerCapture?.(id);
  } catch {
    // not capturable: the window's listeners still follow it
  }
  on('pointermove', (p) => {
    // A mouse with no button down: the release never reached us. Ends where it last was.
    if (p.pointerType === 'mouse' && p.buttons === 0) return stop(last);
    const at = { x: p.clientX, y: p.clientY };
    if (!dragging) {
      if (Math.hypot(at.x - start.clientX, at.y - start.clientY) < MOVE_DRAG_MIN) return;
      dragging = true;
      handlers.onStart();
    }
    last = at;
    if (p.cancelable) p.preventDefault();
    // Browsers send pointer moves once a frame at most (aligned with drawing): nothing to throttle.
    handlers.onMove(at);
  });
  on('pointerup', (p) => stop({ x: p.clientX, y: p.clientY }));
  on('pointercancel', () => stop());
  on('keydown', (e) => {
    if (!dragging || e.key !== 'Escape') return;
    e.stopPropagation();
    stop();
  });
  return () => stop();
}

/** The dark tip above a pin ("Drag to move your pin", "Your pin · Drag to move"). */
export interface PinTip {
  el: HTMLElement;
  /** Shows `text` centred above `pin` (its client rect), 8 px over it, kept on screen. */
  show(pin: { left: number; top: number; width: number }, text: string): void;
  hide(): void;
}

export function pinTip(layer: HTMLElement): PinTip {
  const el = h('div', { class: 'pv-mv-tip', role: 'tooltip', 'data-pintiv': 'move-tip', hidden: true });
  layer.append(el);
  return {
    el,
    show(pin, text): void {
      el.textContent = text;
      el.hidden = false;
      el.style.left = `${Math.max(8, Math.min(pin.left + pin.width / 2 - el.offsetWidth / 2, innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${Math.max(8, pin.top - 8 - el.offsetHeight)}px`;
    },
    hide: () => void (el.hidden = true),
  };
}

/**
 * "Pin moved" with Undo and ✕ (Send's toast), or a note with ✕ only when there's no `onUndo`, for
 * UNDO_MS, at the bottom centre wherever the tools are. A polite status: screen readers announce it.
 * `back` puts the focus back (on the pin) when Undo or ✕ took it, or it was in the toast as it went.
 */
export function moveToast(layer: HTMLElement, text: string, onUndo?: () => void, back?: () => void): Toast {
  const t = sentToast({
    layer,
    text,
    onUndo: onUndo && (() => (onUndo(), back?.())),
    onDismiss: () => back?.(),
    undoLabel: PIN_MOVE_TEXT.undoLabel,
    data: onUndo ? 'move-toast' : 'move-note',
  });
  t.el.setAttribute('aria-live', 'polite');
  for (const [k, v] of Object.entries({ top: 'auto', bottom: '64px', left: '0', right: '0', margin: '0 auto' })) t.el.style.setProperty(k, v, 'important');
  setTimeout(
    guard('sheet', () => {
      const had = t.el.contains(t.el.ownerDocument.activeElement) || t.el.contains((t.el.getRootNode() as Document | ShadowRoot).activeElement);
      t.close();
      if (had) back?.();
    }),
    UNDO_MS,
  );
  return t;
}

// The tip as the design draws it (14 px, medium, on #040838, 12 px corners); the grab cursors.
export const MOVE_CSS = `
.pv-mv-tip{position:fixed;z-index:7;padding:8px 12px;border-radius:12px;background:#040838;font-size:14px;font-weight:500;line-height:18px;white-space:nowrap;pointer-events:none}
.pv-layer .pv-mv-tip{color:#fff}
.pv-mv-tip[hidden]{display:none}
.pv-pin[data-move]{pointer-events:auto;cursor:grab;touch-action:none}
.pv-pn[data-move]{cursor:grab;touch-action:none}
[data-moving]{cursor:grabbing}
`;
