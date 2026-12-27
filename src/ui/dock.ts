// On a phone, the comment field rides on the on-screen keyboard. The dock (the
// switches, the images' thumbnails, the one-line field with Send) is pinned to the keyboard's top
// edge and moves with it as it opens, closes or changes height (the suggestion bar, the emoji
// keyboard, a turn of the phone). With the keyboard closed it sits at the bottom of the screen,
// above the browser's toolbar.
//
// Mobile Safari's keyboard doesn't resize the layout viewport, so `position: fixed; bottom: 0` sits
// behind it: the dock is placed from the visual viewport instead (its height and offsetTop, on its
// resize and scroll events). The same math holds where the keyboard does resize the layout viewport
// (Android Chrome with `interactive-widget=resizes-content`), and where it overlays the page
// (`overlays-content`: the VirtualKeyboard API's rectangle, when the browser gives one).
//
// A pin's thread on a phone is docked the same way: its sheet, with the reply field at its foot, sits
// on the keyboard, a little shorter than the visible area so the pin can show above it, and its
// last message (the one being answered) is kept in view as the keyboard rises.
//
// A pin at the very end of a page can't be scrolled above the dock: the page ends first. While the
// field is open, pageSpacer adds just enough room after the page's end (an invisible element of
// pintiv's own, added only when the pin has to move, so never before the drop's screenshot is taken)
// and takes it away when the field closes.
//
// The math is pure (dockPlacement, pinScroll, sheetMaxHeight, answeredScroll, spacerSize) so it is
// unit-tested on its own; keyboardDock and pageSpacer wire it to the browser. Nothing here throws into the page, and the work per event is a few style
// writes, at most once a frame.
import { guard } from './diagnostics.ts';

/** The visual viewport as the browser reports it (CSS px, in the layout viewport's coordinates). */
export interface VisualBox {
  offsetTop: number;
  offsetLeft: number;
  width: number;
  height: number;
  scale: number;
}

export interface DockInput {
  /** The layout viewport (the fixed-position containing block), CSS px. */
  layoutW: number;
  layoutH: number;
  /** The visual viewport; null where the browser has none. */
  vv: VisualBox | null;
  /** An overlaying keyboard's rectangle (VirtualKeyboard API), else null. */
  kb: { top: number; height: number } | null;
}

export interface DockPlace {
  /** Where the dock's bottom edge goes: the keyboard's top, else the visible area's bottom (layout px). */
  bottom: number;
  /** The dock's left edge and width (the whole width, unless the page is pinch-zoomed). */
  left: number;
  width: number;
  /** The tallest the dock may be: the visible height, less a margin (it scrolls inside past that). */
  maxHeight: number;
  /** The visible area's top (layout px): the bar and the pin must be judged below it. */
  visibleTop: number;
  /** An on-screen keyboard covers the bottom of the layout viewport. */
  keyboard: boolean;
  /** The layout viewport's width (the dock spans it unless pinch-zoomed). */
  layoutW: number;
}

/** Less than this between the visible bottom and the layout bottom is a toolbar, not a keyboard. */
export const KEYBOARD_MIN_PX = 80;
/** What's left above a dock that fills the visible area (CSS px). */
export const DOCK_TOP_MARGIN = 8;
/** The room kept between the pin (with its outline) and the dock or the bar (CSS px). */
export const PIN_MARGIN = 12;

const num = (n: unknown, d = 0): number => (typeof n === 'number' && Number.isFinite(n) ? n : d);

/** Where the dock goes, from the viewports (pure: no DOM). */
export function dockPlacement(i: DockInput): DockPlace {
  const layoutW = Math.max(0, num(i.layoutW));
  const layoutH = Math.max(0, num(i.layoutH));
  let top = 0;
  let bottom = layoutH;
  // What the keyboard takes from the layout viewport: measured on the visual viewport's unscaled
  // height, so a pinch zoom is no keyboard, and a keyboard stays one while Safari pans the page.
  let inset = 0;
  let left = 0;
  let width = layoutW;
  const v = i.vv;
  const vh = v ? num(v.height) : 0;
  if (v && vh > 0) {
    top = num(v.offsetTop);
    bottom = top + vh;
    inset = layoutH - vh * Math.max(1, num(v.scale, 1));
    // Pinch-zoomed: the dock spans what's shown (it can't be scaled back without moving its text).
    if (Math.abs(num(v.scale, 1) - 1) > 0.01 && num(v.width) > 0) {
      left = num(v.offsetLeft);
      width = num(v.width);
    }
  }
  // A keyboard over the page (overlays-content): its top edge, when it's above the visible bottom.
  const kb = i.kb;
  if (kb && num(kb.height) > 0) {
    const kTop = num(kb.top, bottom);
    if (kTop > top && kTop < bottom) {
      inset = Math.max(inset, bottom - kTop);
      bottom = kTop;
    }
  }
  const keyboard = inset >= KEYBOARD_MIN_PX;
  const maxHeight = Math.max(0, bottom - top - DOCK_TOP_MARGIN);
  return { bottom: Math.round(bottom), left: Math.round(left), width: Math.round(width), maxHeight: Math.round(maxHeight), visibleTop: Math.round(top), keyboard, layoutW: Math.round(layoutW) };
}

