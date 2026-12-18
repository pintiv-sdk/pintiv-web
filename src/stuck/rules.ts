// Where people get stuck: the detectors and the checks on what may be kept, pure
// and DOM-free where they can be, so the thresholds are tested at their edges (test/stuck.test.ts).
// Counts only: a tap's position and time live in memory for at most RAGE_MS and are never kept.

/** Rage taps: RAGE_TAPS or more taps within RAGE_MS, each within RAGE_RADIUS CSS px (40 pt) of the others. */
export const RAGE_TAPS = 3;
export const RAGE_MS = 1000;
export const RAGE_RADIUS = 40;
/** A tap that does nothing: no navigation, no change to the page and no request started within DEAD_MS. */
export const DEAD_MS = 600;
/**
 * A request shows up (PerformanceObserver `resource`) only once it ends: a tap whose window saw no
 * other change waits this long after the tap for a request that started within DEAD_MS.
 */
export const DEAD_NET_WAIT_MS = 5000;
/** Taps waiting for their DEAD_MS window at once (a burst beyond it: the oldest go uncounted). */
export const MAX_WATCHED = 10;
/** Back and forth: BACK_FORTH_MOVES or more moves between the same two screens within BACK_FORTH_MS. */
export const BACK_FORTH_MOVES = 3;
export const BACK_FORTH_MS = 60_000;
/** A session ends after this long with no tap or screen change. */
export const SESSION_IDLE_MS = 30 * 60_000;
/** The server's caps (POST /v1/sdk/stuck-signals): screens per batch, elements per screen, each count. */
export const MAX_SCREENS = 100;
export const MAX_ELEMENTS_SENT = 5;
export const MAX_COUNT = 100_000;
/** Elements kept per screen before the top MAX_ELEMENTS_SENT are picked; past it, new elements aren't kept (the screen's counts still are). */
export const MAX_ELEMENTS_KEPT = 10;

export interface Tap {
  x: number;
  y: number;
  t: number;
}

/**
 * Rage taps. tap() says whether this tap makes the run a rage tap: once per run, on its
 * RAGE_TAPS-th tap. A run is the taps within RAGE_MS of the newest that lie within RAGE_RADIUS of
 * it and of each other; a tap elsewhere, or after a gap, starts a new run.
 */
export class RageDetector {
  private taps: Tap[] = [];
  private counted = false;

  tap(x: number, y: number, t: number): boolean {
    const near = (a: Tap): boolean => Math.hypot(a.x - x, a.y - y) <= RAGE_RADIUS;
    // The run's taps still within RAGE_MS and within RAGE_RADIUS of this one (they're already
    // within it of each other); none left: a new run.
    this.taps = this.taps.filter((a) => t - a.t <= RAGE_MS && t >= a.t && near(a));
    if (this.taps.length === 0) this.counted = false;
    this.taps.push({ x, y, t });
    if (this.taps.length > RAGE_TAPS) this.taps.shift();
    if (this.taps.length >= RAGE_TAPS && !this.counted) {
      this.counted = true;
      return true;
    }
    return false;
  }
}

export interface Move {
  from: string;
  to: string;
  t: number;
}

/**
 * Back and forth. move() says which screen gets one, or null: when the last BACK_FORTH_MOVES moves,
 * all within BACK_FORTH_MS, go between the same two screens (A → B → A → B), the screen the run
 * started on (A) counts one, once per run. The moves (screen names and times, kept in this tab's
 * sessionStorage so a site whose pages are separate loads is counted too) are never sent.
 */
export class BackAndForth {
  moves: Move[];
  /** The run already counted: its first move's time. */
  counted: number | null;

  constructor(saved?: { moves?: unknown; counted?: unknown } | null) {
    const ok = (m: unknown): m is Move => {
      const v = m as Move;
      return !!v && typeof v.from === 'string' && typeof v.to === 'string' && typeof v.t === 'number';
    };
    this.moves = Array.isArray(saved?.moves) ? saved.moves.filter(ok).slice(-BACK_FORTH_MOVES) : [];
    this.counted = typeof saved?.counted === 'number' ? saved.counted : null;
  }

  move(from: string, to: string, t: number): string | null {
    if (from === to) return null;
    const pair = (m: Move): boolean => (m.from === from && m.to === to) || (m.from === to && m.to === from);
    // The run so far: the trailing moves within the window between these two screens, each the way back of the one before.
    const run: Move[] = [];
    for (let i = this.moves.length - 1; i >= 0; i--) {
      const m = this.moves[i] as Move;
      const next = run[0] ?? { from, to, t };
      if (!pair(m) || m.to !== next.from || t - m.t > BACK_FORTH_MS || m.t > t) break;
      run.unshift(m);
    }
    run.push({ from, to, t });
    this.moves = run.slice(-BACK_FORTH_MOVES);
    if (run.length < BACK_FORTH_MOVES) {
      this.counted = null;
      return null;
    }
    const first = run[0] as Move;
    const start = run[run.length - BACK_FORTH_MOVES] as Move;
    // Once per run: a run that goes on (A → B → A → B → A …) isn't counted again.
    if (this.counted !== null && this.counted <= start.t) return null;
    this.counted = first.t;
    return first.from;
  }
}

/** An element ID the server takes (StuckSignalElementId, one segment): an identifier, never 7 digits in a row. */
const ELEMENT_ID = /^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/;
/** Names an object already has: never a key of the counts (the maps have no prototype too, as a backstop). */
const RESERVED = /^(__proto__|constructor|prototype|toString|valueOf|hasOwnProperty)$/;
export const elementIdOk = (v: unknown): v is string => typeof v === 'string' && ELEMENT_ID.test(v) && !/[0-9]{7}/.test(v) && !RESERVED.test(v);

