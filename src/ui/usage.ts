// Anonymous counts of pintiv's own feedback flow, sent to pintiv (POST /v1/sdk/events), so pintiv
// can see where people stop and how long each step takes. Every event the site's `onEvent` gets is
// queued here too (the page-load part hands each one over, see UsageLink), with only the
// properties the API lists for it, and, while feedback is open, `msSinceOpen`, `entry` and
// `screenCountBucket`; `closed` also says the `step` feedback was left at. Never text, screen
// names, page URLs, selectors, user IDs or the site's identity token: the request carries the
// config request's headers without the token (the key, the install ID, the platform, the version).
//
// - Batched: a send runs FLUSH_MS after the first event waits, and again while events wait; when
//   feedback closes and on `pagehide` (or the tab hiding) at once. At most MAX_BATCH a request.
// - Bounded: at most MAX_QUEUED events wait, in memory only; past that the oldest go.
// - Failures: no answer, 408, 429 or 5xx is tried once more (after RETRY_MS, or a Retry-After of up
//   to MAX_RETRY_AFTER_S), then dropped; any other answer drops the batch. A longer Retry-After
//   pauses every send until then (MAX_PAUSE_MS at most). Nothing is tried while the browser says
//   it's offline: the events wait (bounded) for the `online` event.
// - Within the API's limits (120 requests an hour per install): at most MAX_REQUESTS_PER_HOUR from
//   one page, retries included; past it the events wait (bounded) for the next free slot.
// - Off: `usageAnalytics: false`, `isEnabled` false, feedback turned off for the project or the
//   site's domain refused: nothing is queued and what waits is dropped. reset() drops what waits
//   (the counts of a feedback it closes too), and a send under way then isn't retried; the end of
//   work begun before it (a send finishing) isn't counted (quietly()).
// Nothing here throws.
import type { Entry, PintivEvent, PintivEventProperties, UsageLink } from '../shared/types.ts';

export const MAX_QUEUED = 100;
/** The API's most events in one request. */
export const MAX_BATCH = 50;
export const FLUSH_MS = 10_000;
/** Half the API's per-install allowance, as the config requests' bound. */
export const MAX_REQUESTS_PER_HOUR = 60;
export const RETRY_MS = 2_000;
/** The longest Retry-After the one retry waits for; past it the batch is dropped and sends pause. */
export const MAX_RETRY_AFTER_S = 30;
export const MAX_PAUSE_MS = 3_600_000;
/** Under the API's 64 KB body, and under the browser's 64 KB for keepalive requests. */
export const MAX_BODY_BYTES = 60 * 1024;
/** The spec's largest `msSinceOpen` (a year). */
const MAX_MS = 31_536_000_000;

/** Where the flow was when feedback closed (the spec's SDK_STEPS). */
export type UsageStep = 'chooser' | 'pin' | 'comment' | 'draw' | 'sending';

/** What the open feedback is at: its step, and the screens it covers so far (screenshots). */
export interface UsageFlow {
  step: UsageStep;
  screens: number;
}

/** One event as POST /v1/sdk/events takes it (the spec's SdkAnalyticsEvent). */
export interface UsageEvent {
  event: PintivEvent;
  props?: Record<string, string | number | boolean>;
  sentAt: string;
}

/**
 * Each event's own properties (the spec's SdkAnalyticsEvent, camelCase), space-separated. An event
 * not listed has none of its own. Anything else an event carries is left out.
 */
