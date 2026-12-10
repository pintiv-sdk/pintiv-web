// While pin mode is on, the page sits below pintiv's bar, not under it: the
// document is pushed down by the bar's height (a top margin on the root), and the page's own fixed
// and sticky top elements (headers, nav bars, banners, sidebars) move down with it. The page is
// then laid out as it is without pintiv in a window the bar's height shorter, whose top is the
// bar's bottom: a point on the page is the live client point less `top` (what's stored is that,
// never the live point). The scroll (the window's, or an app shell's main panel's) moves by the
// same amount so what was on screen stays put (at the top of the page the page moves down: its
// top shows under the bar). Every style changed is an inline one, kept and put back as it was on
// end(), and so is the scroll. Never throws.
//
// Fixed elements (and absolute ones laid out against the page's top) move by their top margin: it
// adds to their own top, transform and translate (a header the page hides and shows again keeps
// doing so) and makes them nobody's containing block; sticky ones stick `top` lower; full-height
// ones are shrunk so their bottom stays on screen; popups a script places are left to it. The page
// is read first and written after (no layout between each element), with its transitions off.
import { pageScroller } from './capture.ts';
import { guard } from './diagnostics.ts';

/** At most this many of the page's elements are looked at when pin mode opens (the rest are left). */
export const MAX_SCAN = 6000;
/** At most this many of the page's elements are moved. */
export const MAX_MOVED = 300;
/** Of those, at most this many absolute elements (the rest kept for headers shown later). */
export const MAX_ABSOLUTE = 150;
/** Moves kept for check() (a header shown later) once the absolute elements are in. */
const RESERVED = 100;
/** check() after a scroll: at most this often (ms). */
export const SCROLL_CHECK_MS = 250;
/** How often the band under the bar is looked at again for a fixed or sticky element (ms). */
export const CHECK_MS = 1000;

/** The properties of the page this file may change. */
type Prop = 'margin-top' | 'top' | 'height' | 'min-height';

interface Kept {
  /** The inline value and priority before pintiv set it. */
  value: string;
  priority: string;
  /** What pintiv set, as the browser writes it back (the page's own script may set it again). */
  set: string;
}

export interface PageOffset {
  /** How far the page is pushed down (CSS px): the bar's height, 0 when nothing was moved. */
  readonly top: number;
  /** Looks under the bar again (a header shown later, a route change, a script that set a style again). */
  check(): void;
  /** Measures everything again (a resize); the scroll stays. */
  refresh(): void;
  /** Puts back every style changed and the scroll. Safe to call twice. */
  end(): void;
}

const NONE: PageOffset = { top: 0, check: () => undefined, refresh: () => undefined, end: () => undefined };

/** A containing block other than the viewport for a fixed element (as capture.ts's pin() reads it). */
function makesContainingBlock(cs: CSSStyleDeclaration): boolean {
  const none = (v: string | null | undefined): boolean => !v || v === 'none';
  return (
    !none(cs.transform) ||
    !none(cs.getPropertyValue('translate')) ||
    !none(cs.getPropertyValue('rotate')) ||
    !none(cs.getPropertyValue('scale')) ||
    !none(cs.perspective) ||
    !none(cs.filter) ||
    !none(cs.getPropertyValue('backdrop-filter')) ||
    /paint|layout|strict|content/.test(cs.contain ?? '') ||
    /transform|perspective|filter/.test(cs.willChange ?? '') ||
    /size/.test(cs.getPropertyValue('container-type'))
  );
}

/** An element's overflow, both ways (the shorthand too, as anchor.ts reads it). */
const overflowOf = (cs: CSSStyleDeclaration): string => `${cs.overflow} ${cs.overflowX} ${cs.overflowY}`;

/**
 * The scroll position pin mode opens at, so the page doesn't move under the pointer: the page is
 * pushed down by `top`, so the same content is `top` further down. At the top of the page it stays
 * at the top (the page's top shows under the bar, as in the approved design).
 */
