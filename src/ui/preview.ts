// Hovering a pin shows its whole thread in the dark card (pin-card.ts). The pointer rests on the
// pin for REST_MS first (focus shows it at once); the card stays while the pointer is on the pin or
// on the card, with GRACE_MS to cross the gap between them; a click on the card opens the thread.
//
// The data: the thread's own request (GET /v1/sdk/feedback/{id}/thread), one per pin at a time,
// shared by the card, the thread a click opens (request()) and the fetches ahead (prefetch(): the
// first pins on screen when pin mode opens, MAX_LOADS at most at once); stopped once nobody waits
// for it (the card went, the thread closed); each pin's answer kept
// CACHE_MS (at most MAX_CACHED pins), and dropped after you reply, react, edit or delete. The pin
// list's first comment shows at once while the rest loads, with no loading text; a failure keeps it,
// quietly. Every step catches its own errors: nothing reaches the page, and pintiv's own error goes
// to diagnostics.ts.
import type { PintivEvent, PintivEventProperties } from '../shared/types.ts';
import type { Pin, Thread } from './api.ts';
import { fail, guard, settle } from './diagnostics.ts';

export const REST_MS = 150;
export const GRACE_MS = 100;
export const CACHE_MS = 60_000;
export const MAX_CACHED = 50;
/** Threads fetched ahead on their way at once, at most (the card's and a thread's own stop when they go). */
export const MAX_LOADS = 4;


type Loaded = { ok: true; value: Thread } | { ok: false };
interface Load {
  p: Promise<Loaded>;
  ctrl: AbortController;
  waiters: number;
  keep: boolean;
  stale: boolean;
}

export interface PreviewDeps {
  /** Where the card is drawn (pintiv's layer). */
  layer: HTMLElement;
  /** The card for a pin, with its thread when it's in (pinCard()). */
  build(pin: Pin, thread: Thread | null): HTMLElement;
  /** Beside the pin's badge. */
  place(card: HTMLElement, badge: HTMLElement): void;
  /** The thread's request (api.thread()). */
  load(pinId: string, signal: AbortSignal): Promise<Loaded>;
  /** Whether the pin is on the server yet (a pin still sending has no thread to ask for). */
  loadable(pin: Pin): boolean;
  /** A click on the card: the pin's thread opens, as a click on the pin does. */
  open(pin: Pin): void;
  emit(event: PintivEvent, properties?: PintivEventProperties): void;
  /** Who's asking (the install and the identity): kept copies are per scope. */
  scope?: () => string;
  now?: () => number;
}

export interface Shown {
  el: HTMLElement;
  pinId: string;
  badge: HTMLElement;
}

const quiet = (fn: () => void): void => {
  try {
    fn();
  } catch (err) {
    // never into the page: to diagnostics
    fail('pins', err);
  }
};

export class PinPreview {
  private readonly d: PreviewDeps;
  private readonly cache = new Map<string, { thread: Thread; at: number }>();
  /**
   * Each pin's request on its way (by key), shared by whoever waits for it: the card, a thread, a
   * fetch ahead (`keep`). Once nobody waits (the card went, the thread closed), it's stopped.
   * `stale`: you changed that thread since it was asked for, so its answer isn't kept.
   */
  private readonly loads = new Map<string, Load>();
  private card: (Shown & { pin: Pin; reported: boolean; ctrl: AbortController }) | null = null;
  private rest = 0;
  private grace = 0;
  private dead = false;

  constructor(deps: PreviewDeps) {
    this.d = deps;
  }

  /** The card showing now, if any. */
  get shown(): Shown | null {
    return this.card;
  }

  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  /** The pointer is on a pin (after REST_MS it shows), or focus is (at once). */
  enter(pin: Pin, badge: HTMLElement, how: 'pointer' | 'focus'): void {
    if (this.dead) return;
    clearTimeout(this.grace);
    clearTimeout(this.rest);
    if (this.card?.pinId === pin.id) return;
    if (how === 'focus') {
      this.show(pin, badge);
      return;
    }
    this.rest = window.setTimeout(() => quiet(() => this.show(pin, badge)), REST_MS);
  }

