// Unsent feedback, kept in this browser until the server has it: the meta, the screenshot
// JPEG, the person's own images (up to 3) and the Idempotency-Key, in IndexedDB, scoped to the project key, the API base and the
// install. At most 10 items and 20 MB, the oldest dropped first. An item is deleted once sent, when
// the server refuses it (it would refuse it again), on Discard and on reset(). The next page load
// sends what's waiting, with the same key, so the server never takes it twice.
//
// One sender per item: a tab sending an item holds a lease on it (localStorage, released on
// pagehide, expiring after LEASE_MS should the tab die), and one flusher at a time. Without
// IndexedDB (a private window, blocked storage) the items are kept in memory for this page only.
// Nothing here ever throws.
//
// The token is never kept. An item keeps whose it is (`who`): 'anon' when it was sent without an
// Authorization, else a one-way hash (SHA-256) of the project key and the signed-in user's ID (the
// identity token's `sub`), or 'unknown' when that can't be told. A kept item is sent again (a page
// load, Retry) anonymously when it was anonymous, with the CURRENT Authorization when the current
// identity's `who` is the item's, and otherwise not at all: it waits (no try counted) and ages out.
// It always goes with its own install ID. A 401 on a kept item isn't a refusal (the token may have
// expired): it stays. reset() (clear()) ends an epoch: what was being written or sent before it is
// never sent, nor kept, again. A later page load gives an item MAX_FLUSHES tries within MAX_AGE_MS,
// then drops it; items of a previous install (a reset in another tab) are deleted.
//
// Offline (as on iOS): a send that got no answer (a fetch that threw, a timeout), or
// 408, 429 or 5xx once its retries were spent, is SAVED (`savedAt`): it waits here, quietly, and
// is sent on the `online` event, when the tab comes back (visibilitychange to visible) and on a
// page load. A try that got no answer (or 429) isn't counted against MAX_FLUSHES; nothing is
// tried while the browser says it's offline. Every item is deleted unsent after MAX_AGE_MS. The
// four events (reportSavedOffline, savedReportSent, savedReportDiscarded, savedReportExpired) go
// through `useEmit`'s sink, counts and reasons only.
import type { FlushContext, FlushTrigger, PintivEvent, PintivEventProperties } from '../shared/types.ts';
import { hintKey, OUTBOX_DB, OUTBOX_HINT } from '../shared/outbox-keys.ts';
import { MAX_IMAGES } from './api.ts';
import { guard } from './diagnostics.ts';
import { refusedStatus, retryable, sendAnswer, sendSubmission, type SendResult } from './submit.ts';
import { quietly } from './usage.ts';

/** localStorage: `{ "<key>": until }`, the items (and the flusher) a tab is sending now. */
export const OUTBOX_LEASE = 'pintiv.outbox.lease';

export const MAX_ITEMS = 10;
export const MAX_BYTES = 20 * 1024 * 1024;
/** How long a lease holds when its tab didn't release it (3 tries of 30 s, and the waits between). */
export const LEASE_MS = 3 * 60_000;
/** How many page loads may try an item before it's dropped. */
export const MAX_FLUSHES = 5;
/** How long an item is kept at most (7 days). */
export const MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/**
 * The least time between two flushes started by the tab coming back (visibilitychange), and, after
 * a flush that ended with no connection (no answer, 408, 429, 5xx), by a page load too. After such
 * flushes it doubles each time, up to FLUSH_GAP_MAX_MS, so a server that keeps failing isn't sent
 * the same uploads on every return or on every page of a site. Kept in localStorage
 * (OUTBOX_FLUSHED), so a new page (and another tab) holds to it. The `online` event flushes at
 * once, but never within FLUSH_ONLINE_GAP_MS of the last flush when that one ended with no
 * connection (a connection that keeps dropping and coming back).
 */
export const FLUSH_GAP_MS = 30_000;
export const FLUSH_GAP_MAX_MS = 30 * 60_000;
export const FLUSH_ONLINE_GAP_MS = 10_000;
/** localStorage: `"<ms>:<streak>"`, when the last flush in this browser ended and the no-connection streak then. */
export const OUTBOX_FLUSHED = 'pintiv.outbox.flushed';
/**
 * localStorage: `{ "<key>": [ms, n] }`, the items whose last try got no connection (or a 401: the
 * sign-in ran out), when and how many times in a row. Each is paced on its own (FLUSH_GAP_MS doubling
 * with n, FLUSH_ONLINE_GAP_MS for `online`) and tried after the others, so one slow or failing item
 * never holds up the rest, nor is it tried on every page of a site. After a 401 the entry is
 * `[ms, n, mark]`, `mark` the refused sign-in's authMark(): once the site has signed the person in
 * again (another token, same person: keptHeaders), the item goes at the next flush, its pause or
 * not; with the same token it waits out its pause.
 */
export const OUTBOX_STALLED = 'pintiv.outbox.stalled';
/** The pause after an item's n-th try in a row that got no connection. */
const pauseAfter = (n: number): number => Math.min(FLUSH_GAP_MAX_MS, FLUSH_GAP_MS * 2 ** Math.min(Math.max(n - 1, 0), 10));
/**
 * How many tries in a row an item refused with a 401 may skip its pause for a new sign-in (another
 * token, same person): past them it waits out its pause whatever the token, so a server that
 * refuses every token (a wrong identity secret, say) isn't sent the item again on each new one.
 */
export const SIGNIN_SKIPS = 3;
/** A flush stops after this many items in a row got no connection (the connection is down). */
export const FLUSH_OFFLINE_RUN = 2;
const STORE = 'items';
/**
 * The key prefix of an answer to "Is this fixed for you?" (ui/fix-ask.ts): kept, capped and sent
 * later like a report, but never a report itself (not in My feedback's "Waiting to send", nor in
 * the saved-report counts or the sent pill).
 */
export const ANSWER_KEY = 'answer-';
const isAnswer = (key: string): boolean => key.startsWith(ANSWER_KEY);
/** `fn`'s value, or undefined when it throws (blocked storage, a bad stored value). */
const safe = <T>(fn: () => T): T | undefined => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};
const FLUSHER = '*flush';

