// The preview beside any pin, on hover (a mouse) or focus (the keyboard): a dark card
// with the whole thread in order (the comment and every reply): who ("You", "App user", "Another
// app user", the name the server gives a person the site identified, with their initial, or the
// team, with the pintiv mark or the team's initial), the age, the full text and each
// comment's reactions someone gave (read-only chips, 👍 among them; the feedback's upvote as its own
// box at the right of the first comment, a separate count). Never the screenshot or images. Long threads scroll inside it (360 px at
// most). It takes the pointer (the lead keeps it while the pointer is on the pin or on it, and a
// click on it opens the thread). Until the thread is in, the pin list's first comment shows.
import type { SdkStatus } from '../shared/types.ts';
import type { Author, Byline, Pin, Reaction, Thread } from './api.ts';
import { statusChip } from './chip.ts';
import { OFFLINE_TEXT } from './offline.ts';
import { h } from './dom.ts';
import { shownReactions, staticChip } from './reactions.ts';
import { authorLabel, avatar, relativeAge } from './thread-shared.ts';
import { upvoteBox } from './upvote.ts';

/** The card: 300 px, #040838 with white text, 12 px corners; chips on #2a2f55 (the dark variant). */
export const CARD_CSS = `
.pv-card{position:fixed;z-index:4;display:flex;flex-direction:column;width:300px;max-width:calc(100vw - 16px);max-height:min(360px,calc(100vh - 16px));box-sizing:border-box;background:#040838;color:#fff;border-radius:12px;box-shadow:0 12px 32px rgba(5,8,56,.22);padding:10px 0;pointer-events:auto;cursor:pointer;animation:pv-pop .12s ease-out}
.pv-card p{margin:0}
.pv-card-head{display:flex;align-items:center;gap:8px;padding:0 12px 8px;flex:none;font-size:12px;font-weight:600;color:#9a9fb5}
.pv-card-list{overflow-y:auto;overscroll-behavior:contain;min-height:0;flex:1 1 auto}
.pv-card-msg{display:grid;gap:4px;padding:8px 12px}
.pv-card-top{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:#9a9fb5}
.pv-card-top b{font-size:13px;font-weight:600;color:#fff;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pv-card .pv-av{width:22px;height:22px;background:#2a2f55;color:#c9ccd8;font-size:10px}
.pv-card .pv-av svg{width:10px;height:12px}
.pv-card .pv-av-me,.pv-card .pv-av-team{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-card .pv-av-id{background:#fde2c8;color:#040838;font-size:11px}
.pv-card-bd{display:grid;gap:6px;padding-left:30px;min-width:0}
.pv-card-text{font-size:13px;line-height:18px;overflow-wrap:anywhere;white-space:pre-wrap}
.pv-card-chips{display:flex;flex-wrap:wrap;gap:6px}
.pv-card .pv-chip,.pv-card-re{background:#2a2f55;color:#d8dbe8;border-radius:10px;padding:2px 7px;font-size:12px;font-weight:500;line-height:15px}
.pv-card-re{border:1px solid transparent}
.pv-card-re-on{border-color:var(--pv-inv,#9d8cff);color:#fff}
.pv-card-msg.pv-card-hasup{grid-template-columns:minmax(0,1fr) auto;column-gap:10px}
.pv-card-hasup>.pv-card-top,.pv-card-hasup>.pv-card-bd{grid-column:1}
.pv-card-hasup>.pv-up{grid-column:2;grid-row:1 / span 2;align-self:start;background:#2a2f55;border-color:transparent;color:#d8dbe8}
.pv-card-hasup>.pv-up.pv-up-on{border-color:var(--pv-inv,#9d8cff);background:#2a2f55;color:#fff}
.pv-card-foot{padding:6px 12px 0;flex:none;font-size:12px;font-weight:500;color:#9a9fb5}
.pv-card-foot[data-state=failed]{color:#ff8a80}
@media (prefers-reduced-motion:reduce){.pv-card{animation:none}}
`;

/** The card's footer; on your own pin, which you can drag, it says so too. */
export const CARD_TEXT = { reply: 'Click the pin to reply', replyMove: 'Click the pin to reply · Drag it to move', label: 'Feedback' } as const;

/**
 * A pin not yet on the server whose send didn't go: failed, or saved for later. A send on its way
 * shows nothing: the pin looks sent from Send on.
 */
export type LocalState = 'failed' | 'saved';

