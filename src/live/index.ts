// The change signal: a change made in the dashboard reaches an open page within seconds
// (GET /v1/sdk/config/changes, a long poll, following the API's client rules for it).
//
// Its own chunk (pintiv-live.js beside pintiv.js; ui-live.js in the npm build), loaded by the
// page-load part only once a config says `configChanges.enabled: true` (src/core/pintiv.ts), which
// then calls start() with every config fetched.
//
// One request held per browser, however many tabs: the tabs of a site share an install ID, so only
// the tab holding the Web Lock named `pintiv-config-changes` and the project key waits, and tells
// the others on a BroadcastChannel of the same name; each visible tab then asks for its own config
// (If-None-Match: a 304 keeps it). Only while the page is visible: a hidden tab cancels its request
// and lets the lock go (a visible tab takes it), and asks for nothing until it's visible again; the
// page-load part then asks for the config and calls start(), which waits again with its version.
// A browser without Web Locks or BroadcastChannel doesn't wait (its refetches still bring changes).
//
// The waits: after `changed: false`, a random 0 to 1 s; after a failure, full jitter on a backoff
// from 1 s doubling to 60 s (reset by the next 200). `changed: true`: the config is asked for again,
// and until that succeeds (200 or 304) nothing waits; it's tried again after its Retry-After, else
// the backoff. `enabled: false`, a 401, a 403 or a 429: no waiting until the next config fetched (and
// not before a 429's Retry-After). Each request times out after 60 s. Nothing here throws into the
// page: every way in catches and drops what goes wrong.
import type { LiveLink } from '../shared/types.ts';

/** The lock's and the channel's name, before the project key. */
export const LIVE_NAME = 'pintiv-config-changes';
/** A held request that hasn't answered by then is dropped (and counts as a failure). */
export const WAIT_TIMEOUT_MS = 60_000;
/** The backoff after a failure: full jitter on 1 s doubling to at most 60 s. */
export const BACKOFF_FIRST_MS = 1_000;
export const BACKOFF_MAX_MS = 60_000;
/** After `changed: false`: a random wait up to this before the next request. */
export const AGAIN_MS = 1_000;
/** A return to the tab asks for the config at most this often (a change's refetch doesn't wait). */
export const RETURN_GAP_MS = 5_000;
/** The spec's form of `configVersion` (and so of `since`). */
const VERSION = /^\d{1,18}\.\d{1,18}$/;

let link: LiveLink | null = null;
let channel: BroadcastChannel | null = null;
/** Ends what runs while visible: the lock (asked for or held), its request, a refetch's retries. */
let run: AbortController | null = null;
/** Ends only the held request (the config in use moved on: the next one waits with its version). */
let req: AbortController | null = null;
/** The version the held request waits with. */
let since: string | null = null;
/** Ends a refetch a tab that isn't waiting started for another tab's change (page hidden, stopped). */
let hiddenEnds: AbortController | null = null;
/** Set by `enabled: false`, 401, 403 or 429: the config in use then; a config fetched since lifts it. */
let halted: unknown = null;
/**
 * The ETag of the config `tagged` (sent as If-None-Match only while that config is the one in use,
 * for the same person: `whose`, the identity token and the install ID it was asked with). An answer
 * holds per-person parts, so another person (identify(), reset()) never sends it.
 */
let etag: string | null = null;
let tagged: unknown = null;
let whose = '';
/** A 429's Retry-After: no request before then (ms since the epoch). */
let notBefore = 0;
/** A refetch after a change under way in this tab (a second change shares it). */
let refreshing: Promise<void> | null = null;
/** When a return to the tab last asked for the config. */
let returnedAt = -Infinity;

const visible = (): boolean => document.visibilityState === 'visible';

/** The version to wait with, when this tab may wait at all; else null. */
function version(): string | null {
  const l = link;
  if (!l || !l.may() || !visible() || halted) return null;
  const cfg = l.cfg();
  const v = cfg?.configVersion;
  return (cfg?.configChanges as { enabled?: unknown } | null | undefined)?.enabled === true && typeof v === 'string' && VERSION.test(v) ? v : null;
}