export function openScroll(scrollY: number, top: number): number {
  if (!Number.isFinite(scrollY) || !Number.isFinite(top)) return 0;
  return scrollY > 0.5 ? scrollY + top : 0;
}

/**
 * The scroll position pin mode leaves at: the one it opened from when the page wasn't scrolled in
 * pin mode, else the one that keeps what's on screen where it is.
 */
export function closeScroll(now: number, opened: { from: number; at: number }, top: number): number {
  if (![now, opened.from, opened.at, top].every(Number.isFinite)) return Number.isFinite(opened.from) ? opened.from : 0;
  return Math.abs(now - opened.at) <= 0.5 ? opened.from : Math.max(0, now - top);
}

interface Rectish {
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Pushes the page down by `top` CSS px (the bar's height) until end(). `exclude` is pintiv's own
 * host (never changed). On any failure what was changed is put back and nothing moves.
 */
export function offsetPage(doc: Document, top: number, exclude: Element | null): PageOffset {
  const win = doc.defaultView;
  const root = doc.documentElement;
  if (!win || !root || !(top > 0) || !Number.isFinite(top)) return NONE;
  const kept = new Map<Element, Map<Prop, Kept>>();
  /** The elements that had no style attribute before pintiv set one (it goes again at the end). */
  const bare = new Set<Element>();
  /** Those with no style attribute of their own while instantly() pauses their transitions. */
  const pausedBare = new Set<Element>();
  /** The absolute elements moved (kept as they are on a refresh). */
  const absMoved = new Set<Element>();
  let ended = false;
  /** The window scrolls (else an app shell: its main panel, if any, does). */
  let scrolls = false;
  let main: HTMLElement | null = null;
  let opened = { from: 0, at: 0 };
  let timer = 0;
  let frame = 0;

  const styleOf = (el: Element): CSSStyleDeclaration | null => {
    try {
      return win.getComputedStyle(el);
    } catch {
      return null;
    }
  };
  const rectOf = (el: Element): Rectish | null => {
    try {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    } catch {
      return null;
    }
  };
  const vh = (): number => win.innerHeight || root.clientHeight || 0;

  const set = (el: Element, prop: Prop, value: string): void => {
    const s = (el as HTMLElement).style;
    if (!s || typeof s.setProperty !== 'function') return;
    let props = kept.get(el);
    if (!props) {
      if (el !== root && kept.size >= MAX_MOVED) return;
      props = new Map();
      kept.set(el, props);
    }
    // No style attribute of its own now (or the page took it away since): none at the end.
    if (!el.hasAttribute('style') || pausedBare.has(el)) bare.add(el);
    const k = props.get(prop);
    const current = s.getPropertyValue(prop);
    const priority = s.getPropertyPriority(prop);
    s.setProperty(prop, value, 'important');
    const written = s.getPropertyValue(prop);
    if (!k) props.set(prop, { value: current, priority, set: written });
    else {
      // The page's own script set it since: that's the value to put back.
      if (current !== k.set) {
        k.value = current;
        k.priority = priority;
      }
      k.set = written;
    }
  };

  /** Ours and still as we set it (the page's script didn't set it again). */
  const ours = (el: Element, prop: Prop): boolean => {
    const k = kept.get(el)?.get(prop);
    return !!k && (el as HTMLElement).style?.getPropertyValue(prop) === k.set;
  };

  /** Puts back what was changed; `keep` (the root's margin, on a refresh) stays. */
  const restore = (keep: ((el: Element, prop: Prop) => boolean) | null = null): void => {
    for (const [el, props] of kept) {
      for (const [prop, k] of props) {
        if (keep?.(el, prop)) continue;
        props.delete(prop);
        try {
          const s = (el as HTMLElement).style;
          // Only what's still ours: a value the page's script set since stays the page's.
          if (s.getPropertyValue(prop) !== k.set) continue;
          if (k.value) s.setProperty(prop, k.value, k.priority);
          else s.removeProperty(prop);
        } catch {
          // gone
        }
      }
      if (props.size) continue;
      kept.delete(el);
      try {
        // No style attribute before, none after (an empty one would still match [style]).
        if (bare.has(el) && el.getAttribute('style') === '') el.removeAttribute('style');
      } catch {
        // gone
      }
      bare.delete(el);
    }
  };

  const inPintiv = (el: Element): boolean => !!exclude && (el === exclude || exclude.contains(el));

  /** A fixed element laid out against the viewport (no containing block above it). */
  const viewportFixed = (el: Element): boolean => {
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
      const cs = styleOf(a);
      if (cs && makesContainingBlock(cs)) return false;
    }
    return true;
  };

  /** A sticky element that sticks to the viewport (no scroll container between it and the root). */
  const viewportSticky = (el: Element): boolean => {
    const rootCs = styleOf(root);
    const rootVisible = !rootCs || !/auto|scroll|hidden|overlay|clip/.test(overflowOf(rootCs));
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
      // The body's overflow is the viewport's when the root's is visible.
      if (a === doc.body && rootVisible) continue;
      const cs = styleOf(a);
      if (cs && /auto|scroll|hidden|overlay/.test(overflowOf(cs))) return false;
    }
    return true;
  };