export const LOCAL_TEXT: Readonly<Record<LocalState, string>> = {
  failed: "Couldn't send",
  saved: OFFLINE_TEXT.pinSaved,
};

export interface CardOptions {
  pin: Pin;
  statuses: readonly SdkStatus[];
  phone: boolean;
  /** A pin sent from this page whose send didn't go (failed, or saved for later). */
  sendState?: LocalState | null;
  /** Your own pin, which you can drag: the footer says so. */
  movable?: boolean;
  now?: number;
  /** The whole thread, once it's in; null: the pin list's first comment only. */
  thread?: Thread | null;
}

/**
 * A comment's chips, as the card shows them: each emoji someone gave (a count of 1 or more), 👍
 * included, in the server's order.
 */
export function reactionSummary(list: readonly Reaction[] | undefined): Reaction[] {
  return shownReactions(list);
}

/** One message: the avatar, who and when; under the name, the text and the reactions given; the feedback's upvote box at the right. */
function message(author: Author, as: 'comment' | 'reply', text: string, createdAt: string | null, now: number, reactions: readonly Reaction[] | undefined, up: HTMLElement | null, byline?: Byline): HTMLElement {
  const age = createdAt ? relativeAge(createdAt, now) : null;
  const chips = reactionSummary(reactions).map((r) => staticChip(r, 'pv-card-re'));
  return h(
    'div',
    { class: up ? 'pv-card-msg pv-card-hasup' : 'pv-card-msg' },
    h('div', { class: 'pv-card-top' }, avatar(author, null, byline), h('b', {}, authorLabel(author, as, byline)), age && h('span', {}, age)),
    h('div', { class: 'pv-card-bd' }, text ? h('p', { class: 'pv-card-text' }, text) : null, chips.length > 0 && h('div', { class: 'pv-card-chips' }, ...chips)),
    up,
  );
}

/** The card's messages: the whole thread when it's in, else the pin's first comment. How many it lists. */
export function cardMessages(o: CardOptions): HTMLElement[] {
  const now = o.now ?? Date.now();
  const t = o.thread ?? null;
  // Your own feedback's card has no upvote box (an upvote on your own adds nothing); others' keep theirs.
  const mine = t ? t.author === 'you' : o.pin.mine;
  const up = mine ? null : upvoteBox({ count: t ? t.upvotes : o.pin.upvotes, upvoted: t ? t.upvoted : o.pin.upvoted, interactive: false });
  const own: Author = o.pin.mine ? 'you' : 'tester';
  const first = message(t ? t.author : own, 'comment', t ? t.comment : o.pin.preview, t ? t.createdAt : o.pin.createdAt, now, t ? t.reactions : o.pin.reactions, up, t ? t.byline : o.pin.byline);
  return [first, ...(t?.replies ?? []).map((r) => message(r.author, 'reply', r.text, r.createdAt, now, r.reactions, null, r.byline))];
}

export function pinCard(o: CardOptions): HTMLElement {
  const statusId = o.thread ? o.thread.statusId : o.pin.statusId;
  const chip = statusChip(o.statuses, statusId);
  const local = o.sendState ?? null;
  return h(
    'div',
    { class: 'pv-card', role: 'tooltip', id: 'pv-pin-card', 'aria-hidden': 'false', 'data-pintiv': 'pin-card' },
    h('div', { class: 'pv-card-head' }, h('span', {}, CARD_TEXT.label), chip),
    h('div', { class: 'pv-card-list', 'data-pintiv': 'pin-card-list' }, ...cardMessages(o)),
    // A send that didn't go: its state instead of the footer.
    h('p', { class: 'pv-card-foot', ...(local ? { 'data-state': local } : {}) }, local ? LOCAL_TEXT[local] : o.movable ? CARD_TEXT.replyMove : CARD_TEXT.reply),
  );
}

/** Beside the pin's badge (`r`, client px): right of it, else left; kept within the window below `top`. */
export function placeCard(card: HTMLElement, r: { left: number; top: number; width: number; height: number }, win: { w: number; h: number }, top: number): void {
  const w = card.offsetWidth || 300;
  const ht = card.offsetHeight || 116;
  let left = r.left + r.width + 10;
  if (left + w > win.w - 8) left = r.left - 10 - w;
  left = Math.min(Math.max(8, left), Math.max(8, win.w - w - 8));
  const y = Math.min(Math.max(top + 8, r.top + r.height / 2 - 24), Math.max(top + 8, win.h - ht - 8));
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(y)}px`;
}