export interface OutboxScope {
  projectKey: string;
  apiBase: string;
  installId: string;
}

export interface OutboxItem extends OutboxScope {
  /** The Idempotency-Key. */
  key: string;
  /** When it was kept first (ms). */
  created: number;
  meta: Record<string, unknown>;
  blob: Blob | null;
  /**
   * The images the person added, in order (up to 3), sent after the screenshot on every try.
   * Missing on items kept before images were supported: none.
   */
  images?: Blob[];
  /** The bytes it takes (the JPEG, the images and the meta), for the 20 MB cap. */
  size: number;
  /**
   * Whose it is (never the token): 'anon' (sent without an Authorization), 'unknown' (an identity
   * whose user ID can't be told; never sent again), or whoOf's hash of the signed-in user's ID.
   * Missing: 'unknown'.
   */
  who?: string;
  /** How many page loads have tried to send it. */
  attempts?: number;
  /**
   * A send held for Undo in its page (ms): no page load sends it before then, whatever the
   * leases (localStorage may be blocked). Its commit keeps it again without. Missing: not held.
   */
  heldUntil?: number;
  /**
   * When a send of it ended with no answer, or 408/429/5xx after its retries (ms): it's a
   * report saved offline (the cloud-off mark, My feedback's "Waiting to send"). Missing: not saved.
   */
  savedAt?: number;
  /**
   * The person was told "Sent" (the browser was online at Send): kept so from Send on, so a send a
   * closed page cut short is quiet too; when the outbox sends it later, that's out of sight (no
   * "Saved feedback sent" pill). Missing: told it was saved.
   */
  quiet?: boolean;
  /**
   * An answer to "Is this fixed for you?" (its key starts ANSWER_KEY): the ask's ID. `meta` is then the
   * answer (`{ answer, text? }`) and `blob` the attached screen, sent to the ask's answer route.
   */
  ask?: string;
  /**
   * An answer's Idempotency-Key: made when it's kept, the same on every try of it (this page's and
   * later ones'). Missing on answers kept before: sent without one, as then.
   */
  answerKey?: string;
}

/** Why an item was deleted unsent (`savedReportExpired`'s `reason`). */
export type ExpiryReason = 'age' | 'limit' | 'signOut' | 'refused';

/** What happened to a kept item, for the pages that show it (the session's pins, My feedback). */
export type OutboxChange =
  | { kind: 'sent'; key: string; id: string | null }
  | { kind: 'dropped'; key: string; why: ExpiryReason | 'discarded'; status?: number; code?: string | null }
  | { kind: 'saved'; key: string };

/** Whether a send's end means "no connection": no answer, or 408, 429 or 5xx once the retries are spent. */
export const offlineResult = (r: Pick<SendResult, 'ok' | 'status'>): boolean => !r.ok && retryable(r.status);

/** Whether an item is past MAX_AGE_MS (or dated that far ahead: a clock set wrong). */
export const expired = (i: Pick<OutboxItem, 'created'>, now: number): boolean => Math.abs(now - i.created) > MAX_AGE_MS;

/** The browser says it's offline (navigator.onLine false); unknown counts as online. */
export function browserOffline(): boolean {
  try {
    return globalThis.navigator?.onLine === false;
  } catch {
    return false;
  }
}

/** Whether an item is held for Undo now (a mark further ahead than LEASE_MS is never honoured). */
export const heldNow = (i: Pick<OutboxItem, 'heldUntil'>, now: number): boolean =>
  typeof i.heldUntil === 'number' && i.heldUntil > now && i.heldUntil - now <= LEASE_MS;

/** A send's result, as the outbox reports it. */
export type DeliverResult = SendResult & {
  /** False when another tab is sending it (not sent from here). */
  leased: boolean;
  /** reset() ran: it wasn't sent (or kept) and never will be. */
  cancelled?: boolean;
};

/** Where the items are kept (IndexedDB, or memory). */
export interface OutboxStore {
  list(): Promise<OutboxItem[]>;
  put(item: OutboxItem): Promise<void>;
  /**
   * Counts a try on the item kept under `key`, in one step (it can't bring back an item deleted
   * meanwhile): the item as now kept, or null when it's no longer kept.
   */
  bump(key: string, by?: number): Promise<OutboxItem | null>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Send = typeof sendSubmission;

/** An item's images as sent: Blobs only (a kept item is read back as stored), at most 3. */
export const imagesOf = (item: Pick<OutboxItem, 'images'>): Blob[] =>
  Array.isArray(item.images) ? item.images.filter((b): b is Blob => b instanceof Blob).slice(0, MAX_IMAGES) : [];

const blobBytes = (blob: Blob | null, images: readonly Blob[] | undefined): number =>
  (blob?.size ?? 0) + imagesOf({ images: images as Blob[] | undefined }).reduce((s, b) => s + b.size, 0);

export const itemSize = (meta: Record<string, unknown>, blob: Blob | null, images?: readonly Blob[]): number => {
  let m: number;
  try {
    m = JSON.stringify(meta).length;
  } catch {
    m = 0;
  }
  return blobBytes(blob, images) + m;
};

/** The bytes an item counts for the cap: its `size`, and never less than its files (a size written short). */
const bytesOf = (i: OutboxItem): number => Math.max(i.size || 0, blobBytes(i.blob, i.images));

export const scopeOf = (ctx: Pick<FlushContext, 'apiBase' | 'projectKey' | 'headers'>): OutboxScope => ({
  projectKey: ctx.projectKey,
  apiBase: ctx.apiBase,
  installId: ctx.headers()['X-Install-Id'] ?? '',
});

const sameScope = (a: OutboxScope, b: OutboxScope): boolean =>
  a.projectKey === b.projectKey && a.apiBase === b.apiBase && a.installId === b.installId;

const authOf = (headers: Record<string, string>): string | null => {
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === 'authorization' && typeof v === 'string' && v) return v;
  return null;
};