/** `ms`, or until `signal` aborts. */
const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    if (signal.aborted) return done();
    const t = setTimeout(end, ms);
    function end(): void {
      clearTimeout(t);
      signal.removeEventListener('abort', end);
      done();
    }
    signal.addEventListener('abort', end);
  });

/** Full jitter: a random wait between 0 and the `n`th backoff (1 s doubling, at most 60 s). */
export const backoff = (n: number): number => Math.random() * Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** Math.min(n, 16));

/** A Retry-After in seconds, as ms; null when absent or not a positive number. */
export function retryAfter(res: Response | null): number | null {
  const s = Number(res?.headers.get('Retry-After') ?? NaN);
  return s > 0 && s < 86_400 ? s * 1000 : null;
}

/** Whether the config in use lets this tab wait (or ask on a change) at all. */
const on = (): boolean => {
  const cfg = link?.cfg();
  return !!link?.may() && (cfg?.configChanges as { enabled?: unknown } | null | undefined)?.enabled === true;
};

/** Who asks now: the identity token the config was asked with, now's token and install ID. */
const who = (): string => {
  const h = link?.auth();
  return JSON.stringify([link?.cfg()?.updatesFor ?? null, h?.Authorization ?? null, h?.['X-Install-Id']]);
};

/**
 * Keeps the ETag of the config in use, when the newest answer is the one it came from (a 200) and
 * it was asked for with the token in use now (a config asked for before a reset() has no
 * `updatesFor`, one before an identify() another token: not this person's answer).
 */
function note(): void {
  const cfg = link?.cfg();
  const res = link?.res();
  const auth = link?.auth().Authorization ?? null;
  if (cfg && cfg !== tagged && res?.ok) [etag, tagged, whose] = [cfg.updatesFor !== undefined && (cfg.updatesFor ?? null) === (auth?.slice(7) ?? null) ? res.headers.get('ETag') : null, cfg, who()];
}

/** If-None-Match with the ETag of the config in use, for this person only. */
const ifNoneMatch = (): Record<string, string> => (etag && link?.cfg() === tagged && who() === whose ? { 'If-None-Match': etag } : {});

/** Stops waiting until a config is fetched after now (and, `ms`, not before then). */
function halt(ms = 0): void {
  halted = link?.cfg() ?? {};
  notBefore = Math.max(notBefore, Date.now() + ms);
  stop();
}

/** Everything that runs while visible ends: the request, the lock (a visible tab takes it), a refetch. */
function stop(): void {
  run?.abort();
  hiddenEnds?.abort();
  run = hiddenEnds = null;
  req = null;
  since = null;
}

/**
 * The config, asked for again (with If-None-Match: a 304 keeps it) after a change (this tab's, or
 * another's on the channel) or on the tab's return, until it succeeds (200 or 304): after its
 * Retry-After, else the backoff. A config fetched lifts a halt. After a change (`stale`), a version
 * that didn't move (a 304, or an API task that hasn't heard yet) waits the backoff too before the
 * next request, so two answers that disagree can't make a loop.
 */
function refresh(signal: AbortSignal, stale?: { n: number }): Promise<void> {
  refreshing ??= (async () => {
    // A hidden tab stops here: it asks again when it's visible.
    // Nor while it may not (the domain refused, isEnabled off, pintiv failed).
    for (let n = 0; !signal.aborted && visible() && link?.may(); n++) {
      const l = link;
      const cfg = l.cfg();
      const was = l.res();
      // Hidden meanwhile: the lock goes at once (the request goes on in the page-load part, bounded by its time-out).
      await Promise.race([l.refetch(ifNoneMatch()), sleep(WAIT_TIMEOUT_MS, signal)]);
      // No new answer: no network, a time-out, or this page's hourly bound.
      const res = l.res() === was ? null : l.res();
      if (signal.aborted) return;
      if (res && (res.ok || res.status === 304)) {
        note();
        halted = null;
        if (!stale) return;
        if (link?.cfg()?.configVersion === cfg?.configVersion) await sleep(backoff(stale.n++), signal);
        else stale.n = 0;
        return;
      }
      await sleep(retryAfter(res) ?? backoff(n), signal);
    }
  })().finally(() => (refreshing = null));
  return refreshing;
}

