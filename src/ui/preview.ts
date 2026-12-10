// Hovering a pin shows its whole thread in the dark card (pin-card.ts). The pointer rests on the
// pin for REST_MS first (focus shows it at once); the card stays while the pointer is on the pin or
// on the card, with GRACE_MS to cross the gap between them; a click on the card opens the thread.
//
// The data: the thread's own request (GET /v1/sdk/feedback/{id}/thread), one at a time, aborted
// when the card goes; each pin's answer kept CACHE_MS (at most MAX_CACHED pins), and dropped after
// you reply, react, edit or delete. The pin list's first comment shows at once while the rest loads;
// a failure keeps it, quietly. Every step catches its own errors: nothing reaches the page, and
// pintiv's own error goes to diagnostics.ts.
import type { PintivEvent, PintivEventProperties } from '../shared/types.ts';
import type { Pin, Thread } from './api.ts';
import { fail, guard, settle } from './diagnostics.ts';

export const REST_MS = 150;
export const GRACE_MS = 100;
export const CACHE_MS = 60_000;
export const MAX_CACHED = 50;

type Loaded = { ok: true; value: Thread } | { ok: false };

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
  private card: (Shown & { pin: Pin; reported: boolean }) | null = null;
  private rest = 0;
  private grace = 0;
  private req: AbortController | null = null;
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
    const card = { el, pinId: pin.id, badge, pin, reported: false };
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

  /** The card goes (a load on its way is dropped). */
  close(): void {
    clearTimeout(this.rest);
    clearTimeout(this.grace);
    this.req?.abort();
    this.req = null;
    const c = this.card;
    if (!c) return;
    this.card = null;
    // Gone before the thread came: it showed the first comment only.
    if (!c.reported) this.report(c, 1, false);
    c.el.remove();
    c.badge.removeAttribute('aria-describedby');
  }

  /** You replied, reacted, edited or deleted: the kept copy of that pin's thread is stale. */
  drop(pinId: string): void {
    this.cache.delete(this.key(pinId));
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

  private fetch(card: Shown & { pin: Pin; reported: boolean }): void {
    this.req?.abort();
    const ctrl = new AbortController();
    this.req = ctrl;
    const key = this.key(card.pinId);
    let p: Promise<Loaded>;
    try {
      p = this.d.load(card.pinId, ctrl.signal);
    } catch {
      p = Promise.resolve({ ok: false });
    }
    // A failed load is quiet (the .catch below); only an error of pintiv's own goes on.
    settle('pins', p
      .then((r) => {
        if (ctrl.signal.aborted || this.dead) return;
        if (this.req === ctrl) this.req = null;
        if (!r.ok) {
          // Quietly: the first comment stays.
          if (this.card === card) this.report(card, 1, false);
          return;
        }
        this.cache.set(key, { thread: r.value, at: this.now() });
        while (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value ?? '');
        if (this.card !== card) return;
        quiet(() => {
          // The whole card again (the status may have changed), placed again for its new height.
          card.el.replaceChildren(...Array.from(this.d.build(card.pin, r.value).childNodes));
          this.d.place(card.el, card.badge);
        });
        this.report(card, r.value.replies.length + 1, true);
      })
      .catch(() => {
        if (this.card === card && !ctrl.signal.aborted) this.report(card, 1, false);
      }));
  }
}
