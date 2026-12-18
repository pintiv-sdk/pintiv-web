// My feedback (the chooser's option and its list; the mobile SDKs' MyFeedback*): the person's own
// feedback, newest first, with its status, the team's replies, a new-reply marker and the version
// a fix shipped in. Opening an item marks it seen (POST .../seen) and hands it to the thread.
// Status chips are chip.ts's (CHIP_CSS). An error in a listener or an async path goes to
// diagnostics.ts (never the page), a failed request or read of this browser's storage just shows
// nothing new; at most 100 items; superseded loads are aborted.
//
// Offline: above them, "Waiting to send · N": the person's own reports saved in this browser
// (read from the outbox, IndexedDB), newest first, each with its masked screenshot's thumbnail,
// its age, its comment and Discard (which asks first). They update as the outbox sends or drops
// them; the server's list then goes under "Sent".
//
// Archived: the list ends with "Archived (n) ›" when the person archived any of their feedback
// (GET .../me/feedback?archived=true, loaded beside the list). It opens My feedback › Archived in
// place: the plan's period ("Kept here 90 days…"), and each item with its archive date, the day it
// leaves the list and Restore (DELETE .../archive), which puts it back in the list and its pin on
// the page.
import type { CoreContext } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import { api, type ArchivedItem, type ArchivedList, type MyFeedbackItem, type Result } from './api.ts';
import { ARCHIVE_TEXT, shortDate } from './archive.ts';
import { statusChip } from './chip.ts';
import { fail, guard, settle } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { ICON_CHEVRON, ICON_CLOSE } from './icons.ts';
import { ICON_CLOUD_OFF, OFFLINE_TEXT, savedAge } from './offline.ts';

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
const ICON_CHECK: Icon = [12, 12, '0 0 24 24', [
  'path',
  { d: 'M4 12.5l5 5L20 6.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
]];

/** The option's badge: '' (none), '1 reply', 'N replies' (N items with a new reply). */
export function badgeText(newReplies: number): string {
  const n = Number.isFinite(newReplies) ? Math.max(0, Math.floor(newReplies)) : 0;
  return n === 0 ? '' : n === 1 ? '1 reply' : `${n} replies`;
}

/** "1 reply from the team", "3 replies from the team"; '' for none. */
export function teamRepliesText(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return n === 0 ? '' : n === 1 ? '1 reply from the team' : `${n} replies from the team`;
}

/** "Fixed in 2.4.2" whenever a fix shipped (the mobile rule: any status), else null. */
export function fixedInText(shippedVersion: string | null | undefined): string | null {
  const v = typeof shippedVersion === 'string' ? shippedVersion.trim() : '';
  return v ? `Fixed in ${v}` : null;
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

/** The My feedback list, a popover like the chooser (a sheet on a phone). */
export function openMyFeedback(args: OpenArgs): MyFeedbackView {
  const { ctx, layer, phone } = args;
  // pintiv's own error in a step (never the page's): to diagnostics, and the rest goes on.
  const call = (fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      fail('sheet', err);
    }
  };
  let items: MyFeedbackItem[] = [];
  let ctrl: AbortController | null = null;
  let closed = false;
  const cleanups: (() => void)[] = [];
  const seenSent = new Set<string>();

  const waitBox = h('div', { class: 'pv-mf-waiting', 'data-pintiv': 'waiting', hidden: true });
  const serverBox = h('div', { class: 'pv-mf-server' });
  // "Archived (n) ›", after the list; and My feedback › Archived, drawn in place of the list.
  const archLink = h('button', { type: 'button', class: 'pv-mf-archlink', 'aria-label': ARCHIVE_TEXT.archived, 'data-pintiv': 'archived-link', hidden: true });
  const archView = h('div', { class: 'pv-mf-archview', 'data-pintiv': 'archived', hidden: true });
  const body = h('div', { class: 'pv-mf-body' }, waitBox, serverBox, archLink, archView);
  const titleEl = h('h2', { class: 'pv-title', id: 'pv-mf-title' }, MY_FEEDBACK_TEXT.title);
  const back = h('button', { type: 'button', class: 'pv-x pv-mf-back', 'aria-label': MY_FEEDBACK_TEXT.back }, icon(ICON_CHEVRON));
  // In My feedback › Archived, back is to the list; else to the chooser.
  back.addEventListener('click', () => call(() => (inArchive ? showList(true) : args.onBack())));
  const closeBtn = h('button', { type: 'button', class: 'pv-x', 'aria-label': MY_FEEDBACK_TEXT.close }, icon(ICON_CLOSE));
  closeBtn.addEventListener('click', () => call(args.onClose));
  const closeLink = phone ? h('button', { type: 'button', class: 'pv-close-link' }, MY_FEEDBACK_TEXT.close) : null;
  closeLink?.addEventListener('click', () => call(args.onClose));
  const pop = h(
    'div',
    {
      class: phone ? 'pv-pop pv-sheet pv-mf' : 'pv-pop pv-mf',
      role: 'dialog',
      tabindex: -1,
      'aria-modal': 'true',
      'aria-labelledby': 'pv-mf-title',
      'data-pintiv': 'my-feedback',
    },
    phone && h('div', { class: 'pv-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'pv-head pv-mf-head' }, back, titleEl, !phone && closeBtn),
    body,
    closeLink,
  );
  pop.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    call(args.onClose);
  }));
  const scrim = h('div', { class: phone ? 'pv-scrim pv-dim' : 'pv-scrim' });
  scrim.addEventListener('click', () => call(args.onClose));

  const message = (title: string | null, text: string, retry: boolean): void => {
    const tryAgain = retry ? h('button', { type: 'button', class: 'pv-linkbtn' }, MY_FEEDBACK_TEXT.tryAgain) : null;
    tryAgain?.addEventListener('click', () => call(load));
    serverBox.replaceChildren(
      h('div', { class: 'pv-mf-msg', role: 'status' }, title && h('b', {}, title), h('p', {}, text), tryAgain),
    );
  };

  const row = (item: MyFeedbackItem): HTMLLIElement => {
    let chip: HTMLElement | null = null;
    try {
      chip = statusChip(ctx.config.statuses, item.statusId);
    } catch {
      // no chip
    }
    const marker = item.hasNewReply ? h('span', { class: 'pv-mf-new' }, h('i', { 'aria-hidden': 'true' }), MY_FEEDBACK_TEXT.newReply) : null;
    const fixed = fixedInText(item.shippedVersion);
    const replies = teamRepliesText(item.teamReplies);
    const btn = h(
      'button',
      { type: 'button', class: 'pv-mf-item', 'data-id': item.id },
      (chip || marker) && h('span', { class: 'pv-mf-top' }, chip, marker),
      h('span', { class: item.preview ? 'pv-mf-text' : 'pv-mf-text pv-mf-none' }, item.preview || MY_FEEDBACK_TEXT.noText),
      fixed && h('span', { class: 'pv-mf-fixed' }, icon(ICON_CHECK), fixed),
      replies && h('span', { class: 'pv-mf-replies' }, replies),
    );
    btn.addEventListener('click', () => call(() => openItem(item.id)));
    btn.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // The browser's own click on Enter is skipped, so the item opens once.
      e.preventDefault();
      call(() => openItem(item.id));
    }));
    return h('li', {}, btn);
  };

  const render = (): void => {
    if (items.length === 0) {
      message(MY_FEEDBACK_TEXT.emptyTitle, MY_FEEDBACK_TEXT.emptyMessage, false);
      return;
    }
    serverBox.replaceChildren(h('ul', { class: 'pv-mf-list' }, ...items.map(row)));
  };

  // The waiting reports, one card per key, kept across re-renders (its thumbnail is decoded
  // once, an open question keeps its focus). A card's object URL goes with it, and all on close.
  const cards = new Map<string, { li: HTMLLIElement; url: string | null; age: HTMLElement }>();
  const dropCard = (key: string): void => {
    const c = cards.get(key);
    if (!c) return;
    cards.delete(key);
    c.li.remove();
    if (c.url) call(() => URL.revokeObjectURL(c.url ?? ''));
  };
  const freeUrls = (): void => {
    for (const k of [...cards.keys()]) dropCard(k);
  };
  let waitGen = 0;
  let waitList: HTMLUListElement | null = null;
  let waitHead: HTMLElement | null = null;
  const cardFor = (w: WaitingCard, now: number): { li: HTMLLIElement; url: string | null; age: HTMLElement } => {
    let img: HTMLElement | null = null;
    let url: string | null = null;
    if (w.shot) {
      try {
        url = URL.createObjectURL(w.shot);
        img = h('img', { src: url, alt: '', decoding: 'async', loading: 'lazy' });
      } catch {
        // no thumbnail
      }
    }
    const age = h('span', { class: 'pv-mf-age' }, savedAge(w.created, now));
    const discard = h('button', { type: 'button', class: 'pv-linkbtn pv-mf-discard', 'aria-label': OFFLINE_TEXT.discardLabel, 'data-pintiv': 'waiting-discard' }, OFFLINE_TEXT.discard);
    const keep = h('button', { type: 'button', class: 'pv-mf-cbtn', 'data-pintiv': 'waiting-keep' }, OFFLINE_TEXT.keep);
    const yes = h('button', { type: 'button', class: 'pv-mf-cbtn pv-mf-cyes', 'data-pintiv': 'waiting-confirm' }, OFFLINE_TEXT.discard);
    const confirm = h(
      'div',
      { class: 'pv-mf-confirm', role: 'alertdialog', 'aria-label': OFFLINE_TEXT.confirmTitle, hidden: true, 'data-pintiv': 'waiting-confirm-box' },
      h('b', {}, OFFLINE_TEXT.confirmTitle),
      h('span', {}, OFFLINE_TEXT.confirmBody),
      h('span', { class: 'pv-mf-cbtns' }, keep, yes),
    );
    const foot = h('span', { class: 'pv-mf-wfoot' }, h('span', {}, OFFLINE_TEXT.sendsWhenOnline), discard);
    const ask = (open: boolean): void => {
      confirm.hidden = !open;
      foot.hidden = open;
      (open ? keep : discard).focus();
    };
    discard.addEventListener('click', () => call(() => ask(true)));
    keep.addEventListener('click', () => call(() => ask(false)));
    confirm.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      // Esc closes the question only, not My feedback.
      e.preventDefault();
      e.stopPropagation();
      call(() => ask(false));
    }));
    yes.addEventListener('click', () =>
      call(() => {
        yes.disabled = true;
        const src = args.waiting;
        if (!src) return;
        // A failed discard (this browser's storage) just reloads the list.
        settle(
          'sheet',
          src
            .discard(w.key)
            .catch(() => false)
            .then(() => {
              if (closed) return;
              // Focus stays in the list: the header once its card is gone.
              loadWaiting(true);
            }),
        );
      }),
    );
    const li = h(
      'li',
      { class: 'pv-mf-wait', 'data-key': w.key },
      h('span', { class: 'pv-mf-thumb', 'aria-hidden': 'true' }, img),
      h(
        'span',
        { class: 'pv-mf-wbody' },
        h('span', { class: 'pv-mf-top' }, h('span', { class: 'pv-mf-wchip' }, icon(ICON_CLOUD_OFF), OFFLINE_TEXT.waiting), age),
        h('span', { class: w.comment ? 'pv-mf-text' : 'pv-mf-text pv-mf-none' }, w.comment || MY_FEEDBACK_TEXT.noText),
        foot,
        confirm,
      ),
    );
    return { li, url, age };
  };
  const renderWaiting = (all: WaitingCard[], focusHead: boolean): void => {
    const list = all.slice(0, 10);
    const keep = new Set(list.map((w) => w.key));
    for (const k of [...cards.keys()]) if (!keep.has(k)) dropCard(k);
    if (!list.length) {
      waitBox.hidden = true;
      waitBox.replaceChildren();
      waitList = null;
      waitHead = null;
      if (focusHead) back.focus();
      return;
    }
    const now = args.waiting?.now?.() ?? Date.now();
    if (!waitList || !waitHead) {
      waitHead = h('h3', { class: 'pv-mf-sec', tabindex: -1 });
      waitList = h('ul', { class: 'pv-mf-list' });
      waitBox.replaceChildren(waitHead, waitList, h('h3', { class: 'pv-mf-sec' }, OFFLINE_TEXT.sentHeader));
    }
    waitHead.textContent = OFFLINE_TEXT.waitingHeader(list.length);
    waitHead.setAttribute('aria-label', OFFLINE_TEXT.waitingLabel(list.length));
    // In order, newest first; a card already in its place isn't moved (its focus stays).
    let prev: Element | null = null;
    for (const w of list) {
      let c = cards.get(w.key);
      if (c) c.age.textContent = savedAge(w.created, now);
      else {
        c = cardFor(w, now);
        cards.set(w.key, c);
      }
      const want: ChildNode | null = prev ? prev.nextSibling : waitList.firstChild;
      if (want !== c.li) waitList.insertBefore(c.li, want);
      prev = c.li;
    }
    waitBox.hidden = false;
    if (focusHead) waitHead.focus();
  };
  function loadWaiting(focusHead = false): void {
    const src = args.waiting;
    if (!src || closed) return;
    const gen = ++waitGen;
    src
      .load()
      .then((list) => {
        if (closed || gen !== waitGen) return;
        renderWaiting(Array.isArray(list) ? list : [], focusHead);
      })
      .catch(() => undefined);
  }

  // My feedback › Archived: its list (null until it loads, or after a failure: then no link).
  let archived: ArchivedList | null = null;
  let archCtrl: AbortController | null = null;
  let inArchive = false;
  /** Bumped when the person changes: a Restore answer from before is the previous person's. */
  let who = 0;
  const restoring = new Set<string>();
  const restoreFailed = new Set<string>();

  const renderArchLink = (): void => {
    const n = archived?.items.length ?? 0;
    archLink.hidden = n === 0 || inArchive;
    if (n === 0) return;
    archLink.setAttribute('aria-label', ARCHIVE_TEXT.linkLabel(n));
    archLink.replaceChildren(h('span', {}, ARCHIVE_TEXT.link(n)), icon(ICON_CHEVRON));
  };

  const archRow = (item: ArchivedItem): HTMLLIElement => {
    const busy = restoring.has(item.id);
    // aria-disabled, not disabled, while it works: a disabled button would drop the focus to the page.
    const restore = h(
      'button',
      { type: 'button', class: 'pv-linkbtn pv-mf-restore', 'aria-label': ARCHIVE_TEXT.restoreLabel, 'data-pintiv': 'restore' },
      ARCHIVE_TEXT.restore,
    );
    if (busy) {
      restore.setAttribute('aria-disabled', 'true');
      restore.setAttribute('aria-busy', 'true');
    }
    restore.addEventListener('click', () => call(() => restoreItem(item.id)));
    const date = shortDate(item.archivedAt);
    const until = shortDate(item.listUntil);
    return h(
      'li',
      { class: 'pv-mf-arch', 'data-id': item.id },
      h('span', { class: 'pv-mf-top' }, h('span', { class: 'pv-mf-achip' }, ARCHIVE_TEXT.archived), date && h('span', { class: 'pv-mf-adate' }, date)),
      h('span', { class: item.preview ? 'pv-mf-text' : 'pv-mf-text pv-mf-none' }, item.preview || MY_FEEDBACK_TEXT.noText),
      h('span', { class: 'pv-mf-afoot' }, h('span', {}, until ? ARCHIVE_TEXT.onListUntil(until) : ''), restore),
      restoreFailed.has(item.id) && h('p', { class: 'pv-th-operr pv-mf-aerr', role: 'alert' }, ARCHIVE_TEXT.restoreFailed),
    );
  };

  const renderArchive = (): void => {
    const list = archived;
    if (!list) return;
    const note = list.keptDays !== null ? [h('p', { class: 'pv-mf-anote' }, ARCHIVE_TEXT.note(list.keptDays))] : [];
    archView.replaceChildren(
      ...note,
      list.items.length ? h('ul', { class: 'pv-mf-list' }, ...list.items.map(archRow)) : h('div', { class: 'pv-mf-msg', role: 'status' }, h('p', {}, ARCHIVE_TEXT.empty)),
    );
  };

  function showArchive(): void {
    if (closed || !archived?.items.length) return;
    inArchive = true;
    restoreFailed.clear();
    titleEl.textContent = ARCHIVE_TEXT.archived;
    waitBox.dataset.away = 'true';
    serverBox.hidden = true;
    archLink.hidden = true;
    renderArchive();
    archView.hidden = false;
    back.focus();
  }

  /** Back to the list from My feedback › Archived; `focusLink`: the focus goes to "Archived (n) ›" (or back). */
  function showList(focusLink: boolean): void {
    if (!inArchive) return;
    inArchive = false;
    titleEl.textContent = MY_FEEDBACK_TEXT.title;
    delete waitBox.dataset.away;
    serverBox.hidden = false;
    archView.hidden = true;
    archView.replaceChildren();
    renderArchLink();
    if (focusLink) (archLink.hidden ? back : archLink).focus();
  }

  function loadArchived(): void {
    if (closed) return;
    archCtrl?.abort();
    const c = (archCtrl = new AbortController());
    api
      .archivedFeedback(ctx, c.signal)
      .then((r) => {
        if (c.signal.aborted || closed) return;
        archCtrl = null;
        // A failure (or Archived off on an older server) just shows no link.
        archived = r.ok ? r.value : null;
        if (inArchive) {
          if (archived?.items.length) renderArchive();
          else showList(true);
        }
        renderArchLink();
      })
      .catch((err: unknown) => fail('sheet', err));
  }

  const restoreButton = (id: string): HTMLElement | null =>
    Array.from(archView.querySelectorAll<HTMLElement>('.pv-mf-arch'))
      .find((e) => e.dataset.id === id)
      ?.querySelector<HTMLElement>('.pv-mf-restore') ?? null;

  /** Restore (DELETE .../archive): back in the list and its pin back on the page; a failure says so under it. */
  function restoreItem(id: string): void {
    if (closed || restoring.has(id) || !archived?.items.some((i) => i.id === id)) return;
    restoring.add(id);
    restoreFailed.delete(id);
    const root = pop.getRootNode() as Document | ShadowRoot;
    const hadFocus = !!root.activeElement && archView.contains(root.activeElement);
    renderArchive();
    // The focus stays on this item's Restore (drawn again as busy).
    if (hadFocus) restoreButton(id)?.focus();
    const gen = who;
    api
      .archive(ctx, id, false, 'my_feedback')
      .then((r) => {
        // The previous person's (identify() or reset() since): nothing of it shows or counts here.
        if (gen !== who) return;
        restoring.delete(id);
        if (r.ok) {
          ctx.emit('feedbackRestored', { from: 'my_feedback' });
          try {
            args.onRestored?.(id);
          } catch (err) {
            fail('sheet', err);
          }
        } else restoreFailed.add(id);
        if (closed) return;
        if (r.ok && archived) {
          const i = archived.items.findIndex((x) => x.id === id);
          archived = { ...archived, items: archived.items.filter((x) => x.id !== id) };
          // The list has it again; "Archived (n) ›" counts one less (also when the person already went back).
          load();
          renderArchLink();
          if (!inArchive) return;
          if (!archived.items.length) return showList(true);
          renderArchive();
          // The focus goes to the next item's Restore (or the one before), not the page.
          const rows = archView.querySelectorAll<HTMLElement>('.pv-mf-restore');
          (rows[Math.max(0, Math.min(i, rows.length - 1))] ?? back).focus();
          return;
        }
        if (!inArchive) return;
        renderArchive();
        restoreButton(id)?.focus();
      })
      .catch((err: unknown) => {
        restoring.delete(id);
        fail('sheet', err);
      });
  }
  archLink.addEventListener('click', () => call(showArchive));

  const openItem = (id: string): void => {
    const item = items.find((i) => i.id === id);
    if (!item || closed) return;
    ctx.emit('myFeedbackItemOpened');
    if (item.hasNewReply && !seenSent.has(id) && seenSent.size < MAX_ITEMS) {
      seenSent.add(id);
      // Fire and forget: the marker clears once the server took it (and stays on a failure).
      api
        .seen(ctx, id)
        .then((r: Result<boolean>) => {
          if (!r.ok) {
            seenSent.delete(id);
            return;
          }
          items = items.map((i) => (i.id === id ? { ...i, hasNewReply: false } : i));
          shownOption?.markSeen(id);
          if (closed) return;
          const old = Array.from(body.querySelectorAll<HTMLElement>('.pv-mf-item')).find((b) => b.dataset.id === id);
          const fresh = items.find((i) => i.id === id);
          if (old && fresh) {
            const focused = (pop.getRootNode() as Document | ShadowRoot).activeElement === old;
            const li = row(fresh);
            old.parentElement?.replaceWith(li);
            if (focused) li.querySelector('button')?.focus();
          }
        })
        .catch((err: unknown) => fail('sheet', err));
    }
    args.onOpenItem(item);
  };

  const apply = (r: Result<MyFeedbackItem[]>): void => {
    if (r.ok) {
      items = sortNewestFirst(r.value);
      render();
    } else message(null, r.featureOff ? MY_FEEDBACK_TEXT.off : MY_FEEDBACK_TEXT.failed, !r.featureOff);
  };

  function load(): void {
    if (closed) return;
    ctrl?.abort();
    const c = (ctrl = new AbortController());
    serverBox.replaceChildren(h('div', { class: 'pv-mf-msg', role: 'status' }, h('p', {}, MY_FEEDBACK_TEXT.loading)));
    serverBox.setAttribute('aria-busy', 'true');
    api
      .myFeedback(ctx, c.signal)
      .then((r) => {
        if (c.signal.aborted || closed) return;
        ctrl = null;
        serverBox.removeAttribute('aria-busy');
        apply(r);
      })
      .catch((err: unknown) => fail('sheet', err));
  }

  layer.append(scrim, pop);
  cleanups.push(trapFocus(pop, () => args.extraFocus?.() ?? []));
  if (args.initial) apply({ ok: true, value: args.initial });
  else load();
  loadArchived();
  if (args.waiting) {
    loadWaiting();
    let sentSince = false;
    const off = args.waiting.watch((sent) =>
      call(() => {
        if (closed) return;
        loadWaiting();
        // One went: the server's list has it now (once per burst of sends).
        if (sent && !sentSince) {
          sentSince = true;
          setTimeout(
            guard('sheet', () => {
              sentSince = false;
              call(load);
            }),
            500,
          );
        }
      }),
    );
    cleanups.push(off, freeUrls);
  }
  ctx.emit('myFeedbackOpened');
  back.focus();

  return {
    el: pop,
    close: () => {
      if (closed) return;
      closed = true;
      ctrl?.abort();
      ctrl = null;
      archCtrl?.abort();
      archCtrl = null;
      for (const c of cleanups.splice(0)) call(c);
      scrim.remove();
      pop.remove();
    },
    refresh: () =>
      call(() => {
        load();
        loadArchived();
      }),
    whoChanged: () =>
      call(() => {
        if (closed) return;
        const active = (pop.getRootNode() as Document | ShadowRoot).activeElement;
        const hadFocus = !!active && body.contains(active);
        // A load still on its way is the previous person's: dropped with their cards.
        waitGen++;
        renderWaiting([], false);
        items = [];
        archived = null;
        who++;
        restoring.clear();
        showList(false);
        renderArchLink();
        load();
        loadArchived();
        loadWaiting();
        if (hadFocus) back.focus();
      }),
  };
}

