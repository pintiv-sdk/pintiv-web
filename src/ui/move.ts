// Moving the pintiv button: loaded with the UI chunk on the first
// press of the button, Shift + arrow key on it, or (the first time in this browser) hover over it.
//
// - A press that moves DRAG_PX (4 px) or more is a drag; less, the click it was (pin mode, as before).
//   Mouse, pen and touch alike (pointer events, captured by the button).
// - While dragging, it follows the pointer and lifts (1.08×, a stronger shadow), with a dashed
//   circle where it was and the tip "Let go: it sticks to the nearest side" beside it.
// - On release it sticks to the nearer side, left or right, 24 px in, at the height let go, kept
//   24 px from the top and the bottom (the core's CSS keeps it there as the window shrinks).
// - Shift + arrow keys: up and down 24 px a press, left and right to that side; screen readers hear
//   each move once (a polite status line), and how to move it the first time the button has the
//   keyboard's focus in this browser.
// - Kept per app in this browser's localStorage (MoveLink.key, from the project key's hash: the core
//   reads it with the page, core/position.ts); storage that throws keeps it for this page only.
// - The hover tip, "Click to comment · Drag to move", the first time in this browser only (while
//   the site holds prompts, `holdsPrompts`, the tip and the keyboard's hint wait for a later time).
// - `pintivButtonMoved` {side, by}, once per drop.
// Never throws: everything is caught (guard) and dropped.
import type { ButtonCorner, MoveLink } from '../shared/types.ts';
import { sheet } from '../shared/mark.ts';
import { guard } from './diagnostics.ts';

/** A press that moved this far (CSS px) from where it started is a drag; less, a click. */
export const DRAG_PX = 4;
/** How far in from the side, the top and the bottom it stays (px); and how far a key moves it. */
export const EDGE = 24;
/** The button's disc (px). */
export const DISC = 56;
/** How long after a drop its click (a touch's tap comes late) is swallowed, in ms. */
export const SWALLOW_MS = 700;
/** localStorage: the hover tip was seen in this browser (any app): the core reads it too. */
export const TIP_KEY = 'pintiv.tip';

export const MOVE_TEXT = {
  tip: 'Click to comment · Drag to move',
  dragTip: 'Let go: it sticks to the nearest side',
  moved: (side: Side): string => `pintiv button moved to the ${side} side`,
  up: 'pintiv button moved up',
  down: 'pintiv button moved down',
  edge: 'pintiv button can’t move further',
  /** Told to screen readers once, the first time the button has the keyboard's focus in this browser. */
  keys: 'Shift and arrow keys move the pintiv button',
} as const;

export type Side = 'left' | 'right';
/** Where it sits: its side and its px from the bottom (always 24 px in from the side). */
export interface Spot {
  side: Side;
  y: number;
}

interface Point {
  clientX: number;
  clientY: number;
}

/** Whether a press moved from `a` to `b` far enough to be a drag. */
export const isDrag = (a: Point, b: Point): boolean => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) >= DRAG_PX;

/** `y` (px from the bottom) kept EDGE from the bottom and from the top, in a window `vh` tall (whole px). */
export function clampY(y: number, vh: number): number {
  const top = vh - DISC - EDGE;
  const v = Number.isFinite(y) ? y : EDGE;
  return Math.round(Math.max(EDGE, Math.min(v, top)));
}

/**
 * Where a button dropped with its disc at `r` (viewport px) sticks: the nearer side (its middle left
 * of the window's middle: left), at the height let go, clamped.
 */
export function snap(r: { left: number; top: number; width: number; height: number }, vw: number, vh: number): Spot {
  return { side: r.left + r.width / 2 < vw / 2 ? 'left' : 'right', y: clampY(vh - (r.top + r.height), vh) };
}

/** Shift + `key` from `s`: up and down EDGE px, left and right to that side; null for any other key. */
export function nudged(s: Spot, key: string, vh: number): Spot | null {
  if (key === 'ArrowLeft' || key === 'ArrowRight') return { side: key === 'ArrowLeft' ? 'left' : 'right', y: clampY(s.y, vh) };
  if (key === 'ArrowUp' || key === 'ArrowDown') return { side: s.side, y: clampY(s.y + (key === 'ArrowUp' ? EDGE : -EDGE), vh) };
  return null;
}

