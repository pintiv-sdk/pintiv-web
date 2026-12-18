// Where people get stuck: the web SDK counts, per screen, rage taps, taps that do
// nothing and going back and forth, and sends the counts once a day (POST /v1/sdk/stuck-signals).
// The README's "Where people get stuck" says exactly what's kept and sent.
//
// Its own chunk (pintiv-stuck.js beside pintiv.js; stuck-stuck.js in the npm build), loaded by the
// page-load part only once the config says `stuckSignals: true` and the site allows usage
// analytics (src/core/pintiv.ts). It counts only while `usageAnalytics` is on, `isEnabled` is
// true, the project's feedback is on, the site's domain is allowed and the newest config says
// `stuckSignals: true` (link.on() and link.cfg()); a config that says `false` stops it and drops
// what wasn't sent.
//
// On the main thread (a page has no other: pintiv uses no workers, for strict CSPs), kept small:
// a tap costs two passive listeners' worth of arithmetic, and a tap on something that looks
// tappable one style read and a timer. Merging into localStorage and sending wait for an idle
// moment. Nothing here throws into the page: every way in catches and drops what goes wrong.
import type { StuckLink } from '../shared/types.ts';
import {
  BackAndForth,
  countedScreen,
  dict,
  DEAD_MS,
  DEAD_NET_WAIT_MS,
  elementIdOf,
  MAX_ELEMENTS_KEPT,
  MAX_SCREENS,
  MAX_WATCHED,
  RageDetector,
  SESSION_IDLE_MS,
  tappableOf,
  utcDay,
} from './rules.ts';
import { batchOf, dayKey, type DayCounts, type Delta, MAX_DAY_AGE, MAX_TRIES, mergeInto, MOVES_KEY, pruneSent, putBack, readStore, SESSION_KEY, STUCK_KEY } from './store.ts';

/** How often a tab adds its counts to the store and looks for a day to send, while it runs. */
export const TICK_MS = 15_000;
/** The first look for a day to send after the chunk starts (the next launch). */
export const FIRST_SEND_MS = 5_000;
/** A send that hasn't answered by then is dropped (delivery is at most once: never resent). */
export const SEND_TIMEOUT_MS = 10_000;
/** After 429 or a 5xx, the next try waits for Retry-After, at least RETRY_MIN_MS, at most RETRY_MAX_MS. */
export const RETRY_MIN_MS = 10 * 60_000;
export const RETRY_MAX_MS = 6 * 3_600_000;
/** Days and versions kept at once (the oldest days go first). */
export const MAX_DAYS_KEPT = 10;
/** A pointer that moved further than this (CSS px) or was held longer than TAP_MAX_MS isn't a tap. */
const TAP_SLOP = 10;
const TAP_MAX_MS = 800;

interface Watch {
  /** The tap's pointerdown: its time and the URL then (a control may act on pointerdown). */
  t: number;
  screen: string;
  id: string;
  el: Element;
  href: string;
  /** Still within DEAD_MS (the page and the URL are watched); after it, only requests. */
  early: boolean;
}

let link: StuckLink | null = null;
let running = false;
/** Stopped by a 4xx answer until a config says `stuckSignals: true` again (start()). */
let paused = false;
let install = '';
let delta: Delta = dict();
/** Bumped whenever what wasn't sent is forgotten (reset(), a config that says no): a send under way puts nothing back. */
let gen = 0;
let dirty = false;
let seq = 0;
let lastActive = -Infinity;
let rage = new RageDetector();
let moves = new BackAndForth();
let lastScreen: string | null = null;
let down: { x: number; y: number; t: number; href: string; el: Element | null } | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let sending = false;
const watches: Watch[] = [];
let lastChange = -Infinity;
let netStarts: number[] = [];
let mo: MutationObserver | null = null;
let po: PerformanceObserver | null = null;
let domArmed = false;

const safe = <T>(fn: () => T): T | undefined => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};

const now = (): number => Date.now();
const perf = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const storeKey = (l: StuckLink): string => `${l.headers()['X-Project-Key'] ?? ''}@${l.base()}`;
const installOf = (l: StuckLink): string => l.headers()['X-Install-Id'] ?? '';

/** Counting is allowed now: the site's consent, isEnabled, feedback on, the domain allowed, and the config's `stuckSignals`. */
function allowed(): boolean {
  const l = link;
  return !!l && running && !paused && l.on() && l.cfg()?.stuckSignals === true;
}

/** Data Saver on (`Save-Data`): nothing is sent; the counts wait. iOS's Low Data Mode has no web signal. */
const saveData = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