export const OWN_PROPS: Readonly<Partial<Record<PintivEvent, string>>> = {
  pinsShown: 'count anchored byScroll byScreen offscreen',
  pinsScopeChanged: 'scope from',
  pinsFiltersApplied: 'count from',
  pinModeToolPicked: 'tool',
  pinModeColorChanged: 'kind',
  pinModeScrolled: 'axis',
  pinMoved: 'when by',
  pinUpvoted: 'from',
  pinUnupvoted: 'from',
  drawToolUsed: 'tool',
  similarShown: 'count',
  outboxSent: 'count',
  savedReportSent: 'waitSeconds',
  savedReportExpired: 'reason',
  commentSent: 'charsBucket screenshot imagesCount drew updates',
  reactionAdded: 'emoji on from',
  reactionRemoved: 'emoji on from',
  emojiPickerOpened: 'on',
  emojiSearched: 'count',
  threadOpened: 'from',
  imageAttached: 'source count',
  commentsToggled: 'state via',
  pinPreviewShown: 'comments loaded',
  updatesBellToggled: 'on',
  stuckSignalsSent: 'count',
  stuckSignalsDropped: 'reason',
  sandboxSampleOpened: 'sample',
  pintivButtonMoved: 'side by',
  reporterAskAnswered: 'answer',
  reporterAskAreaHidden: 'count',
  sheetSwipedDown: 'sheet',
  reportStarted: 'on',
  feedbackReported: 'on reason',
  reportUndone: 'on',
  reportFailed: 'on',
  hiddenPeopleShown: 'count',
  hiddenPeopleOpened: 'count',
};

/**
 * The spec's `entry` for the web's (`open()`, `feedback()` with no valid placement and the button are
 * the spec's `button`; a named one is `placement`, never the name).
 */
const ENTRY: Record<Entry, string> = { open: 'button', placement: 'placement', pin_here: 'pin_here', point_out: 'point_out' };

/** The screens a feedback covers, as the spec's bucket. */
export function screenBucket(n: number): string {
  return n < 1 ? '0' : n < 2 ? '1' : n < 4 ? '2-3' : n < 11 ? '4-10' : '11+';
}

/** What a send's answer means: done, dropped, tried again after `ms`, or dropped with sends paused `ms`. */
export type Outcome = { k: 'done' } | { k: 'drop' } | { k: 'retry'; ms: number } | { k: 'pause'; ms: number };

/** A send's answer (null: none, the request failed), as an Outcome. */
export function decide(status: number | null, retryAfter: string | null): Outcome {
  if (status !== null && status >= 200 && status < 300) return { k: 'done' };
  if (status !== null && status !== 408 && status !== 429 && status < 500) return { k: 'drop' };
  const asked = retryAfterSeconds(retryAfter);
  if (asked === null) return { k: 'retry', ms: RETRY_MS };
  if (asked <= MAX_RETRY_AFTER_S) return { k: 'retry', ms: Math.max(RETRY_MS, asked * 1000) };
  return { k: 'pause', ms: Math.min(asked * 1000, MAX_PAUSE_MS) };
}

/** Retry-After as whole seconds (a number of seconds, or an HTTP date), or null. */
function retryAfterSeconds(v: string | null): number | null {
  if (!v) return null;
  if (/^\d{1,10}$/.test(v.trim())) return Number(v.trim());
  const at = Date.parse(v);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

export interface UsageDeps {
  /** A monotonic clock, in ms. */
  now(): number;
  /** The flow's step and screens while feedback is open; null when it isn't. */
  flow(): UsageFlow | null;
  /** Calls `leaving` on pagehide (and the tab hiding), `online` on the online event (the page's, by default). */
  listen?(leaving: () => void, online: () => void): void;
}

/** The page's listeners: pagehide and the tab hiding send what waits; `online` too. */
function listenToPage(leaving: () => void, online: () => void): void {
  addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leaving();
  });
  addEventListener('online', online);
}

/**
 * The page's sender. One per page (usage() below); tests make their own. Every member is cheap on
 * the main thread: a few lookups, a JSON body at send time, and fetch.
 */
export class UsageSender {
  queue: UsageEvent[] = [];
  private link: UsageLink | null = null;
  private readonly d: UsageDeps;
  /** The open feedback: how it was opened and when (`now()`). Null when closed. */
  private open: { entry: string; at: number } | null = null;
  /** The step and screens feedback closed at (set by the UI as it closes, read by `closed`). */
  private closing: UsageFlow | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** A request (with its retry) is under way; another send waits for it. */
  private sending = false;
  private again = false;
  /** Bumped by reset() and by turning off: a send under way isn't retried. */
  private gen = 0;
  /** When each request of the last hour went (now()). */
  private times: number[] = [];
  private pausedUntil = 0;
  private listening = false;

