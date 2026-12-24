// The pins already left on this page, drawn over pin mode's stage as numbered badges, with the
// '↑ n above' / '↓ n below' edge markers for pins whose element is scrolled off (and the open
// comment box's pin). Placement is placement.ts's; this file reads the live page for it,
// draws, and re-places on resize and scroll (at most once per frame). It never scrolls the page:
// the lead does that on onMarker.
import type { Pin } from './api.ts';
import { resolveAnchorPath } from './anchor.ts';
import { OFFLINE_TEXT } from './offline.ts';
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { ICON_MARK } from './icons.ts';
import { SAMPLES_TEXT } from './samples.ts';
import {
  MAX_PINS,
  counts,
  markerGroups,
  placePin,
  placePins,
  slideAside,
  type PlaceEnv,
  type Placement,
  type PlacementCounts,
  type Point,
  type Rect,
  type Resolved,
} from './placement.ts';

export const PINS_CSS = `
.pv-pins{position:absolute;inset:0;pointer-events:none}
.pv-pn{all:unset;box-sizing:border-box;position:absolute;min-width:28px;height:28px;padding:0 4px;border-radius:14px;transform:translate(-50%,-50%);background:var(--pv-pf,#fff);border:2px solid var(--pv-blue);color:var(--pv-onw,var(--pv-blue));font-size:13px;font-weight:600;line-height:24px;text-align:center;font-variant-numeric:tabular-nums;cursor:pointer;pointer-events:auto;box-shadow:0 2px 6px rgba(4,8,56,.25)}
.pv-pn[aria-current=true]{background:var(--pv-blue);border-color:var(--pv-pk,var(--pv-blue));color:var(--pv-pe,#fff)}
.pv-mk{all:unset;box-sizing:border-box;position:absolute;left:50%;height:32px;padding:0 14px;border-radius:16px;transform:translateX(-50%);background:var(--pv-blue);color:var(--pv-pe,#fff);font-size:14px;font-weight:600;line-height:32px;white-space:nowrap;cursor:pointer;pointer-events:auto;box-shadow:inset 0 0 0 2px var(--pv-pk,transparent),var(--pv-shadow)}
.pv-mk-a{top:12px}.pv-mk-b{bottom:var(--pv-mk-bottom,16px);left:var(--pv-mk-left,50%)}.pv-noted .pv-mk-a{top:60px}
.pv-layer .pv-pn{color:var(--pv-onw,var(--pv-blue))}.pv-layer .pv-pn[aria-current=true],.pv-layer .pv-mk{color:var(--pv-pe,#fff)}
.pv-pn[hidden],.pv-mk[hidden]{display:none}
.pv-pn:focus-visible,.pv-mk:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-layer .pv-pn[data-mine=true]{background:var(--pv-blue);color:var(--pv-pe,#fff);border-color:var(--pv-pe,#fff)}
.pv-pn[data-mine=true][aria-current=true]{box-shadow:0 0 0 3px rgba(var(--pv-rgb,37,4,253),.35),0 2px 6px rgba(4,8,56,.25)}
.pv-pn[data-done=true]{opacity:.5}
.pv-pn[data-me]{border-radius:50%;width:28px;padding:0;box-shadow:0 2px 8px rgba(var(--pv-rgb,36,5,252),.35)}.pv-pn[data-me] .pv-ic{display:grid;place-items:center;height:100%}.pv-pn[data-me] svg{width:12px;height:14px}
.pv-pn[data-state=failed]::after{content:"!";position:absolute;top:-7px;right:-7px;width:16px;height:16px;border-radius:50%;background:#c4231c;color:#fff;border:2px solid #fff;font-size:11px;font-weight:700;line-height:16px;text-align:center}
`;

/**
 * How a pin's badge looks: yours (filled), resolved (faded), and a local pin's send state when it
 * didn't go: failed (the "!") or saved for later. A send on its way shows nothing.
 */