function idle(cb: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => safe(cb), { timeout: 5000 });
  else setTimeout(() => safe(cb), 1000);
}

/**
 * Starts counting (once; a later call, from a newer config that says `stuckSignals: true`, lifts a
 * pause after a refusal and looks for a day to send). Never throws.
 */
export function start(l: StuckLink): void {
  safe(() => {
    link = l;
    paused = false;
    if (running) return;
    running = true;
    install = installOf(l);
    const saved = safe(() => JSON.parse(sessionStorage.getItem(MOVES_KEY) ?? 'null') as { last?: unknown; moves?: unknown; counted?: unknown } | null);
    moves = new BackAndForth(saved);
    lastScreen = typeof saved?.last === 'string' ? saved.last : null;
    const opts = { capture: true, passive: true } as const;
    document.addEventListener('pointerdown', onDown, opts);
    document.addEventListener('pointerup', onUp, opts);
    document.addEventListener('pointercancel', onCancel, opts);
    document.addEventListener('visibilitychange', onVisibility);
    addEventListener('pagehide', onHide);
    addEventListener('storage', onStorage);
    l.screenChanged = () => safe(onScreen);
    timer = setInterval(() => idle(tick), TICK_MS);
    onScreen();
    setTimeout(() => idle(() => void send()), FIRST_SEND_MS);
  });
}

/** Stops counting; with `drop`, forgets what wasn't sent (a config that says `stuckSignals: false`). */
export function stop(drop: boolean): void {
  safe(() => {
    running = false;
    const opts = { capture: true } as const;
    document.removeEventListener('pointerdown', onDown, opts);
    document.removeEventListener('pointerup', onUp, opts);
    document.removeEventListener('pointercancel', onCancel, opts);
    document.removeEventListener('visibilitychange', onVisibility);
    removeEventListener('pagehide', onHide);
    removeEventListener('storage', onStorage);
    if (timer) clearInterval(timer);
    timer = null;
    if (link) link.screenChanged = undefined;
    watches.length = 0;
    down = null;
    settle();
    if (drop) {
      forget();
      for (const k of [STUCK_KEY, SESSION_KEY]) safe(() => localStorage.removeItem(k));
      safe(() => sessionStorage.removeItem(MOVES_KEY));
    }
  });
}

/** Forgets what this tab counted and remembers (reset(), a config that says no, either in another tab). */
function forget(): void {
  gen++;
  delta = dict();
  dirty = false;
  lastActive = -Infinity;
  lastScreen = null;
  moves = new BackAndForth();
}

/** Another tab's reset() or `stuckSignals: false` deleted the store: this tab's counts go too. */
function onStorage(e: StorageEvent): void {
  safe(() => {
    if (e.storageArea === localStorage && (e.key === null || (e.key === STUCK_KEY && e.newValue === null))) forget();
  });
}

/** Every TICK_MS (at an idle moment): follows the config and reset(), adds the counts to the store, sends a finished day. */
function tick(): void {
  const l = link;
  if (!l || !running) return;
  // The config now says no: stop, and drop what wasn't sent.
  if (l.cfg()?.stuckSignals === false) {
    stop(true);
    return;
  }
  void withLock(merge).then(() => send());
}

/** The page's element a pointer event is on, or null on pintiv's own button and UI (not the page). */
function targetOf(e: PointerEvent): Element | null {
  const path = e.composedPath();
  if (path.some((n) => n instanceof Element && n.localName === 'pintiv-sdk')) return null;
  return path.find((n): n is Element => n instanceof Element) ?? null;
}

/**
 * A tap starts: its time and URL, and, on something that looks tappable, the page is watched from
 * now (a control may act on pointerdown or mousedown, before the tap ends).
 */
function onDown(e: PointerEvent): void {
  safe(() => {
    down = null;
    if (!e.isPrimary || e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, t: perf(), href: location.href, el: null };
    if (!allowed() || !canWatch()) return;
    const target = targetOf(e);
    if (!target) return;
    down.el = tappableOf(target, () => getComputedStyle(target).cursor);
    if (down.el) arm();
  });
  safe(settle);
}

function onCancel(): void {
  down = null;
  safe(settle);
}