export interface Span {
  top: number;
  bottom: number;
}

/**
 * How far to scroll the page (its content moves up) so the pin, with its outline, isn't under the
 * dock or the keyboard: PIN_MARGIN clear of the dock, and never pushed under the bar. 0 when it isn't
 * covered (no jump; a pin near the top is left where it is). When the outline is taller than the
 * room, the pin itself is kept in view.
 */
export function pinScroll(o: { pin: Span; outline: Span | null; visibleTop: number; visibleBottom: number; margin?: number }): number {
  const m = num(o.margin, PIN_MARGIN);
  const top = num(o.visibleTop);
  const bottom = num(o.visibleBottom);
  const pin = { top: num(o.pin.top, NaN), bottom: num(o.pin.bottom, NaN) };
  if (!Number.isFinite(pin.top) || !Number.isFinite(pin.bottom) || bottom <= top) return 0;
  const room = bottom - top - 2 * m;
  const both = o.outline && Number.isFinite(o.outline.top) && Number.isFinite(o.outline.bottom)
    ? { top: Math.min(pin.top, o.outline.top), bottom: Math.max(pin.bottom, o.outline.bottom) }
    : pin;
  const t = both.bottom - both.top <= room ? both : pin;
  if (t.bottom + m <= bottom) return 0;
  // Never so far that its top goes under the bar.
  const dy = Math.min(t.bottom + m - bottom, t.top - m - top);
  return dy < 1 ? 0 : Math.round(dy);
}

/**
 * Whether the keyboard just opened or grew (between two settled placements): only then is the pin
 * brought into view. A browser toolbar showing or hiding, a pinch zoom or the keyboard closing
 * scroll nothing (the person may be scrolling the page themselves).
 */
export function keyboardRose(prev: DockPlace | null, next: DockPlace): boolean {
  if (!next.keyboard) return false;
  return !prev || !prev.keyboard || next.bottom < prev.bottom - 0.5;
}

/** Room kept above a docked thread's sheet for its pin (the pin with PIN_MARGIN above and below). */
export const SHEET_PIN_ROOM = 64;
/** A docked thread's sheet is never shorter than this (its header, a message and the reply field), room allowing. */
export const SHEET_MIN = 220;
/** A docked thread's sheet is at most this share of the layout viewport (as the sheet was). */
export const SHEET_MAX_SHARE = 0.85;

/**
 * The tallest a thread's sheet docked on the keyboard may be: what's visible under the bar, less
 * room for the pin above it, and no more than 85% of the screen; never under SHEET_MIN while that
 * fits (pure).
 */
export function sheetMaxHeight(p: DockPlace, barBottom: number, layoutH: number): number {
  const top = Math.max(num(p.visibleTop), num(barBottom));
  const room = Math.max(0, num(p.bottom) - top);
  const cap = Math.min(room - SHEET_PIN_ROOM, num(layoutH) * SHEET_MAX_SHARE, num(p.maxHeight, room));
  return Math.round(Math.max(0, Math.max(cap, Math.min(room, SHEET_MIN))));
}

/**
 * Where a scrolling list's scrollTop goes so one message in it is in view (pure; client px): left
 * as it is when the message is in view, else its bottom at the list's bottom, or its top at the
 * list's top when it is above the list or taller than it.
 */