export interface PinLook {
  mine: boolean;
  /** Your pins show the pintiv mark (white on brand blue); others keep their numbers. Absent: the number. */
  mark?: boolean;
  done: boolean;
  state: 'failed' | 'saved' | null;
  /** A sandbox sample (ui/samples.ts): its number with a Sample tag beside it, read as "Sample pin N". */
  sample?: boolean;
  /** Yours to move (a pin you sent, saved): a grab cursor, and Shift + the arrow keys move it. */
  move?: boolean;
}

const ICON_ME = ICON_MARK(12, 14);

/** A badge's half size, for pins win (28 px, and a little room). */
const PIN_R = 15;
/** The most floating controls slid aside. */
const MAX_AVOID = 16;
/** The most ancestors read for a target's clipping. */
const MAX_CLIP_LEVELS = 24;

export interface PinsLayerOptions {
  /** Absolutely positioned over the stage (its coordinates are the stage's). */
  container: HTMLElement;
  /** The stage's client rect (top = the bar's height). */
  stageRect: () => Rect;
  /** How far pin mode pushed the page down (its viewport starts there; default 0). */
  pageTop?: () => number;
  /** The live page (default: the container's document). */
  doc?: Document;
  /** A pin was clicked (or pressed with Enter / Space). */
  onOpen: (pin: Pin) => void;
  /** A marker was clicked: the nearest pin in its direction. */
  onMarker: (pin: Pin) => void;
  /** Floating controls that slide aside (a CSS transform) when they would cover a pin. */
  avoid?: () => HTMLElement[];
  /** How each pin looks (default: yours by `pin.mine`, nothing faded, no send state). */
  look?: (pin: Pin) => PinLook;
  /**
   * A pin is pointed at (a mouse over it, or keyboard focus), with its badge; null when it no
   * longer is. Touch doesn't peek (a tap opens the thread).
   */
  onPeek?: (pin: Pin | null, badge: HTMLElement | null, how: 'pointer' | 'focus') => void;
  /** After each placement (the lead keeps the drop, the boxes and the drawing with the page). */
  onPlaced?: () => void;
  /** A press on a pin's badge (before its click): the lead may start moving it (pin-move.ts). */
  onPress?: (pin: Pin, badge: HTMLElement, e: PointerEvent) => void;
  /** A key on a pin's badge: the lead may move it (Shift + the arrow keys). */
  onKey?: (pin: Pin, badge: HTMLElement, e: KeyboardEvent) => void;
  /** Resolves an anchor path (default: anchor.ts's resolveAnchorPath). For tests. */
  resolve?: (path: string, doc: Document) => Element | null;
}

/** A number from `fn`, 0 when it throws or isn't finite. */
const quietNum = (fn: () => number): number => {
  try {
    const n = fn();
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
};

const quiet = (fn: () => void): void => {
  try {
    fn();
  } catch {
    // never into the page
  }
};

const rectOf = (r: Rect): Rect => ({ left: r.left, top: r.top, width: r.width, height: r.height });

function intersect(a: Rect, b: Rect): Rect {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  return { left, top, width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left), height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top) };
}