function onUp(e: PointerEvent): void {
  safe(() => {
    const d = down;
    down = null;
    if (!d || !e.isPrimary || !allowed()) return;
    const t = perf();
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP || t - d.t > TAP_MAX_MS) return;
    const target = targetOf(e);
    if (!target) return;
    const screen = countedScreen(link?.screen() ?? null, location.pathname);
    if (!screen) return;
    activity(screen);
    const el = d.el;
    if (rage.tap(e.clientX, e.clientY, t)) add(screen, 'r', elementIdOf(el ?? target));
    if (el) watch({ t: d.t, screen, id: elementIdOf(el), el, href: d.href, early: true });
  });
  safe(settle);
}

/** setScreen() changed the screen (and once at the start): sessions and back and forth. */
function onScreen(): void {
  const l = link;
  if (!l) return;
  if (!allowed()) return;
  const cur = countedScreen(l.screen(), location.pathname);
  // A screen that isn't counted breaks the chain: the screens before and after it weren't next to each other.
  if (cur) activity(cur);
  if (cur === lastScreen) return;
  const back = lastScreen && cur ? moves.move(lastScreen, cur, now()) : null;
  lastScreen = cur;
  if (back) add(back, 'b');
  safe(() => sessionStorage.setItem(MOVES_KEY, JSON.stringify({ last: cur, moves: moves.moves, counted: moves.counted })));
}

/**
 * A tap or a screen: the session goes on, or a new one starts after SESSION_IDLE_MS (shared by the
 * tabs through SESSION_KEY); either way `screen` is shown in it.
 */
function activity(screen: string): void {
  const t = now();
  if (t - lastActive > SESSION_IDLE_MS || t < lastActive) {
    const st = safe(() => JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as { seq?: unknown; last?: unknown } | null);
    const storedSeq = typeof st?.seq === 'number' && Number.isSafeInteger(st.seq) ? st.seq : 0;
    const storedLast = typeof st?.last === 'number' ? st.last : -Infinity;
    seq = t - storedLast > SESSION_IDLE_MS || t < storedLast ? storedSeq + 1 : storedSeq;
    safe(() => localStorage.setItem(SESSION_KEY, JSON.stringify({ seq, last: t })));
  }
  lastActive = t;
  mark(screen);
}

/** The day's record and the screen's in what this tab counted, both marked as seen in this session. */
function mark(screen: string): DayCounts['s'][string] | null {
  const day = utcDay(now());
  const ver = link?.appVersion() ?? null;
  const d = (delta[dayKey(day, ver)] ??= { day, ver, n: 0, s: dict() });
  d.q = seq;
  let s = d.s[screen];
  if (!s) {
    if (Object.keys(d.s).length >= MAX_SCREENS) return null;
    s = d.s[screen] = { r: 0, d: 0, b: 0, n: 0, e: dict() };
  }
  s.q = seq;
  dirty = true;
  return s;
}

function add(screen: string, kind: 'r' | 'd' | 'b', id?: string): void {
  const s = mark(screen);
  if (!s) return;
  s[kind] += 1;
  if (id && kind !== 'b') {
    const e = s.e[id] ?? (Object.keys(s.e).length < MAX_ELEMENTS_KEPT ? (s.e[id] = [0, 0]) : null);
    if (e) e[kind === 'r' ? 0 : 1] += 1;
  }
}

// Taps that do nothing: a tap on something that looks tappable is watched for DEAD_MS. Any change
// to the page (a DOM mutation outside pintiv, an input, a scroll, focus moving elsewhere, the
// window losing focus), a navigation (the URL changing, the page hiding) or a request started in
// that window (seen once it ends, up to DEAD_NET_WAIT_MS) means it did something. The observers run
// only while a tap is watched: the page's DOM and events from a tappable pointerdown until its
// DEAD_MS are over, the requests until its late look. Without MutationObserver or
// PerformanceObserver nothing is counted.

const CHANGES = ['input', 'change', 'submit', 'reset', 'scroll', 'hashchange', 'popstate', 'toggle'] as const;

function changed(): void {
  lastChange = perf();
}

function onFocus(e: FocusEvent): void {
  safe(() => {
    const t = e.target;
    // Focus moving to the tapped element itself (the browser does it on press) isn't a change.
    if (!(t instanceof Node) || !(watches.some((w) => w.el.contains(t)) || down?.el?.contains(t))) changed();
  });
}

const canWatch = (): boolean =>
  typeof MutationObserver === 'function' && typeof PerformanceObserver === 'function' && !!PerformanceObserver.supportedEntryTypes?.includes('resource');

function watch(w: Watch): void {
  if (watches.length >= MAX_WATCHED) watches.shift();
  watches.push(w);
  arm();
  // DEAD_MS from the pointerdown (the tap began there).
  setTimeout(() => safe(() => check(w, false)), Math.max(0, w.t + DEAD_MS - perf()));
}