/** The stored value: `l` or `r`, then the px from the bottom (core/position.ts reads it back). */
export const spotValue = (s: Spot): string => (s.side === 'left' ? 'l' : 'r') + Math.round(s.y);

const corner = (side: Side): ButtonCorner => (side === 'left' ? 'bottom-left' : 'bottom-right');

/** Saves `s` (false when storage throws: it stays for this page only). Never throws. */
export function saveSpot(key: string, s: Spot): boolean {
  try {
    localStorage.setItem(key, spotValue(s));
    return true;
  } catch {
    return false;
  }
}

/** The hover tip was seen (or the button moved) on this page: it doesn't show again. */
let tipDone = false;
/** Marks the hover tip seen in this browser. Never throws. */
function tipSeen(): void {
  tipDone = true;
  try {
    localStorage.setItem(TIP_KEY, '1');
  } catch {
    // shown again on the next page, then
  }
}

/** The tips and the lift, in the button's shadow root beside the core's sheet. */
export const MOVE_CSS = `
.pv-btn[data-on]{cursor:pointer}
@media (hover:hover){.pv-btn[data-tip]:not([data-on]):hover::before{content:"${MOVE_TEXT.tip}";position:absolute;bottom:${DISC + 10}px;right:0;padding:8px 12px;border-radius:12px;background:#040838;color:#fff;line-height:18px;white-space:nowrap;box-shadow:0 8px 24px rgba(5,8,56,.16);pointer-events:none}
.pv-launch[data-corner=bottom-left] .pv-btn[data-tip]::before{right:auto;left:0}}
.pv-launch[data-drag] .pv-btn{cursor:grabbing;transform:scale(1.08)}
.pv-launch[data-drag] .pv-btn::before{display:none}
.pv-launch[data-drag] .pv-disc{box-shadow:0 11px 26px rgba(13,13,51,.28)}
.pv-ghost{position:fixed;box-sizing:border-box;width:${DISC}px;height:${DISC}px;border-radius:50%;border:1.5px dashed #4533f2;opacity:.7;pointer-events:none;z-index:2147483646}
.pv-dragtip{position:fixed;padding:8px 12px;border-radius:12px;background:#040838;color:#fff;font:500 14px/18px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;white-space:nowrap;box-shadow:0 8px 24px rgba(5,8,56,.16);pointer-events:none;z-index:2147483647}
.pv-movesr{position:fixed;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

let css: CSSStyleSheet | null = null;
/** Ends the press being followed, if any. */
let ending: (() => void) | null = null;
/** How to move it was told on this page. */
let told = false;
/** Adopts MOVE_CSS into the button's shadow root, once. */
function adopt(root: ShadowRoot): void {
  css ??= sheet(MOVE_CSS);
  if (!root.adoptedStyleSheets.includes(css)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, css];
}

/**
 * The window's size as the button's fixed position measures it: without classic scrollbars (a
 * page that scrolls sideways has one at the bottom), as `bottom` and `right` count from there.
 */
export function viewport(): { w: number; h: number } {
  const d = document.documentElement;
  return { w: d.clientWidth || innerWidth, h: d.clientHeight || innerHeight };
}

/** Where the button sits now, from its box: its side (data-corner) and its px from the bottom. */
function spotNow(wrap: HTMLElement): Spot {
  const r = wrap.getBoundingClientRect();
  return { side: wrap.getAttribute('data-corner') === 'bottom-left' ? 'left' : 'right', y: Math.round(viewport().h - r.bottom) };
}

/** Places the button at `s` for this page, saves it, counts the drop. */
function drop(l: MoveLink, s: Spot, by: 'drag' | 'keyboard'): void {
  l.place({ corner: corner(s.side), x: EDGE, y: s.y });
  saveSpot(l.key, s);
  // Someone who moved it knows: no more hover tip.
  tipSeen();
  l.el?.removeAttribute('data-tip');
  l.emit('pintivButtonMoved', { side: s.side, by });
}

/** The status line screen readers hear each keyboard move on, once. */
function say(root: ShadowRoot, text: string): void {
  let live = root.querySelector<HTMLElement>('.pv-movesr');
  if (!live) {
    live = document.createElement('div');
    live.className = 'pv-movesr';
    live.setAttribute('role', 'status');
    root.append(live);
  }
  // Cleared first, so the same words twice are read twice.
  live.textContent = '';
  const el = live;
  setTimeout(() => void (el.textContent = text), 50);
}

/** Shift + an arrow key on the button. */
function onKey(l: MoveLink, el: HTMLElement, wrap: HTMLElement, root: ShadowRoot, key: string): void {
  const now = spotNow(wrap);
  const next = nudged(now, key, viewport().h);
  if (!next) return;
  if (next.side === now.side && next.y === now.y) return say(root, MOVE_TEXT.edge);
  drop(l, next, 'keyboard');
  say(root, next.side !== now.side ? MOVE_TEXT.moved(next.side) : next.y > now.y ? MOVE_TEXT.up : MOVE_TEXT.down);
  // The focus stays on it.
  if (!el.matches(':focus')) el.focus({ preventScroll: true });
}

/** The first hover in this browser: the tip shows while it's hovered, then never again. */
function onHover(el: HTMLElement, e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || tipDone || el.hasAttribute('data-tip')) return;
  el.setAttribute('data-tip', '');
  const left = guard('button', (ev: PointerEvent) => {
    if (ev.pointerType !== 'mouse') return;
    el.removeEventListener('pointerleave', left);
    el.removeAttribute('data-tip');
    tipSeen();
  });
  el.addEventListener('pointerleave', left);
}

/** A press on the button: a drag once it moves DRAG_PX (from `down`), else left to its click. */
function onPress(l: MoveLink, el: HTMLElement, wrap: HTMLElement, root: ShadowRoot, down: PointerEvent): void {
  if (down.button > 0 || el.hasAttribute('data-on') || wrap.hasAttribute('data-drag')) return;
  const id = down.pointerId;
  // A touch or a pen is captured by the button while it's down: a press that ended while this chunk
  // loaded isn't, and nothing moves (its tap, if any, was the button's). A mouse's is told by its
  // next move (no button down: it ended).
  if (down.pointerType !== 'mouse') {
    // Implicitly captured by what the finger is on (inside the button): the button takes it.
    try {
      el.setPointerCapture(id);
    } catch {
      return;
    }
    if (!el.hasPointerCapture(id)) return;
  }
  // One press at a time (a mouse's press that ended unseen while this chunk loaded).
  ending?.();
  const start = wrap.getBoundingClientRect();
  // The disc's box: the pill's end on its side (the words, when open, grow toward the middle).
  const x0 = wrap.getAttribute('data-corner') === 'bottom-left' ? start.left : start.right - DISC;
  let dragging = false;
  let dx = 0;
  let dy = 0;
  let ghost: HTMLElement | null = null;
  let tip: HTMLElement | null = null;
  const noSelect = (e: Event): void => e.preventDefault();
  const disc = (): { left: number; top: number; width: number; height: number } => ({ left: x0 + dx, top: start.bottom - DISC + dy, width: DISC, height: DISC });
  const follow = (): void => {
    wrap.style.transform = `translate(${dx}px,${dy}px)`;
    if (!tip) return;
    const d = disc();
    const left = d.left + d.width / 2 > viewport().w / 2;
    tip.style.top = `${Math.round(d.top + d.height / 2 - tip.offsetHeight / 2)}px`;
    // Beside it, toward the middle of the page (12 px from the lifted disc, 1.08× its size).
    tip.style.left = left ? `${Math.round(d.left - 14 - tip.offsetWidth)}px` : `${Math.round(d.left + d.width + 14)}px`;
  };
  const begin = (): void => {
    dragging = true;
    wrap.setAttribute('data-drag', '');
    // From here the press's events come to the button wherever the pointer goes (over a frame too).
    // Not before: a click on the pill's words stays the words'.
    try {
      el.setPointerCapture(id);
    } catch {
      // the window still hears it
    }
    try {
      getSelection()?.removeAllRanges();
    } catch {
      // nothing selected
    }
    document.addEventListener('selectstart', noSelect, true);
    // Where it was: a dashed circle on the disc's spot.
    ghost = document.createElement('div');
    ghost.className = 'pv-ghost';
    ghost.style.left = `${Math.round(x0)}px`;
    ghost.style.top = `${Math.round(start.bottom - DISC)}px`;
    tip = document.createElement('div');
    tip.className = 'pv-dragtip';
    tip.setAttribute('aria-hidden', 'true');
    tip.textContent = MOVE_TEXT.dragTip;
    root.append(ghost, tip);
  };
  // On the window (capture): the press's events reach it even if pintiv's element left the page mid-drag.
  const PRESS = ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'] as const;
  const end = (): void => {
    if (ending === end) ending = null;
    for (const t of PRESS) removeEventListener(t, on, true);
    removeEventListener('keydown', esc, true);
    document.removeEventListener('selectstart', noSelect, true);
    ghost?.remove();
    tip?.remove();
    ghost = tip = null;
    wrap.removeAttribute('data-drag');
    wrap.style.transform = '';
  };
  // A drag may end in a click where it's let go (on the button, which followed), at once with a mouse
  // or up to SWALLOW_MS later from a touch's tap (but not past the next press): it isn't one. A key's
  // click (detail 0) still is.
  const stopClick = (e: Event): void => {
    if ((e as MouseEvent).detail === 0) return;
    e.stopPropagation();
    wrap.removeEventListener('click', stopClick, true);
  };
  const on = guard('button', (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    if (e.type === 'pointermove') {
      // A mouse with no button down: the press ended unseen (while this chunk loaded).
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return end();
      if (!dragging && !isDrag(down, e)) return;
      if (!dragging) begin();
      dx = e.clientX - down.clientX;
      dy = e.clientY - down.clientY;
      follow();
      return;
    }
    const was = dragging;
    const at = disc();
    end();
    if (!was) return;
    // Until then, or the next press (its click is a click).
    const unswallow = (): void => {
      wrap.removeEventListener('click', stopClick, true);
      removeEventListener('pointerdown', unswallow, true);
    };
    wrap.addEventListener('click', stopClick, true);
    addEventListener('pointerdown', unswallow, true);
    setTimeout(unswallow, SWALLOW_MS);
    // Let go (pointerup): it sticks. Cancelled (the browser took the pointer, Esc): back where it was.
    const v = viewport();
    if (e.type === 'pointerup') drop(l, snap(at, v.w, v.h), 'drag');
  });
  const esc = guard('button', (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !dragging) return;
    e.preventDefault();
    e.stopPropagation();
    end();
    try {
      el.releasePointerCapture(id);
    } catch {
      // already released
    }
  });
  for (const t of PRESS) addEventListener(t, on, true);
  ending = end;
  addEventListener('keydown', esc, true);
}

/**
 * The core hands over a press (pointerdown), Shift + an arrow key (keydown), or the first hover
 * (pointerenter) or focus in this browser, on the pintiv button. Never throws.
 */
export function move(l: MoveLink, e: Event): void {
  try {
    const el = l.el;
    const wrap = el?.parentElement;
    const root = el?.getRootNode();
    if (!el || !wrap || !(root instanceof ShadowRoot)) return;
    adopt(root);
    if (e.type === 'pointerdown') onPress(l, el, wrap, root, e as PointerEvent);
    else if (e.type === 'keydown') onKey(l, el, wrap, root, (e as KeyboardEvent).key);
    // While the site holds prompts (holdsPrompts), the first hover's tip and the keyboard's hint wait
    // for a later hover or focus: neither counts as seen.
    else if (l.held?.() === true) return;
    else if (e.type === 'pointerenter') onHover(el, e as PointerEvent);
    else if (e.type === 'focus' && el.matches(':focus-visible') && !told) {
      // The keyboard's focus, the first time in this browser: screen readers hear how to move it, once.
      told = true;
      say(root, MOVE_TEXT.keys);
      tipSeen();
    }
  } catch {
    // the button stays where it is
  }
}