/** The live page as placement.ts reads it. */
export function domEnv(doc: Document, stage: Rect, resolve: (path: string, doc: Document) => Element | null = resolveAnchorPath, pageTop = 0): PlaceEnv {
  const win = doc.defaultView;
  // The page's viewport is the window less the strip pin mode pushed it down by.
  const top = Number.isFinite(pageTop) && pageTop > 0 ? pageTop : 0;
  return {
    viewport: { w: win?.innerWidth ?? stage.width, h: win?.innerHeight ? win.innerHeight - top : stage.height },
    viewportOrigin: { x: 0, y: top },
    stage: { w: stage.width, h: stage.height },
    pageScroll: { x: win?.scrollX ?? 0, y: win?.scrollY ?? 0 },
    // The live page under the stage: client coordinates less the stage's top-left.
    origin: { x: stage.left, y: stage.top },
    resolve(path: string): Resolved | null {
      const el = resolve(path, doc);
      if (!el) return null;
      const out: Resolved = { rect: rectOf(el.getBoundingClientRect()), scroll: { x: el.scrollLeft, y: el.scrollTop } };
      // What scrolling (or clipping) ancestors leave visible.
      let clip: Rect | undefined;
      let p = el.parentElement;
      for (let i = 0; p && p !== doc.body && p !== doc.documentElement && i < MAX_CLIP_LEVELS; i++, p = p.parentElement) {
        const cs = win?.getComputedStyle(p);
        if (cs && /auto|scroll|hidden|clip|overlay/.test(`${cs.overflowX} ${cs.overflowY}`)) {
          const r = rectOf(p.getBoundingClientRect());
          clip = clip ? intersect(clip, r) : r;
        }
      }
      if (clip) out.clip = clip.width > 0 && clip.height > 0 ? clip : { left: -1e6, top: -1e6, width: 0.001, height: 0.001 };
      return out;
    },
  };
}

const markerText = (n: number, above: boolean): string => `${above ? '↑' : '↓'} ${n} ${above ? 'above' : 'below'}`;
const markerLabel = (n: number, above: boolean): string => `${n} ${n === 1 ? 'pin' : 'pins'} ${above ? 'above' : 'below'}`;

export class PinsLayer {
  private readonly o: PinsLayerOptions;
  private readonly doc: Document;
  private readonly win: (Window & typeof globalThis) | null;
  private pins: Pin[] = [];
  private buttons = new Map<string, HTMLButtonElement>();
  private placed: Placement[] = [];
  private groups: { above: Pin[]; below: Pin[] } = { above: [], below: [] };
  /** The open comment box's pin: no badge, but counted by the edge markers when off screen. */
  private draft: Pin | null = null;
  private draftPlaced: Placement | null = null;
  private selected: string | null = null;
  /** A pin being moved: drawn where it's held (stage coordinates), not where it's placed. */
  private held: { id: string; at: Point } | null = null;
  private frame: number | null = null;
  private byTimer = false;
  private dead = false;
  private readonly slid = new Map<HTMLElement, number>();
  private readonly markerA: HTMLButtonElement;
  private readonly markerB: HTMLButtonElement;
  private readonly markerDx = [0, 0];
  private readonly offs: (() => void)[] = [];

  constructor(o: PinsLayerOptions) {
    this.o = o;
    this.doc = o.doc ?? o.container.ownerDocument;
    this.win = this.doc.defaultView;
    this.markerA = h('button', { type: 'button', class: 'pv-mk pv-mk-a', hidden: true });
    this.markerB = h('button', { type: 'button', class: 'pv-mk pv-mk-b', hidden: true });
    quiet(() => {
      o.container.classList.add('pv-pins');
      o.container.append(this.markerA, this.markerB);
      const on = (t: EventTarget, type: string, fn: (e: Event) => void, opts: AddEventListenerOptions): void => {
        const safe = guard('pins', fn);
        t.addEventListener(type, safe, opts);
        this.offs.push(() => t.removeEventListener(type, safe, opts));
      };
      on(o.container, 'click', (e) => this.onClick(e), {});
      // The stage under the layer drops a new pin on pointerdown: not when it's on a pin or marker.
      on(o.container, 'pointerdown', (e) => {
        const b = this.buttonOf(e);
        if (!b) return;
        e.stopPropagation();
        const pin = b.classList.contains('pv-pn') ? this.pins.find((p) => p.id === b.getAttribute('data-pin')) : undefined;
        if (pin) this.o.onPress?.(pin, b, e as PointerEvent);
      }, {});
      on(o.container, 'keydown', (e) => {
        const b = this.buttonOf(e);
        const pin = b?.classList.contains('pv-pn') ? this.pins.find((p) => p.id === b.getAttribute('data-pin')) : undefined;
        if (b && pin) this.o.onKey?.(pin, b, e as KeyboardEvent);
      }, {});
      on(o.container, 'pointerover', (e) => {
        if ((e as PointerEvent).pointerType === 'mouse') this.peek(e, false, 'pointer');
      }, {});
      on(o.container, 'pointerout', (e) => {
        if ((e as PointerEvent).pointerType === 'mouse') this.peek(e, true, 'pointer');
      }, {});
      on(o.container, 'focusin', (e) => this.peek(e, false, 'focus'), {});
      on(o.container, 'focusout', (e) => this.peek(e, true, 'focus'), {});
      if (this.win) {
        on(this.win, 'resize', () => this.schedule(), { passive: true });
        // Capture: scroll doesn't bubble, so scrolling containers are heard too.
        on(this.win, 'scroll', () => this.schedule(), { capture: true, passive: true });
      }
    });
  }

