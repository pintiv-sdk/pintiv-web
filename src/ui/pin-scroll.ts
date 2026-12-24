// Pin mode while the page scrolls under it. The page (or any element in it) scrolls as it does
// without pintiv; this file tells pin mode when a scroll starts and when it has settled (the
// finger lifted and any fling stopped), so the hint can hide and come back and the scroll can be
// counted once (`pinModeScrolled`, with its axis). It also holds the stepper's math: the pins in
// screen order (top to bottom), and how far each scrolling box moves to bring a pin to the middle
// of the screen. Pure logic: the lead feeds it events and the DOM's numbers. Nothing here throws.
import type { Placement, Rect } from './placement.ts';

export type Axis = 'x' | 'y';

export interface Point {
  x: number;
  y: number;
}

/** A scroll has settled when no scroll event came for this long and no finger is down (ms). */
export const SETTLE_MS = 150;
/** A wheel, key or mouse press this recent makes the scroll the person's own (ms). */
export const INPUT_MS = 300;
/** A scroll pintiv asked for that never moved anything is over after this long (ms). */
export const OWN_MS = 300;
/** The longest a scroll pintiv asked for is waited on before its follow-up runs anyway (ms). */
export const OWN_MAX_MS = 2_000;
/**
 * A scroll of the person's ends this long after their last input (the finger lifted, a wheel, a
 * key) even when scroll events go on, so a page that scrolls by itself (a ticker) can't keep it open (ms).
 */
export const USER_TAIL_MS = 3_000;
/** The most fingers and scrolled elements followed at once. */
const MAX_TRACKED = 16;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export interface Timers {
  now(): number;
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
}

const realTimers: Timers = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms) as unknown as number,
  clear: (id) => clearTimeout(id),
};

export interface GestureHooks {
  /**
   * A scroll began. `user`: the person's own (a finger, a wheel, keys, a mouse press); `own`: one
   * pintiv asked for (the stepper, a marker). Neither: the page scrolled by itself.
   */
  onStart?: (user: boolean, own: boolean) => void;
  /** The scroll settled. `axis`: the way it mostly went; `user`: the person scrolled (not only pintiv). */
  onSettle?: (axis: Axis, user: boolean) => void;
}

interface Gesture {
  user: boolean;
  /** How far the scrolled elements moved, summed (CSS px). */
  moved: Point;
  /** How far the input went (a wheel, a key), summed: the axis when the elements' own moves aren't known. */
  hint: Point;
}

/**
 * Tells a scroll gesture's start and end apart from the stream of scroll events. A gesture is the
 * person's (counted) when a finger is down, or a wheel, key or mouse press came just before;
 * pintiv's own scrolls (own()) and the page's scrolling by itself are not counted. A fling after
 * the finger lifts is the same gesture.
 */
export class ScrollGestures {
  private readonly hooks: GestureHooks;
  private readonly t: Timers;
  private readonly fingers = new Map<number, Point>();
  private readonly seen = new Map<EventTarget, Point>();
  private gesture: Gesture | null = null;
  private settleTimer: number | null = null;
  private lastInput = -Infinity;
  /** The axis of the input that came just before a scroll began (a wheel, a key). */
  private pendingHint: Point | null = null;
  private mouseDown = false;
  private ownUntil = -Infinity;
  private ownThen: (() => void)[] = [];
  private ownTimer: number | null = null;
  private ownCap: number | null = null;
  private dead = false;

  constructor(hooks: GestureHooks, timers: Timers = realTimers) {
    this.hooks = hooks;
    this.t = timers;
  }

  /** Whether a scroll is under way (or a finger is down after one). */
  get scrolling(): boolean {
    return this.gesture !== null;
  }

  /** Whether a finger is on the screen. */
  get fingerDown(): boolean {
    return this.fingers.size > 0;
  }