  /** The pointer left the pin or the card (or focus did): it goes after GRACE_MS unless it comes back. */
  leave(): void {
    clearTimeout(this.rest);
    clearTimeout(this.grace);
    if (!this.card) return;
    this.grace = window.setTimeout(() => quiet(() => this.close()), GRACE_MS);
  }

  /** Shows the card for `pin` now (a pin still sending shows its state). */
  show(pin: Pin, badge: HTMLElement): void {
    if (this.dead) return;
    clearTimeout(this.rest);
    clearTimeout(this.grace);
    if (this.card?.pinId === pin.id) return;
    this.close();
    const cached = this.fresh(pin.id);
    const el = this.d.build(pin, cached);
    this.d.layer.append(el);
    quiet(() => this.d.place(el, badge));
    badge.setAttribute('aria-describedby', el.id || 'pv-pin-card');
    const card = { el, pinId: pin.id, badge, pin, reported: false, ctrl: new AbortController() };
    this.card = card;
    this.d.emit('pinHovered');
    // The card takes the pointer: on it, it stays; off it, the grace starts. A click opens the thread.
    el.addEventListener('pointerenter', guard('pins', () => clearTimeout(this.grace)));
    el.addEventListener('pointerleave', guard('pins', () => this.leave()));
    el.addEventListener('click', guard('pins', (e: MouseEvent) => {
      e.stopPropagation();
      if (this.card !== card) return;
      this.close();
      this.d.open(pin);
    }));
    if (cached) this.report(card, cached.replies.length + 1, true);
    else if (this.d.loadable(pin)) this.fetch(card);
    // A pin still sending has no thread yet: its first comment is all there is.
    else this.report(card, 1, false);
  }

  /** The card goes (a load on its way goes on, for the cache and a thread opened from it). */
  close(): void {
    clearTimeout(this.rest);
    clearTimeout(this.grace);
    const c = this.card;
    if (!c) return;
    this.card = null;
    // Its request stops unless a thread (or a fetch ahead) waits for it too.
    c.ctrl.abort();
    // Gone before the thread came: it showed the first comment only.
    if (!c.reported) this.report(c, 1, false);
    c.el.remove();
    c.badge.removeAttribute('aria-describedby');
  }

  /** You replied, reacted, edited or deleted: the kept copy of that pin's thread is stale. */
  drop(pinId: string): void {
    const k = this.key(pinId);
    this.cache.delete(k);
    // One on its way was asked before the change: its answer isn't kept.
    const on = this.loads.get(k);
    if (on) {
      on.stale = true;
      this.loads.delete(k);
    }
  }

  private key(pinId: string): string {
    let scope = '';
    try {
      scope = this.d.scope?.() ?? '';
    } catch {
      // one scope then
    }
    return `${scope}\n${pinId}`;
  }

  /** Re-places the card beside its pin (the page scrolled). */
  follow(): void {
    const c = this.card;
    if (!c) return;
    if (!c.badge.isConnected || c.badge.hidden) this.close();
    else quiet(() => this.d.place(c.el, c.badge));
  }

  destroy(): void {
    this.close();
    this.dead = true;
    this.cache.clear();
    for (const l of this.loads.values()) l.ctrl.abort();
    this.loads.clear();
  }

  /** The kept copy of a pin's thread, when it's fresh (a thread opens with it at once). */
  cached(pinId: string): Thread | null {
    return this.fresh(pinId);
  }