  /** Draws `pins` (sorted by number, at most 50) and places them. Returns the pinsShown counts. */
  setPins(pins: readonly Pin[]): PlacementCounts {
    if (this.dead) return counts([]);
    try {
      this.pins = pins.slice(0, MAX_PINS).sort((a, b) => a.number - b.number);
      for (const b of this.buttons.values()) b.remove();
      this.buttons.clear();
      for (const pin of this.pins) {
        if (this.buttons.has(pin.id)) continue;
        const b = h('button', { type: 'button', class: 'pv-pn', 'aria-label': `Pin ${pin.number}`, 'data-pin': pin.id, hidden: true }, String(pin.number));
        this.buttons.set(pin.id, b);
      }
      this.restyle();
      this.o.container.prepend(...this.buttons.values());
      if (this.selected && !this.buttons.has(this.selected)) this.selected = null;
      this.select(this.selected);
    } catch {
      // drawn as far as it got
    }
    return this.replace();
  }

  /** Re-places every pin now (and slides the controls aside). Returns the counts. */
  replace(): PlacementCounts {
    if (this.dead) return counts([]);
    try {
      const stage = rectOf(this.o.stageRect());
      const env = domEnv(this.doc, stage, this.o.resolve, quietNum(() => this.o.pageTop?.() ?? 0));
      this.placed = placePins(this.pins, env);
      this.draftPlaced = null;
      if (this.draft) {
        const d = this.draft;
        try {
          this.draftPlaced = placePin(d, env);
        } catch {
          this.draftPlaced = null;
        }
      }
      this.groups = markerGroups(this.draftPlaced ? [...this.placed, this.draftPlaced] : this.placed);
      const rects: Rect[] = [];
      const held = this.held;
      for (const p of this.placed) {
        const b = this.buttons.get(p.pin.id);
        if (!b) continue;
        const at = held && held.id === p.pin.id ? held.at : null;
        const on = at !== null || (p.kind !== 'above' && p.kind !== 'below');
        b.hidden = !on;
        if (!on) continue;
        const x = at ? at.x : p.x;
        const y = at ? at.y : p.y;
        b.style.left = `${x}px`;
        b.style.top = `${y}px`;
        rects.push({ left: stage.left + x - PIN_R, top: stage.top + y - PIN_R, width: PIN_R * 2, height: PIN_R * 2 });
      }
      this.drawMarker(this.markerA, this.groups.above.length, true, rects, stage, 0);
      this.drawMarker(this.markerB, this.groups.below.length, false, rects, stage, 1);
      this.slideControls(rects, stage);
      quiet(() => this.o.onPlaced?.());
      return counts(this.placed);
    } catch {
      return counts(this.placed);
    }
  }

  /**
   * The open comment box's pin, or null: placed with the others (never drawn as a badge),
   * and counted by the edge markers while it's scrolled out of view; a marker click can name it.
   */
  setDraft(pin: Pin | null): void {
    if (this.dead) return;
    this.draft = pin;
    this.replace();
  }