  /** An absolutely positioned element laid out against the page's top (the initial containing block). */
  const pageAbsolute = (el: Element): boolean => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      const cs = styleOf(a);
      if (cs && ((cs.position && cs.position !== 'static') || makesContainingBlock(cs))) return false;
    }
    return true;
  };

  /**
   * A popup a page's script places itself (floating UI, Popper: inline coordinates or a transform):
   * it places it again from what's on screen, so it's left to it (moved, it would be moved twice).
   */
  const placedByScript = (el: Element): boolean => {
    const s = (el as HTMLElement).style;
    if (!s) return false;
    return !!(s.transform || s.translate || s.inset) || (!!s.top && !!s.left);
  };

  /** The element's top margin with the bar's height added (it moves down without becoming anyone's containing block). */
  const marginOf = (cs: CSSStyleDeclaration): string => {
    const m = parseFloat(cs.marginTop);
    return `${(Number.isFinite(m) ? m : 0) + top}px`;
  };

  interface Move {
    el: Element;
    /** What moves it down: its top margin, or (a box centred by auto margins) its top. */
    prop: 'margin-top' | 'top';
    value: string;
    /** Its rect before anything moved. */
    r: Rectish;
  }

  /** A plan, read from the page before anything is written. */
  interface Plan {
    fixed: Move[];
    sticky: { el: Element; top: string; shrink: number | null; minShrink: boolean }[];
    absolute: Move[];
    shell: { el: Element; shrink: number; minShrink: boolean }[];
  }

  const emptyPlan = (): Plan => ({ fixed: [], sticky: [], absolute: [], shell: [] });

  /** A box reaching the viewport's bottom, shrunk by `by` (default `top`): its new height (null: none). */
  const shrunk = (cs: CSSStyleDeclaration, by = top): { h: number; min: boolean } | null => {
    const h = parseFloat(cs.height);
    if (!Number.isFinite(h) || h <= by) return null;
    const min = parseFloat(cs.minHeight);
    return { h: h - by, min: Number.isFinite(min) && min > h - by };
  };

  /** A fixed element of the window's top half (under the bar, or below one that is): moved down. */
  const planFixed = (el: Element, cs: CSSStyleDeclaration, plan: Plan): void => {
    if (ours(el, 'margin-top') || ours(el, 'top')) return;
    const r = rectOf(el);
    if (!r || !(r.width > 0 || r.height > 0) || !(r.top < vh() / 2)) return;
    if (placedByScript(el) || !viewportFixed(el)) return;
    // Laid out where it would be in the page's flow (top and bottom auto): it follows the root.
    if (staticallyPlaced(el)) return;
    // Centred by auto margins (a modal, a dialog): its top moves, so it stays centred below the bar.
    const t = parseFloat(cs.top);
    const mt = parseFloat(cs.marginTop);
    const centred = mt > 0.5 && Math.abs(mt - parseFloat(cs.marginBottom)) < 0.5 && Math.abs(r.top - (vh() - r.bottom)) < 1 && Number.isFinite(t);
    plan.fixed.push(centred ? { el, prop: 'top', value: `${t + top}px`, r } : { el, prop: 'margin-top', value: marginOf(cs), r });
  };

  /**
   * Whether the browser says both its top and bottom are auto (CSS Typed OM, where there is one;
   * else it can't tell, and the element's rect decides, read after the root moved).
   */
  const staticallyPlaced = (el: Element): boolean => {
    try {
      const map = (el as Element & { computedStyleMap?: () => { get(p: string): unknown } }).computedStyleMap?.();
      if (!map) return false;
      return String(map.get('top')) === 'auto' && String(map.get('bottom')) === 'auto';
    } catch {
      return false;
    }
  };

  /** A sticky element sticking to the viewport's top: it sticks `top` lower. */
  const planSticky = (el: Element, cs: CSSStyleDeclaration, plan: Plan): void => {
    if (ours(el, 'top') || cs.top === 'auto' || !cs.top || !viewportSticky(el)) return;
    const r = rectOf(el);
    const t = parseFloat(cs.top);
    const full = !!r && /px$/.test(cs.top) && Number.isFinite(t) && t + r.height >= vh() - 0.5 && r.height > top;
    const s = full ? shrunk(cs) : null;
    plan.sticky.push({ el, top: `calc(${cs.top} + ${top}px)`, shrink: s?.h ?? null, minShrink: !!s?.min });
  };

  /**
   * A page that doesn't scroll (an app shell filling the window): its boxes that fill the window's
   * height are shrunk by `top`, so its bottom stays on screen (what its own scroller shows).
   * `shift`: how far the root is pushed down already.
   */
  const planShell = (shift: number, plan: Plan): void => {
    const h = vh();
    const visit = (el: Element, depth: number): void => {
      if (depth > 4 || inPintiv(el)) return;
      const cs = styleOf(el);
      if (cs && (!cs.position || cs.position === 'static' || cs.position === 'relative')) {
        const r = rectOf(el);
        if (r && r.top <= shift + 0.5 && r.bottom >= h - 0.5 && Math.abs(r.height - h) <= 1) {
          const s = shrunk(cs);
          if (s) plan.shell.push({ el, shrink: s.h, minShrink: s.min });
        }
      }
      for (const c of Array.from(el.children)) if (!/^(head|script|style|link|meta)$/.test(c.localName)) visit(c, depth + 1);
    };
    visit(root, 0);
  };

  /** Reads the page: its fixed, sticky and absolute elements (at most MAX_SCAN looked at). */
  const read = (shell: boolean, shift: number, absolutes: boolean): Plan => {
    const plan = emptyPlan();
    if (shell) planShell(shift, plan);
    const body = doc.body;
    if (!body) return plan;
    const walker = doc.createTreeWalker(body, 1 /* NodeFilter.SHOW_ELEMENT */);
    let n = 0;
    for (let node = walker.nextNode(); node && n < MAX_SCAN; node = walker.nextNode(), n++) {
      const el = node as Element;
      if (inPintiv(el)) continue;
      const cs = styleOf(el);
      if (!cs) continue;
      const pos = cs.position;
      if (pos === 'fixed') planFixed(el, cs, plan);
      else if (pos === 'sticky') planSticky(el, cs, plan);
      else if (absolutes && pos === 'absolute' && plan.absolute.length < MAX_ABSOLUTE && !ours(el, 'margin-top') && !placedByScript(el)) {
        const r = rectOf(el);
        if (r && r.width > 0 && r.height > 0 && pageAbsolute(el)) plan.absolute.push({ el, prop: 'margin-top', value: marginOf(cs), r });
      }
    }
    return plan;
  };

  const shrink = (el: Element, h: number | null, min: boolean): void => {
    if (h === null) return;
    set(el, 'height', `${h}px`);
    if (min) set(el, 'min-height', `${h}px`);
  };

  /**
   * Runs `fn` with the page's transitions off on `els` (a page's `transition: all` would animate
   * what pintiv moves), then puts them back once the styles are in. Never leaves an empty style
   * attribute.
   */
  const instantly = (els: readonly Element[], fn: () => void): void => {
    const paused: [HTMLElement, string, string, boolean][] = [];
    for (const el of els) {
      const s = (el as HTMLElement).style;
      if (!s || typeof s.setProperty !== 'function') continue;
      // No style attribute of its own before pintiv's: none after, once nothing of pintiv's is left.
      const had = el.hasAttribute('style') && !bare.has(el);
      if (!el.hasAttribute('style')) pausedBare.add(el);
      paused.push([el as HTMLElement, s.getPropertyValue('transition'), s.getPropertyPriority('transition'), had]);
      s.setProperty('transition', 'none', 'important');
    }
    try {
      fn();
    } finally {
      // The styles in, without a transition (one style read flushes them all).
      if (paused.length) void styleOf(paused[0]?.[0] ?? root)?.marginTop;
      pausedBare.clear();
      for (const [el, value, priority, had] of paused) {
        try {
          if (value) el.style.setProperty('transition', value, priority);
          else el.style.removeProperty('transition');
          if (!had && el.getAttribute('style') === '') el.removeAttribute('style');
        } catch {
          // gone
        }
      }
    }
  };

  /**
   * Writes a plan: the shell's boxes shrunk, the fixed elements moved down, the sticky ones stuck
   * lower; then, read once more all together, a fixed element pushed past the bottom (or one held
   * by its bottom that didn't move) is shrunk, and the absolute elements that didn't follow the
   * root (laid out against the page's top) move too.
   */
  const write = (plan: Plan, rootMoved: boolean): void => {
    // Read first, the root moved and nothing else yet: what followed it (laid out in the page's
    // flow) needs no move of its own.
    const followed = (m: Move): boolean => Math.abs((rectOf(m.el)?.top ?? m.r.top) - m.r.top) >= 0.5;
    const fixed = rootMoved ? plan.fixed.filter((f) => !followed(f)) : plan.fixed;
    const stayed = rootMoved ? plan.absolute.filter((a) => !followed(a)) : plan.absolute;
    const els = [...plan.shell, ...fixed, ...plan.sticky, ...stayed].map((x) => x.el);
    instantly(els, () => {
      for (const s of plan.shell) shrink(s.el, s.shrink, s.minShrink);
      for (const f of fixed) set(f.el, f.prop, f.value);
      for (const s of plan.sticky) {
        set(s.el, 'top', s.top);
        shrink(s.el, s.shrink, s.minShrink);
      }
      const h = vh();
      const fixedNow = fixed.map((f) => rectOf(f.el));
      fixed.forEach((f, i) => {
        const n = fixedNow[i];
        if (!n || !ours(f.el, f.prop)) return;
        const cs = styleOf(f.el);
        if (!cs) return;
        // Pushed past the window's bottom (it reached it before): shrunk by as much.
        const over = n.bottom - Math.max(h, f.r.bottom);
        // Held by its bottom (a bottom sheet): it didn't move, so it's shrunk from the top instead.
        const held = Math.abs(n.top - f.r.top) < 0.5 && n.top < top - 0.5 && n.top > -0.5 ? top - n.top : 0;
        const by = Math.max(over > 0.5 ? over : 0, held);
        if (!by) return;
        const s = shrunk(cs, by);
        if (s) shrink(f.el, s.h, s.min);
      });
      for (const a of stayed) {
        if (kept.size >= MAX_MOVED - RESERVED) break;
        set(a.el, 'margin-top', a.value);
        absMoved.add(a.el);
      }
    });
  };

  /**
   * The band under the bar (and just below it): the page's fixed or sticky element seen there now
   * (shown later, after a route change, or set again by the page's script) is moved below the bar.
   */
  const check = (): void => {
    if (ended || typeof doc.elementsFromPoint !== 'function' || kept.size >= MAX_MOVED) return;
    try {
      const w = win.innerWidth || root.clientWidth;
      if (!(w > 0)) return;
      const seen = new Set<Element>();
      const found: Element[] = [];
      for (const y of [1, top / 2, top - 1, top + 8, top + 64]) {
        if (y >= vh() / 2) continue;
        for (const fx of [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]) {
          const x = Math.min(w - 2, Math.max(2, w * fx));
          for (const hit of doc.elementsFromPoint(x, y)) {
            if (inPintiv(hit)) continue;
            for (let a: Element | null = hit, i = 0; a && a !== root && a !== doc.body && i < 16; a = a.parentElement, i++) {
              if (seen.has(a)) break;
              seen.add(a);
              const pos = styleOf(a)?.position;
              if (pos === 'fixed' || pos === 'sticky') found.push(a);
            }
          }
        }
      }
      if (!found.length) return;
      const plan = emptyPlan();
      for (const el of found) {
        const cs = styleOf(el);
        if (!cs) continue;
        if (cs.position === 'fixed') planFixed(el, cs, plan);
        else planSticky(el, cs, plan);
      }
      if (plan.fixed.length || plan.sticky.length) write(plan, false);
    } catch {
      // looked again at the next scroll
    }
  };

  /** After a scroll, at most once every SCROLL_CHECK_MS (any scroller on the page fires it). */
  const onScroll = guard('pins', (): void => {
    if (frame || ended) return;
    frame = win.setTimeout(
      guard('pins', () => {
        frame = 0;
        check();
      }),
      SCROLL_CHECK_MS,
    );
  });

  const scrollTo = (y: number): void => {
    try {
      if (scrolls) win.scrollTo({ left: win.scrollX, top: y, behavior: 'instant' as ScrollBehavior });
      else if (main?.isConnected) main.scrollTo({ left: main.scrollLeft, top: y, behavior: 'instant' as ScrollBehavior });
    } catch {
      // stays
    }
  };
  const scrollNow = (): number => (scrolls ? win.scrollY || 0 : main?.isConnected ? main.scrollTop : 0);

  try {
    // Read before anything moves.
    const cs = styleOf(root);
    const bodyCs = doc.body ? styleOf(doc.body) : null;
    const sc = doc.scrollingElement ?? root;
    const hidden = (o: string | undefined): boolean => /hidden|clip/.test(o ?? '');
    scrolls = (win.scrollY || 0) > 0 || (sc.scrollHeight > Math.min(sc.clientHeight || vh(), vh()) + 1 && !hidden(cs?.overflowY) && !hidden(bodyCs?.overflowY));
    main = scrolls ? null : pageScroller(doc, exclude);
    const from = scrollNow();
    const plan = read(!scrolls, 0, true);
    const m = cs ? parseFloat(cs.marginTop) : 0;
    set(root, 'margin-top', `${(Number.isFinite(m) ? m : 0) + top}px`);
    write(plan, true);
    if (scrolls || main) {
      scrollTo(openScroll(from, top));
      // Where it really went (the page may be shorter than asked).
      opened = { from, at: scrollNow() };
    }
    win.addEventListener('scroll', onScroll, { capture: true, passive: true });
    timer = win.setInterval(guard('pins', check), CHECK_MS);
  } catch {
    restore();
    return NONE;
  }

  return {
    top,
    check,
    refresh(): void {
      if (ended) return;
      try {
        // The root's margin stays (and the scroll with it), and so do the absolute elements moved
        // with it (what didn't follow the root doesn't change with the window's size); the rest is
        // put back and measured again.
        instantly([...kept.keys()], () => restore((el, prop) => (el === root && prop === 'margin-top') || absMoved.has(el)));
        write(read(!scrolls, top, false), false);
      } catch {
        // as it was
      }
    },
    end(): void {
      if (ended) return;
      ended = true;
      try {
        win.removeEventListener('scroll', onScroll, { capture: true });
        win.clearInterval(timer);
        if (frame) win.clearTimeout(frame);
      } catch {
        // gone
      }
      const now = scrollNow();
      instantly([...kept.keys()], () => restore());
      if (scrolls || main) scrollTo(closeScroll(now, opened, top));
    },
  };
}