  constructor(deps: UsageDeps) {
    this.d = deps;
  }

  /** The events the site's onEvent got since the last call (`link.early`, handed over by the page-load part). */
  track(link: UsageLink): void {
    try {
      this.link = link;
      this.listen();
      for (const [e, p] of link.early.splice(0)) this.add(link, e, p);
    } catch {
      // counts are never worth an error
    }
  }

  /** Feedback is closing: the step and screens it was at, for its `closed`. */
  closed(flow: UsageFlow | null): void {
    this.closing = flow;
  }

  /** reset(): what waits is dropped, and a send under way isn't retried. */
  reset(): void {
    this.queue = [];
    this.gen++;
    this.open = null;
    this.closing = null;
  }

  private add(link: UsageLink, event: PintivEvent, props?: PintivEventProperties): void {
    if (!this.on(link) || quiet) return;
    const now = this.d.now();
    if (event === 'opened') {
      this.open = { entry: ENTRY[props?.entry ?? 'open'] ?? 'other', at: now };
      this.closing = null;
    }
    const out: Record<string, string | number | boolean> = {};
    for (const k of OWN_PROPS[event]?.split(' ') ?? []) {
      const v = (props as Record<string, unknown> | undefined)?.[k];
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    }
    const open = this.open;
    if (open) {
      const flow = (event === 'closed' ? this.closing : null) ?? safeFlow(this.d);
      const ms = Math.round(now - open.at);
      out.msSinceOpen = Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_MS) : 0;
      out.entry = open.entry;
      out.screenCountBucket = screenBucket(flow?.screens ?? 0);
      if (event === 'closed') out.step = flow?.step ?? 'pin';
    }
    this.queue.push({ event, ...(Object.keys(out).length ? { props: out } : {}), sentAt: new Date().toISOString() });
    if (this.queue.length > MAX_QUEUED) this.queue.splice(0, this.queue.length - MAX_QUEUED);
    if (event === 'closed') {
      this.open = null;
      this.closing = null;
      // At once, but after the call that closed it: a reset() that closed it drops these first
      // (they're the previous person's, and would go with the next install ID).
      queueMicrotask(() => this.flush());
    } else this.schedule(FLUSH_MS);
  }

  private on(link: UsageLink | null): boolean {
    let on = false;
    try {
      on = !!link?.on();
    } catch {
      // off
    }
    if (!on) {
      this.queue = [];
      this.gen++;
      // The open flow ends too: its `closed` may have been dropped while off.
      this.open = null;
      this.closing = null;
    }
    return on;
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    (this.d.listen ?? listenToPage)(
      () => this.flush(true),
      () => this.flush(),
    );
  }

  private schedule(ms: number): void {
    if (this.timer !== null || !this.queue.length) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, ms);
  }

  /** How long until a request may go (the pause, or the hour's allowance), or 0. */
  private wait(now: number): number {
    this.times = this.times.filter((t) => now - t < 3_600_000 && t <= now);
    if (this.pausedUntil > now) return this.pausedUntil - now;
    if (this.times.length < MAX_REQUESTS_PER_HOUR) return 0;
    return Math.max(1000, 3_600_000 - (now - (this.times[0] ?? now)));
  }

  /**
   * Sends what waits: one batch, then the next FLUSH_MS later. `leaving` (pagehide, the tab
   * hiding): every batch the hour allows at once, as keepalive requests, with no retry.
   */
  flush(leaving = false): void {
    try {
      const link = this.link;
      if (!this.queue.length || !link || !this.on(link)) return;
      if (offline()) return;
      if (this.sending && !leaving) {
        this.again = true;
        return;
      }
      do {
        const now = this.d.now();
        const wait = this.wait(now);
        if (wait > 0) {
          this.schedule(wait);
          return;
        }
        const batch = this.take();
        if (!batch.length) return;
        this.times.push(now);
        void this.send(link, batch, leaving);
      } while (leaving && this.queue.length);
    } catch {
      // dropped
    }
  }

  /** Up to MAX_BATCH of the oldest, kept under MAX_BODY_BYTES (an event that alone is larger is dropped). */
  private take(): UsageEvent[] {
    const batch = this.queue.splice(0, MAX_BATCH);
    while (batch.length && body(batch).length > MAX_BODY_BYTES) {
      if (batch.length === 1) return [];
      this.queue.unshift(...batch.splice(Math.ceil(batch.length / 2)));
    }
    return batch;
  }

  private async send(link: UsageLink, batch: UsageEvent[], leaving: boolean): Promise<void> {
    const gen = this.gen;
    if (!leaving) this.sending = true;
    try {
      // The config request's headers, read now (a reset() since the batch was taken has
      // bumped `gen`, and its install ID never carries the previous one's counts).
      const headers = { ...link.headers(), 'Content-Type': 'application/json' };
      const req: RequestInit = { method: 'POST', headers, body: body(batch), credentials: 'omit', keepalive: true };
      for (let attempt = 0; attempt < 2; attempt++) {
        // A reset() since, or counts turned off (usageAnalytics, isEnabled, the domain refused): no retry.
        if (gen !== this.gen || (attempt && !this.on(link))) return;
        if (attempt) this.times.push(this.d.now());
        let status: number | null = null;
        let retryAfter: string | null = null;
        try {
          const res = await fetch(`${link.base()}/v1/sdk/events`, req);
          status = res.status;
          retryAfter = res.headers.get('retry-after');
          if (status === 403) {
            const b = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
            if (b?.error?.code === 'origin_not_allowed') link.originRefused();
          }
        } catch {
          // no answer
        }
        const o = decide(status, retryAfter);
        if (o.k === 'pause') this.pausedUntil = Math.max(this.pausedUntil, this.d.now() + o.ms);
        if (o.k !== 'retry' || attempt || leaving) return;
        await new Promise((r) => setTimeout(r, o.ms));
        if (gen !== this.gen) return;
        // Offline now, or past the hour's allowance: the batch waits (bounded) with the rest, for
        // the online event or the next free slot, rather than being lost.
        if (offline() || this.wait(this.d.now()) > 0) {
          this.queue.unshift(...batch);
          if (this.queue.length > MAX_QUEUED) this.queue.splice(0, this.queue.length - MAX_QUEUED);
          return;
        }
      }
    } catch {
      // dropped
    } finally {
      if (!leaving) {
        this.sending = false;
        const again = this.again;
        this.again = false;
        if (again) this.flush();
        else this.schedule(FLUSH_MS);
      }
    }
  }
}

const body = (batch: UsageEvent[]): string => JSON.stringify({ events: batch });

/** The browser says it's offline. */
const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Set while quietly() runs. */
let quiet = 0;

/**
 * Runs `fn` (an emit) with pintiv's counts off: the site's onEvent still gets the event, the counts
 * don't. For the end of work a reset() cut short (a send begun before it): the previous person's,
 * which would otherwise go with the next install ID.
 */
export function quietly(fn: () => void): void {
  quiet++;
  try {
    fn();
  } finally {
    quiet--;
  }
}

function safeFlow(d: UsageDeps): UsageFlow | null {
  try {
    return d.flow();
  } catch {
    return null;
  }
}

let sender: UsageSender | null = null;

/** The page's one sender, made on the first event. */
export function usage(flow: () => UsageFlow | null): UsageSender {
  sender ??= new UsageSender({ now: () => performance.now(), flow });
  return sender;
}

/** The page's sender if one was made (reset() before any event makes none). */
export const usageIfAny = (): UsageSender | null => sender;