  /** A pointer went down: a finger (touch, pen) or a mouse press (it may drag a scrollbar). */
  down(id: number, kind: string, x: number, y: number): void {
    if (this.dead) return;
    if (kind === 'mouse') {
      this.mouseDown = true;
      this.lastInput = this.t.now();
      return;
    }
    if (this.fingers.size >= MAX_TRACKED && !this.fingers.has(id)) return;
    this.fingers.set(id, { x: fin(x) ? x : 0, y: fin(y) ? y : 0 });
    // A finger on a moving page (a fling caught): the gesture goes on, and is the person's.
    if (this.gesture) {
      this.gesture.user = true;
      this.unsettle();
    }
  }

  /** A pointer went up or was cancelled (a browser that took the touch for a scroll cancels it). */
  up(id: number, kind: string): void {
    if (this.dead) return;
    if (kind === 'mouse') {
      this.mouseDown = false;
      this.lastInput = this.t.now();
    } else {
      this.fingers.delete(id);
      this.lastInput = this.t.now();
    }
    if (this.gesture && this.fingers.size === 0) this.settleSoon();
  }

  /**
   * The fingers on the screen now (a touch event's `touches`): any other is forgotten (its end went
   * to an element the page removed, and never reached the window).
   */
  sync(ids: readonly number[]): void {
    if (this.dead) return;
    let gone = false;
    for (const id of [...this.fingers.keys()]) {
      if (!ids.includes(id)) {
        this.fingers.delete(id);
        gone = true;
      }
    }
    if (gone && this.gesture && this.fingers.size === 0) this.settleSoon();
  }

  /** A wheel or trackpad turn (its deltas, any unit: only their sizes are compared). */
  wheel(dx: number, dy: number): void {
    if (this.dead) return;
    this.lastInput = this.t.now();
    if (this.gesture) {
      this.gesture.user = true;
      if (fin(dx)) this.gesture.hint.x += Math.abs(dx);
      if (fin(dy)) this.gesture.hint.y += Math.abs(dy);
    } else {
      // Its axis, kept for the scroll it starts.
      this.pendingHint = { x: fin(dx) ? Math.abs(dx) : 0, y: fin(dy) ? Math.abs(dy) : 0 };
    }
  }


  /** A key that may scroll (on the page or in pintiv's layer). `axis`: the way it scrolls, if known. */
  key(axis: Axis | null): void {
    if (this.dead) return;
    this.lastInput = this.t.now();
    if (axis) this.pendingHint = axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  }

  /**
   * A scroll event on `target` (an element, or the document), with its scroll position now (null:
   * unknown). The first one starts a gesture; each one puts its end off.
   */
  scroll(target: EventTarget | null, pos: Point | null): void {
    if (this.dead) return;
    const now = this.t.now();
    // The person's scroll is over (input long gone) though scroll events go on: it ends here, and
    // what goes on is the page's own.
    if (this.gesture?.user && this.fingers.size === 0 && !this.mouseDown && now - this.lastInput > USER_TAIL_MS && now > this.ownUntil) this.settle();
    if (this.dead) return;
    let g = this.gesture;
    if (!g) {
      const user = this.fingers.size > 0 || this.mouseDown || now - this.lastInput <= INPUT_MS;
      // pintiv's own scroll: not the person's, unless their input is what's moving it.
      const own = now <= this.ownUntil && this.fingers.size === 0;
      const hint = now - this.lastInput <= INPUT_MS ? this.pendingHint : null;
      g = { user: user && !own, moved: { x: 0, y: 0 }, hint: hint ?? { x: 0, y: 0 } };
      this.gesture = g;
      this.pendingHint = null;
      try {
        this.hooks.onStart?.(g.user, own);
      } catch {
        // the lead's; never into the page
      }
      if (this.dead) return;
    } else if (!g.user && (this.fingers.size > 0 || now - this.lastInput <= INPUT_MS) && now > this.ownUntil) {
      g.user = true;
    }
    if (pos && fin(pos.x) && fin(pos.y) && target) {
      const was = this.seen.get(target);
      if (was) {
        g.moved.x += Math.abs(pos.x - was.x);
        g.moved.y += Math.abs(pos.y - was.y);
      } else if (this.seen.size >= MAX_TRACKED) {
        // Bounded: the oldest is forgotten first.
        const first = this.seen.keys().next();
        if (!first.done) this.seen.delete(first.value);
      }
      this.seen.set(target, { x: pos.x, y: pos.y });
    }
    // pintiv's own smooth scroll goes on: it stays pintiv's.
    if (now <= this.ownUntil) this.ownUntil = Math.max(this.ownUntil, now + OWN_MS);
    if (this.fingers.size === 0) this.settleSoon();
    else this.unsettle();
  }