function check(w: Watch, late: boolean): void {
  if (!watches.includes(w)) return;
  const started = netStarts.some((s) => s >= w.t && s <= w.t + DEAD_MS);
  // The page and the URL are judged at DEAD_MS only (a change after the window isn't this tap's);
  // the late look is for a request that started in the window and has ended since.
  const did = started || (!late && (lastChange >= w.t || safe(() => location.href) !== w.href));
  w.early = false;
  if (!did && !late) {
    setTimeout(() => safe(() => check(w, true)), DEAD_NET_WAIT_MS - DEAD_MS);
    safe(settle);
    return;
  }
  watches.splice(watches.indexOf(w), 1);
  if (!did && allowed()) add(w.screen, 'd', w.id);
  safe(settle);
}

/** Starts watching the page (from a tappable pointerdown): its DOM and events, and its requests. */
function arm(): void {
  if (!domArmed) {
    domArmed = true;
    const host = document.querySelector('pintiv-sdk');
    mo = new MutationObserver((records) => {
      if (records.some((r) => r.target !== host)) changed();
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    for (const name of CHANGES) document.addEventListener(name, changed, { capture: true, passive: true });
    document.addEventListener('focusin', onFocus, { capture: true, passive: true });
    addEventListener('blur', changed);
    addEventListener('pagehide', changed);
  }
  if (!po) {
    po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) netStarts.push(entry.startTime);
      if (netStarts.length > 100) netStarts = netStarts.slice(-100);
    });
    po.observe({ type: 'resource' });
  }
}

/**
 * Stops what no tap needs any more: the DOM and events once no tap is within its DEAD_MS (nor a
 * tappable pointerdown waiting for its pointerup), the requests once no tap waits for its late look.
 */
function settle(): void {
  const pressing = !!down?.el;
  if (domArmed && !pressing && !watches.some((w) => w.early)) {
    domArmed = false;
    safe(() => mo?.disconnect());
    mo = null;
    for (const name of CHANGES) document.removeEventListener(name, changed, { capture: true });
    document.removeEventListener('focusin', onFocus, { capture: true });
    removeEventListener('blur', changed);
    removeEventListener('pagehide', changed);
  }
  if (po && !pressing && watches.length === 0) {
    safe(() => po?.disconnect());
    po = null;
    netStarts = [];
  }
}

// The store: what this tab counted is added to it at an idle moment, every TICK_MS, and when the
// page hides; days before today (UTC) are sent from it.

function onVisibility(): void {
  safe(() => {
    // Under the tabs' lock (the page is still alive): pagehide alone merges at once.
    if (document.visibilityState === 'hidden') void withLock(merge);
    else idle(() => void send());
  });
}

function onHide(): void {
  safe(merge);
}

/** Runs `fn` holding the tabs' lock (Web Locks), so two tabs never send one day or overwrite each other's counts; without it, at once. */
function withLock<T>(fn: () => T | Promise<T>): Promise<T | undefined> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  const run = async (): Promise<T | undefined> => {
    try {
      return await fn();
    } catch {
      return undefined;
    }
  };
  if (!locks || typeof locks.request !== 'function') return run();
  return locks.request('pintiv.stuck', run).catch(() => undefined);
}

/** Adds what this tab counted to the store (and the session's last activity). */
function merge(): void {
  const l = link;
  if (!l) return;
  // reset() gave the browser a new install ID and deleted the store: what this tab counted goes too.
  if (installOf(l) !== install) {
    install = installOf(l);
    forget();
  }
  if (!dirty) return;
  const k = storeKey(l);
  const store = readStore(safe(() => localStorage.getItem(STUCK_KEY)) ?? null, k);
  mergeInto(store, delta);
  trim(store.days);
  delta = {};
  dirty = false;
  safe(() => localStorage.setItem(STUCK_KEY, JSON.stringify(store)));
  safe(() => {
    const st = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as { seq?: number; last?: number } | null;
    if (st && st.seq === seq && typeof st.last === 'number' && st.last < lastActive) localStorage.setItem(SESSION_KEY, JSON.stringify({ seq, last: lastActive }));
  });
}

/** At most MAX_DAYS_KEPT days and versions, the oldest dropped first. */
function trim(days: Record<string, DayCounts>): void {
  const keys = Object.keys(days).sort((a, b) => ((days[a]?.day ?? '') < (days[b]?.day ?? '') ? -1 : 1));
  while (keys.length > MAX_DAYS_KEPT) delete days[keys.shift() as string];
}