  /**
   * Holds the pin with `id` at `at` (stage coordinates) while it's being moved, or lets it go
   * (null): it's then placed from its data again (update it first: Object.assign on the pin).
   */
  hold(id: string, at: Point | null): void {
    if (this.dead) return;
    this.held = at ? { id, at } : this.held?.id === id ? null : this.held;
    quiet(() => {
      const b = this.buttons.get(id);
      if (b) b.toggleAttribute('data-moving', false);
      if (b && at) b.setAttribute('data-moving', 'true');
    });
    this.replace();
  }

  /** Re-places at the next animation frame; calls before it runs are merged. */
  schedule(): void {
    if (this.dead || this.frame !== null) return;
    quiet(() => {
      const run = guard('pins', (): void => {
        this.frame = null;
        this.replace();
      });
      const w = this.win;
      this.byTimer = !w || typeof w.requestAnimationFrame !== 'function';
      this.frame = w && !this.byTimer ? w.requestAnimationFrame(run) : (setTimeout(run, 16) as unknown as number);
    });
  }

  /** Applies each pin's look again (a local pin's send state changed). */
  restyle(): void {
    for (const pin of this.pins) {
      quiet(() => {
        const b = this.buttons.get(pin.id);
        if (!b) return;
        const look = this.o.look?.(pin) ?? { mine: pin.mine, done: false, state: null };
        b.setAttribute('data-mine', look.mine ? 'true' : 'false');
        // Yours carry the pintiv mark, not the number; the label still says it.
        if (look.mine && look.mark) {
          if (b.dataset.me === undefined) {
            b.dataset.me = '';
            b.replaceChildren(icon(ICON_ME));
          }
        } else if (b.dataset.me !== undefined) {
          delete b.dataset.me;
          b.replaceChildren(String(pin.number));
        }
        if (look.done) b.setAttribute('data-done', 'true');
        else b.removeAttribute('data-done');
        if (look.state) b.setAttribute('data-state', look.state);
        else b.removeAttribute('data-state');
        b.toggleAttribute('data-move', look.move === true);
        if (look.move) b.setAttribute('aria-keyshortcuts', 'Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight');
        else b.removeAttribute('aria-keyshortcuts');
        if (look.sample) {
          if (b.dataset.sample === undefined) {
            b.dataset.sample = '';
            b.append(h('span', { class: 'pv-pn-tag', 'aria-hidden': 'true' }, SAMPLES_TEXT.tag));
          }
          b.setAttribute('aria-label', SAMPLES_TEXT.pin(pin.number));
          return;
        }
        b.setAttribute('aria-label', `${look.mine ? 'Your pin' : 'Pin'} ${pin.number}${look.state === 'failed' ? ", couldn't send" : look.state === 'saved' ? OFFLINE_TEXT.pinLabel : look.done ? ', resolved' : ''}`);
      });
    }
  }

  /** The pin's badge (shown or not), for the card's placement and focus. */
  badge(id: string): HTMLButtonElement | null {
    return this.buttons.get(id) ?? null;
  }

  /** Highlights the pin with `id` (its thread is open), or none. */
  select(id: string | null): void {
    quiet(() => {
      this.selected = id !== null && this.buttons.has(id) ? id : null;
      for (const [pid, b] of this.buttons) {
        if (pid === this.selected) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }
    });
  }

  /** The pin's point on the stage (stage coordinates), or null when it's off screen or unknown. */
  pinPoint(id: string): Point | null {
    const d = this.draftPlaced;
    const p = d && d.pin.id === id ? d : this.placed.find((q) => q.pin.id === id);
    return p && p.kind !== 'above' && p.kind !== 'below' ? { x: p.x, y: p.y } : null;
  }

  /** Every pin's ID, in number order (off-screen ones included), for ← → stepping. */
  orderedIds(): string[] {
    return this.pins.map((p) => p.id);
  }

  /** The last placements (for the lead's events and tests). */
  placements(): readonly Placement[] {
    return this.placed;
  }