export const MY_FEEDBACK_CSS = `
.pv-mf-badge{background:var(--pv-soft);color:var(--pv-link);font-size:13px;font-weight:600;border-radius:999px;padding:3px 10px;white-space:nowrap}
.pv-mf-badge[hidden]{display:none}
.pv-mf-head{align-items:center;justify-content:flex-start;margin-bottom:12px}
.pv-mf-head .pv-title{flex:1;margin:0}
.pv-mf-back .pv-ic{transform:scaleX(-1)}
.pv-mf-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.pv-mf-item{all:unset;box-sizing:border-box;width:100%;display:grid;gap:6px;padding:14px;border-radius:14px;border:1px solid var(--pv-line);cursor:pointer;color:var(--pv-ink)}
.pv-mf-item:hover{background:var(--pv-soft)}
.pv-mf-item:focus-visible,.pv-mf .pv-linkbtn:focus-visible,.pv-close-link:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-top{display:flex;align-items:center;gap:8px}
.pv-mf-new{margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--pv-link);font-size:12px;font-weight:600}
.pv-mf-new i{width:8px;height:8px;border-radius:50%;background:var(--pv-blue)}
.pv-mf-text{font-size:15px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.pv-mf-none{color:var(--pv-muted)}
.pv-mf-fixed{display:flex;align-items:center;gap:5px;font-size:13px;font-weight:500}
.pv-mf-fixed .pv-ic{color:#1f8a4c}
.pv-mf-replies{color:var(--pv-muted);font-size:12.5px}
.pv-mf-msg{text-align:center;color:var(--pv-muted);padding:24px 12px}
.pv-mf-msg b{display:block;color:var(--pv-ink);font-weight:600}
.pv-mf-waiting[hidden],.pv-mf-waiting[data-away],.pv-mf-server[hidden],.pv-mf-archview[hidden]{display:none}
.pv-mf-sec{margin:4px 0 10px;font-size:14px;font-weight:500;color:var(--pv-muted)}
.pv-mf-sec:focus{outline:none}.pv-mf-sec:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-waiting .pv-mf-sec:last-child{margin-top:16px}
.pv-mf-wait{display:flex;gap:12px;padding:12px;border-radius:14px;background:var(--pv-soft)}
.pv-mf-thumb{flex:none;width:44px;height:64px;border-radius:6px;border:1px solid var(--pv-line);background:var(--pv-surface);overflow:hidden}
.pv-mf-thumb img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.pv-mf-wbody{flex:1;min-width:0;display:grid;gap:6px}
.pv-mf-wchip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:8px;background:var(--pv-line);color:var(--pv-muted);font-size:12.5px;font-weight:500}
.pv-mf-age{color:var(--pv-muted);font-size:12.5px}
.pv-mf-wfoot{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--pv-muted);font-size:13px}
.pv-mf-wfoot[hidden],.pv-mf-confirm[hidden]{display:none}
.pv-mf-discard{font-size:14px;font-weight:500}
.pv-mf-confirm{display:grid;gap:4px;font-size:13px;color:var(--pv-muted)}
.pv-mf-confirm b{color:var(--pv-ink);font-weight:600}
.pv-mf-cbtns{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.pv-mf-cbtn{all:unset;box-sizing:border-box;height:32px;padding:0 12px;border-radius:8px;font-size:14px;font-weight:500;cursor:pointer;color:var(--pv-ink);background:var(--pv-surface);border:1px solid var(--pv-line);line-height:30px}
.pv-mf-cyes{background:#c4231c;border-color:#c4231c;color:#fff}
.pv-mf-cbtn:focus-visible,.pv-mf-discard:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-cbtn[disabled]{opacity:.6;cursor:default}
.pv-mf-msg p{margin:6px 0 10px}
@media (prefers-color-scheme:dark){.pv-mf-new i{background:var(--pv-ring,#9d8cff)}.pv-mf-fixed .pv-ic{color:#6fd39a}}
`;