export function answeredScroll(o: { scrollTop: number; view: Span; msg: Span }): number {
  const st = num(o.scrollTop);
  const vt = num(o.view.top);
  const vb = num(o.view.bottom);
  const mt = num(o.msg.top, NaN);
  const mb = num(o.msg.bottom, NaN);
  if (!Number.isFinite(mt) || !Number.isFinite(mb) || vb <= vt) return st;
  if (mt >= vt - 0.5 && mb <= vb + 0.5) return st;
  const dy = mt < vt || mb - mt > vb - vt ? mt - vt : mb - vb;
  return Math.max(0, Math.round(st + dy));
}

/** A thread's last message (the one a reply answers) is scrolled into view in its list. Never throws. */
export function revealLast(list: HTMLElement | null, selector = '.pv-th-msg'): void {
  try {
    if (!list?.isConnected) return;
    const all = list.querySelectorAll<HTMLElement>(selector);
    const last = all[all.length - 1];
    if (!last) return;
    const v = list.getBoundingClientRect();
    const m = last.getBoundingClientRect();
    const next = answeredScroll({ scrollTop: list.scrollTop, view: { top: v.top, bottom: v.bottom }, msg: { top: m.top, bottom: m.bottom } });
    if (next !== list.scrollTop) list.scrollTop = next;
  } catch {
    // never into the page
  }
}

/**
 * The room to add after the page's end so it can scroll `dy` further (pure; CSS px): 0 when it
 * already can. `scrollMax` is the page's scroll range now, `current` the room already added (part of
 * it). The room only grows while the field is open (no jump back), and is at most `limit`.
 */
export function spacerSize(o: { dy: number; scrollTop: number; scrollMax: number; current: number; limit: number }): number {
  const current = Math.max(0, num(o.current));
  const dy = num(o.dy);
  if (dy <= 0) return current;
  const ownMax = Math.max(0, num(o.scrollMax) - current);
  const need = Math.ceil(num(o.scrollTop) + dy - ownMax - 0.5);
  const limit = Math.max(0, num(o.limit));
  return Math.min(limit, Math.max(current, need, 0));
}

export interface PageSpacer {
  /** Makes room for the page to scroll `dy` further down (nothing when it already can). */
  make(dy: number): void;
  /** The room added now (CSS px). */
  size(): number;
  /** Takes the room away: the page is as it was. Safe to call twice. */
  remove(): void;
}

/** A box moved or changed size (by half a CSS px or more). */
function moved(a: DOMRect | undefined, b: DOMRect): boolean {
  if (!a) return false;
  return [a.left - b.left, a.top - b.top, a.width - b.width, a.height - b.height].some((d) => !(Math.abs(d) < 0.5));
}

/**
 * The room after the page's end: an invisible element of pintiv's own (data-pintiv="spacer"). For
 * the document it is absolutely placed just after the page's end, in the root element (nothing of
 * the page's layout moves); for an app shell's scrolling panel it goes at the panel's end, absolutely
 * placed when the panel is positioned, else as a last empty block (left out for a flex row or a
 * grid, where it would take a place among the page's own). If putting it in moves or resizes the
 * page's own first or last child there (a :last-child rule, a flex column's spacing), it is taken
 * out at once and left out. Removed with remove(). Never throws.
 */
