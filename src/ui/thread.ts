// A pin's thread: a small card beside the pin (a bottom sheet on phones). "Feedback", the status
// chip, ⋯ (your own feedback: Archive, Edit and Delete, or Archive and Delete once the team acted on it; no Archive with My feedback off) and ✕; the comment with its upvote box at the right and
// its reactions; the replies (⋯ on your own), each with its reactions; a Reply field with 📎 for
// images. Each message's text, images and reactions start under its author's name (the 24 px avatar
// and the 8 px gap); a reaction shows as a chip once someone gave it (any emoji), and ☺ (after the
// chips, or on a hovered message) opens the emoji picker. Never anyone else's screenshot or images:
// the thread has none. Every listener and async path catches its errors (pintiv's own go to
// diagnostics.ts); nothing is logged; requests are only ever made on open or on a click (no retry
// loop), and at most one per comment and emoji, one upvote, one reply, one edit or delete at a time.
import type { CoreContext, PintivEvent, PintivEventProperties, SdkConfig } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import { api, emojiKey, type Author, type Byline, type Reaction, type ReactionFrom, type Thread, type ThreadImage } from './api.ts';
import { statusChip } from './chip.ts';
import { openEmojiPicker, type PickerHandle, type PickFrom } from './emoji/load.ts';
import { isUpvoteEmoji, REACTION_TEXT, reactedIn, setChip, shownReactions, UPVOTE_EMOJI, withReaction } from './reactions.ts';
import { setUpvoteBox, upvoteBox } from './upvote.ts';
import { guard, settle } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { CHIP_ICONS, growField, isSendKey } from './field.ts';
import { ICON_CLOSE, ICON_MARK, ICON_SEND } from './icons.ts';
import { imageTray, wireDropAndPaste, type ImageTray } from './images.ts';

/** The most replies kept in the box (the API sends at most the newest 200). */
export const MAX_REPLIES = 200;
/** A reply: at most this many code points, after trimming. */
export const MAX_REPLY = 2000;
/** An edited comment: at most this many code points (the comment's own limit). */
export const MAX_COMMENT = 5000;

export const THREAD_TEXT = {
  title: 'Feedback',
  you: 'You',
  tester: 'App user',
  anotherTester: 'Another app user',
  team: 'The team',
  teamTag: 'Team',
  reply: 'Reply',
  sendReply: 'Send reply',
  sending: 'Sending',
  attach: 'Attach images',
  replyFailed: "Couldn't send. Try again.",
  imagesRefused: 'Sent without the images.',
  loadFailed: "Couldn't load this thread.",
  tryAgain: 'Try again',
  loading: 'Loading',
  label: 'Pin thread',
  close: 'Close',
  more: 'More',
  edit: 'Edit',
  editLabel: 'Edit the text',
  del: 'Delete',
  save: 'Save',
  cancel: 'Cancel',
  edited: '(edited)',
  deleteComment: 'Delete this comment?',
  deleteReply: 'Delete this reply?',
  editClosed: "The team has replied, so this can't be changed now.",
  saveFailed: "Couldn't save. Try again.",
  deleteFailed: "Couldn't delete. Try again.",
  archive: 'Archive',
  archiveFailed: "Couldn't archive. Try again.",
  addReaction: 'Add reaction',
  reactions: 'Reactions',
  reactionLimit: REACTION_TEXT.limit,
  replies: 'Replies',
  openImage: (n: number): string => `Open image ${n}`,
  justNow: 'just now',
} as const;

export { reactionLabel } from './reactions.ts';

/**
 * Someone else's byline the server named (`identified`: a person the site identified, with the
 * name it gives), or its "App user" / "Another app user" (`tester`); null for anything else, and for
 * your own and the team's messages, which show as before whatever a byline says.
 */
const otherByline = (author: Author, byline: Byline | null | undefined): Byline | null =>
  author === 'tester' && (byline?.kind === 'identified' || byline?.kind === 'tester') ? byline : null;

/**
 * Who wrote it, as people see it. Someone else's message shows the server's byline as it comes
 * (a person the site identified by the name the server gives, or "App user"); with none (an older
 * server), the feedback's own author is "App user" and another tester's reply "Another app user".
 * "You" and "The team" either way.
 */
export function authorLabel(author: Author, as: 'comment' | 'reply', byline?: Byline | null): string {
  if (author === 'you') return THREAD_TEXT.you;
  if (author === 'team') return THREAD_TEXT.team;
  const b = otherByline(author, byline);
  if (b) return b.name;
  return as === 'reply' ? THREAD_TEXT.anotherTester : THREAD_TEXT.tester;
}

/** The team's name as the config gives it (at most 60 code points), else null. */
export const teamLabel = (name: string | null | undefined): string | null => {
  const t = typeof name === 'string' ? name.trim() : '';
  return t.length > 0 ? Array.from(t).slice(0, 60).join('') : null;
};

const firstLetter = (s: string): string => (Array.from(s.trim())[0] ?? '').toUpperCase();

/**
 * The avatar: the pintiv mark for you (white on brand blue) and for testers (grey); the
 * team's initial; a person the site identified gets the initial the server gives, in a round
 * avatar of their own. Decorative: the name is beside it.
 */
export function avatar(who: Author, teamInitial: string | null = null, byline?: Byline | null): HTMLElement {
  if (who === 'team') return h('span', { class: 'pv-av pv-av-team', 'aria-hidden': 'true' }, firstLetter(teamInitial ?? THREAD_TEXT.team) || 'T');
  const b = otherByline(who, byline);
  if (b?.kind === 'identified') return h('span', { class: 'pv-av pv-av-id', 'aria-hidden': 'true', 'data-initial': '' }, b.initial);
  return h('span', { class: who === 'you' ? 'pv-av pv-av-me' : 'pv-av', 'aria-hidden': 'true', 'data-mark': '' }, icon(ICON_MARK(11, 13)));
}

const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'} ago`;

/**
 * "just now", "5 minutes ago", "1 hour ago", "2 days ago", "3 weeks ago", "4 months ago",
 * "1 year ago" (the largest whole unit, as on mobile). A time in the future (a skewed clock) is
 * "just now"; a malformed one is null (the line leaves it out).
 */
export function relativeAge(iso: string, now: number | Date = Date.now()): string | null {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  const n = typeof now === 'number' ? now : now.getTime();
  if (!Number.isFinite(t) || !Number.isFinite(n)) return null;
  const s = Math.floor((n - t) / 1000);
  if (s < 60) return THREAD_TEXT.justNow;
  const m = Math.floor(s / 60);
  if (m < 60) return plural(m, 'minute');
  const hr = Math.floor(m / 60);
  if (hr < 24) return plural(hr, 'hour');
  const d = Math.floor(hr / 24);
  if (d < 7) return plural(d, 'day');
  if (d < 30) return plural(Math.floor(d / 7), 'week');
  // 11 at most: 360 to 364 days is still under a year, never '12 months ago'.
  if (d < 365) return plural(Math.min(11, Math.max(1, Math.floor(d / 30))), 'month');
  return plural(Math.floor(d / 365), 'year');
}

/**
 * The bar's hint while a thread is open: "Pin 2 of 5. ← → to step through. Esc to close."
 * `index` is 1-based; with one pin, there's nothing to step through.
 */
export function stepHint(index: number, total: number): string {
  const t = Math.max(1, Math.floor(total) || 1);
  const i = Math.min(t, Math.max(1, Math.floor(index) || 1));
  return t > 1 ? `Pin ${i} of ${t} · ← → to step through · Esc to close` : `Pin ${i} of ${t} · Esc to close`;
}

/** Trimmed and cut to `max` code points (a reply's 2,000 by default). */
export const cleanReply = (text: string, max: number = MAX_REPLY): string => Array.from(text.trim()).slice(0, max).join('');

export type ThreadCtx = Pick<CoreContext, 'apiBase' | 'headers' | 'originRefused' | 'emit'> & {
  readonly config: Pick<SdkConfig, 'statuses'>;
};

/** What's known from the pin list, shown at once while the thread loads. */
export interface ThreadPreview {
  upvotes: number;
  upvoted: boolean;
  statusId: string | null;
  version: string | null;
  preview: string;
  /** The pin's reply count (optional). */
  replies?: number;
  /** The caller's own feedback (optional: the line says "You" before the thread is in). */
  mine?: boolean;
  /** Optional (a Pin has them): when it was sent, edited, and its reactions. */
  createdAt?: string | null;
  editedAt?: string | null;
  reactions?: Reaction[];
  /** Who wrote it, as the server gives it (a Pin has it from newer servers). */
  byline?: Byline;
}

export interface ThreadState {
  upvotes: number;
  upvoted: boolean;
  replies: number;
  /** The feedback's reactions now (👍 as the upvote, first, when it has any), server-confirmed. */
  reactions: Reaction[];
}