/** A map with no prototype: a page's `__proto__` or `constructor` is a key like any other. */
export const dict = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** What looks tappable by its markup (a button style, a link, a control's role). */
const TAPPABLE =
  'button,a[href],summary,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=switch],[role=checkbox],[role=radio],input[type=button],input[type=submit],input[type=reset],input[type=image],input[type=checkbox],input[type=radio]';
/** An image (an icon inside a button counts as the button, above). */
const IMAGE = 'img,svg,picture,[role=img]';
/** A row of a list, where a label reads as tappable. */
const LIST_ROW = 'li,tr,[role=listitem],[role=row],[role=gridcell]';
/** Typing fields: a tap there focuses them (never a tap that does nothing). */
const FIELD = 'input,select,textarea,[contenteditable=""],[contenteditable=true]';

/**
 * The element a tap on `target` looks meant for, when it looks tappable: by its markup (TAPPABLE,
 * up to 6 levels up), as a label in a list row, or by a pointer cursor (`cursor` is inherited, so
 * one read covers the element's ancestors); else null. Fields and pintiv's own elements: null.
 */
export function tappableOf(target: Element, cursor: () => string): Element | null {
  if (target.closest('pintiv-sdk')) return null;
  if (target.closest(FIELD) && !target.closest(TAPPABLE)) return null;
  const marked = target.closest(TAPPABLE);
  if (marked && depth(target, marked) <= 6) return marked;
  const image = target.closest(IMAGE);
  if (image && depth(target, image) <= 6) return image;
  if (target.closest(FIELD)) return null;
  if (target.closest(LIST_ROW) && target.matches('label,span,p,div,h1,h2,h3,h4,h5,h6,td,strong,em,small,b')) return target;
  return cursor() === 'pointer' ? target : null;
}

function depth(from: Element, to: Element): number {
  let n = 0;
  for (let e: Element | null = from; e && e !== to; e = e.parentElement) n++;
  return n;
}

/**
 * An element as the counts name it, never its text: its `data-pintiv-id` (on it or up to 3 levels
 * up), else its `id`, when either is an identifier the server takes; else its tag, with its role
 * when it has one (`div:button`).
 */
export function elementIdOf(el: Element): string {
  let e: Element | null = el;
  for (let i = 0; e && i < 4; i++, e = e.parentElement) {
    const marked = e.getAttribute('data-pintiv-id');
    if (elementIdOk(marked)) return marked;
  }
  if (elementIdOk(el.id)) return el.id;
  const tag = /^[a-z][a-z0-9-]{0,40}$/.test(el.localName) && !RESERVED.test(el.localName) ? el.localName : 'element';
  const role = el.getAttribute('role');
  return role && /^[a-z]{1,24}$/.test(role) ? `${tag}:${role}` : tag;
}

// A screen name the server keeps (the API's own rules for a screen, repeated here: the tests check
// both on one list). A screen the server would refuse is dropped here,
// alone, so it can't get the whole batch refused.
const SCREEN_CHARS = /^[\p{L}\p{M}\p{N}_.\-/&()'’+,: ]+$/u;
const SPLIT_NUMBER = /\p{Nd}(?:[ _.,+()\-/]*\p{Nd}){4,}/u;
const PAGE_EXTENSION = /\.(html?|php|aspx?|jsp|md)$/i;
/** A route template's parameter: `:` at the start of a path part, before a letter or `_` (`/users/:id`). */
const ROUTE_PARAM = /(^|\/):(?=[A-Za-z_])/g;

export function screenOk(screen: string): boolean {
  if (screen.includes('\u0000') || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(screen)) return false;
  const chars = [...screen].length;
  if (chars < 1 || chars > 200 || RESERVED.test(screen)) return false;
  // A route template's `:id` reads as the word `id`; a `:` anywhere else is content.
  const plain = screen.replace(ROUTE_PARAM, '$1');
  if (plain.includes(':') || !SCREEN_CHARS.test(plain)) return false;
  if (plain.trim() !== plain || plain.includes('  ')) return false;
  if (plain.split(' ').length > 6) return false;
  if (SPLIT_NUMBER.test(plain)) return false;
  return !plain.split(/[ /]/).some(tokenLooksLikeData);
}

function tokenLooksLikeData(token: string): boolean {
  if (/^[0-9a-f-]{8,}$/i.test(token) && (token.match(/[0-9]/g) ?? []).length >= 2) return true;
  let switches = 0;
  let last: string | null = null;
  for (const ch of token) {
    const kind = /\p{Nd}/u.test(ch) ? 'd' : /\p{L}/u.test(ch) ? 'l' : null;
    if (kind === null) continue;
    if (last !== null && kind !== last) switches += 1;
    last = kind;
  }
  if (switches >= 3) return true;
  if (/^www\./i.test(token) || /\.(com|net|org|io|app|dev|co|me)$/i.test(token)) return true;
  return /\p{Ll}\.\p{Ll}/u.test(token) && !PAGE_EXTENSION.test(token);
}

/**
 * The screen the counts go to: the name the site gave (`setScreen`, a route template such as
 * `/users/:id`, or a name), when the server would keep it and it isn't the page's own path (a
 * path can hold names, slugs or search words: the site must name its routes); else null, and
 * nothing is counted there.
 */
export function countedScreen(screen: string | null, pathname: string): string | null {
  if (!screen) return null;
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path !== '/' && (screen === path || screen === `${path}/` || safeDecode(path) === screen)) return null;
  return screenOk(screen) ? screen : null;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The UTC day of a time, YYYY-MM-DD. */
export const utcDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
