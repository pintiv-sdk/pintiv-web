// A pin's thread: a small card beside the pin (a bottom sheet on phones). "Feedback", the status
// chip, ⋯ (your own feedback: Edit and Delete, or Delete once the team acted on it; someone else's:
// Report and Hide, moderation-split.ts) and ✕; the comment with its upvote box at the right and
// its reactions; the replies (⋯ on your own, and on another app user's), each with its reactions; a Reply field with 📎 for
// images. Each message's text, images and reactions start under its author's name (the 24 px avatar
// and the 8 px gap); a reaction shows as a chip once someone gave it (any emoji), and ☺ (after the
// chips, or on a hovered message) opens the emoji picker. Never anyone else's screenshot or images:
// the thread has none. Every listener and async path catches its errors (pintiv's own go to
// diagnostics.ts); nothing is logged; requests are only ever made on open or on a click (no retry
// loop), and at most one per comment and emoji, one upvote, one reply, one edit or delete at a time.
//
// A chunk of its own (pintiv-thread.js; split.ts), loaded the first time a thread opens: it imports
// nothing at run time, and gets the UI's helpers from use() (thread-split.ts). What the rest of the
// UI uses without opening a thread (the copy, bylines, avatars, ages, the step hint, the CSS but
// for the rules only this chunk's elements use: CSS below) is thread-shared.ts's.
import type { PintivEvent, PintivEventProperties } from '../../shared/types.ts';
import type { Icon } from '../../shared/svg.ts';
import type { Author, Byline, Reaction, ReactionFrom, Result, Thread, ThreadImage, UpvoteState } from '../api.ts';
import type { PickerHandle, PickFrom } from '../emoji/load.ts';
import type { ImageTray } from '../images.ts';
import type { Kit } from '../thread-split.ts';
import type { ThreadHandle, ThreadOptions } from '../thread-shared.ts';
// Imports nothing itself: only this chunk uses it.
import { sheetSwipe } from '../swipe.ts';

export type { ThreadCtx, ThreadHandle, ThreadOptions, ThreadPreview, ThreadState } from '../thread-shared.ts';

let api: Kit['api'];
let emojiKey: Kit['emojiKey'];
let statusChip: Kit['statusChip'];
let guard: Kit['guard'];
let settle: Kit['settle'];
let h: Kit['h'];
let icon: Kit['icon'];
let trapFocus: Kit['trapFocus'];
let openEmojiPicker: Kit['openEmojiPicker'];
let CHIP_ICONS: Kit['CHIP_ICONS'];
let growField: Kit['growField'];
let isSendKey: Kit['isSendKey'];
let ICON_CLOSE: Kit['ICON_CLOSE'];
let ICON_SEND: Kit['ICON_SEND'];
let imageTray: Kit['imageTray'];
let wireDropAndPaste: Kit['wireDropAndPaste'];
let reactedIn: Kit['reactedIn'];
let setChip: Kit['setChip'];
let shownReactions: Kit['shownReactions'];
let withReaction: Kit['withReaction'];
let authorLabel: Kit['authorLabel'];
let avatar: Kit['avatar'];
let ICON_SMILE: Kit['ICON_SMILE'];
let MAX_COMMENT: Kit['MAX_COMMENT'];
let MAX_REPLIES: Kit['MAX_REPLIES'];
let MAX_REPLY: Kit['MAX_REPLY'];
let relativeAge: Kit['relativeAge'];
let teamLabel: Kit['teamLabel'];
let THREAD_TEXT: Kit['THREAD_TEXT'];
let setUpvoteBox: Kit['setUpvoteBox'];
let upvoteBox: Kit['upvoteBox'];
let keptReply: Kit['keptReply'];
let replyEpoch: Kit['replyEpoch'];
let idempotencyKey: Kit['idempotencyKey'];
let showPill: Kit['showPill'];
let doneNotice: Kit['doneNotice'];
let newBell: Kit['newBell'];
let bellSet: Kit['bellSet'];
let moderate: Kit['moderate'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ api, emojiKey, statusChip, guard, settle, h, icon, trapFocus, openEmojiPicker, CHIP_ICONS, growField, isSendKey, ICON_CLOSE, ICON_SEND, imageTray, wireDropAndPaste, reactedIn, setChip, shownReactions, withReaction, authorLabel, avatar, ICON_SMILE, MAX_COMMENT, MAX_REPLIES, MAX_REPLY, relativeAge, teamLabel, THREAD_TEXT, setUpvoteBox, upvoteBox, keptReply, replyEpoch, idempotencyKey, showPill, doneNotice, newBell, moderate, bellSet } = k);
}

/**
 * The rules of THREAD_CSS (thread-shared.ts) only this chunk's elements use, in the UI's
 * stylesheet once it has loaded (split.ts): the run after each of its marks goes at the matching
 * mark there, in order.
 */