/** Holds the lock: one request at a time, with the waits above, while this tab may wait. */
async function hold(signal: AbortSignal): Promise<void> {
  let fails = 0;
  const stale = { n: 0 };
  for (;;) {
    const l = link;
    const v = version();
    if (signal.aborted || !l || !v) return;
    if (Date.now() < notBefore) {
      await sleep(notBefore - Date.now(), signal);
      continue;
    }
    const c = (req = new AbortController());
    const end = (): void => c.abort();
    signal.addEventListener('abort', end);
    const timer = setTimeout(end, WAIT_TIMEOUT_MS);
    since = v;
    let res: Response | null = null;
    let body = null as { enabled?: unknown; changed?: unknown } | null;
    try {
      res = await fetch(`${l.base()}/v1/sdk/config/changes?since=${encodeURIComponent(v)}`, {
        headers: l.headers(),
        credentials: 'omit',
        cache: 'no-store',
        signal: c.signal,
      });
      if (res.ok) body = (await res.json()) as typeof body;
    } catch {
      // no network, a time-out, or cancelled
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', end);
      if (req === c) req = null;
    }
    if (signal.aborted) return;
    // Cancelled because the config in use moved on (not a time-out): wait again with its version at once.
    if (c.signal.aborted && !res && since !== version()) continue;
    if (res?.status === 429) return halt(retryAfter(res) ?? 0);
    if (res?.status === 401 || res?.status === 403) return halt();
    if (!body || typeof body.changed !== 'boolean') {
      await sleep(backoff(fails++), signal);
      continue;
    }
    fails = 0;
    if (body.enabled === false) return halt();
    if (body.changed) {
      safe(() => channel?.postMessage('changed'));
      await refresh(signal, stale);
    } else {
      stale.n = 0;
      await sleep(Math.random() * AGAIN_MS, signal);
    }
  }
}

function safe(fn: () => unknown): void {
  try {
    fn();
  } catch {
    // dropped: pintiv never throws into the page
  }
}

/** Waits (asks for the lock) when it may and isn't already; stops when it may not. */
function check(): void {
  const v = version();
  if (!v) return stop();
  if (run) {
    // The config in use moved on (an open's or a return's fetch): the held request waits with the new version.
    if (since && since !== v) req?.abort();
    return;
  }
  const r = (run = new AbortController());
  const key = link?.headers()['X-Project-Key'] ?? '';
  void navigator.locks
    .request(`${LIVE_NAME}:${key}`, { signal: r.signal }, () => hold(r.signal))
    .catch(() => undefined)
    .then(() => {
      // The hold ended by itself (halted, or nothing to wait with): the next start() may wait again.
      if (run === r) stop();
    });
}

/** Asks for the config while visible, with what ends on hidden (or the hold's own signal). */
const ask = (): Promise<void> => refresh((run ?? (hiddenEnds ??= new AbortController())).signal).catch(() => undefined);

/** Back in front: asks for the config (at most every RETURN_GAP_MS), then waits again with it. */
function returned(): void {
  const now = Date.now();
  const asked = now - returnedAt >= RETURN_GAP_MS;
  if (asked) returnedAt = now;
  void (asked ? ask() : Promise.resolve()).then(() => safe(check));
}

/** Set up once: the channel (another tab heard a change) and the page hidden. */
function setUp(key: string): boolean {
  if (channel) return true;
  if (typeof BroadcastChannel !== 'function' || typeof navigator.locks?.request !== 'function') return false;
  channel = new BroadcastChannel(`${LIVE_NAME}:${key}`);
  // A tab that isn't waiting asks now (a hidden one asks when it's visible again).
  channel.onmessage = () => safe(() => void (visible() && on() && ask()));
  // Hidden: everything stops (a visible tab takes the lock). Back: the config is asked for, then
  // the wait starts again with it.
  document.addEventListener('visibilitychange', () => safe(() => (visible() ? on() && returned() : stop())));
  return true;
}

/**
 * A config was fetched (or applied from the page's copy), or isEnabled changed: waits with the
 * config in use when it may, else stops. A config fetched after a halt lifts it.
 */
export function start(l: LiveLink): void {
  safe(() => {
    link = l;
    if (!setUp(l.headers()['X-Project-Key'] ?? '')) return;
    note();
    // A config fetched since the halt (a new one is applied) lifts it.
    if (halted && l.cfg() !== halted) halted = null;
    check();
  });
}