export interface ThreadOptions {
  ctx: ThreadCtx;
  /** pintiv's layer (.pv-layer): the box (and a phone's scrim) is appended to it. */
  layer: HTMLElement;
  phone: boolean;
  feedbackId: string;
  preview?: ThreadPreview;
  /** Positions the box beside the pin (computers only); called again when its height changes. */
  place: (box: HTMLElement) => void;
  /** ← or → while focus isn't in a text field. */
  onStep?: (dir: -1 | 1) => void;
  /** Esc, the close button or (phone) the scrim: the lead calls close(). */
  onClose: () => void;
  /** The reactions or the reply count changed (server-confirmed). */
  onChange?: (state: ThreadState) => void;
  /** Anything in the thread changed for good (a reply, a reaction, an edit or a delete): a kept copy is stale. */
  onMutated?: () => void;
  /**
   * Whether this visitor may reply (default true). False when Pins, Similar and My feedback are
   * all off for them: the reply field is left out (the server would refuse a reply with a 403).
   */
  canReply?: boolean;
  /**
   * Whether ⋯ on your own feedback offers Archive (default true). False when My feedback is off for
   * this visitor: the archived list (My feedback › Archived) is the only way back, so with it off
   * Archive is left out; Edit and Delete stay.
   */
  canArchive?: boolean;
  /** Your feedback was deleted (the lead closes the thread and drops the pin); else onClose. */
  onDeleted?: (feedbackId: string) => void;
  /**
   * Your feedback was archived (server-confirmed; hidden for you only): the lead closes the thread,
   * takes the pin off the page and offers Undo. Else onClose. Called even when the thread was closed
   * while the request was on its way (the archive happened all the same).
   */
  onArchived?: (feedbackId: string) => void;
  /** The team's name for its replies (and its avatar's initial); else "The team". */
  teamName?: string | null;
  /**
   * Called once the box is on the page, with its message list; what it returns runs as the box
   * closes. On a phone the lead docks the sheet (and its reply field) on the keyboard with it.
   */
  onMount?: (box: HTMLElement, parts: { scroll: HTMLElement; text: HTMLTextAreaElement }) => (() => void) | void;
}

export interface ThreadHandle {
  el: HTMLElement;
  /** Removes the box; drops the load. A reaction or reply already sent still reports onChange. */
  close(): void;
  /** Focuses the reply field (or the box while the thread loads). */
  focus(): void;
}

type Load = 'loading' | 'loaded' | 'failed';
type Mode = { id: string; kind: 'edit' | 'confirm' } | null;
type MenuKind = 'edit' | 'confirm' | 'archive';
/** What a reaction is on, as analytics name it. */
type ReactOn = 'feedback' | 'reply' | 'team_reply';
/** A message's reaction parts, kept across renders (so an open picker keeps its ☺). */
interface ReactParts {
  row: HTMLElement;
  addWrap: HTMLElement;
  add: HTMLButtonElement;
  lineWrap: HTMLElement;
  lineAdd: HTMLButtonElement;
}
interface Msg {
  id: string;
  author: Author;
  as: 'comment' | 'reply';
  text: string;
  createdAt: string | null;
  editedAt: string | null;
  images?: ThreadImage[] | undefined;
  /** Who wrote it, as the server gives it (absent from older servers). */
  byline?: Byline | undefined;
}

const ICON_MORE: Icon = [16, 16, '0 0 24 24', ['circle', { cx: 5, cy: 12, r: 2, fill: 'currentColor' }], ['circle', { cx: 12, cy: 12, r: 2, fill: 'currentColor' }], ['circle', { cx: 19, cy: 12, r: 2, fill: 'currentColor' }]];
// The menu's icons, as drawn (16 px, 1.2 px strokes): Archive and Edit in ink, Delete in red.
const menuIcon = (d: string): Icon => [16, 16, '0 0 24 24', ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]];
export const ICON_ARCHIVE = menuIcon('M4.5 4h15A1.5 1.5 0 0 1 21 5.5v2A1.5 1.5 0 0 1 19.5 9h-15A1.5 1.5 0 0 1 3 7.5v-2A1.5 1.5 0 0 1 4.5 4ZM5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4');
export const ICON_EDIT = menuIcon('M15.5 5.5l3 3M4 20l1-4L16.2 4.8a2.1 2.1 0 0 1 3 3L8 19l-4 1Z');
export const ICON_TRASH = menuIcon('M3.5 6h17M8.5 6V4.5A1.5 1.5 0 0 1 10 3h4a1.5 1.5 0 0 1 1.5 1.5V6M5.5 6l1 13.5A2 2 0 0 0 8.5 21.5h7a2 2 0 0 0 2-2L18.5 6M10 11v6M14 11v6');
export const ICON_SMILE: Icon = [14, 14, '0 0 24 24',
  ['circle', { cx: 12, cy: 12, r: 9.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }],
  ['path', { d: 'M8 14.5a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' }]];

const n0 = (n: number): number => Math.max(0, Math.floor(n) || 0);
/** One request per comment and emoji. */
const flightKey = (id: string, emoji: string): string => `${id} ${emojiKey(emoji)}`;

