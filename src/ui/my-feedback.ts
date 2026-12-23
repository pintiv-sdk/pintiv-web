// My feedback's part that loads on open (the mobile SDKs' MyFeedback*): the chooser's option
// with its new-reply badge, the copy and the list's order. The list itself, its Archived view and
// its waiting cards are split/my-feedback.ts, a chunk of its own loaded the first time the option
// is clicked (split.ts). Status chips are chip.ts's (CHIP_CSS); a failed request just shows nothing
// new; at most 100 items; a superseded load is aborted.
import type { CoreContext } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import { api, type MyFeedbackItem } from './api.ts';
import { fail, guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';


/** The API sends at most 100. */
export const MAX_ITEMS = 100;

export const MY_FEEDBACK_TEXT = {
  optionTitle: 'My feedback',
  optionSubtitle: "See what you've shared and any replies.",
  title: 'My feedback',
  back: 'Back',
  close: 'Close',
  loading: 'Loading…',
  emptyTitle: 'Nothing here yet',
  emptyMessage: 'Feedback you send from this site shows here, with any replies.',
  failed: "Couldn't load your feedback.",
  off: "My feedback isn't available right now.",
  tryAgain: 'Try again',
  newReply: 'New reply',
  noText: 'Feedback',
} as const;

/** The list icon in the option's tile (three lines). */
export const ICON_LIST: Icon = [18, 18, '0 0 24 24', [
  'path',
  { d: 'M6 7h12M6 12h12M6 17h12', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round' },
]];
/** The option's badge: '' (none), '1 reply', 'N replies' (N items with a new reply). */
export function badgeText(newReplies: number): string {
  const n = Number.isFinite(newReplies) ? Math.max(0, Math.floor(newReplies)) : 0;
  return n === 0 ? '' : n === 1 ? '1 reply' : `${n} replies`;
}


const time = (s: string): number => {
  const t = Date.parse(s);
  return Number.isNaN(t) ? -Infinity : t;
};

/** Newest first (a copy), at most 100. */
export function sortNewestFirst(items: readonly MyFeedbackItem[]): MyFeedbackItem[] {
  return items.slice(0, MAX_ITEMS * 2).sort((a, b) => time(b.createdAt) - time(a.createdAt)).slice(0, MAX_ITEMS);
}

export const countNew = (items: readonly MyFeedbackItem[]): number => items.reduce((n, i) => n + (i.hasNewReply ? 1 : 0), 0);

// The chooser option on screen (one chooser at a time), so a seen item clears its badge.
let shownOption: { markSeen(id: string): void } | null = null;

/** The chooser option on screen marks an item seen (its badge drops it); none shown: nothing. */
export function markSeenInOption(id: string): void {
  shownOption?.markSeen(id);
}

export interface ChooserOption {
  /** The <li> to append to the chooser's `.pv-opts` list. */
  el: HTMLLIElement;
  /** Loads the list again (aborting a load in flight) and redraws the badge. */
  refresh(): void;
  /** The loaded list (newest first), or null before it's in or after a failure: pass to openMyFeedback. */
  items(): MyFeedbackItem[] | null;
  /** Whether the list answered 403 feature_off (the lead may hide the option). */
  featureOff(): boolean;
  /** Aborts a load in flight (the chooser closed). */
  dispose(): void;
}

/** The chooser's "My feedback" option, its badge filled in once the list loads. */
export function chooserOption(args: { ctx: CoreContext; onOpen: () => void }): ChooserOption {
  const { ctx, onOpen } = args;
  const badge = h('span', { class: 'pv-mf-badge', 'aria-hidden': 'true', hidden: true });
  const sr = h('span', { class: 'pv-sr' });
  const btn = h(
    'button',
    { type: 'button', class: 'pv-opt', 'data-kind': 'myFeedback' },
    icon(ICON_LIST, 'pv-tile'),
    h('span', {}, h('b', {}, MY_FEEDBACK_TEXT.optionTitle), h('small', {}, MY_FEEDBACK_TEXT.optionSubtitle), sr),
    badge,
  );
  btn.addEventListener('click', guard('sheet', () => onOpen()));
  const el = h('li', {}, btn);
  let list: MyFeedbackItem[] | null = null;
  let off = false;
  let ctrl: AbortController | null = null;
  const render = (): void => {
    const n = list ? countNew(list) : 0;
    const t = off ? '' : badgeText(n);
    badge.textContent = t;
    badge.hidden = t === '';
    sr.textContent = t ? (n === 1 ? ', 1 new reply' : `, ${n} new replies`) : '';
  };
  const load = (): void => {
    try {
      ctrl?.abort();
      const c = (ctrl = new AbortController());
      api
        .myFeedback(ctx, c.signal)
        .then((r) => {
          if (c.signal.aborted) return;
          ctrl = null;
          off = !r.ok && r.featureOff;
          if (r.ok) list = sortNewestFirst(r.value);
          else {
            list = null;
          }
          render();
        })
        .catch((err: unknown) => fail('sheet', err));
    } catch (err) {
      fail('sheet', err);
    }
  };
  const option = {
    markSeen(id: string): void {
      if (!list || !el.isConnected) return;
      list = list.map((i) => (i.id === id && i.hasNewReply ? { ...i, hasNewReply: false } : i));
      render();
    },
  };
  shownOption = option;
  load();
  return {
    el,
    refresh: load,
    items: () => (list ? list.slice() : null),
    featureOff: () => off,
    dispose: () => {
      ctrl?.abort();
      ctrl = null;
      if (shownOption === option) shownOption = null;
    },
  };
}

export interface MyFeedbackView {
  /** The popover (or phone sheet). */
  el: HTMLElement;
  /** Removes it (and its scrim and listeners) and aborts a load in flight. Idempotent. */
  close(): void;
  /** Loads the list again (as "Try again" does). */
  refresh(): void;
  /**
   * identify() or reset() changed who is signed in: the previous person's waiting cards and list
   * go at once, and both load again for the person now signed in.
   */
  whoChanged(): void;
}

/** A report waiting in this browser (a waiting card): never sent anywhere from here, only shown. */
export interface WaitingCard {
  /** Its Idempotency-Key (Discard's handle). */
  key: string;
  /** When it was kept (ms). */
  created: number;
  comment: string;
  /** The masked screenshot as kept, for the thumbnail (null: none). */
  shot: Blob | null;
}

/** The outbox's side of My feedback. */
export interface WaitingSource {
  /** The current person's waiting reports, newest first. */
  load(): Promise<WaitingCard[]>;
  /** Discard (after its confirm): false when it's being sent now or already gone. */
  discard(key: string): Promise<boolean>;
  /** Calls `fn` on any change to what's kept (`sent`: one was sent); returns the unsubscribe. */
  watch(fn: (sent: boolean) => void): () => void;
  now?: () => number;
}

export interface OpenArgs {
  ctx: CoreContext;
  /** The `.pv-layer` to draw in. */
  layer: HTMLElement;
  phone: boolean;
  onOpenItem: (item: MyFeedbackItem) => void;
  onBack: () => void;
  onClose: () => void;
  /** The chooser's list, when it loaded (no second fetch). */
  initial?: MyFeedbackItem[] | null;
  /** The reports waiting in this browser (none shown without it). */
  waiting?: WaitingSource | null;
  /** Restore put an archived item back (server-confirmed): its pin is back for this person. */
  onRestored?: (id: string) => void;
  /** Focusable elements outside the popover that Tab may reach too (the Archived toast's Undo). */
  extraFocus?: () => HTMLElement[];
}

/**
 * The My feedback list, a popover like the chooser (a sheet on a phone). Each my-feedback mark is
 * where a run of the chunk's own rules goes (split.ts).
 */
export const MY_FEEDBACK_CSS = `
.pv-mf-badge{background:var(--pv-soft);color:var(--pv-link);font-size:13px;font-weight:600;border-radius:999px;padding:3px 10px;white-space:nowrap}
.pv-mf-badge[hidden]{display:none}/*@my-feedback*/
.pv-mf-head .pv-title{flex:1;margin:0}
.pv-mf-back .pv-ic{transform:scaleX(-1)}/*@my-feedback*/
.pv-mf-item{all:unset;box-sizing:border-box;width:100%;display:grid;gap:6px;padding:14px;border-radius:14px;border:1px solid var(--pv-line);cursor:pointer;color:var(--pv-ink)}
.pv-mf-item:hover{background:var(--pv-soft)}
.pv-mf-item:focus-visible,.pv-mf .pv-linkbtn:focus-visible,.pv-close-link:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}/*@my-feedback*/
.pv-mf-fixed .pv-ic{color:#1f8a4c}/*@my-feedback*/
@media (prefers-color-scheme:dark){.pv-mf-new i{background:var(--pv-ring,#9d8cff)}.pv-mf-fixed .pv-ic{color:#6fd39a}}
`;