/** An item's entry in OUTBOX_STALLED: when, tries in a row, and after a 401 the refused sign-in's authMark(). */
type Stalled = [number, number] | [number, number, string];

/** An authMark(): 12 lowercase hex digits. */
const MARK_RE = /^[0-9a-f]{12}$/;

/**
 * Which sign-in a call carries, to tell a new one from the one a 401 refused: the first 12 hex
 * digits of the SHA-256 of its Authorization (never the token, and too short to stand for it); ''
 * without an Authorization or crypto.subtle. Never throws.
 */
export async function authMark(headers: Record<string, string>): Promise<string> {
  try {
    const auth = authOf(headers);
    const subtle = globalThis.crypto?.subtle;
    if (!auth || !subtle) return '';
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(`pintiv.signin:${auth}`));
    return Array.from(new Uint8Array(digest).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

/** The `sub` claim of a JWT bearer token, unverified (only to tell whose an item is), or null. */
function subOf(auth: string): string | null {
  try {
    const m = /^Bearer\s+([^.\s]+)\.([^.\s]+)\.[^\s]*$/i.exec(auth.trim());
    const part = m?.[2];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const json: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    const sub = typeof json === 'object' && json !== null ? (json as { sub?: unknown }).sub : undefined;
    return typeof sub === 'string' && sub.length > 0 ? sub : null;
  } catch {
    return null;
  }
}

/**
 * Whose a send is, as kept (never the token): 'anon' without an Authorization, else the SHA-256
 * hex of the project key and the identity token's `sub` (unverified), or 'unknown' when there's no
 * `sub` or no crypto.subtle.
 */
export async function whoOf(projectKey: string, headers: Record<string, string>): Promise<string> {
  try {
    const auth = authOf(headers);
    if (!auth) return 'anon';
    const sub = subOf(auth);
    const subtle = globalThis.crypto?.subtle;
    if (!sub || !subtle) return 'unknown';
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(`${projectKey}:${sub}`));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'unknown';
  }
}

/**
 * The headers a kept item is sent with again (a page load, Retry): the current call's (key,
 * platform, version) with the item's own install ID; no Authorization when it was anonymous, the
 * CURRENT one when the current identity (`currentWho`, whoOf the current headers) is the item's.
 * Null when it's someone else's, nobody's now, or can't be told: it waits.
 */
export function keptHeaders(item: OutboxItem, current: Record<string, string>, currentWho: string): Record<string, string> | null {
  const who = item.who ?? 'unknown';
  const auth = authOf(current);
  if (who !== 'anon' && (who === 'unknown' || who !== currentWho || !auth)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(current)) if (k.toLowerCase() !== 'authorization') out[k] = v;
  out['X-Install-Id'] = item.installId;
  if (who !== 'anon' && auth) out.Authorization = auth;
  return out;
}

/**
 * A refusal (never kept): a 4xx but 408/429 and 401. A 401 is the person's identity token run out
 * (or someone else signed in): kept, for when the site signs them in again.
 */
export const refusal = (status: number): boolean => refusedStatus(status) && status !== 401;

/** A 409 for a key the server already has: the feedback arrived (another page sent it). */
export const alreadySent = (r: Pick<SendResult, 'status' | 'code'>): boolean => r.status === 409 && r.code === 'idempotency_key_reused';

export class MemoryStore implements OutboxStore {
  private readonly items = new Map<string, OutboxItem>();
  list(): Promise<OutboxItem[]> {
    return Promise.resolve([...this.items.values()]);
  }
  put(item: OutboxItem): Promise<void> {
    this.items.set(item.key, item);
    return Promise.resolve();
  }
  bump(key: string, by = 1): Promise<OutboxItem | null> {
    const cur = this.items.get(key);
    if (!cur) return Promise.resolve(null);
    const next = { ...cur, attempts: Math.max(0, (cur.attempts ?? 0) + by) };
    this.items.set(key, next);
    return Promise.resolve(next);
  }
  remove(key: string): Promise<void> {
    this.items.delete(key);
    return Promise.resolve();
  }
  clear(): Promise<void> {
    this.items.clear();
    return Promise.resolve();
  }
}

const done = (req: IDBRequest): Promise<unknown> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb'));
  });

/**
 * IndexedDB, falling back to memory when it can't be opened (or fails later). The connection
 * closes itself when reset() (in the page-load part) deletes the database.
 */
export class IdbStore implements OutboxStore {
  private db: Promise<IDBDatabase | null> | null = null;
  private readonly memory = new MemoryStore();
  constructor(private readonly factory: IDBFactory | null) {}

  private open(): Promise<IDBDatabase | null> {
    this.db ??= new Promise<IDBDatabase | null>((resolve) => {
      try {
        if (!this.factory) return resolve(null);
        const req = this.factory.open(OUTBOX_DB, 1);
        req.onupgradeneeded = () => {
          try {
            if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' });
          } catch {
            // The upgrade fails (as a throw would make it, without the page seeing the throw): memory.
            try {
              req.transaction?.abort();
            } catch {
              // already over
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            this.db = null;
          };
          db.onclose = () => void (this.db = null);
          resolve(db);
        };
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.db;
  }

  private async run(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest, mem: () => Promise<unknown>): Promise<unknown> {
    const db = await this.open();
    if (!db) return mem();
    try {
      const tx = db.transaction(STORE, mode);
      // A write counts once its transaction has committed.
      const committed = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('idb'));
        tx.onabort = () => reject(tx.error ?? new Error('idb'));
      });
      committed.catch(() => undefined);
      const out = await done(fn(tx.objectStore(STORE)));
      if (mode === 'readwrite') await committed;
      return out;
    } catch {
      return mem();
    }
  }

  async list(): Promise<OutboxItem[]> {
    const stored = await this.run('readonly', (s) => s.getAll(), () => Promise.resolve([]));
    const mem = await this.memory.list();
    return [...(Array.isArray(stored) ? (stored as OutboxItem[]) : []), ...mem];
  }
  async put(item: OutboxItem): Promise<void> {
    await this.run('readwrite', (s) => s.put(item), () => this.memory.put(item));
  }
  /** Reads and writes in one readwrite transaction: a delete can't land between them. */
  async bump(key: string, by = 1): Promise<OutboxItem | null> {
    const inMemory = await this.memory.bump(key, by);
    if (inMemory) return inMemory;
    const db = await this.open();
    if (!db) return null;
    try {
      return await new Promise<OutboxItem | null>((resolve, reject) => {
        let out: OutboxItem | null = null;
        const tx = db.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error ?? new Error('idb'));
        tx.onabort = () => reject(tx.error ?? new Error('idb'));
        const s = tx.objectStore(STORE);
        const get = s.get(key);
        get.onsuccess = () => {
          try {
            const cur: unknown = get.result;
            if (!isItem(cur)) return;
            out = { ...cur, attempts: Math.max(0, (cur.attempts ?? 0) + by) };
            s.put(out);
          } catch {
            // The transaction fails (as a throw would make it, without the page seeing the throw): null.
            try {
              tx.abort();
            } catch {
              // already over
            }
          }
        };
      });
    } catch {
      return null;
    }
  }
  async remove(key: string): Promise<void> {
    await this.memory.remove(key);
    await this.run('readwrite', (s) => s.delete(key), () => Promise.resolve());
  }
  async clear(): Promise<void> {
    await this.memory.clear();
    await this.run('readwrite', (s) => s.clear(), () => Promise.resolve());
  }
}