export function pageSpacer(o: { scroller: () => Element | null; doc?: Document }): PageSpacer {
  const doc = o.doc ?? document;
  let el: HTMLElement | null = null;
  let room = 0;
  // Adding it moved the page's own content: left out until the field closes.
  let blocked = false;

  const remove = (): void => {
    try {
      el?.remove();
    } catch {
      // gone already
    }
    el = null;
    room = 0;
    blocked = false;
  };

  const make = (dy: number): void => {
    try {
      if (!(dy > 0) || blocked) return;
      const win = doc.defaultView;
      if (!win) return;
      const root = doc.documentElement;
      const sc = doc.scrollingElement ?? root;
      const s = o.scroller();
      const inPanel = !!s && s.isConnected && s !== sc && s !== root;
      const host = (inPanel ? s : sc) as HTMLElement;
      // Where the page's own end is, and how far it scrolls now (the room already added included).
      const clientH = inPanel ? host.clientHeight : sc.clientHeight || win.innerHeight;
      const scrollH = inPanel ? host.scrollHeight : Math.max(sc.scrollHeight, root.scrollHeight);
      const top = inPanel ? host.scrollTop : win.scrollY;
      const next = spacerSize({ dy, scrollTop: top, scrollMax: scrollH - clientH, current: room, limit: clientH });
      if (next <= room) return;
      let mode: 'absolute' | 'block' = 'absolute';
      if (inPanel) {
        const cs = win.getComputedStyle(host);
        if (!/^(relative|absolute|fixed|sticky)$/.test(cs.position)) {
          const flexRow = /flex/.test(cs.display) && !/column/.test(cs.flexDirection);
          if (flexRow || /grid/.test(cs.display)) return;
          mode = 'block';
        }
      }
      if (!el) {
        el = doc.createElement('div');
        el.setAttribute('data-pintiv', 'spacer');
        el.setAttribute('aria-hidden', 'true');
      }
      const own = scrollH - room;
      const st = el.style;
      const set = (k: string, v: string): void => st.setProperty(k, v, 'important');
      for (const [k, v] of [['visibility', 'hidden'], ['pointer-events', 'none'], ['margin', '0'], ['padding', '0'], ['border', '0'], ['min-height', '0'], ['max-height', 'none'], ['flex', 'none'], ['float', 'none'], ['clear', 'none'], ['transform', 'none']] as const) set(k, v);
      if (mode === 'absolute') {
        set('position', 'absolute');
        set('display', 'block');
        set('left', '0');
        set('top', `${own}px`);
        set('width', '1px');
      } else {
        set('position', 'static');
        set('display', 'block');
        set('width', '0');
        st.removeProperty('top');
        st.removeProperty('left');
      }
      set('height', `${next}px`);
      if (el.parentNode !== host || host.lastChild !== el) {
        // The page's own first and last children, where they are before it first goes in: a rule
        // for :last-child or a flex column's spacing could move or restyle them once it is there.
        const kids = room > 0 ? [] : [host.firstElementChild, host.lastElementChild].filter((k): k is Element => !!k && k !== el);
        const was = kids.map((k) => k.getBoundingClientRect());
        host.append(el);
        if (kids.some((k, i) => moved(was[i], k.getBoundingClientRect()))) {
          // The page's layout changed: taken out at once (in the same task, never painted), and
          // not tried again while this field is open.
          el.remove();
          el = null;
          room = 0;
          blocked = true;
          return;
        }
      }
      // Measured once: a positioned root or panel may place it a little lower than meant.
      const after = inPanel ? host.scrollHeight : Math.max(sc.scrollHeight, root.scrollHeight);
      const off = after - own - next;
      if (Math.abs(off) >= 1 && next - off > 0) set('height', `${Math.round(next - off)}px`);
      room = next;
      // What it adds to the page's length, for the screenshots to leave out (capture.ts).
      el.setAttribute('data-room', String(room));
    } catch {
      // the page stays as it is
    }
  };

  return { make, size: () => room, remove };
}

export interface KeyboardDock {
  /** Places the dock now (after its content changed height, the page scrolled). */
  place(): void;
  /** Scrolls the page, smoothly, if the pin is under the dock or the keyboard (once things settle). */
  keepPin(): void;
  destroy(): void;
}

interface VirtualKeyboardLike extends EventTarget {
  boundingRect?: DOMRect;
}

/** How long the viewport must be still before the pin is brought into view (ms). */
export const SETTLE_MS = 160;

/**
 * Pins `el` (position: fixed, `top` is set here and CSS lifts it by its own height) to the keyboard,
 * or the visible bottom. `pin()` gives the pin's and its outline's spans (client px) or null;
 * `barBottom()` the bar's bottom edge; `scrollBy(dy)` scrolls the page.
 */