export const CSS = `/*@thread*/
.pv-th-more[hidden],.pv-th-clip[hidden]{display:none}
.pv-th-mw{position:relative;display:inline-flex}
.pv-th-menu{position:absolute;top:calc(100% + 4px);right:0;z-index:3;background:var(--pv-surface);border:1px solid var(--pv-line);border-radius:8px;box-shadow:var(--pv-shadow);padding:4px 0;display:grid}
.pv-th-mi{all:unset;box-sizing:border-box;min-width:166px;display:flex;align-items:center;gap:10px;padding:8px 12px;font-size:13px;line-height:17px;cursor:pointer}/*@thread*/
.pv-th-mi:hover,.pv-th-mi:focus-visible{background:var(--pv-th-bg)}/*@thread*/
.pv-th-lmw{flex:none;margin:-2px 0 0 auto}/*@thread*/
@media (hover:none){.pv-th-lmw:not([data-chips]) .pv-th-ladd{opacity:1}}/*@thread*/
.pv-th-edited{color:var(--pv-muted);font-size:12px}
.pv-th-imgs{display:flex;gap:6px}
.pv-th-img{display:block;width:48px;height:48px;border-radius:8px;overflow:hidden;background:var(--pv-tile)}
.pv-th-img img{display:block;width:100%;height:100%;object-fit:cover}/*@thread*/
.pv-th-rnote{padding:0 14px 8px;font-size:12px;color:var(--pv-muted)}
.pv-th-rnote:empty{display:none}/*@thread*/
.pv-th-editw{display:grid;gap:6px}
.pv-th-etext{all:unset;box-sizing:border-box;width:100%;padding:6px 10px;border:1px solid var(--pv-line);border-radius:10px;font-size:14px;line-height:22px;white-space:pre-wrap;overflow-wrap:anywhere;caret-color:currentColor}
.pv-th-confirm{display:grid;gap:8px;padding:10px;border-radius:10px;background:var(--pv-th-bg);font-size:13px}
.pv-th-btns{display:flex;justify-content:flex-end;gap:8px}
.pv-th-btn{all:unset;box-sizing:border-box;height:28px;padding:0 12px;border-radius:14px;border:1px solid var(--pv-line);background:var(--pv-surface);font-size:13px;font-weight:600;cursor:pointer}
.pv-th-btn[disabled]{opacity:.5;cursor:default}
.pv-th-primary{background:var(--pv-blue);border-color:transparent;color:var(--pv-on,#fff)}
.pv-th-del{background:#c4231c;border-color:transparent;color:#fff}/*@thread*/
.pv-th-foot{flex:none;padding:10px 14px}
.pv-th-foot[hidden]{display:none}/*@thread*/
.pv-th-field{display:flex;align-items:flex-end;gap:6px;background:var(--pv-th-bg);border-radius:12px;padding:9px 12px}
.pv-th-text{all:unset;box-sizing:border-box;flex:1;min-width:0;height:22px;margin:3px 0;padding:0;overflow:hidden;font-size:15px;line-height:22px;color:var(--pv-ink);white-space:pre-wrap;word-break:break-word;caret-color:currentColor}
.pv-th-text::placeholder{color:#9a9fb5}
.pv-th-clip{width:28px;height:28px;border-radius:14px}
.pv-th-send{width:28px;height:28px}
.pv-th-send[disabled]{background:#c9ccd8;opacity:1}
.pv-th-send svg{width:11px;height:13px}
.pv-th-note{font-size:12px;color:var(--pv-muted);padding:4px 4px 0}
.pv-th-note:empty,.pv-th-err:empty{display:none}
.pv-th-retry,.pv-th-again{all:unset;cursor:pointer;font-size:13px;font-weight:600}
.pv-th-retry{display:block;margin-top:6px}
.pv-th-fail{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px 0;color:var(--pv-muted);font-size:13px}
.pv-th-again{color:var(--pv-link)}`;

/** Trimmed and cut to `max` code points (a reply's 2,000 by default). */
export const cleanReply = (text: string, max: number = MAX_REPLY): string => Array.from(text.trim()).slice(0, max).join('');

/** Each image a reply was sent with, by the file itself (never its size or name): its number in sendSig. */
const imageIds = new WeakMap<Blob, number>();
let lastImageId = 0;
/**
 * What a reply's Idempotency-Key is made for: the text and the very images, in order. A key is
 * reused only for exactly the same reply (another one under it would be refused, 409).
 */
export function sendSig(reply: string, images: readonly Blob[]): string {
  return JSON.stringify([
    reply,
    images.map((b) => {
      let n = imageIds.get(b);
      if (n === undefined) imageIds.set(b, (n = ++lastImageId));
      return n;
    }),
  ]);
}