export function openThread(o: ThreadOptions): ThreadHandle {
  const { ctx, phone, feedbackId } = o;
  const pv = o.preview;
  const teamName = teamLabel(o.teamName);
  let thread: Thread | null = null;
  let load: Load = 'loading';
  // The feedback's upvote (its 👍) and its other reactions; each reply's are on the reply.
  let upvotes = n0(pv?.upvotes ?? 0);
  let upvoted = pv?.upvoted === true;
  let upBusy = false;
  /** Counts each upvote start and finish: a reaction answer carries the upvote only when none came since it was sent. */
  let upTurn = 0;
  let fbReacts: Reaction[] = pv?.reactions ? pv.reactions.map((r) => ({ ...r })) : [];
  let replyCount = Math.max(0, pv?.replies ?? 0);
  /** Reactions on their way: what each wants, by comment and emoji. */
  const inflight = new Map<string, { id: string; emoji: string; want: boolean }>();
  /** By comment: how many reaction requests were sent, and the number of the newest answer applied. */
  const reactSent = new Map<string, number>();
  const reactApplied = new Map<string, number>();
  const parts = new Map<string, ReactParts>();
  let picker: PickerHandle | null = null;
  let pickerBtn: HTMLElement | null = null;
  /** The picker being opened (its chunk may still be loading): a newer open or a close drops it. */
  let pickerTok: object | null = null;
  let sending = false;
  let replyFailed = false;
  let closed = false;
  let loadCtrl: AbortController | null = null;
  // Edit and delete: one message at a time, one request at a time.
  let mode: Mode = null;
  let draft = '';
  let busy = false;
  let opError: { id: string; text: string } | null = null;
  const closedIds = new Set<string>();
  let menuBtn: HTMLElement | null = null;
  let composing = false;
  const cleanups: (() => void)[] = [];
  /** The focused element in pintiv's shadow root (or the document, outside one). */
  const active = (): Element | null => {
    const r = box.getRootNode();
    // By shape, not class: a root from another realm (or a test DOM) still answers.
    return 'activeElement' in r ? ((r as Document | ShadowRoot).activeElement ?? null) : null;
  };

  const on = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void): void => {
    const g = guard('thread', fn) as EventListener;
    t.addEventListener(type, g);
    cleanups.push(() => t.removeEventListener(type, g));
  };
  /** For elements rebuilt on each render: dropped with them (no cleanup to keep). */
  const onEl = <E extends Event>(t: EventTarget, type: string, fn: (e: E) => void): void => t.addEventListener(type, guard('thread', fn) as EventListener);
  const emit = (event: PintivEvent, props?: PintivEventProperties): void => {
    try {
      ctx.emit(event, props);
    } catch {
      // the host's analytics failed
    }
  };
  const call = (fn: (() => void) | undefined): void => {
    try {
      fn?.();
    } catch {
      // the lead's handler failed
    }
  };

  // The parts that don't change.
  const chipSlot = h('span', { class: 'pv-th-chipslot' });
  const headMore = h('button', { type: 'button', class: 'pv-th-more', 'aria-label': THREAD_TEXT.more, 'aria-haspopup': 'menu', 'aria-expanded': 'false', hidden: true }, icon(ICON_MORE));
  const closeBtn = h('button', { type: 'button', class: 'pv-th-x', 'aria-label': THREAD_TEXT.close }, icon(ICON_CLOSE));
  const top = h('div', { class: 'pv-th-top' }, h('p', { class: 'pv-th-title' }, THREAD_TEXT.title), chipSlot, h('span', { class: 'pv-th-mw pv-th-hmw' }, headMore), closeBtn);
  const menu = h('div', { class: 'pv-th-menu', role: 'menu' });
  const first = h('div', { class: 'pv-th-first' });
  // The feedback's upvote, its own box at the right of the comment (kept across renders).
  const upBox = upvoteBox({ count: upvotes, upvoted, interactive: true });
  upBox.classList.add('pv-th-up');
  on(upBox, 'click', () => toggleUpvote('box'));
  // A reaction the server refused for the comment's 20-emoji limit, said politely.
  const reactNote = h('p', { class: 'pv-th-rnote', role: 'status', 'aria-live': 'polite' });
  const statusSlot = h('div', { class: 'pv-th-state' });
  const list = h('ul', { class: 'pv-th-replies', 'aria-label': THREAD_TEXT.replies });
  const scroll = h('div', { class: 'pv-th-scroll' }, first, statusSlot, list, reactNote);
  const text = h('textarea', { class: 'pv-th-text', rows: 1, placeholder: THREAD_TEXT.reply, 'aria-label': THREAD_TEXT.reply });
  const attach = h('button', { type: 'button', class: 'pv-th-clip', 'aria-label': THREAD_TEXT.attach }, icon(CHIP_ICONS.images));
  const send = h('button', { type: 'button', class: 'pv-send pv-th-send', 'aria-label': THREAD_TEXT.sendReply, disabled: true }, icon(ICON_SEND));
  const field = h('div', { class: 'pv-th-field' }, text, attach, send);
  const noteEl = h('p', { class: 'pv-th-note', role: 'status' });
  const errBox = h('div', { class: 'pv-th-err', role: 'alert' });
  let tray: ImageTray | null = null;
  const foot = h('div', { class: 'pv-th-foot', hidden: true });
  const box = h(
    'div',
    {
      class: phone ? 'pv-composer pv-th pv-sheet' : 'pv-composer pv-th',
      role: 'dialog',
      tabindex: -1,
      'aria-modal': 'true',
      'aria-label': THREAD_TEXT.label,
      'data-pintiv': 'thread',
    },
    phone && h('div', { class: 'pv-grab', 'aria-hidden': 'true' }),
    top,
    scroll,
    foot,
  );
  const scrim = phone ? h('div', { class: 'pv-scrim pv-dim', 'data-pintiv': 'thread-scrim' }) : null;
  if (o.canReply !== false) {
    try {
      tray = imageTray({
        emit: (e, p) => emit(e as PintivEvent, p),
        onChange: () => {
          renderSend();
          placeNow();
        },
        note: (t) => void (noteEl.textContent = t),
        // The last image removed from the keyboard: the focus goes back to the reply field.
        onEmpty: () => text.focus({ preventScroll: true }),
      });
      foot.append(tray.el);
      // A drop or paste while a reply is sending is refused: the send already took its images.
      cleanups.push(wireDropAndPaste(foot, tray, () => sending));
    } catch {
      // No images then: the reply field still works.
      tray = null;
    }
    attach.hidden = tray === null;
    foot.append(field, noteEl, errBox);
  }

  const author = (): Author => (thread ? thread.author : pv?.mine ? 'you' : 'tester');
  const nameOf = (a: Author, as: 'comment' | 'reply', b?: Byline): string => (a === 'team' ? (teamName ?? THREAD_TEXT.team) : authorLabel(a, as, b));
  /** The team acted after this message (a team reply after it): the server would say edit_closed. */
  const teamAfter = (id: string): boolean => {
    const rs = thread?.replies ?? [];
    const i = id === feedbackId ? -1 : rs.findIndex((r) => r.id === id);
    return rs.slice(i + 1).some((r) => r.author === 'team');
  };
  /**
   * Whether `id` can still be edited: the team hasn't acted since it was written (no team reply after
   * it, and no 409 edit_closed for it, which is how a status change shows). A reply's delete has the
   * same cut-off; the feedback's own delete has none: see canDelete.
   */
  const canManage = (id: string): boolean => load === 'loaded' && !closedIds.has(id) && !teamAfter(id);
  /**
   * Whether Edit shows for `id`: the server's `editable` when it gave one (it also
   * counts a status change and a reply the team kept private), else as before (canManage). A 409
   * edit_closed for it hides it either way. Delete doesn't follow it: see canDelete.
   */
  const canEdit = (id: string): boolean => {
    const flag = id === feedbackId ? thread?.editable : thread?.replies.find((r) => r.id === id)?.editable;
    return flag === undefined ? canManage(id) : flag && load === 'loaded' && !closedIds.has(id);
  };
  /** Whether `id` can be deleted: your own feedback always (the server lets you, after the team acted too), a reply only while it can be edited. */
  const canDelete = (id: string): boolean => (id === feedbackId ? load === 'loaded' : canManage(id));
  /**
   * Archive: your own feedback, once its thread is in (no cut-off: the team keeps it as it is), and
   * only while My feedback is on for you (its Archived list is the only way to get it back).
   */
  const canArchive = (): boolean => o.canArchive !== false && load === 'loaded' && thread?.author === 'you';
  const msgOf = (id: string): Msg | null => {
    if (!thread) return null;
    if (id === feedbackId) return { id, author: thread.author, as: 'comment', text: thread.comment, createdAt: thread.createdAt, editedAt: thread.editedAt, images: thread.images, byline: thread.byline };
    const r = thread.replies.find((x) => x.id === id);
    return r ? { ...r, as: 'reply' } : null;
  };

  const msgNode = (id: string): HTMLElement | undefined => Array.from(box.querySelectorAll<HTMLElement>('.pv-th-msg')).find((e) => e.dataset.id === id);

  const placeNow = (): void => {
    if (phone || closed) return;
    try {
      o.place(box);
    } catch {
      // the lead's placement failed: the box stays where it is
    }
  };

  // ⋯: your own comment's (in the header) is Archive, Edit and Delete (no Archive with My feedback
  // off); your own replies' (on the row) Edit and Delete. Once the team acted on your feedback its ⋯
  // has no Edit: the server refuses it (the thread's `editable` says so; from an older server, a
  // team reply after it or a 409 does).
  // Archive needs no question (Undo is on its toast); Delete, for good, asks first.
  const openMenu = (id: string, btn: HTMLElement): void => {
    closePicker(false);
    closeMenu(false);
    const item = (label: string, kind: MenuKind, ic: Icon): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: kind === 'confirm' ? 'pv-th-mi pv-th-red' : 'pv-th-mi', role: 'menuitem', 'data-kind': kind }, icon(ic), label);
      onEl(b, 'click', () => (kind === 'archive' ? settle('thread', archive()) : startMode(id, kind)));
      return b;
    };
    const items = [
      id === feedbackId && canArchive() ? item(THREAD_TEXT.archive, 'archive', ICON_ARCHIVE) : null,
      canEdit(id) ? item(THREAD_TEXT.edit, 'edit', ICON_EDIT) : null,
      item(THREAD_TEXT.del, 'confirm', ICON_TRASH),
    ].filter((b): b is HTMLButtonElement => b !== null);
    menu.replaceChildren(...items);
    menu.dataset.for = id;
    btn.setAttribute('aria-expanded', 'true');
    btn.parentElement?.append(menu);
    menuBtn = btn;
    items[0]?.focus({ preventScroll: true });
  };
  function closeMenu(focusBack: boolean): void {
    if (!menuBtn) return;
    const b = menuBtn;
    menuBtn = null;
    menu.remove();
    b.setAttribute('aria-expanded', 'false');
    if (focusBack && b.isConnected) b.focus({ preventScroll: true });
  }
  const moreBtn = (id: string): HTMLElement => {
    const b = h('button', { type: 'button', class: 'pv-th-more', 'aria-label': THREAD_TEXT.more, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon(ICON_MORE));
    onEl(b, 'click', () => (menuBtn === b ? closeMenu(true) : openMenu(id, b)));
    return h('span', { class: 'pv-th-mw' }, b);
  };

  const pickerOpen = (): boolean => {
    try {
      return picker !== null && picker.isOpen();
    } catch {
      return false;
    }
  };
  /** The picker's ☺ is shown again as closed; the picker itself is already closing (or gone). */
  const pickerGone = (): void => {
    pickerBtn?.setAttribute('aria-expanded', 'false');
    picker = null;
    pickerBtn = null;
    pickerTok = null;
  };
  function closePicker(focusBack: boolean): void {
    pickerTok = null;
    const p = picker;
    const btn = pickerBtn;
    if (!p) return;
    pickerGone();
    // Back to the ☺ it opened from when it's still shown, else the message's other ☺.
    const shown = btn !== null && box.contains(btn) && !btn.closest('[hidden]');
    try {
      p.close(focusBack && shown);
    } catch {
      // already gone
    }
    if (focusBack && !shown && btn) {
      for (const pt of parts.values()) if (pt.add === btn && box.contains(pt.lineAdd)) pt.lineAdd.focus({ preventScroll: true });
    }
  }
  /** What a message is, for analytics: the feedback, an app user's reply or the team's. */
  const onOf = (id: string): ReactOn => (id === feedbackId ? 'feedback' : thread?.replies.find((r) => r.id === id)?.author === 'team' ? 'team_reply' : 'reply');
  /** Whether the caller gave `emoji` on a message (the feedback's 👍: the upvote). */
  const isPicked = (id: string, emoji: string): boolean => (id === feedbackId && isUpvoteEmoji(emoji) ? upvoted : reactedIn(reactsOf(id), emoji));
  /** Opens the emoji picker from a message's ☺ (its chunk loads the first time; a failure changes nothing). */
  function openPicker(id: string, btn: HTMLElement): void {
    if (closed || load !== 'loaded') return;
    if (pickerOpen() || picker) {
      const same = pickerBtn === btn;
      closePicker(same);
      if (same) return;
    }
    // Still loading from an earlier ☺: never two.
    if (pickerTok) return;
    closeMenu(false);
    const tok = {};
    pickerTok = tok;
    void openEmojiPicker({
      anchor: btn,
      // The picker's listeners and callbacks: what they throw is pintiv's own error.
      guard: (fn) => guard('sheet', fn),
      // A phone's sheet goes in pintiv's layer: the docked box is transformed and clips its
      // overflow, so a fixed sheet inside it would be placed against the box and cut off.
      mount: phone ? o.layer : box,
      phone,
      isPicked: (e) => {
        try {
          return isPicked(id, e);
        } catch {
          return false;
        }
      },
      onPick: (e, from) => {
        try {
          pick(id, e, from);
        } catch {
          // never into the page
        }
      },
      onClose: () => {
        try {
          if (pickerTok === tok || (picker !== null && pickerBtn === btn && !pickerOpen())) pickerGone();
        } catch {
          // already gone
        }
      },
      emitSearched: (n) => emit('emojiSearched', { count: n0(n) }),
    })
      .then((hd) => {
        if (pickerTok !== tok) {
          // Closed (or another opened) while loading.
          hd?.close(false);
          return;
        }
        if (!hd || closed || !btn.isConnected) {
          pickerTok = null;
          hd?.close(false);
          return;
        }
        picker = hd;
        pickerBtn = btn;
        btn.setAttribute('aria-expanded', 'true');
        // Outside the box on a phone, so the box's Tab trap doesn't see it: Tab stays in the sheet.
        if (phone) trapFocus(hd.el);
        emit('emojiPickerOpened', { on: onOf(id) });
      })
      .catch(() => {
        if (pickerTok === tok) pickerTok = null;
      });
  }
  /** The picker's pick: the feedback's 👍 is the upvote; anything else a reaction, on or off. */
  function pick(id: string, emoji: string, from: PickFrom): void {
    if (id === feedbackId && isUpvoteEmoji(emoji)) toggleUpvote('picker', from);
    else toggleReaction(id, emoji, from);
  }

  /** A message's reactions now (the feedback's without its upvote). */
  function reactsOf(id: string): Reaction[] {
    if (id === feedbackId) return fbReacts;
    return thread?.replies.find((r) => r.id === id)?.reactions ?? [];
  }
  function setReacts(id: string, next: Reaction[]): void {
    if (id === feedbackId) {
      fbReacts = next;
      return;
    }
    const r = thread?.replies.find((x) => x.id === id);
    if (r) r.reactions = next;
  }
  /** `list` with every reaction still on its way for `id` kept as it shows. */
  const withFlights = (id: string, list: readonly Reaction[]): Reaction[] => {
    let out = list.map((r) => ({ ...r }));
    for (const f of inflight.values()) if (f.id === id) out = withReaction(out, f.emoji, f.want);
    return out;
  };

  /** A message's chips row and its two ☺, made once and kept across renders. */
  const partsOf = (id: string): ReactParts => {
    const had = parts.get(id);
    if (had) return had;
    const add = h('button', { type: 'button', class: 'pv-th-add', 'aria-label': THREAD_TEXT.addReaction, 'data-tip': THREAD_TEXT.addReaction, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon(ICON_SMILE));
    // ☺ at the end of the message's first line, shown on hover (and focus).
    const lineAdd = h('button', { type: 'button', class: 'pv-th-add pv-th-ladd', 'aria-label': THREAD_TEXT.addReaction, 'data-tip': THREAD_TEXT.addReaction, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon(ICON_SMILE));
    on(add, 'click', () => openPicker(id, add));
    on(lineAdd, 'click', () => openPicker(id, lineAdd));
    const addWrap = h('span', { class: 'pv-th-mw' }, add);
    const p: ReactParts = {
      row: h('div', { class: 'pv-th-reacts', role: 'group', 'aria-label': THREAD_TEXT.reactions, 'data-for': id, hidden: true }, addWrap),
      addWrap,
      add,
      lineWrap: h('span', { class: 'pv-th-mw pv-th-lmw' }, lineAdd),
      lineAdd,
    };
    // A chip's click: yours on or off (from the chip).
    on<MouseEvent>(p.row, 'click', (e) => {
      const b = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('.pv-th-re');
      const emoji = b?.dataset.emoji;
      if (b && emoji && p.row.contains(b)) toggleReaction(id, emoji, 'chip');
    });
    parts.set(id, p);
    return p;
  };

  const imagesEl = (imgs: readonly ThreadImage[]): HTMLElement =>
    h(
      'div',
      { class: 'pv-th-imgs' },
      ...imgs.slice(0, 3).map((im, i) =>
        h(
          'a',
          { class: 'pv-th-img', href: im.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': THREAD_TEXT.openImage(i + 1) },
          h('img', { src: im.url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
        ),
      ),
    );

  const editor = (m: Msg): HTMLElement => {
    const max = m.as === 'comment' ? MAX_COMMENT : MAX_REPLY;
    const ta = h('textarea', { class: 'pv-th-etext', rows: 1, 'aria-label': THREAD_TEXT.editLabel });
    ta.value = draft;
    const cancel = h('button', { type: 'button', class: 'pv-th-btn' }, THREAD_TEXT.cancel);
    const save = h('button', { type: 'button', class: 'pv-th-btn pv-th-primary', disabled: busy || cleanReply(draft, max).length === 0 }, THREAD_TEXT.save);
    if (busy) save.setAttribute('aria-busy', 'true');
    ta.readOnly = busy;
    onEl(ta, 'input', () => {
      if (ta.value.length > max && Array.from(ta.value).length > max) ta.value = Array.from(ta.value).slice(0, max).join('');
      draft = ta.value;
      save.disabled = busy || cleanReply(draft, max).length === 0;
      growField(ta);
      placeNow();
    });
    wireComposing(ta, onEl);
    onEl<KeyboardEvent>(ta, 'keydown', (e) => {
      if (!isSendKey(e, composing)) return;
      e.preventDefault();
      settle('thread', saveEdit(m.id));
    });
    onEl(cancel, 'click', () => endMode(m.id));
    onEl(save, 'click', () => settle('thread', saveEdit(m.id)));
    return h('div', { class: 'pv-th-editw' }, ta, h('div', { class: 'pv-th-btns' }, cancel, save));
  };

  const confirmEl = (m: Msg): HTMLElement => {
    const q = m.as === 'comment' ? THREAD_TEXT.deleteComment : THREAD_TEXT.deleteReply;
    const cancel = h('button', { type: 'button', class: 'pv-th-btn pv-th-cancel', disabled: busy }, THREAD_TEXT.cancel);
    const del = h('button', { type: 'button', class: 'pv-th-btn pv-th-del', disabled: busy }, THREAD_TEXT.del);
    if (busy) del.setAttribute('aria-busy', 'true');
    onEl(cancel, 'click', () => endMode(m.id));
    onEl(del, 'click', () => settle('thread', remove(m.id)));
    return h('div', { class: 'pv-th-confirm', role: 'group', 'aria-label': q }, h('p', {}, q), h('div', { class: 'pv-th-btns' }, cancel, del));
  };

  const msgEl = (m: Msg): HTMLElement => {
    const own = m.author === 'you';
    const age = m.createdAt ? relativeAge(m.createdAt, Date.now()) : null;
    const who = h(
      'div',
      { class: 'pv-th-who' },
      avatar(m.author, teamName, m.byline),
      h('b', {}, nameOf(m.author, m.as, m.byline)),
      m.author === 'team' && h('span', { class: 'pv-th-tag' }, THREAD_TEXT.teamTag),
      age && h('span', { class: 'pv-th-age' }, age),
    );
    // The comment's own ⋯ is the header's.
    if (own && m.as === 'reply' && (canEdit(m.id) || canDelete(m.id))) who.append(moreBtn(m.id));
    // Everything under the name (the avatar's 24 px and the 8 px gap).
    const body = h('div', { class: 'pv-th-bd' });
    const el = h(m.as === 'comment' ? 'div' : 'li', { class: m.as === 'comment' ? 'pv-th-msg' : 'pv-th-msg pv-th-reply', 'data-id': m.id }, who, body);
    const editing = mode?.id === m.id && mode.kind === 'edit';
    // Every message takes reactions: the feedback and each reply (the team's too).
    const rp = partsOf(m.id);
    if (m.as === 'comment') {
      // The upvote box at the right of the comment, level with its author line.
      el.classList.add('pv-th-hasup');
      el.append(upBox);
    }
    if (editing) body.append(editor(m));
    else {
      body.append(
        h(
          'div',
          { class: 'pv-th-line' },
          m.text ? h('p', { class: 'pv-th-body' }, m.text, m.editedAt && ' ', m.editedAt && h('span', { class: 'pv-th-edited' }, THREAD_TEXT.edited)) : null,
          rp.lineWrap,
        ),
      );
    }
    // Images only on your own messages (the API sends no one else's).
    if (own && !editing && m.images?.length) body.append(imagesEl(m.images));
    body.append(rp.row);
    if (mode?.id === m.id && mode.kind === 'confirm') body.append(confirmEl(m));
    if (opError?.id === m.id) body.append(h('p', { class: 'pv-th-operr', role: 'alert' }, opError.text));
    return el;
  };

  const renderMsgs = (): void => {
    closeMenu(false);
    const a = author();
    first.replaceChildren(
      msgEl(
        msgOf(feedbackId) ?? {
          id: feedbackId,
          author: a,
          as: 'comment',
          text: pv?.preview ?? '',
          createdAt: pv?.createdAt ?? null,
          editedAt: pv?.editedAt ?? null,
          byline: pv?.byline,
        },
      ),
    );
    list.replaceChildren(...(thread?.replies ?? []).map((r) => msgEl({ ...r, as: 'reply' })));
    list.hidden = list.childElementCount === 0;
    headMore.hidden = !(thread?.author === 'you' && canDelete(feedbackId));
    chipSlot.replaceChildren();
    const chip = statusChip(ctx.config?.statuses, thread ? thread.statusId : pv?.statusId);
    if (chip) chipSlot.append(chip);
    renderReacts();
  };

  const renderReacts = (): void => {
    for (const [id, p] of parts) {
      if (!box.contains(p.row)) continue;
      // A chip only from a count of 1 (never "🔥 0"); the feedback's 👍 is its upvote box instead.
      const shown = shownReactions(reactsOf(id), id === feedbackId);
      const focused = active();
      const old = new Map<string, HTMLElement>();
      for (const b of Array.from(p.row.querySelectorAll<HTMLElement>('.pv-th-re'))) old.set(emojiKey(b.dataset.emoji ?? ''), b);
      const chips = shown.map((r) => {
        const k = emojiKey(r.emoji);
        const b = old.get(k) ?? h('button', { type: 'button', class: 'pv-th-re', 'data-emoji': r.emoji });
        old.delete(k);
        b.dataset.emoji = r.emoji;
        setChip(b, r, inflight.has(flightKey(id, r.emoji)));
        return b;
      });
      const lostFocus = [...old.values()].some((b) => b === focused);
      p.row.replaceChildren(...chips, p.addWrap);
      // No chips: no row (☺ is at the end of the first line); its focus moves there.
      const hadFocus = lostFocus || (p.row.contains(focused) && shown.length === 0);
      p.row.hidden = shown.length === 0;
      p.lineWrap.toggleAttribute('data-chips', shown.length > 0);
      if (pickerOpen() && p.row.hidden && pickerBtn === p.add) closePicker(false);
      if (hadFocus) (shown.length > 0 ? p.add : p.lineAdd).focus({ preventScroll: true });
      // A kept chip or ☺ that had focus was taken out and put back: the browser drops its focus.
      else if (focused instanceof HTMLElement && p.row.contains(focused) && !p.row.hidden && active() !== focused) focused.focus({ preventScroll: true });
    }
    setUpvoteBox(upBox, upvotes, upvoted);
    if (upBusy) upBox.setAttribute('aria-busy', 'true');
    else upBox.removeAttribute('aria-busy');
  };

  const renderErr = (): void => {
    errBox.replaceChildren();
    if (!replyFailed) return;
    const retry = h('button', { type: 'button', class: 'pv-th-retry' }, THREAD_TEXT.replyFailed);
    onEl(retry, 'click', () => settle('thread', submit()));
    errBox.append(retry);
  };

  /** Images still being prepared: Send waits for them (they'd be left out of the reply). */
  const preparing = (): boolean => {
    try {
      return (tray?.pending() ?? 0) > 0;
    } catch {
      return false;
    }
  };
  const canSend = (): boolean => o.canReply !== false && !sending && !closed && load === 'loaded' && !preparing() && cleanReply(text.value).length > 0;
  const renderSend = (): void => {
    send.disabled = !canSend() && !sending;
    if (sending) {
      send.setAttribute('aria-busy', 'true');
      send.setAttribute('aria-label', THREAD_TEXT.sending);
    } else {
      send.removeAttribute('aria-busy');
      send.setAttribute('aria-label', THREAD_TEXT.sendReply);
    }
    text.readOnly = sending;
    attach.disabled = sending;
  };

  const renderBody = (): void => {
    const hadFocus = box.contains(active());
    if (load === 'loading') {
      statusSlot.replaceChildren(h('p', { class: 'pv-th-status', role: 'status', 'aria-busy': 'true' }, h('span', { class: 'pv-th-spin', 'aria-hidden': 'true' }), THREAD_TEXT.loading));
    } else if (load === 'failed') {
      const again = h('button', { type: 'button', class: 'pv-th-again' }, THREAD_TEXT.tryAgain);
      onEl(again, 'click', () => startLoad());
      statusSlot.replaceChildren(h('div', { class: 'pv-th-fail', role: 'alert' }, h('span', {}, THREAD_TEXT.loadFailed), again));
    } else {
      statusSlot.replaceChildren();
      renderErr();
      renderSend();
    }
    // Read-only (canReply false): no reply field at all (never an error after a refused reply).
    foot.hidden = load !== 'loaded' || o.canReply === false;
    renderMsgs();
    renderReacts();
    // The body's buttons were replaced: focus goes back into the box (never lost to the page).
    if (hadFocus && !box.contains(active())) focusBest();
    placeNow();
  };

  const emitChange = (): void => {
    const others = fbReacts.filter((r) => !isUpvoteEmoji(r.emoji)).map((r) => ({ ...r }));
    call(() =>
      o.onChange?.({
        upvotes,
        upvoted,
        replies: replyCount,
        reactions: upvotes > 0 ? [{ emoji: UPVOTE_EMOJI, count: upvotes, reacted: upvoted }, ...others] : others,
      }),
    );
  };

  function startLoad(): void {
    if (closed) return;
    loadCtrl?.abort();
    const ctrl = new AbortController();
    loadCtrl = ctrl;
    load = 'loading';
    renderBody();
    void api
      .thread(ctx, feedbackId, ctrl.signal)
      .then((r) => {
        if (closed || ctrl !== loadCtrl) return;
        loadCtrl = null;
        if (r.ok) {
          const t = r.value;
          if (t.replies.length > MAX_REPLIES) t.replies = t.replies.slice(-MAX_REPLIES);
          // A reaction or upvote still on its way keeps what it shows.
          for (const rep of t.replies) rep.reactions = withFlights(rep.id, rep.reactions ?? []);
          thread = t;
          fbReacts = withFlights(feedbackId, t.reactions);
          if (!upBusy) {
            upvotes = n0(t.upvotes);
            upvoted = t.upvoted;
          }
          replyCount = t.replies.length;
          load = 'loaded';
        } else {
          load = 'failed';
        }
        renderBody();
      })
      .catch(() => {
        if (closed || ctrl !== loadCtrl) return;
        load = 'failed';
        renderBody();
      });
  }

  /**
   * Your reaction on a message on or off: shown at once, then the server's state; rolled back when
   * it refuses (a 20-emoji limit is said in the live note). One request per message and emoji.
   */
  function toggleReaction(id: string, emoji: string, from: ReactionFrom): void {
    if (closed || load !== 'loaded') return;
    // The feedback's 👍 is the upvote, never a reaction here.
    if (id === feedbackId && isUpvoteEmoji(emoji)) return toggleUpvote('picker', from === 'chip' ? undefined : from);
    if (id !== feedbackId && !thread?.replies.some((r) => r.id === id)) return;
    const k = flightKey(id, emoji);
    if (inflight.has(k)) return;
    const before = reactedIn(reactsOf(id), emoji);
    const want = !before;
    const on = onOf(id);
    const turn = (reactSent.get(id) ?? 0) + 1;
    reactSent.set(id, turn);
    const upAt = upTurn;
    inflight.set(k, { id, emoji, want });
    setReacts(id, withReaction(reactsOf(id), emoji, want));
    reactNote.textContent = '';
    renderReacts();
    const rollback = (code?: string): void => {
      inflight.delete(k);
      setReacts(id, withReaction(reactsOf(id), emoji, before));
      if (code === 'reaction_limit' && !closed) reactNote.textContent = THREAD_TEXT.reactionLimit;
    };
    const req =
      id === feedbackId
        ? api.react(ctx, feedbackId, emoji, want, from).then((r) => (r.ok ? { ok: true as const, list: r.value.reactions, up: r.value } : r))
        : api.reactReply(ctx, feedbackId, id, emoji, want, from).then((r) => (r.ok ? { ok: true as const, list: r.value.reactions, up: null } : r));
    void req
      .then((r) => {
        if (!r.ok) return rollback(r.code);
        inflight.delete(k);
        const newer = (reactApplied.get(id) ?? 0) > turn;
        if (newer) {
          // A later answer is already shown (it knows of this change or came after it): only this
          // change goes on top of it.
          setReacts(id, withReaction(reactsOf(id), emoji, want));
        } else {
          reactApplied.set(id, turn);
          // Another reaction on this message still on its way keeps what it shows.
          setReacts(id, withFlights(id, r.list));
        }
        if (r.up && !newer && !upBusy && upAt === upTurn) {
          upvotes = n0(r.up.upvotes);
          upvoted = r.up.upvoted;
        }
        emit(want ? 'reactionAdded' : 'reactionRemoved', { emoji, on, from });
        call(o.onMutated);
        emitChange();
      })
      .catch(() => rollback())
      .finally(() => {
        if (!closed) renderReacts();
      })
      .catch(() => undefined);
  }

  /**
   * The upvote on or off (the box, or 👍 picked on the feedback): the count at once, then the
   * server's; rolled back when it refuses. One at a time.
   */
  function toggleUpvote(via: 'box' | 'picker', from?: ReactionFrom): void {
    if (upBusy || closed || load !== 'loaded') return;
    const before = { upvotes, upvoted };
    const want = !upvoted;
    upvotes = n0(upvotes + (want ? 1 : -1));
    upvoted = want;
    upBusy = true;
    upTurn++;
    renderReacts();
    void api
      .upvote(ctx, feedbackId, want, via === 'picker' ? from : undefined)
      .then((r) => {
        upBusy = false;
        upTurn++;
        if (!r.ok) {
          upvotes = before.upvotes;
          upvoted = before.upvoted;
          return;
        }
        upvotes = n0(r.value.upvotes);
        upvoted = r.value.upvoted;
        if (thread) {
          thread.upvotes = upvotes;
          thread.upvoted = upvoted;
        }
        emit(want ? 'pinUpvoted' : 'pinUnupvoted', { from: via });
        call(o.onMutated);
        emitChange();
      })
      .catch(() => {
        if (upBusy) upTurn++;
        upBusy = false;
        upvotes = before.upvotes;
        upvoted = before.upvoted;
      })
      .finally(() => {
        if (!closed) renderReacts();
      })
      .catch(() => undefined);
  }

  async function submit(): Promise<void> {
    if (!canSend()) return;
    const reply = cleanReply(text.value);
    const blobs = (tray?.images() ?? []).map((i) => i.blob);
    const hadFocus = box.contains(active());
    sending = true;
    replyFailed = false;
    noteEl.textContent = '';
    renderErr();
    renderSend();
    let ok: boolean;
    let refused = false;
    try {
      const r = await api.reply(ctx, feedbackId, reply, blobs.length ? blobs : undefined);
      ok = r.ok;
      if (r.ok && thread) {
        const { imagesRefused, ...row } = r.value;
        refused = imagesRefused === true;
        // Sent by this visitor: shown as "You", whatever the answer's author says.
        thread.replies.push({ ...row, author: 'you' });
        if (thread.replies.length > MAX_REPLIES) thread.replies.splice(0, thread.replies.length - MAX_REPLIES);
        replyCount = Math.max(replyCount + 1, thread.replies.length);
      }
    } catch {
      ok = false;
    }
    sending = false;
    if (ok) {
      emit('pinReplySent');
      emitChange();
      call(o.onMutated);
    }
    if (closed) return;
    if (ok) {
      text.value = '';
      growField(text);
      try {
        tray?.clear(true);
      } catch {
        // the tray is gone
      }
      if (refused) noteEl.textContent = THREAD_TEXT.imagesRefused;
      renderMsgs();
      list.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
    } else {
      replyFailed = true;
      renderErr();
    }
    renderSend();
    placeNow();
    if (hadFocus || box.contains(active())) text.focus({ preventScroll: true });
  }

  // Edit and delete.
  function startMode(id: string, kind: 'edit' | 'confirm'): void {
    closeMenu(false);
    const m = msgOf(id);
    if (!m || busy || closed || !(kind === 'edit' ? canEdit(id) : canDelete(id))) return;
    mode = { id, kind };
    draft = m.text;
    opError = null;
    renderMsgs();
    placeNow();
    const el = msgNode(id);
    // Cancel is the default in the question (a Delete is for good).
    const target = el?.querySelector<HTMLElement>(kind === 'edit' ? 'textarea' : '.pv-th-cancel');
    if (target instanceof HTMLTextAreaElement) {
      growField(target);
      target.setSelectionRange(target.value.length, target.value.length);
    }
    target?.focus({ preventScroll: true });
  }

  /** Back to reading `id`: focus on its ⋯ (the header's for the comment), else the reply field. */
  function endMode(id: string, err: string | null = null): void {
    mode = null;
    busy = false;
    opError = err ? { id, text: err } : null;
    if (closed) return;
    renderMsgs();
    placeNow();
    const btn = id === feedbackId ? headMore : msgNode(id)?.querySelector<HTMLElement>('.pv-th-more');
    if (btn && !btn.hidden && btn.isConnected) btn.focus({ preventScroll: true });
    else focusBest();
  }

  /**
   * A refusal: 409 edit_closed says the team acted; anything else is a plain failure. An edit's, or a
   * reply's delete's: the feedback's own delete is never refused so, and a 409 there is a failure.
   */
  const refusedFor = (r: { ok: false; status: number; code?: string }, id: string): boolean => {
    if (r.status !== 409 || r.code !== 'edit_closed') return false;
    closedIds.add(id);
    return true;
  };

  async function saveEdit(id: string): Promise<void> {
    if (busy || closed || mode?.id !== id || mode.kind !== 'edit') return;
    const m = msgOf(id);
    const t = cleanReply(draft, id === feedbackId ? MAX_COMMENT : MAX_REPLY);
    if (!m || !t) return;
    if (t === m.text) return endMode(id);
    busy = true;
    renderMsgs();
    let r: { ok: true; value: { text: string; editedAt: string | null } } | { ok: false; status: number; code?: string };
    try {
      if (id === feedbackId) {
        const a = await api.editFeedback(ctx, feedbackId, t);
        r = a.ok ? { ok: true, value: { text: a.value.comment, editedAt: a.value.editedAt } } : a;
      } else {
        r = await api.editReply(ctx, feedbackId, id, t);
      }
    } catch {
      r = { ok: false, status: 0 };
    }
    if (r.ok) {
      const editedAt = r.value.editedAt ?? new Date().toISOString();
      const row = thread?.replies.find((x) => x.id === id);
      if (id === feedbackId && thread) {
        thread.comment = r.value.text;
        thread.editedAt = editedAt;
      } else if (row) {
        row.text = r.value.text;
        row.editedAt = editedAt;
      }
      emit('commentEdited');
      call(o.onMutated);
      return endMode(id);
    }
    if (refusedFor(r, id)) return endMode(id, THREAD_TEXT.editClosed);
    // Any other failure: the editor stays, with its text, and says so.
    busy = false;
    opError = { id, text: THREAD_TEXT.saveFailed };
    if (closed) return;
    renderMsgs();
    msgNode(id)?.querySelector<HTMLElement>('textarea')?.focus({ preventScroll: true });
  }

  async function remove(id: string): Promise<void> {
    if (busy || closed || mode?.id !== id || mode.kind !== 'confirm') return;
    busy = true;
    renderMsgs();
    let r: { ok: true } | { ok: false; status: number; code?: string };
    try {
      r = id === feedbackId ? await api.deleteFeedback(ctx, feedbackId) : await api.deleteReply(ctx, feedbackId, id);
    } catch {
      r = { ok: false, status: 0 };
    }
    if (r.ok) {
      emit('commentDeleted');
      call(o.onMutated);
    }
    if (r.ok && id === feedbackId) {
      // Gone for good: the thread closes (the lead drops the pin).
      busy = false;
      mode = null;
      if (!closed) call(() => (o.onDeleted ? o.onDeleted(feedbackId) : o.onClose()));
      return;
    }
    if (r.ok) {
      if (thread) thread.replies = thread.replies.filter((x) => x.id !== id);
      replyCount = Math.max(0, thread ? thread.replies.length : replyCount - 1);
      emitChange();
      mode = null;
      busy = false;
      if (closed) return;
      renderMsgs();
      placeNow();
      return focusBest();
    }
    if (id !== feedbackId && refusedFor(r, id)) return endMode(id, THREAD_TEXT.editClosed);
    // Any other failure: the question stays, and says so.
    busy = false;
    opError = { id, text: THREAD_TEXT.deleteFailed };
    if (closed) return;
    renderMsgs();
    msgNode(id)?.querySelector<HTMLElement>('.pv-th-cancel')?.focus({ preventScroll: true });
  }

  /**
   * Archive (⋯ › Archive): one request, no question. Done: the thread closes and the lead takes the
   * pin off the page with Undo on a toast. A failure stays in the thread, under the comment.
   */
  async function archive(): Promise<void> {
    closeMenu(false);
    if (busy || closed || !canArchive()) return;
    busy = true;
    opError = null;
    headMore.setAttribute('aria-busy', 'true');
    let r: { ok: true } | { ok: false; status: number; code?: string };
    try {
      r = await api.archive(ctx, feedbackId, true, 'menu');
    } catch {
      r = { ok: false, status: 0 };
    }
    busy = false;
    headMore.removeAttribute('aria-busy');
    if (r.ok) {
      mode = null;
      emit('feedbackArchived', { from: 'menu' });
      call(o.onMutated);
      if (o.onArchived) call(() => o.onArchived?.(feedbackId));
      else if (!closed) call(o.onClose);
      return;
    }
    opError = { id: feedbackId, text: THREAD_TEXT.archiveFailed };
    if (closed) return;
    renderMsgs();
    placeNow();
    if (!headMore.hidden && headMore.isConnected) headMore.focus({ preventScroll: true });
  }

  function focusBest(): void {
    if (closed) return;
    if (load === 'loaded' && !foot.hidden && box.contains(text)) text.focus({ preventScroll: true });
    else box.focus({ preventScroll: true });
  }

  // Wiring.
  on(closeBtn, 'click', () => o.onClose());
  on(headMore, 'click', () => (menuBtn === headMore ? closeMenu(true) : openMenu(feedbackId, headMore)));
  on(attach, 'click', () => tray?.openPicker());
  on(send, 'click', () => settle('thread', submit()));
  on(text, 'input', () => {
    // The field grows with the text (up to 4 lines); at most MAX_REPLY code points.
    if (text.value.length > MAX_REPLY && Array.from(text.value).length > MAX_REPLY) text.value = Array.from(text.value).slice(0, MAX_REPLY).join('');
    growField(text);
    if (replyFailed) {
      replyFailed = false;
      renderErr();
    }
    renderSend();
    placeNow();
  });
  // Safari sends the Enter that commits a composition after compositionend: skip that one too.
  const wireComposing = (ta: HTMLTextAreaElement, add: typeof onEl): void => {
    add(ta, 'compositionstart', () => void (composing = true));
    add(ta, 'compositionend', () => void setTimeout(guard('thread', () => (composing = false)), 0));
  };
  wireComposing(text, on);
  on<KeyboardEvent>(text, 'keydown', (e) => {
    if (isSendKey(e, composing)) {
      e.preventDefault();
      settle('thread', submit());
    }
  });
  // A click outside the open menu or picker closes it.
  on<PointerEvent>(box, 'pointerdown', (e) => {
    const path = e.composedPath();
    if (menuBtn && !path.includes(menu) && !path.includes(menuBtn)) closeMenu(false);
    if (picker && pickerOpen() && !path.includes(picker.el) && !(pickerBtn && path.includes(pickerBtn))) closePicker(false);
  });
  on<KeyboardEvent>(menu, 'keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(menu.querySelectorAll<HTMLElement>('button'));
    const i = items.indexOf(active() as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  });
  on<KeyboardEvent>(box, 'keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || composing) return;
    if (e.key === 'Escape') {
      // The thread's own Esc: pintiv's layer doesn't see it (it would close everything). The
      // innermost open thing closes first: the menu, the picker, an edit or a question.
      e.preventDefault();
      e.stopPropagation();
      if (menuBtn) closeMenu(true);
      else if (pickerOpen()) closePicker(true);
      else if (mode && !busy) endMode(mode.id);
      else if (!mode) o.onClose();
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      // The picker's own arrows move through its grid.
      if (picker && e.composedPath().includes(picker.el)) return;
      const t = e.composedPath()[0];
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || !o.onStep) return;
      e.preventDefault();
      e.stopPropagation();
      o.onStep(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  // A tap outside while the emoji sheet is open closes only the sheet. The picker's own outside
  // press (on the document, in the capture phase) may close it first, so whether it was open is
  // read earlier still, on the window.
  let pickerAtPress = false;
  if (scrim) {
    const atPress = guard('thread', () => void (pickerAtPress = pickerOpen()));
    window.addEventListener('pointerdown', atPress, true);
    cleanups.push(() => window.removeEventListener('pointerdown', atPress, true));
  }
  // A tap outside while typing a reply (the keyboard up) only puts the keyboard away; else it closes.
  if (scrim)
    on(scrim, 'pointerdown', () => {
      const hadPicker = pickerAtPress || pickerOpen();
      pickerAtPress = false;
      if (hadPicker) return closePicker(false);
      if (phone && (box.getRootNode() as Document | ShadowRoot).activeElement === text) text.blur();
      else o.onClose();
    });
  cleanups.push(trapFocus(box));

  if (scrim) o.layer.append(scrim);
  o.layer.append(box);
  if (o.onMount) {
    try {
      const off = o.onMount(box, { scroll, text });
      if (typeof off === 'function') cleanups.push(off);
    } catch {
      // the box stays as it is
    }
  }
  renderReacts();
  startLoad();
  box.focus({ preventScroll: true });
  emit('threadOpened', { from: 'pin_mode' });

  return {
    el: box,
    close(): void {
      if (closed) return;
      closed = true;
      loadCtrl?.abort();
      loadCtrl = null;
      try {
        closePicker(false);
      } catch {
        // already gone
      }
      for (const c of cleanups.splice(0)) {
        try {
          c();
        } catch {
          // already gone
        }
      }
      try {
        tray?.destroy();
      } catch {
        // already gone
      }
      box.remove();
      scrim?.remove();
    },
    focus(): void {
      try {
        focusBest();
      } catch {
        // nothing to focus
      }
    },
  };
}

/**
 * The thread's CSS (add it to the shadow root's stylesheet with CHIP_CSS from chip.ts and
 * IMAGES_CSS). 360 px beside the pin at most 92vw; the brand color is var(--pv-blue) throughout.
 */
export const THREAD_CSS = `
.pv-th{--pv-th-bg:#f6f7fb;--pv-th-chip:#f1f2f7;--pv-th-hover:#f7f7fb;--pv-th-hover2:#ecedf3;display:flex;flex-direction:column;width:360px;max-width:92vw;max-height:calc(100vh - 80px);border:1px solid var(--pv-line);border-radius:14px}
.pv-th.pv-sheet{width:auto;max-width:none;max-height:85vh;border-radius:24px 24px 0 0}
.pv-th p{margin:0}
.pv-th-top{position:relative;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--pv-line);flex:none}
.pv-th-title{font-size:13px;font-weight:600}
.pv-th-hmw{margin-left:auto}
.pv-th-x,.pv-th-more,.pv-th-clip{all:unset;box-sizing:border-box;width:24px;height:24px;border-radius:6px;display:grid;place-items:center;cursor:pointer;color:var(--pv-muted);flex:none}
.pv-th-x svg{width:11px;height:11px}
.pv-th-x:hover,.pv-th-more:hover,.pv-th-clip:hover{background:var(--pv-th-bg)}
.pv-th-more[hidden],.pv-th-clip[hidden]{display:none}
.pv-th-mw{position:relative;display:inline-flex}
.pv-th-menu{position:absolute;top:calc(100% + 4px);right:0;z-index:3;background:var(--pv-surface);border:1px solid var(--pv-line);border-radius:8px;box-shadow:var(--pv-shadow);padding:4px 0;display:grid}
.pv-th-mi{all:unset;box-sizing:border-box;min-width:166px;display:flex;align-items:center;gap:10px;padding:8px 12px;font-size:13px;line-height:17px;cursor:pointer}
.pv-th-mi .pv-ic{display:grid;flex:none}
.pv-th-mi:hover,.pv-th-mi:focus-visible{background:var(--pv-th-bg)}
.pv-th-red,.pv-th-operr{color:#c4231c}
/* Delete in the ⋯ menu is red, as drawn (.pv-layer button would otherwise give it the ink color). */
.pv-layer .pv-th-mi.pv-th-red{color:#d92d20}
.pv-th-scroll{overflow:auto;flex:1 1 auto;min-height:0;padding-bottom:4px}
.pv-th-msg{position:relative;display:grid;gap:4px;padding:12px 14px 10px}
.pv-th-msg:hover{background:var(--pv-th-hover)}
.pv-th-bd{display:grid;gap:8px;padding-left:32px;min-width:0}
.pv-th-line{display:flex;align-items:flex-start;gap:8px;min-width:0}
.pv-th-line .pv-th-body{flex:1;min-width:0}
.pv-th-lmw{flex:none;margin:-2px 0 0 auto}
.pv-th-add.pv-th-ladd{opacity:0}
.pv-th-msg:hover .pv-th-ladd,.pv-th-ladd:focus-visible,.pv-th-ladd[aria-expanded=true]{opacity:1;background:var(--pv-th-hover2)}
@media (hover:none){.pv-th-lmw:not([data-chips]) .pv-th-ladd{opacity:1}}
.pv-th-add[data-tip]:hover::after,.pv-th-add[data-tip]:focus-visible::after{content:attr(data-tip);position:absolute;top:calc(100% + 6px);right:0;z-index:4;background:#11142d;color:#fff;border-radius:6px;padding:4px 8px;font-size:12px;font-weight:500;line-height:15px;white-space:nowrap;pointer-events:none}
.pv-th-reacts .pv-th-add[data-tip]:hover::after,.pv-th-reacts .pv-th-add[data-tip]:focus-visible::after{left:0;right:auto}
.pv-th-mw .pv-th-add[aria-expanded=true]::after{display:none}
.pv-th-who{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:var(--pv-muted)}
.pv-th-who b{font-size:13px;font-weight:600;color:var(--pv-ink);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pv-th-who .pv-th-mw{margin-left:auto}
.pv-th-msg .pv-th-who .pv-th-more{opacity:0}
.pv-th-msg:hover .pv-th-more,.pv-th-msg .pv-th-more:focus-visible,.pv-th-msg .pv-th-more[aria-expanded=true]{opacity:1}
@media (hover:none){.pv-th-msg .pv-th-who .pv-th-more{opacity:1}}
.pv-av{width:24px;height:24px;border-radius:50%;flex:none;display:grid;place-items:center;background:#e8eaf2;color:#7a7f9c;font-size:11px;font-weight:700}
.pv-av svg{width:11px;height:13px}
.pv-av-me,.pv-av-team{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-av-id{background:#fde2c8;color:#040838;font-size:12px;font-weight:600;overflow:hidden}
.pv-th-tag{background:var(--pv-tile);color:var(--pv-link);border-radius:10px;padding:3px 8px;font-size:12px;font-weight:500}
.pv-th-body{font-size:14px;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere}
.pv-th-edited{color:var(--pv-muted);font-size:12px}
.pv-th-imgs{display:flex;gap:6px}
.pv-th-img{display:block;width:48px;height:48px;border-radius:8px;overflow:hidden;background:var(--pv-tile)}
.pv-th-img img{display:block;width:100%;height:100%;object-fit:cover}
.pv-th-reacts{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pv-th-reacts[hidden]{display:none}
.pv-th-re,.pv-th-add{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:12px;border:1px solid transparent;background:var(--pv-th-chip);color:var(--pv-ink);font-size:12px;font-weight:500;cursor:pointer}
.pv-th-re[hidden]{display:none}
.pv-th-re[aria-pressed=true]{background:var(--pv-tile);border-color:var(--pv-blue);color:var(--pv-link)}
.pv-th-re[aria-busy=true]{opacity:.8}
.pv-th-add{position:relative;justify-content:center;width:28px;height:24px;padding:0;background:transparent;color:var(--pv-muted)}
.pv-th-add svg{width:16px;height:16px}
.pv-th-add:hover{background:var(--pv-th-hover2)}
.pv-th-em{font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;font-size:13px;line-height:1}
.pv-th-msg.pv-th-hasup{grid-template-columns:minmax(0,1fr) auto;column-gap:12px}
.pv-th-hasup>.pv-th-who,.pv-th-hasup>.pv-th-bd{grid-column:1}
.pv-th-hasup>.pv-up{grid-column:2;grid-row:1 / span 2;align-self:start}
.pv-th-rnote{padding:0 14px 8px;font-size:12px;color:var(--pv-muted)}
.pv-th-rnote:empty{display:none}
.pv-th-replies{list-style:none;margin:0;padding:0}
.pv-th-replies[hidden]{display:none}
.pv-th-editw{display:grid;gap:6px}
.pv-th-etext{all:unset;box-sizing:border-box;width:100%;padding:6px 10px;border:1px solid var(--pv-line);border-radius:10px;font-size:14px;line-height:22px;white-space:pre-wrap;overflow-wrap:anywhere;caret-color:currentColor}
.pv-th-confirm{display:grid;gap:8px;padding:10px;border-radius:10px;background:var(--pv-th-bg);font-size:13px}
.pv-th-btns{display:flex;justify-content:flex-end;gap:8px}
.pv-th-btn{all:unset;box-sizing:border-box;height:28px;padding:0 12px;border-radius:14px;border:1px solid var(--pv-line);background:var(--pv-surface);font-size:13px;font-weight:600;cursor:pointer}
.pv-th-btn[disabled]{opacity:.5;cursor:default}
.pv-th-primary{background:var(--pv-blue);border-color:transparent;color:var(--pv-on,#fff)}
.pv-th-del{background:#c4231c;border-color:transparent;color:#fff}
.pv-th-operr{font-size:12px}
.pv-th-foot{flex:none;padding:6px 10px 10px}
.pv-th-foot[hidden]{display:none}
.pv-th-foot .pv-img-row{padding:2px 4px 6px}
.pv-th-field{display:flex;align-items:flex-end;gap:6px;background:var(--pv-th-bg);border-radius:18px;padding:6px 6px 6px 14px}
.pv-th-text{all:unset;box-sizing:border-box;flex:1;min-width:0;height:22px;margin:3px 0;padding:0;overflow:hidden;font-size:14px;line-height:22px;color:var(--pv-ink);white-space:pre-wrap;word-break:break-word;caret-color:currentColor}
.pv-th-text::placeholder{color:#9a9fb5}
.pv-th-clip{width:28px;height:28px;border-radius:14px}
.pv-th-send{width:28px;height:28px}
.pv-th-send[disabled]{background:#c9ccd8;opacity:1}
.pv-th-send svg{width:11px;height:13px}
.pv-th-note{font-size:12px;color:var(--pv-muted);padding:4px 4px 0}
.pv-th-note:empty,.pv-th-err:empty{display:none}
.pv-th-retry,.pv-th-again{all:unset;cursor:pointer;font-size:13px;font-weight:600}
.pv-th-retry{color:#c4231c;margin-top:8px;min-height:24px}
.pv-th-fail{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px 0;color:var(--pv-muted);font-size:13px}
.pv-th-again{color:var(--pv-link)}
.pv-th-status{display:flex;align-items:center;gap:8px;padding:12px 14px 0;color:var(--pv-muted);font-size:13px}
.pv-th-spin{width:14px;height:14px;border-radius:50%;border:2px solid var(--pv-line);border-top-color:var(--pv-blue);animation:pv-spin .8s linear infinite}
.pv-th button:focus-visible,.pv-th a:focus-visible,.pv-th:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-th:focus-visible{outline-offset:-3px}
/* Touch (the phone sheet, a coarse pointer): every control is 32 px at least. */
.pv-th.pv-sheet .pv-th-re,.pv-th.pv-sheet .pv-th-add{min-width:32px;height:32px;border-radius:16px;justify-content:center}.pv-th.pv-sheet .pv-th-x,.pv-th.pv-sheet .pv-th-more,.pv-th.pv-sheet .pv-th-clip,.pv-th.pv-sheet .pv-th-send{width:32px;height:32px}
@media (pointer:coarse){.pv-th .pv-th-re,.pv-th .pv-th-add{min-width:32px;height:32px;border-radius:16px;justify-content:center}.pv-th .pv-th-x,.pv-th .pv-th-more,.pv-th .pv-th-clip,.pv-th .pv-th-send{width:32px;height:32px}}
@media (prefers-color-scheme:dark){.pv-layer .pv-th-mi.pv-th-red{color:#ff8a80}.pv-th{--pv-th-bg:var(--pv-soft);--pv-th-chip:var(--pv-soft);--pv-th-hover:rgba(255,255,255,.04);--pv-th-hover2:var(--pv-soft)}.pv-th-red,.pv-th-operr,.pv-th-retry{color:#ff8a80}.pv-th-send[disabled]{background:var(--pv-line)}}
@media (prefers-reduced-motion:reduce){.pv-th{animation:none}.pv-th-spin{animation-duration:3s}}
@keyframes pv-spin{to{transform:rotate(360deg)}}
`;
