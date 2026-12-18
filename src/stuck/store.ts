// Where people get stuck: the counts kept in this browser until their day is sent.
//
// One localStorage entry (STUCK_KEY) per origin, for one project and API host (`k`): per UTC day and
// app version, the day's sessions and, per screen, its rage taps, taps that did nothing, back and
// forth moves, sessions and up to MAX_ELEMENTS_KEPT elements with their rage taps and taps that did
// nothing. Counts, screen names (route templates or names) and element IDs only: never a tap's
// position or time, text, a page's path or anything about the person. A tab adds what it counted to
// the entry every few seconds (merge), so several tabs add up rather than overwrite each other.
import { dict, elementIdOk, MAX_COUNT, MAX_ELEMENTS_KEPT, MAX_ELEMENTS_SENT, MAX_SCREENS, screenOk } from './rules.ts';

/** localStorage: the counts not sent yet. reset() and `usageAnalytics: false` delete it (src/core/pintiv.ts names it too). */
export const STUCK_KEY = 'pintiv.stuck';
/** localStorage: this browser's session counter and its last activity (a session ends after SESSION_IDLE_MS). */
export const SESSION_KEY = 'pintiv.stuck.session';
/** sessionStorage: this tab's last screen and its recent moves, for back and forth across page loads. */
export const MOVES_KEY = 'pintiv.stuck.moves';
/** Days kept unsent: the server takes a day up to 7 days back; older ones are dropped unsent. */
export const MAX_DAY_AGE = 7;
/** A day's batch is tried at most this many times (after 429 or a 5xx), then dropped. */
export const MAX_TRIES = 3;
/** The largest body sent (the server's is 64 KB): elements, then the quietest screens, go first. */
export const MAX_BODY_BYTES = 60 * 1024;

/** One screen's counts: rage taps, taps that did nothing, back and forth, sessions, the session last counted, elements. */
export interface ScreenCounts {
  r: number;
  d: number;
  b: number;
  n: number;
  q?: number;
  e: Record<string, [number, number]>;
}

/** One UTC day and app version. */
export interface DayCounts {
  day: string;
  ver: string | null;
  /** The day's sessions, and the session last counted. */
  n: number;
  q?: number;
  s: Record<string, ScreenCounts>;
  /** Tries so far, and not before when (a Retry-After), for a day being resent. */
  tries?: number;
  after?: number;
}

export interface Stored {
  k: string;
  days: Record<string, DayCounts>;
  /**
   * The days taken out to be sent (key → day), kept while the server would still take them: a
   * tab's late merge (a page hiding) never brings one back to be sent twice.
   */
  sent: Record<string, string>;
}

/** What a tab counted since its last merge, by day and version: the same shape, `q` the session it was in. */
export type Delta = Record<string, DayCounts>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const tally = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), MAX_COUNT) : 0);
const add = (a: number, b: number): number => Math.min(tally(a) + tally(b), MAX_COUNT);

export const dayKey = (day: string, ver: string | null): string => `${day}|${ver ?? ''}`;

/** The stored counts for `k`, read leniently: anything unreadable or another project's is an empty store. */
export function readStore(raw: string | null, k: string): Stored {
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    if (!isObj(v) || v.k !== k || !isObj(v.days)) return { k, days: dict(), sent: dict() };
    const days = dict<DayCounts>();
    const sent = dict<string>();
    if (isObj(v.sent)) {
      for (const [key, day] of Object.entries(v.sent).slice(-50)) if (typeof day === 'string') sent[key] = day;
    }
    for (const [key, d] of Object.entries(v.days)) {
      if (!isObj(d) || typeof d.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.day) || !isObj(d.s)) continue;
      const ver = typeof d.ver === 'string' ? d.ver : null;
      if (key !== dayKey(d.day, ver)) continue;
      const s = dict<ScreenCounts>();
      for (const [name, c] of Object.entries(d.s).slice(0, MAX_SCREENS)) {
        if (!isObj(c)) continue;
        const e = dict<[number, number]>();
        if (isObj(c.e)) {
          for (const [id, pair] of Object.entries(c.e).slice(0, MAX_ELEMENTS_KEPT)) {
            if (Array.isArray(pair)) e[id] = [tally(pair[0]), tally(pair[1])];
          }
        }
        s[name] = { r: tally(c.r), d: tally(c.d), b: tally(c.b), n: tally(c.n), ...(typeof c.q === 'number' ? { q: c.q } : {}), e };
      }
      days[key] = {
        day: d.day,
        ver,
        n: tally(d.n),
        ...(typeof d.q === 'number' ? { q: d.q } : {}),
        s,
        ...(typeof d.tries === 'number' ? { tries: d.tries } : {}),
        ...(typeof d.after === 'number' ? { after: d.after } : {}),
      };
    }
    return { k, days, sent };
  } catch {
    return { k, days: dict(), sent: dict() };
  }
}

/** Forgets the sent days the server wouldn't take any more (older than `oldest`). */
export function pruneSent(store: Stored, oldest: string): void {
  for (const [key, day] of Object.entries(store.sent)) if (day < oldest) delete store.sent[key];
}

/**
 * Adds a tab's counts to the store (in place). A session counts once per day and once per screen,
 * however many tabs or merges saw it (`q`, the session last counted there). Past MAX_SCREENS
 * screens or MAX_ELEMENTS_KEPT elements on one, new ones aren't kept.
 */