type Outcome = 'sent' | 'retry' | 'refused' | 'lost';

/**
 * Sends each finished day (before today, UTC) once: taken out of the store first (so no other tab
 * or later page sends it too), put back only after 429 or a 5xx (nothing was stored), at most
 * MAX_TRIES times. A timeout or lost connection drops it, as does any other answer. Days older than
 * MAX_DAY_AGE are dropped unsent. Not while counting isn't allowed, offline or with Data Saver on.
 */
async function send(): Promise<void> {
  const l = link;
  if (!l || sending || !allowed() || saveData() || navigator.onLine === false) return;
  sending = true;
  try {
    const k = storeKey(l);
    const due = await withLock(() => {
      merge();
      const store = readStore(localStorage.getItem(STUCK_KEY), k);
      const t = now();
      const today = utcDay(t);
      const oldest = utcDay(t - MAX_DAY_AGE * 86_400_000);
      const out: [string, DayCounts][] = [];
      let old = 0;
      pruneSent(store, oldest);
      for (const [key, d] of Object.entries(store.days)) {
        if (d.day >= today || (d.after ?? 0) > t) continue;
        delete store.days[key];
        if (d.day < oldest) old++;
        else {
          out.push([key, d]);
          store.sent[key] = d.day;
        }
      }
      if (out.length > 0 || old > 0) localStorage.setItem(STUCK_KEY, JSON.stringify(store));
      for (let i = 0; i < Math.min(old, 10); i++) l.emit('stuckSignalsDropped', { reason: 'old' });
      return out;
    });
    // reset() or a config that says no, meanwhile (in this tab or another): the days taken are
    // dropped, never put back or sent with the next person's install ID.
    const g = gen;
    const inst = installOf(l);
    const gone = (): boolean => gen !== g || installOf(l) !== inst;
    for (const [key, d] of due ?? []) {
      const batch = batchOf(d);
      if (!batch || gone()) continue;
      // Asked again just before each send: isEnabled may have turned off meanwhile.
      if (!allowed()) {
        await withLock(() => !gone() && putBackStored(k, key, d));
        continue;
      }
      const [outcome, retryAfter] = await post(l, batch);
      if (gone()) continue;
      if (outcome === 'sent') {
        l.emit('stuckSignalsSent', { count: batch.screens.length });
      } else if (outcome === 'retry' && (d.tries ?? 0) + 1 < MAX_TRIES) {
        const wait = Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, retryAfter * 1000));
        await withLock(() => putBackStored(k, key, { ...d, tries: (d.tries ?? 0) + 1, after: now() + wait }));
      } else {
        l.emit('stuckSignalsDropped', { reason: outcome === 'retry' ? 'retries' : outcome });
        if (outcome === 'refused') paused = true;
      }
    }
  } catch {
    // dropped: the next tick tries again
  } finally {
    sending = false;
  }
}

function putBackStored(k: string, key: string, d: DayCounts): void {
  const store = readStore(localStorage.getItem(STUCK_KEY), k);
  putBack(store, key, d);
  trim(store.days);
  localStorage.setItem(STUCK_KEY, JSON.stringify(store));
}

/** POST /v1/sdk/stuck-signals: the outcome, and a 429's Retry-After in seconds (0 without one). */
async function post(l: StuckLink, batch: unknown): Promise<[Outcome, number]> {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ctrl?.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(`${l.base()}/v1/sdk/stuck-signals`, {
      method: 'POST',
      headers: { ...l.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
      credentials: 'omit',
      cache: 'no-store',
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (res.ok) return ['sent', 0];
    if (res.status === 429 || res.status >= 500) {
      const after = Number(res.headers.get('Retry-After'));
      return ['retry', Number.isFinite(after) && after > 0 ? after : 0];
    }
    if (res.status === 403) {
      const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
      if (body?.error?.code === 'origin_not_allowed') safe(() => l.originRefused());
    }
    return ['refused', 0];
  } catch {
    // A timeout, a lost connection or a refused request: nothing is known about whether it was stored.
    return ['lost', 0];
  } finally {
    clearTimeout(t);
  }
}

/** For tests: back to a fresh page. */
export function _resetForTests(): void {
  stop(false);
  link = null;
  paused = false;
  install = '';
  delta = {};
  dirty = false;
  seq = 0;
  lastActive = -Infinity;
  rage = new RageDetector();
  moves = new BackAndForth();
  lastScreen = null;
  down = null;
  sending = false;
  lastChange = -Infinity;
}