function isItem(v: unknown): v is OutboxItem {
  const i = v as OutboxItem;
  return (
    typeof v === 'object' && v !== null && typeof i.key === 'string' && typeof i.created === 'number' && typeof i.meta === 'object' &&
    i.meta !== null && typeof i.projectKey === 'string' && typeof i.apiBase === 'string' && typeof i.installId === 'string' &&
    (i.who === undefined || typeof i.who === 'string')
  );
}

export interface OutboxOptions {
  store: OutboxStore;
  /** localStorage, for the hint and the leases; null when blocked (leases then hold in this page only). */
  storage: KV | null;
  now?: () => number;
  send?: Send;
  /** Sends an answer to "Is this fixed for you?" (sendAnswer's default when absent). For tests. */
  answer?: typeof sendAnswer;
  /** Waits between a send's tries (sendSubmission's default when absent). For tests. */
  backoff?: (attempt: number) => number;
}

export class Outbox {
  private readonly store: OutboxStore;
  private readonly storage: KV | null;
  private readonly now: () => number;
  private readonly sendFn: Send;
  private readonly answerFn: typeof sendAnswer;
  private readonly backoff: ((attempt: number) => number) | undefined;
  /** Leases this page holds, with the time each was written until (to tell a lost one). */
  private readonly held = new Map<string, number>();
  /** Keys this page is sending now. */
  private readonly sending = new Set<string>();
  private flushing = false;
  /** Keys being sent when clear() ran: never kept again. */
  private readonly cancelled = new Set<string>();
  /** Bumped by clear() (reset()): a send begun in an earlier epoch never goes. */
  private gen = 0;
  /** One change at a time (each reads, changes and re-counts the list). */
  private chain: Promise<unknown> = Promise.resolve();
  /** Where the four offline events go (the core's emit, counts only); null: nowhere yet. */
  private sink: ((event: PintivEvent, properties?: PintivEventProperties) => void) | null = null;
  /** The pages showing kept items (the session's pins, My feedback). */
  private readonly watchers = new Set<(c: OutboxChange) => void>();
  /** When the last flush ended (ms), and whether it stopped for no answer. */
  private lastFlush = -Infinity;
  /** Flushes in a row that ended with no connection (the tab-return gap doubles with each). */
  private offlineStreak = 0;
  /** An `online` event came while a flush ran: one more flush when it ends. */
  private pendingOnline = false;
  /** The site signed someone in while a flush ran (with the token from before): one more flush after it. */
  private pendingIdentify = false;
  /** Items this page saved (key → savedAt), until they're sent or dropped (at most MAX_ITEMS kept). */
  private readonly savedHere = new Map<string, number>();

  constructor(o: OutboxOptions) {
    this.store = o.store;
    this.storage = o.storage;
    this.now = o.now ?? (() => Date.now());
    this.sendFn = o.send ?? sendSubmission;
    this.answerFn = o.answer ?? sendAnswer;
    this.backoff = o.backoff;
  }

  /** Sets where the offline events go (the latest context's emit: the core's, the same function). */
  useEmit(emit: ((event: PintivEvent, properties?: PintivEventProperties) => void) | null | undefined): void {
    if (typeof emit === 'function') this.sink = emit;
  }

  private emit(event: PintivEvent, properties?: PintivEventProperties): void {
    try {
      this.sink?.(event, properties);
    } catch {
      // the site's handler threw: dropped
    }
  }

  /** Tells the pages showing kept items what changed; returns the unsubscribe. */
  watch(fn: (c: OutboxChange) => void): () => void {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }

  private tell(c: OutboxChange): void {
    for (const w of [...this.watchers]) {
      try {
        w(c);
      } catch {
        // a page's handler failed: the others still hear
      }
    }
  }

  /** An item deleted unsent: one savedReportExpired, and the pages hear of it. */
  private expiredOne(key: string, reason: ExpiryReason, r?: Pick<SendResult, 'status' | 'code'>): void {
    if (!isAnswer(key)) this.emit('savedReportExpired', { reason });
    this.tell({ kind: 'dropped', key, why: reason, ...(r ? { status: r.status, code: r.code } : {}) });
  }