  /** Where a scroll target is before anything moves it (so its first move is measured). */
  note(target: EventTarget, pos: Point): void {
    if (this.dead || !fin(pos.x) || !fin(pos.y)) return;
    if (!this.seen.has(target) && this.seen.size >= MAX_TRACKED) return;
    this.seen.set(target, { x: pos.x, y: pos.y });
  }

  /**
   * pintiv is about to scroll the page (the stepper, an edge marker): that scroll isn't counted.
   * `then` runs once it has settled, or after OWN_MS when nothing moved (OWN_MAX_MS at most).
   */
  own(then?: () => void): void {
    if (this.dead) return;
    const now = this.t.now();
    this.ownUntil = now + OWN_MS;
    if (then) this.ownThen.push(then);
    if (this.ownTimer !== null) this.t.clear(this.ownTimer);
    // Nothing moved (already there): the follow-up runs now-ish.
    this.ownTimer = this.t.set(() => {
      this.ownTimer = null;
      if (!this.gesture) this.runOwn();
    }, OWN_MS);
    if (this.ownCap === null) {
      this.ownCap = this.t.set(() => {
        this.ownCap = null;
        this.runOwn();
      }, OWN_MAX_MS);
    }
  }

  /** Drops pintiv's waiting follow-ups (pin mode closed, or another step replaced them). */
  cancelOwn(): void {
    this.ownThen = [];
    if (this.ownTimer !== null) this.t.clear(this.ownTimer);
    if (this.ownCap !== null) this.t.clear(this.ownCap);
    this.ownTimer = null;
    this.ownCap = null;
  }

  destroy(): void {
    this.dead = true;
    this.cancelOwn();
    this.unsettle();
    this.gesture = null;
    this.fingers.clear();
    this.seen.clear();
  }

  private unsettle(): void {
    if (this.settleTimer !== null) this.t.clear(this.settleTimer);
    this.settleTimer = null;
  }

  private settleSoon(): void {
    this.unsettle();
    this.settleTimer = this.t.set(() => {
      this.settleTimer = null;
      this.settle();
    }, SETTLE_MS);
  }

  private settle(): void {
    const g = this.gesture;
    if (!g || this.dead || this.fingers.size > 0) return;
    this.gesture = null;
    try {
      this.hooks.onSettle?.(axisOf(g.moved, g.hint), g.user);
    } catch {
      // the lead's; never into the page
    }
    this.runOwn();
  }

  private runOwn(): void {
    const fns = this.ownThen;
    this.cancelOwn();
    for (const fn of fns) {
      try {
        fn();
      } catch {
        // the lead's; never into the page
      }
    }
  }
}

/** The way a gesture mostly went: the elements' own moves, else the input's, else down the page. */
export function axisOf(moved: Point, hint: Point): Axis {
  if (moved.x > 0 || moved.y > 0) return moved.x > moved.y ? 'x' : 'y';
  if (hint.x > 0 || hint.y > 0) return hint.x > hint.y ? 'x' : 'y';
  return 'y';
}

/**
 * The pins' IDs in screen order: top to bottom, then left to right (then by number), from where
 * each is now (off-screen ones too: their y is above or below the screen). `skip` leaves some out
 * (the samples).
 */