export function keyboardDock(o: {
  el: HTMLElement;
  win?: Window;
  pin: () => { pin: Span; outline: Span | null } | null;
  barBottom: () => number;
  scrollBy: (dy: number, smooth: boolean) => void;
  /** After each placement (what's anchored to the dock follows it). */
  onPlace?: () => void;
  /** The tallest the dock may be for a placement (default: the placement's maxHeight). */
  maxHeight?: (p: DockPlace) => number;
  /** The keyboard just rose (or the phone turned), once things settled: before the pin is kept in view. */
  onRise?: () => void;
  /** Keep the pin in view when the dock itself grows over it (a thread's sheet as its messages load). */
  keepOnGrow?: boolean;
}): KeyboardDock {
  const win = o.win ?? window;
  const vv = ((): VisualViewport | null => {
    try {
      return win.visualViewport ?? null;
    } catch {
      return null;
    }
  })();
  const vk = ((): VirtualKeyboardLike | null => {
    try {
      return ((win.navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }).virtualKeyboard) ?? null;
    } catch {
      return null;
    }
  })();
  let last: DockPlace | null = null;
  /** The placement when the viewport last settled (keyboardRose compares against it). */
  let settled: DockPlace | null = null;
  let turned = false;
  let frame = 0;
  let settle = 0;
  let dead = false;

  const read = (): DockPlace => {
    const root = win.document.documentElement;
    let kb: DockInput['kb'] = null;
    try {
      const r = vk?.boundingRect;
      if (r && r.height > 0) kb = { top: r.top, height: r.height };
    } catch {
      // no keyboard rectangle
    }
    return dockPlacement({
      layoutW: root.clientWidth || win.innerWidth,
      layoutH: root.clientHeight || win.innerHeight,
      vv: vv ? { offsetTop: vv.offsetTop, offsetLeft: vv.offsetLeft, width: vv.width, height: vv.height, scale: vv.scale } : null,
      kb,
    });
  };

  const place = (): void => {
    if (dead) return;
    try {
      const p = read();
      last = p;
      const s = o.el.style;
      s.top = `${p.bottom}px`;
      s.bottom = 'auto';
      if (p.left === 0 && p.width === p.layoutW) {
        s.left = '0px';
        s.right = '0px';
        s.width = '';
      } else {
        s.left = `${p.left}px`;
        s.right = 'auto';
        s.width = `${p.width}px`;
      }
      let max = p.maxHeight;
      if (o.maxHeight) {
        const m = num(o.maxHeight(p), max);
        max = Math.max(0, Math.min(max, Math.round(m)));
      }
      s.maxHeight = `${max}px`;
      o.el.dataset.kb = p.keyboard ? 'open' : 'closed';
      o.onPlace?.();
    } catch {
      // never into the page
    }
  };

  const keepPin = (): void => {
    if (dead) return;
    try {
      const at = o.pin();
      if (!at) return;
      const p = last ?? read();
      const dockTop = o.el.getBoundingClientRect().top;
      const visibleTop = Math.max(p.visibleTop, num(o.barBottom()));
      const dy = pinScroll({ pin: at.pin, outline: at.outline, visibleTop, visibleBottom: Math.min(dockTop, p.bottom) });
      if (dy !== 0) {
        let smooth = true;
        try {
          smooth = !win.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch {
          // motion is fine
        }
        o.scrollBy(dy, smooth);
      }
    } catch {
      // never into the page
    }
  };

  const raf = (fn: () => void): number => {
    const g = guard('thread', fn);
    return typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(g) : win.setTimeout(g, 16);
  };
  const unraf = (id: number): void => {
    if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
    else win.clearTimeout(id);
  };

  /** A scroll of the visual viewport: follow it, at most once a frame. */
  const onScroll = (): void => {
    if (dead || frame) return;
    frame = raf(() => {
      frame = 0;
      place();
    });
  };
  /** The viewport changed size (the keyboard opened, closed, grew or turned): follow it, then keep the pin in view. */
  const onResize = (): void => {
    onScroll();
    if (dead) return;
    win.clearTimeout(settle);
    settle = win.setTimeout(
      guard('thread', () => {
        settle = 0;
        place();
        const now = last;
        const rose = now ? keyboardRose(settled, now) : false;
        const turn = turned;
        turned = false;
        if (now) settled = now;
        if (rose || turn) {
          try {
            o.onRise?.();
          } catch {
            // never into the page
          }
          keepPin();
        }
      }),
      SETTLE_MS,
    );
  };
  const onTurn = (): void => {
    turned = true;
    onResize();
  };

  const on: [EventTarget, string, () => void][] = [];
  const listen = (t: EventTarget | null, type: string, fn: () => void): void => {
    if (!t) return;
    // Made here, so the remover gets the same function.
    const g = guard('thread', fn);
    try {
      t.addEventListener(type, g, { passive: true });
      on.push([t, type, g]);
    } catch {
      // not listened to
    }
  };
  listen(vv, 'resize', onResize);
  listen(vv, 'scroll', onScroll);
  listen(win, 'resize', onResize);
  listen(win, 'orientationchange', onTurn);
  listen(vk, 'geometrychange', onResize);
  // The dock grew (its content came in, more lines): the pin is kept in view, once a frame at most.
  let grown: ResizeObserver | null = null;
  let height = -1;
  let growFrame = 0;
  if (o.keepOnGrow) {
    try {
      const RO = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
      if (typeof RO === 'function') {
        grown = new RO(
          guard('thread', () => {
            if (dead) return;
            try {
              const hgt = o.el.getBoundingClientRect().height;
              const grew = height >= 0 && hgt > height + 0.5;
              height = hgt;
              if (!grew || growFrame) return;
              growFrame = raf(() => {
                growFrame = 0;
                keepPin();
              });
            } catch {
              // never into the page
            }
          }),
        );
        grown.observe(o.el);
      }
    } catch {
      grown = null;
    }
  }
  place();
  settled = last;

  return {
    place,
    keepPin,
    destroy: () => {
      if (dead) return;
      dead = true;
      if (frame) unraf(frame);
      if (growFrame) unraf(growFrame);
      win.clearTimeout(settle);
      try {
        grown?.disconnect();
      } catch {
        // gone already
      }
      grown = null;
      for (const [t, type, fn] of on.splice(0)) {
        try {
          t.removeEventListener(type, fn);
        } catch {
          // gone already
        }
      }
    },
  };
}