  /**
   * A pin's thread: the request on its way for it when there is one, else a new one (kept when it
   * comes). `signal` ends this caller's wait; the request stops once nobody waits for it.
   */
  request(pinId: string, signal?: AbortSignal): Promise<Loaded> {
    const l = this.start(pinId, false);
    if (!l) return Promise.resolve({ ok: false });
    l.waiters++;
    return new Promise<Loaded>((resolve) => {
      let done = false;
      const end = (r: Loaded): void => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', stop);
        this.release(pinId, l);
        resolve(r);
      };
      const stop = (): void => end({ ok: false });
      if (signal?.aborted) return stop();
      signal?.addEventListener('abort', stop, { once: true });
      void l.p.then(end);
    });
  }

  /** Fetches a pin's thread ahead (into the cache), when it's on the server and not kept or on its way; MAX_LOADS at most at once. */
  prefetch(pin: Pin): void {
    if (this.dead) return;
    quiet(() => {
      if (!this.d.loadable(pin) || this.fresh(pin.id) || this.loads.has(this.key(pin.id))) return;
      this.start(pin.id, true);
    });
  }

  /** One waiter fewer: with none left (and not fetched ahead), the request stops (after this task's microtasks: a thread opened from the card's click takes it over first). */
  private release(pinId: string, l: Load): void {
    l.waiters = Math.max(0, l.waiters - 1);
    if (l.waiters > 0 || l.keep) return;
    void Promise.resolve().then(() => {
      if (l.waiters > 0 || l.keep) return;
      l.ctrl.abort();
      const k = this.key(pinId);
      if (this.loads.get(k) === l) this.loads.delete(k);
    });
  }

  /** The request for `pinId` (shared; never rejects); kept CACHE_MS once it comes. A fetch ahead (`ahead`) only below MAX_LOADS. */
  private start(pinId: string, ahead: boolean): Load | null {
    const key = this.key(pinId);
    const on = this.loads.get(key);
    if (on) {
      if (ahead) on.keep = true;
      return on;
    }
    if (this.dead || (ahead && this.loads.size >= MAX_LOADS)) return null;
    const ctrl = new AbortController();
    let p: Promise<Loaded>;
    try {
      p = this.d.load(pinId, ctrl.signal);
    } catch {
      p = Promise.resolve({ ok: false });
    }
    const l: Load = { p: Promise.resolve({ ok: false }), ctrl, waiters: 0, keep: ahead, stale: false };
    l.p = p
      .then(
        (r): Loaded => {
          if (r.ok && !this.dead && !l.stale && !ctrl.signal.aborted) {
            this.cache.set(key, { thread: r.value, at: this.now() });
            while (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value ?? '');
          }
          return r;
        },
        (): Loaded => ({ ok: false }),
      )
      .finally(() => {
        if (this.loads.get(key) === l) this.loads.delete(key);
      });
    this.loads.set(key, l);
    return l;
  }

  private fresh(pinId: string): Thread | null {
    const k = this.key(pinId);
    const hit = this.cache.get(k);
    if (!hit) return null;
    const age = this.now() - hit.at;
    if (age >= 0 && age < CACHE_MS) return hit.thread;
    this.cache.delete(k);
    return null;
  }

  private report(c: { reported: boolean }, comments: number, loaded: boolean): void {
    if (c.reported) return;
    c.reported = true;
    this.d.emit('pinPreviewShown', { comments, loaded });
  }

  private fetch(card: Shown & { pin: Pin; reported: boolean; ctrl: AbortController }): void {
    // The shared request: a click on the pin opens the thread with it (the card going doesn't stop it then).
    const p = this.request(card.pinId, card.ctrl.signal);
    // A failed load is quiet (the .catch below); only an error of pintiv's own goes on.
    settle('pins', p
      .then((r) => {
        if (this.dead || this.card !== card) return;
        if (!r.ok) {
          // Quietly: the first comment stays.
          this.report(card, 1, false);
          return;
        }
        quiet(() => {
          // The whole card again (the status may have changed), placed again for its new height.
          card.el.replaceChildren(...Array.from(this.d.build(card.pin, r.value).childNodes));
          this.d.place(card.el, card.badge);
        });
        this.report(card, r.value.replies.length + 1, true);
      })
      .catch(() => {
        if (this.card === card) this.report(card, 1, false);
      }));
    // A card closed before it came reports itself (close()).
  }
}