  private serial<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    const p = this.chain.then(fn, fn).catch(() => fallback);
    this.chain = p;
    return p;
  }

  /** Every item kept (any scope), oldest first. */
  async list(): Promise<OutboxItem[]> {
    try {
      return (await this.store.list()).filter(isItem).sort((a, b) => a.created - b.created);
    } catch {
      return [];
    }
  }

  /** The current epoch (clear() starts a new one); a send records it when it starts. */
  epoch(): number {
    return this.gen;
  }

  /** Whether `key` (begun in `epoch`) was cancelled by reset(). */
  stale(key: string, epoch?: number): boolean {
    return this.cancelled.has(key) || (epoch !== undefined && epoch !== this.gen);
  }

  /**
   * Keeps (or replaces, by key) an item, then drops the oldest past 10 items or 20 MB. Not when
   * reset() cancelled it (its key, or the epoch it was begun in).
   */
  keep(item: OutboxItem, epoch?: number): Promise<void> {
    return this.serial(async () => {
      if (this.stale(item.key, epoch)) return;
      await this.store.put(item);
      await this.cap();
    }, undefined);
  }

  /**
   * Puts `item` in the place of the item kept under `oldKey` (a send's full-page version under a
   * new key, the viewport version's removed first): an item's key is never reused for another body.
   */
  replace(oldKey: string, item: OutboxItem, epoch?: number): Promise<void> {
    return this.serial(async () => {
      if (this.stale(item.key, epoch) || this.stale(oldKey, epoch)) return;
      await this.store.remove(oldKey);
      await this.store.put(item);
      await this.cap();
    }, undefined);
  }

  /** Whether an item is kept under `key`. */
  async has(key: string): Promise<boolean> {
    return (await this.list()).some((i) => i.key === key);
  }

  private async cap(): Promise<void> {
    const all = await this.list();
    let bytes = all.reduce((s, i) => s + bytesOf(i), 0);
    let count = all.length;
    for (const old of all) {
      if (count <= MAX_ITEMS && bytes <= MAX_BYTES) break;
      // Never one this page is writing or sending now (it'd be sent after its delete).
      if (this.sending.has(old.key) || this.held.has(old.key)) continue;
      await this.store.remove(old.key);
      count--;
      bytes -= bytesOf(old);
      this.expiredOne(old.key, 'limit');
    }
    await this.syncHint();
  }

  /**
   * A send ended with no connection: the item is kept as saved (`savedAt`), once
   * reportSavedOffline. Not when it's gone meanwhile (sent by another page, discarded) or reset()
   * cancelled it. `quiet`: the person was told "Sent", so its later send shows nothing. Returns
   * the item as kept, or null.
   */
  markSaved(item: OutboxItem, epoch?: number, quiet = false): Promise<OutboxItem | null> {
    return this.serial(async () => {
      if (this.stale(item.key, epoch)) return null;
      const cur = (await this.list()).find((i) => i.key === item.key);
      if (!cur) return null;
      if (typeof cur.savedAt === 'number') return cur;
      const saved: OutboxItem = { ...cur, savedAt: this.now(), ...(quiet ? { quiet: true } : {}) };
      await this.store.put(saved);
      this.savedHere.set(saved.key, saved.savedAt ?? 0);
      // Bounded: the oldest marks go first (the outbox itself keeps MAX_ITEMS).
      for (const k of this.savedHere.keys()) if (this.savedHere.size > MAX_ITEMS * 2) this.savedHere.delete(k);
      if (!isAnswer(item.key)) this.emit('reportSavedOffline');
      this.tell({ kind: 'saved', key: item.key });
      return saved;
    }, null);
  }

  /**
   * My feedback's "Waiting to send": this project's, API base's and install's items that are
   * the current person's exactly (`who` is `currentWho`: anonymous ones only while nobody is
   * signed in, never someone else's), not held for Undo, not being written or sent by this page,
   * and not past MAX_AGE_MS. Newest first.
   */
  async waiting(scope: OutboxScope, currentWho: string): Promise<OutboxItem[]> {
    try {
      const now = this.now();
      return (await this.list())
        .filter((i) => !isAnswer(i.key) && this.owned(i, scope, currentWho) && !expired(i, now) && !heldNow(i, now) && !this.sending.has(i.key) && !this.held.has(i.key))
        .reverse();
    } catch {
      return [];
    }
  }

  /** Whether `i` is the current person's in this scope (never 'unknown', never someone else's). */
  private owned(i: OutboxItem, scope: OutboxScope, currentWho: string): boolean {
    const who = i.who ?? 'unknown';
    return sameScope(i, scope) && who !== 'unknown' && who === currentWho;
  }

  /**
   * The waiting card's Discard (after its confirm): deleted unsent, never sent; one savedReportDiscarded. Only
   * the current person's (as waiting() lists them), and not while it's being written or sent.
   */
  discard(key: string, scope: OutboxScope, currentWho: string): Promise<boolean> {
    return this.serial(async () => {
      // Being written or sent right now (this page, or another tab's lease): it's on its way.
      if (this.sending.has(key) || this.held.has(key) || this.leasedElsewhere(key)) return false;
      const cur = (await this.list()).find((i) => i.key === key);
      if (!cur || !this.owned(cur, scope, currentWho)) return false;
      await this.store.remove(key);
      await this.syncHint();
      this.emit('savedReportDiscarded');
      this.tell({ kind: 'dropped', key, why: 'discarded' });
      return true;
    }, false);
  }

  /** Deletes this project's items past MAX_AGE_MS (savedReportExpired, `age`, for each). */
  private expireOld(projectKey: string, apiBase: string): Promise<void> {
    return this.serial(async () => {
      const now = this.now();
      for (const i of await this.list()) {
        if (i.projectKey !== projectKey || i.apiBase !== apiBase || !expired(i, now) || this.held.has(i.key)) continue;
        await this.store.remove(i.key);
        this.expiredOne(i.key, 'age');
      }
      await this.syncHint();
    }, undefined);
  }

  /** Deletes an item (sent, refused or discarded). */
  drop(key: string): Promise<void> {
    return this.serial(async () => {
      await this.store.remove(key);
      await this.syncHint();
    }, undefined);
  }

  /** Forgets everything (reset()): items being written or sent now are never sent, nor kept, again. */
  clear(): Promise<void> {
    this.gen++;
    for (const k of [...this.held.keys(), ...this.sending]) if (k !== FLUSHER) this.cancelled.add(k);
    return this.serial(async () => {
      await this.store.clear();
      this.releaseAll();
      this.write(OUTBOX_HINT, null);
      this.write(OUTBOX_STALLED, null);
    }, undefined);
  }

  isCancelled(key: string): boolean {
    return this.cancelled.has(key);
  }

  /**
   * Sends one item with its key and `headers` (the retries are sendSubmission's). Sent or refused:
   * deleted; else it stays for Retry or the next page load (a 401 too: see refusal).
   * Holds the item's lease while sending; false `leased` when another tab is sending it (status 0,
   * not sent from here). A 409 idempotency_key_reused is sent (the server has it). Cancelled by
   * reset() (its key, or `epoch` ended): never sent, and no try after the reset.
   */
  async deliver(item: OutboxItem, headers: Record<string, string>, epoch?: number): Promise<DeliverResult> {
    const off = { ok: false, status: 0, id: null, code: null };
    if (this.stale(item.key, epoch)) return { ...off, leased: true, cancelled: true };
    if (this.sending.has(item.key) || !this.lease(item.key)) return { ...off, leased: false };
    this.sending.add(item.key);
    try {
      const stop = (): boolean => this.stale(item.key, epoch);
      // The images only when it has some: an item kept before images were supported sends as it always did.
      const images = imagesOf(item);
      const r = isAnswer(item.key)
        ? await this.answerFn(item.apiBase, headers, item.ask ?? '', item.meta, item.blob, this.backoff, stop, item.answerKey)
        : await this.sendFn(item.apiBase, headers, item.meta, item.blob, item.key, this.backoff, stop, ...(images.length ? [images] : []));
      if (r.ok || alreadySent(r)) {
        await this.drop(item.key);
        // A report saved offline that went: how long it waited (whole seconds). Never an answer.
        const was = isAnswer(item.key) ? null : this.savedAtOf(item);
        // A reset() during the send: the site still hears of it, pintiv's counts don't (the previous person's).
        const sentAfter = (): void => this.emit('savedReportSent', { waitSeconds: Math.max(0, Math.round((this.now() - (was ?? 0)) / 1000)) });
        if (was !== null && stop()) quietly(sentAfter);
        else if (was !== null) sentAfter();
        this.tell({ kind: 'sent', key: item.key, id: r.ok ? r.id : null });
        return { ...r, ok: true, leased: true };
      }
      if (stop()) return { ...r, leased: true, cancelled: true };
      if (refusal(r.status)) {
        const was = this.savedAtOf(item);
        await this.drop(item.key);
        // A saved report the server refused when it went again: deleted unsent.
        if (was !== null) this.expiredOne(item.key, 'refused', r);
        else this.tell({ kind: 'dropped', key: item.key, why: 'refused', status: r.status, code: r.code });
      }
      return { ...r, leased: true };
    } catch {
      return { ...off, leased: true };
    } finally {
      this.sending.delete(item.key);
      this.release(item.key);
    }
  }

  /**
   * The item's `savedAt`: as given, or as this page saved it (a page may hold the copy from
   * before it was saved). Null: not a saved report.
   */
  private savedAtOf(item: OutboxItem): number | null {
    const was = typeof item.savedAt === 'number' ? item.savedAt : this.savedHere.get(item.key);
    this.savedHere.delete(item.key);
    return typeof was === 'number' && Number.isFinite(was) ? was : null;
  }

  /**
   * A page load, the `online` event or the tab coming back: sends what's waiting for this
   * project, API base and install, oldest first, one flusher at a time and each item once, each
   * only by the identity it was sent with (see keptHeaders: someone else's waits, no try counted).
   * Items past MAX_AGE_MS are deleted first. No connection (no answer, 408, 429 or 5xx once the
   * retries are spent) isn't counted against the item, moves it after the others (OUTBOX_STALLED)
   * and the flush goes on to the next; FLUSH_OFFLINE_RUN of them in a row stop it. A 401 (the
   * sign-in ran out) isn't counted either and waits as they do (up to MAX_AGE_MS); an item whose
   * tries got another answer MAX_FLUSHES times is dropped; so is one of a previous install
   * of this project and API base (reset() renewed it). Nothing is tried while the browser says
   * it's offline, nor within the gap (FLUSH_GAP_MS, doubling after each flush that ended with no
   * connection; see FLUSH_GAP_MS for which triggers wait). An `online` event during a flush gets one
   * more flush after it. Returns how many were sent that the person was told were saved (the
   * quiet ones, told "Sent", aren't announced again; outboxSent still counts every one).
   */
  async flush(ctx: FlushContext, trigger: FlushTrigger = 'load', again = false): Promise<number> {
    let sent = 0;
    let shown = 0;
    if (this.flushing) {
      // The connection came back while this flush ran (it may have stopped for no answer).
      if (trigger === 'online') this.pendingOnline = true;
      // The site signed someone in meanwhile: this flush has the token from before.
      if (trigger === 'identify') this.pendingIdentify = true;
      return 0;
    }
    this.useEmit((e, p) => ctx.emit(e, p));
    await this.expireOld(ctx.projectKey, ctx.apiBase);
    if (browserOffline()) return 0;
    this.readFlushed();
    const gap = Math.min(FLUSH_GAP_MAX_MS, FLUSH_GAP_MS * 2 ** Math.min(this.offlineStreak, 10));
    const since = this.now() - this.lastFlush;
    if (trigger === 'visible' && since < gap) return 0;
    // `again`: the one more flush an `online` event during a flush asked for (one per flush). A new
    // sign-in (`identify`) doesn't wait for the gap: what a 401 kept goes now (each item still waits
    // out its own pause, but for a new sign-in, SIGNIN_SKIPS times at most).
    if (this.offlineStreak > 0 && !again && trigger !== 'identify' && (trigger === 'online' ? since < FLUSH_ONLINE_GAP_MS : since < gap)) return 0;
    if (this.flushing || !this.lease(FLUSHER)) return 0;
    this.flushing = true;
    let offline = false;
    // Any item got an answer (sent, refused, a 401): the connection works.
    let answered = false;
    // Items in a row that got no connection: FLUSH_OFFLINE_RUN of them stop the flush.
    let offlineRun = 0;
    const stalled = this.stalledItems();
    const epoch = this.gen;
    try {
      const scope = scopeOf(ctx);
      const current = ctx.headers();
      const currentWho = await whoOf(ctx.projectKey, current);
      const currentMark = await authMark(current);
      const now = this.now();
      const mine = (i: OutboxItem): boolean => i.projectKey === scope.projectKey && i.apiBase === scope.apiBase;
      const all = (await this.list()).filter(mine);
      for (const old of all.filter((i) => !sameScope(i, scope))) {
        // A previous install's: a reset happened since (here or in another tab).
        if (scope.installId && !this.held.has(old.key)) {
          await this.drop(old.key);
          this.expiredOne(old.key, 'signOut');
        }
      }
      // Oldest first, those whose last try got no connection after the others.
      const queue = all.filter((i) => sameScope(i, scope)).sort((a, b) => Number(stalled.has(a.key)) - Number(stalled.has(b.key)));
      for (const item of queue) {
        if (epoch !== this.gen) break;
        // An item this page is writing or sending (a live Send) is the live session's.
        if (this.held.has(item.key)) continue;
        // Held for Undo in another page: not yet anyone's to send.
        if (heldNow(item, now)) continue;
        const tries = item.attempts ?? 0;
        if (tries >= MAX_FLUSHES || expired(item, now)) {
          await this.drop(item.key);
          this.expiredOne(item.key, tries >= MAX_FLUSHES ? 'limit' : 'age');
          continue;
        }
        // Someone else's (or nobody's now): it waits, no try counted.
        if (!keptHeaders(item, current, currentWho)) continue;
        // Its last try got no connection: it waits out its own pause (not for `again`, the connection back).
        // Refused for a run-out sign-in, and the site has signed the person in again since: it goes now.
        const st = stalled.get(item.key);
        const signedInAgain = !!st?.[2] && st[2] !== currentMark && st[1] <= SIGNIN_SKIPS;
        if (st && !again && !signedInAgain && now - st[0] < (trigger === 'online' ? FLUSH_ONLINE_GAP_MS : pauseAfter(st[1]))) continue;
        // Another tab or page is sending it: theirs. Else this page's from here on.
        if (!this.lease(item.key)) continue;
        // Counted before it goes (a page that dies mid-send counted it too), in one step with
        // reading it: an item deleted (sent, discarded) meanwhile is never written back.
        const counted = await this.serial(async () => (this.stale(item.key, epoch) ? null : await this.store.bump(item.key)), null);
        const live = counted && isItem(counted) && !heldNow(counted, this.now()) ? counted : null;
        const headers = live ? keptHeaders(live, current, currentWho) : null;
        if (!live || !headers) {
          this.release(item.key);
          continue;
        }
        const r = await this.deliver(live, headers, epoch);
        if (r.cancelled) break;
        if (!r.leased) continue;
        const signedOut = r.status === 401;
        if (offlineResult(r) || signedOut) {
          // No connection (no answer, 408, 429, 5xx), or the sign-in ran out (401: kept for when
          // the site signs the person in again): not this item's fault, so not counted against it.
          // It waits out its own pause and goes after the others from now on, and the next one goes
          // now: one slow item never holds up the rest. FLUSH_OFFLINE_RUN in a row with no
          // connection: the rest wait for the next trigger.
          await this.serial(async () => (this.stale(live.key, epoch) ? null : await this.store.bump(live.key, -1)), null);
          // A 401 keeps which sign-in it refused, from the headers it went with (none for an
          // anonymous item: no mark). No connection keeps the mark a 401 left.
          const mark = signedOut ? await authMark(headers) : (st?.[2] ?? '');
          const n = (st?.[1] ?? 0) + 1;
          stalled.set(live.key, mark ? [this.now(), n, mark] : [this.now(), n]);
          if (signedOut) {
            answered = true;
            offlineRun = 0;
            continue;
          }
          offline = true;
          if (++offlineRun >= FLUSH_OFFLINE_RUN) break;
          continue;
        }
        answered = true;
        offlineRun = 0;
        stalled.delete(live.key);
        // An answer isn't saved feedback: the sent pill and outboxSent count reports only.
        if (r.ok && !isAnswer(live.key)) {
          sent++;
          // Only a report the person was told was saved (never a quiet one, told "Sent").
          if (!live.quiet) shown++;
        }
      }
      // Only keys still kept (bounded by the outbox's own MAX_ITEMS).
      const kept = new Set((await this.list()).map((i) => i.key));
      this.write(OUTBOX_STALLED, Object.fromEntries([...stalled].filter(([k]) => kept.has(k)).slice(-MAX_ITEMS * 2)));
      // A reset() during the flush: the site still hears of it, pintiv's counts don't.
      const sentAll = (): void => ctx.emit('outboxSent', { count: sent });
      if (sent && epoch !== this.gen) quietly(sentAll);
      else if (sent) sentAll();
      await this.serial(() => this.syncHint(), undefined);
    } catch {
      // the rest waits for the next page load
    } finally {
      this.flushing = false;
      this.lastFlush = this.now();
      // The whole outbox waits only when nothing got an answer (the connection is down); one item
      // that keeps failing waits on its own (OUTBOX_STALLED).
      this.offlineStreak = offline && !answered ? this.offlineStreak + 1 : 0;
      safe(() => this.storage?.setItem(OUTBOX_FLUSHED, `${this.lastFlush}:${this.offlineStreak}`));
      this.release(FLUSHER);
    }
    if (this.pendingOnline) {
      this.pendingOnline = false;
      shown += await this.flush(ctx, 'online', true);
    }
    if (this.pendingIdentify) {
      this.pendingIdentify = false;
      shown += await this.flush(ctx, 'identify');
    }
    return shown;
  }

  /** The last flush in this browser (another page's or tab's too, from OUTBOX_FLUSHED), when it's newer than this page's. */
  private readFlushed(): void {
    safe(() => {
      const [at, streak] = (this.storage?.getItem(OUTBOX_FLUSHED) ?? '').split(':').map(Number);
      // A time ahead of now (a clock set back, an odd value) is ignored: never a wait without end.
      if (at !== undefined && Number.isFinite(at) && at > this.lastFlush && at <= this.now()) {
        this.lastFlush = at;
        this.offlineStreak = Number.isInteger(streak) && (streak ?? 0) >= 0 ? Math.min(streak ?? 0, 10) : 0;
      }
    });
  }

  /**
   * OUTBOX_STALLED: key → [when, tries in a row] or, after a 401, [when, tries, the refused sign-in's
   * authMark()] (empty when it can't be read; a time ahead of now counts as long ago; a mark that
   * isn't one is left out).
   */
  private stalledItems(): Map<string, Stalled> {
    const out = new Map<string, Stalled>();
    const all = safe(() => JSON.parse(this.storage?.getItem(OUTBOX_STALLED) ?? '{}') as unknown);
    if (!all || typeof all !== 'object' || Array.isArray(all)) return out;
    const now = this.now();
    for (const [k, v] of Object.entries(all as Record<string, unknown>).slice(0, MAX_ITEMS * 2)) {
      if (!Array.isArray(v)) continue;
      const [at, n, mark] = v as unknown[];
      if (typeof at !== 'number' || !Number.isFinite(at) || typeof n !== 'number' || !Number.isInteger(n) || n < 1) continue;
      out.set(k, typeof mark === 'string' && MARK_RE.test(mark) ? [at > now ? 0 : at, Math.min(n, 20), mark] : [at > now ? 0 : at, Math.min(n, 20)]);
    }
    return out;
  }

  /** Takes the lease on `key` unless another tab holds it (this page may take its own again). */
  lease(key: string): boolean {
    const now = this.now();
    const all = this.leases();
    const until = all[key];
    if (until !== undefined && until > now && !this.ownLease(key, all)) return false;
    for (const [k, t] of Object.entries(all)) if (!(t > now)) delete all[k];
    all[key] = now + LEASE_MS;
    this.write(OUTBOX_LEASE, all);
    this.held.set(key, all[key]);
    return true;
  }

  /** Whether the lease written for `key` is still this page's (not expired and taken by another). */
  private ownLease(key: string, all: Record<string, number>): boolean {
    const mine = this.held.get(key);
    if (mine === undefined) return false;
    // Without localStorage the leases hold in this page only.
    if (!this.storage) return true;
    return all[key] === mine || (all[key] === undefined && !this.wrote);
  }

  /**
   * Renews this page's lease on `key` when it still holds it: false when it lost it (another tab
   * or page took it, or it was released on pagehide), and the item is then the other one's.
   */
  renew(key: string): boolean {
    if (!this.ownLease(key, this.leases())) {
      this.held.delete(key);
      return false;
    }
    return this.lease(key);
  }

  /**
   * Makes sure this page may still send `key`: its lease renewed, or (released meanwhile, by
   * pagehide, and nobody else's) taken again while the item is still kept. False when another tab
   * or page holds it, or the item is gone (sent by another).
   */
  async reclaim(key: string): Promise<boolean> {
    if (this.renew(key)) return true;
    if (!this.lease(key)) return false;
    // Free and still kept: nobody sent it (a sender deletes it before letting its lease go).
    if (await this.has(key)) return true;
    this.release(key);
    return false;
  }

  /** Whether another tab or page holds a live lease on `key`. */
  leasedElsewhere(key: string): boolean {
    const all = this.leases();
    const until = all[key];
    return until !== undefined && until > this.now() && !this.ownLease(key, all);
  }

  /** Whether this page holds the lease on `key` (it's being written or sent here). */
  holds(key: string): boolean {
    return this.held.has(key);
  }

  release(key: string): void {
    const mine = this.held.get(key);
    if (mine === undefined) return;
    this.held.delete(key);
    const all = this.leases();
    // Never another tab's lease that took over after this one's expired.
    if (all[key] !== mine) return;
    delete all[key];
    this.write(OUTBOX_LEASE, Object.keys(all).length ? all : null);
  }

  /** pagehide: the next page may send what this one was sending. */
  releaseAll(): void {
    for (const k of [...this.held.keys()]) this.release(k);
  }

  private leases(): Record<string, number> {
    try {
      const v: unknown = JSON.parse(this.storage?.getItem(OUTBOX_LEASE) ?? '{}');
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
      const out: Record<string, number> = {};
      for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === 'number') out[k] = t;
      return out;
    } catch {
      return {};
    }
  }

  /** Whether a lease write has worked here (else a missing lease isn't a lost one). */
  private wrote = false;

  private write(key: string, value: unknown): void {
    try {
      if (value === null) this.storage?.removeItem(key);
      else this.storage?.setItem(key, JSON.stringify(value));
      if (key === OUTBOX_LEASE && value !== null) this.wrote = true;
    } catch {
      // storage full or blocked: the hint and leases hold for this page only
    }
  }

  /** The page-load part's hint: how many wait, per project key and API base. */
  private async syncHint(): Promise<void> {
    const counts: Record<string, number> = {};
    for (const i of await this.list()) {
      const k = hintKey(i.projectKey, i.apiBase);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    this.write(OUTBOX_HINT, Object.keys(counts).length ? counts : null);
  }
}

let shared: Outbox | null = null;

/** The page's outbox (IndexedDB when it opens, else memory). */
export function outbox(): Outbox {
  if (shared) return shared;
  let storage: KV | null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  let factory: IDBFactory | null;
  try {
    factory = typeof indexedDB === 'undefined' ? null : indexedDB;
  } catch {
    factory = null;
  }
  const o = new Outbox({ store: new IdbStore(factory), storage });
  try {
    addEventListener('pagehide', guard('outbox', () => o.releaseAll()));
  } catch {
    // no window events: the leases expire by themselves
  }
  shared = o;
  return o;
}

/** Replaces the page's outbox (tests). */
export function useOutbox(o: Outbox | null): void {
  shared = o;
}