/**
 * The dock's look: a sheet edge to edge, its top corners rounded, with a grab handle; the field, then
 * a row of the switches as text links and Send at its end. A sheet's handle and header take touches
 * for its swipe down (swipe.ts).
 */
export const DOCK_CSS = `
.pv-composer.pv-dock{position:fixed;left:0;right:0;top:100%;bottom:auto;width:auto;max-width:none;border-radius:24px 24px 0 0;display:flex;flex-direction:column;gap:12px;padding:10px 18px 30px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;transform:translateY(-100%);animation:none;
 box-shadow:0 40px 0 var(--pv-surface),0 80px 0 var(--pv-surface),0 120px 0 var(--pv-surface),0 160px 0 var(--pv-surface),0 200px 0 var(--pv-surface),0 240px 0 var(--pv-surface),0 280px 0 var(--pv-surface),0 320px 0 var(--pv-surface),0 360px 0 var(--pv-surface),0 400px 0 var(--pv-surface)}
.pv-dock[data-kb=closed]{padding-bottom:calc(30px + env(safe-area-inset-bottom,0px))}
.pv-dock>*{flex:none}
.pv-dock>.pv-grab{order:-2;margin:0 auto}
.pv-dock .pv-ftray{order:-1;padding:0}
.pv-dock :is(.pv-ftray,.pv-fsim):not(:has(>:not([hidden]))){display:none}
.pv-ftools{display:flex;align-items:center;gap:16px;min-height:38px}
.pv-dock .pv-fsw{padding:0;gap:16px}
.pv-dock .pv-chip2{height:auto;min-height:38px;padding:0;background:none;font-weight:600;color:var(--pv-link)}
.pv-dock .pv-chip2 .pv-ic{display:none}
.pv-dock .pv-chip2:disabled{color:var(--pv-muted);cursor:default}
.pv-dock .pv-fsend{width:auto;height:auto;min-height:38px;margin-left:auto;padding:0 16px;border-radius:10px;font-size:15px;font-weight:600}
.pv-dock .pv-frow{align-items:flex-end;min-height:48px;padding:8px 8px 8px 14px;border-radius:12px;background:var(--pv-field)}
.pv-dock .pv-err{margin:0}
.pv-dock .pv-fpowered{border-top:0;padding:0}
.pv-dock .pv-fsim .pv-sim{padding:0 4px}
.pv-th.pv-sheet.pv-thdock{top:100%;bottom:auto;transform:translateY(-100%);animation:none;padding-bottom:0;
 box-shadow:0 40px 0 var(--pv-surface),0 80px 0 var(--pv-surface),0 120px 0 var(--pv-surface),0 160px 0 var(--pv-surface),0 200px 0 var(--pv-surface),0 240px 0 var(--pv-surface),0 280px 0 var(--pv-surface),0 320px 0 var(--pv-surface),0 360px 0 var(--pv-surface),0 400px 0 var(--pv-surface)}
.pv-thdock[data-kb=closed]{padding-bottom:env(safe-area-inset-bottom,0px)}
.pv-sheet>.pv-grab,.pv-sheet>.pv-th-top{touch-action:none}
.pv-layer{--pv-field:#f5f6fb}
@media (prefers-color-scheme:dark){.pv-layer{--pv-field:#26243a}.pv-layer .pv-grab{background:var(--pv-line)}}
`;