  /** Removes the pins, markers and every listener, and undoes the controls' slides. */
  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    quiet(() => {
      if (this.frame !== null) {
        if (this.byTimer || !this.win) clearTimeout(this.frame);
        else this.win.cancelAnimationFrame(this.frame);
      }
    });
    this.frame = null;
    for (const off of this.offs.splice(0)) quiet(off);
    quiet(() => {
      for (const b of this.buttons.values()) b.remove();
      this.markerA.remove();
      this.markerB.remove();
      this.o.container.classList.remove('pv-pins');
    });
    for (const el of this.slid.keys()) quiet(() => (el.style.transform = ''));
    this.slid.clear();
    this.buttons.clear();
    this.pins = [];
    this.placed = [];
    this.held = null;
    this.draft = null;
    this.draftPlaced = null;
  }

  private buttonOf(e: Event): HTMLButtonElement | null {
    const t = e.target;
    if (!(t instanceof Element)) return null;
    const b = t.closest('button');
    return b && (b.classList.contains('pv-pn') || b.classList.contains('pv-mk')) && this.o.container.contains(b) ? b : null;
  }

  private peek(e: Event, leaving: boolean, how: 'pointer' | 'focus'): void {
    const peek = this.o.onPeek;
    const b = this.buttonOf(e);
    if (!peek || !b || !b.classList.contains('pv-pn')) return;
    if (leaving) {
      // Moving within the badge (or focus to the same one) isn't leaving it.
      const to = (e as FocusEvent | PointerEvent).relatedTarget;
      if (to instanceof Node && b.contains(to)) return;
      peek(null, null, how);
      return;
    }
    const pin = this.pins.find((p) => p.id === b.getAttribute('data-pin'));
    if (pin) peek(pin, b, how);
  }

  private onClick(e: Event): void {
    const b = this.buttonOf(e);
    if (!b) return;
    e.stopPropagation();
    if (b === this.markerA || b === this.markerB) {
      const group = b === this.markerA ? this.groups.above : this.groups.below;
      // The open comment box's pin first, when it's that way (a jump to another pin would close
      // the box and lose what's typed).
      const draft = this.draft;
      const pin = draft && group.includes(draft) ? draft : group[0];
      if (pin) this.o.onMarker(pin);
      return;
    }
    const id = b.getAttribute('data-pin');
    const pin = this.pins.find((p) => p.id === id);
    if (pin) this.o.onOpen(pin);
  }

  private drawMarker(m: HTMLButtonElement, n: number, above: boolean, pins: Rect[], stage: Rect, i: 0 | 1): void {
    m.hidden = n === 0;
    if (n === 0) return;
    m.textContent = markerText(n, above);
    m.setAttribute('aria-label', markerLabel(n, above));
    // Pins win over the marker too.
    const r = m.getBoundingClientRect();
    if (r.width > 0) {
      const base = { left: r.left - (this.markerDx[i] ?? 0), top: r.top, width: r.width, height: r.height };
      const dx = slideAside(base, pins, stage);
      this.markerDx[i] = dx;
      m.style.transform = dx ? `translateX(calc(-50% + ${dx}px))` : '';
    }
  }

  private slideControls(pins: Rect[], stage: Rect): void {
    let els: HTMLElement[];
    try {
      els = (this.o.avoid?.() ?? []).slice(0, MAX_AVOID);
    } catch {
      els = [];
    }
    for (const el of this.slid.keys()) {
      if (!els.includes(el)) {
        quiet(() => (el.style.transform = ''));
        this.slid.delete(el);
      }
    }
    const bounds = { left: stage.left, top: stage.top, width: stage.width, height: stage.height };
    for (const el of els) {
      quiet(() => {
        const prev = this.slid.get(el) ?? 0;
        const r = el.getBoundingClientRect();
        const dx = slideAside({ left: r.left - prev, top: r.top, width: r.width, height: r.height }, pins, bounds);
        if (dx === prev) return;
        el.style.transform = dx ? `translateX(${dx}px)` : '';
        if (dx) this.slid.set(el, dx);
        else this.slid.delete(el);
      });
    }
  }
}