export function mergeInto(store: Stored, delta: Delta): void {
  for (const [key, d] of Object.entries(delta)) {
    // Already sent: counts that come after it are dropped (at most once), never a second batch.
    if (Object.hasOwn(store.sent, key)) continue;
    const day = (store.days[key] ??= { day: d.day, ver: d.ver, n: 0, s: dict() });
    if (d.q !== undefined && day.q !== d.q) {
      day.n = add(day.n, 1);
      day.q = d.q;
    }
    for (const [name, c] of Object.entries(d.s)) {
      let screen = day.s[name];
      if (!screen) {
        if (Object.keys(day.s).length >= MAX_SCREENS) continue;
        screen = day.s[name] = { r: 0, d: 0, b: 0, n: 0, e: dict() };
      }
      screen.r = add(screen.r, c.r);
      screen.d = add(screen.d, c.d);
      screen.b = add(screen.b, c.b);
      if (c.q !== undefined && screen.q !== c.q) {
        screen.n = add(screen.n, 1);
        screen.q = c.q;
      }
      for (const [id, [r, dd]] of Object.entries(c.e)) {
        const el = screen.e[id];
        if (el) screen.e[id] = [add(el[0], r), add(el[1], dd)];
        else if (Object.keys(screen.e).length < MAX_ELEMENTS_KEPT) screen.e[id] = [tally(r), tally(dd)];
      }
    }
  }
}

/** A day put back after 429 or a 5xx: added to whatever the store has for it since. */
export function putBack(store: Stored, key: string, d: DayCounts): void {
  delete store.sent[key];
  const at = store.days[key];
  if (!at) {
    store.days[key] = d;
    return;
  }
  at.n = add(at.n, d.n);
  for (const [name, c] of Object.entries(d.s)) {
    const s = (at.s[name] ??= { r: 0, d: 0, b: 0, n: 0, e: dict() });
    s.r = add(s.r, c.r);
    s.d = add(s.d, c.d);
    s.b = add(s.b, c.b);
    s.n = add(s.n, c.n);
    for (const [id, [r, dd]] of Object.entries(c.e)) {
      const el = s.e[id];
      s.e[id] = el ? [add(el[0], r), add(el[1], dd)] : [tally(r), tally(dd)];
    }
  }
  at.tries = Math.max(at.tries ?? 0, d.tries ?? 0);
  at.after = Math.max(at.after ?? 0, d.after ?? 0);
}

export interface Batch {
  day: string;
  appVersion?: string;
  sessions: number;
  consent: { usageAnalytics: true; isEnabled: true };
  screens: {
    screen: string;
    rageTaps: number;
    deadTaps: number;
    backAndForth: number;
    sessions: number;
    elements?: { id: string; rageTaps: number; deadTaps: number }[];
  }[];
}

/**
 * A day's batch (the API's SdkStuckSignalBatch), or null when it has nothing to send:
 * counts and identifiers only, no field the spec doesn't list. Its `sessions` is never fewer than
 * a screen's (the server refuses that). Each screen's top MAX_ELEMENTS_SENT elements by taps; within
 * MAX_BODY_BYTES (elements, then the quietest screens, are left out first).
 */
export function batchOf(d: DayCounts): Batch | null {
  const activity = (c: ScreenCounts): number => c.r + c.d + c.b;
  let screens = Object.entries(d.s)
    // A screen or element the server would refuse (a store edited by hand) is left out alone.
    .filter(([name, c]) => screenOk(name) && (c.n > 0 || activity(c) > 0))
    .sort((a, b) => activity(b[1]) - activity(a[1]) || b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_SCREENS)
    .map(([screen, c]) => {
      const elements = Object.entries(c.e)
        .filter(([id, [r, dd]]) => elementIdOk(id) && r + dd > 0)
        .sort((a, b) => b[1][0] + b[1][1] - (a[1][0] + a[1][1]) || (a[0] < b[0] ? -1 : 1))
        .slice(0, MAX_ELEMENTS_SENT)
        .map(([id, [r, dd]]) => ({ id, rageTaps: r, deadTaps: dd }));
      return { screen, rageTaps: c.r, deadTaps: c.d, backAndForth: c.b, sessions: c.n, ...(elements.length ? { elements } : {}) };
    });
  if (screens.length === 0) return null;
  const make = (): Batch => ({
    day: d.day,
    ...(d.ver ? { appVersion: d.ver } : {}),
    sessions: Math.min(MAX_COUNT, Math.max(d.n, ...screens.map((s) => s.sessions))),
    consent: { usageAnalytics: true, isEnabled: true },
    screens,
  });
  let batch = make();
  const size = (b: Batch): number => new TextEncoder().encode(JSON.stringify(b)).length;
  // Too large: the quietest screens' elements go first, then the quietest screens.
  for (let i = screens.length - 1; i >= 0 && size(batch) > MAX_BODY_BYTES; i--) {
    const s = screens[i];
    if (s && 'elements' in s) {
      const { elements: _, ...rest } = s;
      screens[i] = rest;
      batch = make();
    }
  }
  while (screens.length > 1 && size(batch) > MAX_BODY_BYTES) {
    screens = screens.slice(0, -1);
    batch = make();
  }
  return batch;
}