export function screenOrder(placements: readonly Placement[], skip: (id: string) => boolean = () => false, at: (p: Placement) => Point | null = () => null): string[] {
  return placements
    .filter((p) => !skip(p.pin.id))
    .map((p) => {
      // Where it really is (a placement's x is kept on the screen, so pins off to a side would tie).
      let q: Point | null;
      try {
        q = at(p);
      } catch {
        q = null;
      }
      return { p, x: q && fin(q.x) ? q.x : p.x, y: q && fin(q.y) ? q.y : p.y };
    })
    .filter((o) => fin(o.x) && fin(o.y))
    .sort((a, b) => a.y - b.y || a.x - b.x || a.p.pin.number - b.p.pin.number)
    .map((o) => o.p.pin.id);
}

/** A box that scrolls, as the stepper reads it: where it is on screen, its scroll and how far it goes. */
export interface ScrollBox<T> {
  el: T;
  /** Its client rect. */
  rect: Rect;
  scroll: Point;
  /** Its furthest scroll (scrollWidth - clientWidth, scrollHeight - clientHeight; 0 across, right to left). */
  max: Point;
  /** Its least scroll (0; -(scrollWidth - clientWidth) across, right to left). */
  min?: Point;
}

/** One box's new scroll position. */
export interface ScrollMove<T> {
  el: T;
  left: number;
  top: number;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), Math.max(lo, hi));

/**
 * How to bring a pin at `pt` (client coordinates) to `mid` (the middle of what shows of the
 * page): each scrolling box around the pin's element (innermost first, the page's own scroller
 * not among them) centers the pin inside itself on each axis it scrolls, then the page moves it
 * to the middle up and down, as far as each can go. Boxes that don't need to move are left out.
 */
export function centerPlan<T>(pt: Point, boxes: readonly ScrollBox<T>[], page: { scroll: Point; max: Point } | null, mid: Point): { boxes: ScrollMove<T>[]; pageTop: number | null } {
  const out: ScrollMove<T>[] = [];
  if (!fin(pt.x) || !fin(pt.y)) return { boxes: out, pageTop: null };
  let x = pt.x;
  let y = pt.y;
  for (const b of boxes) {
    const r = b.rect;
    if (!fin(r.left) || !fin(r.top) || !(r.width > 0) || !(r.height > 0)) continue;
    const minX = b.min && fin(b.min.x) ? Math.min(0, b.min.x) : 0;
    const minY = b.min && fin(b.min.y) ? Math.min(0, b.min.y) : 0;
    const maxX = fin(b.max.x) ? Math.max(0, b.max.x) : 0;
    const maxY = fin(b.max.y) ? Math.max(0, b.max.y) : 0;
    const sx = fin(b.scroll.x) ? b.scroll.x : 0;
    const sy = fin(b.scroll.y) ? b.scroll.y : 0;
    const left = maxX - minX > 0 ? Math.round(clamp(sx + (x - (r.left + r.width / 2)), minX, maxX)) : sx;
    const top = maxY - minY > 0 ? Math.round(clamp(sy + (y - (r.top + r.height / 2)), minY, maxY)) : sy;
    if (Math.abs(left - sx) < 1 && Math.abs(top - sy) < 1) continue;
    out.push({ el: b.el, left, top });
    // Moving this box moves the pin inside it (and nothing outside it).
    x -= left - sx;
    y -= top - sy;
  }
  let pageTop: number | null = null;
  if (page && fin(mid.y)) {
    const sy = fin(page.scroll.y) ? page.scroll.y : 0;
    const maxY = fin(page.max.y) ? Math.max(0, page.max.y) : 0;
    const top = Math.round(clamp(sy + (y - mid.y), 0, maxY));
    if (Math.abs(top - sy) >= 1) pageTop = top;
  }
  return { boxes: out, pageTop };
}