type Load = 'loading' | 'loaded' | 'failed';
type Mode = { id: string; kind: 'edit' | 'confirm' } | null;
type MenuKind = 'edit' | 'confirm';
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
// The menu's icons, as drawn (16 px, 1.2 px strokes): Edit in ink, Delete in red.
const menuIcon = (d: string): Icon => [16, 16, '0 0 24 24', ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]];
export const ICON_EDIT = menuIcon('M15.5 5.5l3 3M4 20l1-4L16.2 4.8a2.1 2.1 0 0 1 3 3L8 19l-4 1Z');
export const ICON_TRASH = menuIcon('M3.5 6h17M8.5 6V4.5A1.5 1.5 0 0 1 10 3h4a1.5 1.5 0 0 1 1.5 1.5V6M5.5 6l1 13.5A2 2 0 0 0 8.5 21.5h7a2 2 0 0 0 2-2L18.5 6M10 11v6M14 11v6');

const n0 = (n: number): number => Math.max(0, Math.floor(n) || 0);
/** One request per comment and emoji. */
const flightKey = (id: string, emoji: string): string => `${id} ${emojiKey(emoji)}`;

export function openThread(o: ThreadOptions): ThreadHandle {
  const { ctx, phone, feedbackId } = o;
  const pv = o.preview;
  const teamName = teamLabel(o.teamName);
  // What's already known (the hover card's copy, or a pin sent from this page) shows at once.
  let thread: Thread | null = o.initial ? { ...o.initial, replies: o.initial.replies.slice(-MAX_REPLIES) } : null;
  let load: Load = thread ? 'loaded' : 'loading';
  /** The load failed twice (once quietly, then again as the person acted): today's error line shows. */
  let failShown = false;
  /** The load on its way: whether it ended loaded. */
  let loadP: Promise<boolean> | null = null;
  /** An action waiting for the thread (a reply, a reaction, ⋯): one at a time. */
  let waiting = false;
  /** Counts each change you make here (sent or done): a quiet refresh asked before one is dropped. */
  let changes = 0;
  /**
   * The feedback's ID for requests: a pin sent from this page waits for the server's (null: it
   * never went in, and the request fails as any failed one does).
   */
  const apiId = async (): Promise<string | null> => {
    if (!o.serverId) return feedbackId;
    try {
      return await o.serverId();
    } catch {
      return null;
    }
  };
  const noId: Result<never> = { ok: false, status: 0, featureOff: false };
  /** `fn` with the feedback's ID for requests: at once for a pin on the server, else once its ID is in (`fail` without one). */
  const withId = <T,>(fn: (fid: string) => Promise<T>, fail: T): Promise<T> =>
    o.serverId ? apiId().then((fid) => (fid === null ? fail : fn(fid))) : fn(feedbackId);
  // The feedback's upvote (the box) and its reactions (👍 among them, a separate count); each reply's are on the reply.
  let upvotes = n0(thread ? thread.upvotes : (pv?.upvotes ?? 0));
  let upvoted = thread ? thread.upvoted : pv?.upvoted === true;
  let upBusy = false;
  /** Counts each upvote start and finish: a reaction answer carries the upvote only when none came since it was sent. */
  let upTurn = 0;
  let fbReacts: Reaction[] = (thread ? thread.reactions : (pv?.reactions ?? [])).map((r) => ({ ...r }));
  let replyCount = thread ? thread.replies.length : Math.max(0, pv?.replies ?? 0);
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
  // A reply not sent yet (the thread closed with it, or its send failed) is back in the box, for the
  // same person only, with the key it was sent with.
  const kept = o.canReply !== false ? keptReply(feedbackId, ctx.headers()) : null;
  /** The reply's Idempotency-Key, and what it's for (sendSig): the same on each Send of the same reply. */
  // `sent`: a request went with it (a kept key had: it was sent by this person, who it's kept for).
  let sendKey: { key: string; sig: string; sent: boolean } | null = kept?.key && kept.sig ? { key: kept.key, sig: kept.sig, sent: true } : null;
  /**
   * Whose the box's text is (replyEpoch): the person it opened for, or who typed in it last. Someone
   * else signed in since: it's never kept for them, and its key isn't theirs.
   */
  let writer = replyEpoch(ctx.headers());
  /** Whether the box is still the writer's: else what it holds is nobody's to keep, and its key goes. */
  const ownBox = (): boolean => {
    const same = replyEpoch(ctx.headers()) === writer;
    if (!same) sendKey = null;
    return same;
  };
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
  const headMore = h('button', { type: 'button', class: 'pv-th-more', 'aria-label': THREAD_TEXT.more, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon(ICON_MORE));
  const closeBtn = h('button', { type: 'button', class: 'pv-th-x', 'aria-label': THREAD_TEXT.close }, icon(ICON_CLOSE));
  // Your own feedback, for someone the site gives pintiv an email for: the bell turns update emails on or off.
  const bell = o.updatesBell ? newBell('pv-th-more pv-th-bell') : null;
  let bellBusy = false;
  const top = h('div', { class: 'pv-th-top' }, h('p', { class: 'pv-th-title' }, THREAD_TEXT.title), chipSlot, h('span', { class: 'pv-th-mw pv-th-hmw' }, bell, headMore), closeBtn);
  bell?.addEventListener('click', guard('thread', () => {
    if (!thread || bellBusy) return;
    const want = thread.updates !== true;
    bellBusy = true;
    void withId((fid) => bellSet(ctx, fid, want, noteEl), false)
      .then((ok) => {
        bellBusy = false;
        if (ok && thread) thread.updates = want;
        if (!closed) renderMsgs();
      })
      .catch(() => void (bellBusy = false));
  }));
  const menu = h('div', { class: 'pv-th-menu', role: 'menu' });
  const first = h('div', { class: 'pv-th-first' });
  // The feedback's upvote, its own box at the right of the comment (kept across renders): a button,
  // or on your own feedback the same look as text that does nothing (made again when the thread's
  // load says whose it is: upBoxFor).
  const upBoxFor = (mine: boolean): HTMLElement => {
    const b = upvoteBox({ count: upvotes, upvoted, interactive: true, mine });
    b.classList.add('pv-th-up');
    if (!mine) on(b, 'click', () => toggleUpvote());
    return b;
  };
  let upBox = upBoxFor(thread ? thread.author === 'you' : pv?.mine === true);
  // A reaction the server refused for the comment's 20-emoji limit, said politely.
  const reactNote = h('p', { class: 'pv-th-rnote', role: 'status', 'aria-live': 'polite' });
  const statusSlot = h('div', { class: 'pv-th-state' });
  const list = h('ul', { class: 'pv-th-replies', 'aria-label': THREAD_TEXT.replies });
  const scroll = h('div', { class: 'pv-th-scroll' }, first, statusSlot, list, reactNote);
  const text = h('textarea', { class: 'pv-th-text', rows: 1, placeholder: THREAD_TEXT.reply, 'aria-label': THREAD_TEXT.reply });
  text.value = kept?.text ?? '';
  const attach = h('button', { type: 'button', class: 'pv-th-clip', 'aria-label': THREAD_TEXT.attach }, icon(CHIP_ICONS.images));
  const send = h('button', { type: 'button', class: 'pv-send pv-th-send', 'aria-label': THREAD_TEXT.sendReply, disabled: true }, icon(ICON_SEND));
  const field = h('div', { class: 'pv-th-field' }, text, attach, send);
  const noteEl = h('p', { class: 'pv-th-note', role: 'status' });
  const errBox = h('div', { class: 'pv-th-err', role: 'alert' });
  let tray: ImageTray | null = null;
  const foot = h('div', { class: 'pv-th-foot', hidden: true });
  const grab = phone ? h('div', { class: 'pv-grab', 'aria-hidden': 'true' }) : null;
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
    grab,
    top,
    scroll,
    foot,
  );
  // On a phone the page stays undimmed above the sheet (a tap there still closes it).
  const scrim = phone ? h('div', { class: 'pv-scrim', 'data-pintiv': 'thread-scrim' }) : null;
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
  /**
   * Runs `fn` once the thread is in: at once when it is; else after the load on its way, or a quiet
   * second try of a failed one (only a second failure shows the error line). Nothing shows meanwhile.
   */
  const whenLoaded = (fn: () => void): void => {
    if (load === 'loaded') return fn();
    if (waiting || closed) return;
    waiting = true;
    settle(
      'thread',
      ensure().then((ok) => {
        waiting = false;
        if (ok && !closed) fn();
      }),
    );
  };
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

  // ⋯: your own comment's (in the header) and your own replies' (on the row) are Edit and Delete.
  // Once the team acted on your feedback its ⋯ has no Edit: the server refuses it (the thread's
  // `editable` says so; from an older server, a team reply after it or a 409 does). Delete, for
  // good, asks first. Someone else's (the feedback, or another app user's reply) is Report and Hide:
  // their chunk fills the menu (moderation-split.ts); once it's gone for this person, `gone` takes it
  // off the screen, and Undo (`back`) loads it again.
  const openMenu = (id: string, btn: HTMLElement): void => {
    closePicker(false);
    closeMenu(false);
    const item = (label: string, kind: MenuKind, ic: Icon): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: kind === 'confirm' ? 'pv-th-mi pv-th-red' : 'pv-th-mi', role: 'menuitem', 'data-kind': kind }, icon(ic), label);
      onEl(b, 'click', () => startMode(id, kind));
      return b;
    };
    if (load !== 'loaded') return whenLoaded(() => openMenu(id, btn));
    const m = msgOf(id);
    const other = m?.author !== 'you';
    const items = other
      ? []
      : [canEdit(id) ? item(THREAD_TEXT.edit, 'edit', ICON_EDIT) : null, item(THREAD_TEXT.del, 'confirm', ICON_TRASH)].filter((b): b is HTMLButtonElement => b !== null);
    menu.replaceChildren(...items);
    menu.dataset.for = id;
    btn.setAttribute('aria-expanded', 'true');
    btn.parentElement?.append(menu);
    menuBtn = btn;
    if (!other) return items[0]?.focus({ preventScroll: true });
    moderate({
      ctx,
      menu,
      btn,
      box,
      layer: o.layer,
      phone,
      fid: apiId,
      rid: id === feedbackId ? null : id,
      name: m?.byline?.kind === 'identified' ? m.byline.name : null,
      close: closeMenu,
      place: placeNow,
      gone: (how) => {
        call(o.onMutated);
        if (how === 1) return call(() => (o.onDeleted ? o.onDeleted(feedbackId) : o.onClose()));
        call(o.onPins);
        // A person's replies: the thread again; refused (they wrote the feedback too), it's gone whole.
        if (how) return void startLoad().then((ok) => ok || closed || o.onClose());
        if (thread) thread.replies = thread.replies.filter((r) => r.id !== id);
        replyCount = thread ? thread.replies.length : replyCount;
        emitChange();
        renderMsgs();
        focusBest();
      },
      back: () => {
        call(o.onMutated);
        call(o.onPins);
        void startLoad();
      },
    });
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
  /** Whether the caller gave `emoji` on a message (👍 too: a reaction, never the upvote). */
  const isPicked = (id: string, emoji: string): boolean => reactedIn(reactsOf(id), emoji);
  /** Opens the emoji picker from a message's ☺ (its chunk loads the first time; a failure changes nothing). */
  function openPicker(id: string, btn: HTMLElement): void {
    if (closed) return;
    if (load !== 'loaded') return whenLoaded(() => openPicker(id, btn));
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
  /** The picker's pick: a reaction on or off, 👍 on the feedback too (only the box upvotes). */
  function pick(id: string, emoji: string, from: PickFrom): void {
    toggleReaction(id, emoji, from);
  }

  /** A message's reactions now (the feedback's upvotes aren't among them). */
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
    // Another app user's reply has one too (Report and Hide); the team's never.
    if (m.as === 'reply' && (own ? canEdit(m.id) || canDelete(m.id) : m.author === 'tester')) who.append(moreBtn(m.id));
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
    if (bell) {
      const show = author() === 'you' && typeof thread?.updates === 'boolean';
      if (show && bell.hidden) emit('updatesBellShown');
      bell.hidden = !show;
      bell.setAttribute('aria-pressed', String(thread?.updates === true));
    }
    chipSlot.replaceChildren();
    const chip = statusChip(ctx.config?.statuses, thread ? thread.statusId : pv?.statusId);
    if (chip) chipSlot.append(chip);
    renderReacts();
  };

  const renderReacts = (): void => {
    for (const [id, p] of parts) {
      if (!box.contains(p.row)) continue;
      // A chip only from a count of 1 (never "🔥 0"); 👍 is a chip like any other.
      const shown = shownReactions(reactsOf(id));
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
    // Whose the feedback is came with the thread: the box changes to match (a focused button gives its focus to the box).
    const mine = author() === 'you';
    if (mine !== upBox.hasAttribute('data-mine')) {
      const was = upBox;
      const had = active() === was;
      upBox = upBoxFor(mine);
      was.replaceWith(upBox);
      if (had) focusBest();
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
  const canSend = (): boolean => o.canReply !== false && !sending && !closed && !preparing() && cleanReply(text.value).length > 0;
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
      // Nothing to see while it loads (the comment shows from the pin): screen readers hear it's busy.
      statusSlot.replaceChildren(h('p', { class: 'pv-sr', role: 'status', 'aria-busy': 'true' }, THREAD_TEXT.loading));
    } else if (load === 'failed' && failShown) {
      const again = h('button', { type: 'button', class: 'pv-th-again' }, THREAD_TEXT.tryAgain);
      onEl(again, 'click', () => void startLoad());
      statusSlot.replaceChildren(h('div', { class: 'pv-th-fail', role: 'alert' }, h('span', {}, THREAD_TEXT.loadFailed), again));
    } else {
      // Loaded, or a failure nobody has acted on yet: nothing shows.
      statusSlot.replaceChildren();
    }
    renderErr();
    renderSend();
    // Read-only (canReply false): no reply field at all (never an error after a refused reply). It
    // shows from the start; only the error line takes its place.
    foot.hidden = (load === 'failed' && failShown) || o.canReply === false;
    renderMsgs();
    renderReacts();
    // The body's buttons were replaced: focus goes back into the box (never lost to the page).
    if (hadFocus && !box.contains(active())) focusBest();
    placeNow();
  };

  const emitChange = (): void => {
    call(() =>
      o.onChange?.({
        upvotes,
        upvoted,
        replies: replyCount,
        reactions: fbReacts.map((r) => ({ ...r })),
      }),
    );
  };

  /** The server's thread in place of what showed (a reaction or upvote still on its way keeps what it shows). */
  const apply = (t: Thread): void => {
    if (t.replies.length > MAX_REPLIES) t.replies = t.replies.slice(-MAX_REPLIES);
    for (const rep of t.replies) rep.reactions = withFlights(rep.id, rep.reactions ?? []);
    thread = t;
    fbReacts = withFlights(feedbackId, t.reactions);
    if (!upBusy) {
      upvotes = n0(t.upvotes);
      upvoted = t.upvoted;
    }
    replyCount = t.replies.length;
  };
  const fetchThread = (signal: AbortSignal): Promise<{ ok: true; value: Thread } | { ok: false }> => (o.load ? o.load(signal) : api.thread(ctx, feedbackId, signal));

  /** Loads the thread; whether it ended loaded (a newer load in its place: that one's outcome). */
  function startLoad(): Promise<boolean> {
    if (closed) return Promise.resolve(false);
    loadCtrl?.abort();
    const ctrl = new AbortController();
    loadCtrl = ctrl;
    load = 'loading';
    renderBody();
    let p: Promise<{ ok: true; value: Thread } | { ok: false }>;
    try {
      p = fetchThread(ctrl.signal);
    } catch {
      p = Promise.resolve({ ok: false });
    }
    const done: Promise<boolean> = p
      .then(
        (r) => r,
        () => ({ ok: false }) as const,
      )
      .then((r): boolean | Promise<boolean> => {
        if (closed) return false;
        if (ctrl !== loadCtrl) return loadP && loadP !== done ? loadP : false;
        loadCtrl = null;
        if (r.ok) {
          apply(r.value);
          load = 'loaded';
          failShown = false;
        } else load = 'failed';
        renderBody();
        return load === 'loaded';
      });
    loadP = done;
    return done;
  }

  /** The thread is in: waits for the load on its way, and tries once more quietly after a failure; a second failure shows the error line. */
  async function ensure(): Promise<boolean> {
    if (load === 'loaded') return true;
    if (load === 'loading' && loadP && (await loadP)) return true;
    if (closed) return false;
    // A newer load may have ended meanwhile.
    if ((load as Load) === 'loaded') return true;
    if (await startLoad()) return true;
    if (closed) return false;
    failShown = true;
    renderBody();
    return false;
  }

  /** A thread shown from a kept copy: the server's, quietly, when it comes (nothing changes on a failure). */
  function refresh(): void {
    if (o.serverId) return;
    const at = changes;
    const ctrl = new AbortController();
    loadCtrl = ctrl;
    let p: Promise<{ ok: true; value: Thread } | { ok: false }>;
    try {
      p = fetchThread(ctrl.signal);
    } catch {
      return;
    }
    settle(
      'thread',
      p
        .then((r) => {
          if (closed || ctrl !== loadCtrl) return;
          loadCtrl = null;
          // Mid-change (an edit, a question, a reply or a reaction on its way): what shows stays.
          // Or one made since it was asked for (its answer may not have it).
          if (!r.ok || at !== changes || mode || busy || sending || inflight.size || upBusy) return;
          apply(r.value);
          renderBody();
        })
        .catch(() => undefined),
    );
  }

  /**
   * Your reaction on a message on or off: shown at once, then the server's state; rolled back when
   * it refuses (a 20-emoji limit is said in the live note). One request per message and emoji.
   */
  function toggleReaction(id: string, emoji: string, from: ReactionFrom): void {
    if (closed) return;
    if (load !== 'loaded') return whenLoaded(() => toggleReaction(id, emoji, from));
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
    changes++;
    setReacts(id, withReaction(reactsOf(id), emoji, want));
    reactNote.textContent = '';
    renderReacts();
    const rollback = (code?: string): void => {
      inflight.delete(k);
      setReacts(id, withReaction(reactsOf(id), emoji, before));
      if (code === 'reaction_limit' && !closed) reactNote.textContent = THREAD_TEXT.reactionLimit;
    };
    type Reacted = { ok: true; list: Reaction[]; up: { upvotes: number; upvoted: boolean } | null } | { ok: false; code?: string | undefined };
    const req = withId(
      (fid): Promise<Reacted> =>
        id === feedbackId
          ? api.react(ctx, fid, emoji, want, from).then((r): Reacted => (r.ok ? { ok: true, list: r.value.reactions, up: r.value } : r))
          : api.reactReply(ctx, fid, id, emoji, want, from).then((r): Reacted => (r.ok ? { ok: true, list: r.value.reactions, up: null } : r)),
      noId as Reacted,
    );
    void req
      .then((r) => {
        changes++;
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
   * The upvote on or off (the box, the only way to upvote; a 👍 reaction never touches it): the
   * count at once, then the server's; rolled back when it refuses. One at a time.
   */
  function toggleUpvote(): void {
    // Never on your own feedback (a press before the load said whose it is does nothing either).
    if (upBusy || closed || author() === 'you') return;
    if (load !== 'loaded') return whenLoaded(toggleUpvote);
    const before = { upvotes, upvoted };
    const want = !upvoted;
    upvotes = n0(upvotes + (want ? 1 : -1));
    upvoted = want;
    upBusy = true;
    upTurn++;
    changes++;
    renderReacts();
    void withId<Result<UpvoteState>>((fid) => api.upvote(ctx, fid, want), noId)
      .then((r) => {
        upBusy = false;
        upTurn++;
        changes++;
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
        emit(want ? 'pinUpvoted' : 'pinUnupvoted', { from: 'box' });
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
    // Sent before the thread came: once it's in (a failed load is tried again first, quietly).
    if (load !== 'loaded' && !(await ensure())) {
      sending = false;
      if (!closed) renderSend();
      return;
    }
    let ok: boolean;
    let refused = false;
    let signedOut = false;
    // Gone already (a 409 for its key): the thread is loaded again to show it.
    let reload = false;
    // One key for every Send of this very reply (its text and images); another reply, another key.
    // Sent by someone else signed in since it was written: theirs from now on, under a key of their own.
    if (!ownBox()) writer = replyEpoch(ctx.headers());
    const sig = sendSig(reply, blobs);
    if (sendKey?.sig !== sig) sendKey = { key: idempotencyKey(), sig, sent: false };
    const { key, sent } = sendKey;
    sendKey.sent = true;
    const epoch = replyEpoch(ctx.headers());
    changes++;
    // The server's ID (a pin sent from this page has a local one until then): the notice opens by it.
    let sid: string | null = null;
    try {
      const fid = o.serverId ? await apiId() : feedbackId;
      sid = fid;
      const r = fid === null ? noId : await api.reply(ctx, fid, reply, blobs.length ? blobs : undefined, key);
      // A retry the server already has: its reply back (201), or 409 idempotency_key_reused for a key
      // this same person already sent with this same reply (its reply was made, then deleted). Any
      // other 409 for the key isn't theirs: not sent, and the next Send goes under a new key.
      const reused = !r.ok && r.status === 409 && r.code === 'idempotency_key_reused';
      ok = r.ok || (reused && sent && replyEpoch(ctx.headers()) === epoch);
      if (reused && !ok && sendKey?.key === key) sendKey = null;
      signedOut = !r.ok && r.status === 401;
      if (r.ok && thread) {
        const { imagesRefused, ...row } = r.value;
        refused = imagesRefused === true;
        // Sent by this visitor: shown as "You", whatever the answer's author says; once, should a load have shown it already.
        const fresh = !thread.replies.some((x) => x.id === row.id);
        if (fresh) thread.replies.push({ ...row, author: 'you' });
        if (thread.replies.length > MAX_REPLIES) thread.replies.splice(0, thread.replies.length - MAX_REPLIES);
        replyCount = Math.max(replyCount + (fresh ? 1 : 0), thread.replies.length);
      } else reload = ok;
    } catch {
      ok = false;
    }
    sending = false;
    changes++;
    if (ok && sendKey?.key === key) sendKey = null;
    // Another person, or reset() or feedback turned off since it went: nothing kept, nothing said.
    const same = replyEpoch(ctx.headers()) === epoch;
    if (same && !ok && (signedOut || closed)) {
      // Not sent: kept for this thread (with its key, when it had no images), unless the box kept newer text as it closed.
      const had = keptReply(feedbackId, ctx.headers());
      const k = blobs.length || sendKey?.key !== key ? undefined : key;
      if (!closed || !had) keptReply(feedbackId, ctx.headers(), reply, k, k && sig);
      // Kept under the server's ID too, for a thread opened by it (the notice's Open, My feedback).
      const mine = sid && sid !== feedbackId ? keptReply(feedbackId, ctx.headers()) : null;
      if (sid && mine) keptReply(sid, ctx.headers(), mine.text, mine.key, mine.sig);
      // The sign-in ran out (an open thread says so too), or it failed after the thread closed: they're
      // told, and that it's kept only when it is. A person known only by their token (not a JWT) is
      // someone else with the next token: never promised it for their next sign-in.
      const told = signedOut && /^\d+ token /.test(epoch) ? 'replyNotSent' : signedOut ? 'replyKept' : 'replyFailed';
      // Failed after it closed, and kept: the notice with Open (this thread) and ✕, until pressed.
      showPill(keptReply(feedbackId, ctx.headers()) ? told : 'replyNotSent', 0, undefined, { id: feedbackId, serverId: sid, emit: (e) => emit(e) });
    }
    if (ok) {
      // Sent: a copy kept of it (the box as it closed) is done with; newer text typed since stays.
      if (keptReply(feedbackId, ctx.headers())?.text.trim() === reply) keptReply(feedbackId, ctx.headers(), null);
      if (sid && sid !== feedbackId && keptReply(sid, ctx.headers())?.text.trim() === reply) keptReply(sid, ctx.headers(), null);
      // Its notice, if it still shows ("Your reply wasn't sent…"), is no longer true.
      doneNotice(feedbackId);
      if (sid) doneNotice(sid);
      emit('pinReplySent');
      emitChange();
      call(o.onMutated);
    }
    if (closed) return;
    if (reload) refresh();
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
    changes++;
    renderMsgs();
    let r: { ok: true; value: { text: string; editedAt: string | null } } | { ok: false; status: number; code?: string };
    try {
      const fid = o.serverId ? await apiId() : feedbackId;
      if (fid === null) r = noId;
      else if (id === feedbackId) {
        const a = await api.editFeedback(ctx, fid, t);
        r = a.ok ? { ok: true, value: { text: a.value.comment, editedAt: a.value.editedAt } } : a;
      } else {
        r = await api.editReply(ctx, fid, id, t);
      }
    } catch {
      r = { ok: false, status: 0 };
    }
    changes++;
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
    // A pin sent from this page whose server copy isn't in yet: the lead takes it (undone while
    // held for Undo, else deleted once it's in), with nothing more shown here.
    if (id === feedbackId && o.onDelete) {
      let took: boolean;
      try {
        took = o.onDelete();
      } catch {
        took = false;
      }
      if (took) {
        mode = null;
        return;
      }
    }
    busy = true;
    renderMsgs();
    let r: { ok: true } | { ok: false; status: number; code?: string };
    let fid: string | null = null;
    try {
      fid = o.serverId ? await apiId() : feedbackId;
      r = fid === null ? noId : id === feedbackId ? await api.deleteFeedback(ctx, fid) : await api.deleteReply(ctx, fid, id);
    } catch {
      r = { ok: false, status: 0 };
    }
    changes++;
    if (r.ok) {
      emit('commentDeleted');
      call(o.onMutated);
    }
    if (r.ok && id === feedbackId) {
      // Gone for good: the thread closes (the lead drops the pin).
      busy = false;
      mode = null;
      if (!closed) call(() => (o.onDeleted ? o.onDeleted(fid ?? feedbackId) : o.onClose()));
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

  function focusBest(): void {
    if (closed) return;
    if (!foot.hidden && box.contains(text)) text.focus({ preventScroll: true });
    else box.focus({ preventScroll: true });
  }

  // Wiring.
  on(closeBtn, 'click', () => o.onClose());
  // On a phone a swipe down on the handle or the header closes the sheet, as × does.
  if (phone)
    sheetSwipe(box, [grab, top], guard('thread', () => {
      if (closed) return;
      emit('sheetSwipedDown', { sheet: 'thread' });
      o.onClose();
    }), (fn) => guard('thread', fn));
  on(headMore, 'click', () => (menuBtn === headMore ? closeMenu(true) : openMenu(feedbackId, headMore)));
  on(attach, 'click', () => tray?.openPicker());
  on(send, 'click', () => settle('thread', submit()));
  on(text, 'input', () => {
    // The field grows with the text (up to 4 lines); at most MAX_REPLY code points.
    if (text.value.length > MAX_REPLY && Array.from(text.value).length > MAX_REPLY) text.value = Array.from(text.value).slice(0, MAX_REPLY).join('');
    growField(text);
    // Typed by whoever is signed in now: theirs to keep.
    if (!ownBox()) writer = replyEpoch(ctx.headers());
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
  if (thread) {
    renderBody();
    refresh();
  } else void startLoad();
  box.focus({ preventScroll: true });
  emit('threadOpened', { from: 'pin_mode' });

  return {
    el: box,
    close(): void {
      if (closed) return;
      closed = true;
      // The reply not sent yet is kept until it's sent, as the box holds it now (emptied: forgotten),
      // with its key when that was made for this very text (the images aren't kept).
      try {
        // Never under someone else signed in since it was written.
        if (o.canReply !== false && ownBox()) {
          const sig = sendSig(cleanReply(text.value), []);
          const k = sendKey?.sig === sig ? sendKey.key : undefined;
          keptReply(feedbackId, ctx.headers(), text.value.trim() ? text.value : null, k, k && sig);
        }
      } catch {
        // nothing kept
      }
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
    // Someone is writing here: a reply (its text or images), a reply being sent, or an edit or a delete under way.
    busy: () => !!(text.value.trim() || tray?.count() || sending || mode || busy),
  };
}
