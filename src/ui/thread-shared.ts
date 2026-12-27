// A pin's thread, what the rest of the UI uses without opening one: its copy,
// the bylines and avatars (the hover card and the samples show them too), the bar's step hint, ☺,
// the options and handle types, and its CSS, in the on-open stylesheet but for the rules only the
// thread's own elements use. The thread itself (openThread: the card or sheet, replies, reactions,
// ⋯ › Edit and Delete) is a chunk of its own, split/thread.ts (pintiv-thread.js), loaded
// the first time a thread opens (thread-split.ts), with those rules (its CSS).
import type { CoreContext, SdkConfig } from '../shared/types.ts';
import type { Icon } from '../shared/svg.ts';
import type { Author, Byline, Reaction, Thread } from './api.ts';
import { REACTION_TEXT } from './reactions.ts';
import { h, icon } from './dom.ts';
import { ICON_MARK } from './icons.ts';

/** The most replies kept in the box (the API sends at most the newest 200). */
export const MAX_REPLIES = 200;
/** A reply: at most this many code points, after trimming. */
export const MAX_REPLY = 2000;
/** An edited comment: at most this many code points (the comment's own limit). */
export const MAX_COMMENT = 5000;

/** Replies kept, by feedback, at most this many. */
const MAX_KEPT_REPLIES = 20;
/**
 * A reply not sent yet, kept for its thread: who wrote it, the text, and the Idempotency-Key it was
 * last sent with and what that key was made for (the thread's own fingerprint of the text and
 * images), so sending the same text again reuses the key.
 */
export interface KeptReply {
  who: string;
  text: string;
  key?: string | undefined;
  sig?: string | undefined;
}
/** The person and the feedback ID → the reply kept. */
const keptReplies = new Map<string, KeptReply>();
/** Bumped when every kept reply is forgotten (reset(), feedback turned off). */
let keptEpoch = 0;

/**
 * Who is writing (in memory only, never stored): '' for an anonymous visitor (no Authorization), the
 * identity token's `sub` when it can be read, else the token itself (a token that isn't a JWT, or has
 * no `sub`): then each other token is another person, and what's kept lasts as long as the token.
 * Null only when the headers can't be read at all (then nothing is kept for them).
 */
function personOf(headers: Record<string, string>): string | null {
  let auth: string | undefined;
  try {
    auth = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
    if (!auth) return '';
    const part = auth.replace(/^Bearer\s+/i, '').split('.')[1];
    const sub: unknown = part && (JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown }).sub;
    if (typeof sub === 'string' && sub) return `sub ${sub}`;
  } catch {
    // not a JWT: the token itself, below
  }
  return typeof auth === 'string' ? `token ${auth}` : null;
}

/**
 * Who is writing now, and since which forget: a send whose answer comes under another one (reset(),
 * feedback turned off, someone else signed in) keeps nothing and says nothing.
 */
export const replyEpoch = (headers: Record<string, string>): string => `${keptEpoch} ${personOf(headers)}`;

/**
 * A reply not sent yet (the thread closed with text in its box, the send failed, or the sign-in ran
 * out): kept in memory (never stored), by its feedback and the person who wrote it, and put back in
 * that thread's box when it opens again for the same person. At most MAX_KEPT_REPLIES, the oldest
 * dropped first; reset(), another person and feedback turned off forget them (forgetReplies).
 * `text` null forgets it (sent, or emptied). Without `text`: what's kept, only for the person
 * `headers` say is writing now.
 */
export function keptReply(feedbackId: string, headers: Record<string, string>, text?: string | null, key?: string, sig?: string): KeptReply | null {
  try {
    const who = personOf(headers);
    if (who === null) return null;
    // One per person and feedback: someone else's box never touches it.
    const at = `${who}\n${feedbackId}`;
    if (text === undefined) return keptReplies.get(at) ?? null;
    keptReplies.delete(at);
    if (text) keptReplies.set(at, { who, text, key, sig });
    for (const k of keptReplies.keys()) if (keptReplies.size > MAX_KEPT_REPLIES) keptReplies.delete(k);
  } catch {
    // nothing kept
  }
  return null;
}

/**
 * reset() and feedback turned off: every kept reply goes. With `headers` (identify()): only those of
 * anyone but the person they say is signed in now (the same person signed in again keeps theirs);
 * nothing when they say nobody is.
 */
export function forgetReplies(headers?: Record<string, string>): void {
  if (!headers) keptEpoch++;
  const who = headers ? personOf(headers) : null;
  // Signed out (no identity now): nobody else is signed in, so what was kept stays for whoever signs in
  // next to find, only if it's theirs (a reply kept after a 401 waits for the same person's new sign-in).
  if (who === '') return;
  for (const [k, v] of keptReplies) if (who === null || v.who !== who) keptReplies.delete(k);
}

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
  /** The feedback's reactions now (👍 only when someone reacted 👍; never the upvotes), server-confirmed. */
  reactions: Reaction[];
}

export interface ThreadOptions {
  ctx: ThreadCtx;
  /** pintiv's layer (.pv-layer): the box (and a phone's scrim) is appended to it. */
  layer: HTMLElement;
  phone: boolean;
  feedbackId: string;
  preview?: ThreadPreview;
  /**
   * The thread as already known (the hover card's kept copy, or a pin sent from this page): shown at
   * once, with no load to wait for; the server's then replaces it quietly when it comes (not for a
   * pin sent from this page, which `serverId` marks).
   */
  initial?: Thread | null;
  /**
   * The thread's request in place of api.thread() (the hover card's, shared: one on its way for a
   * pin serves both).
   */
  load?: (signal: AbortSignal) => Promise<{ ok: true; value: Thread } | { ok: false }>;
  /**
   * A pin sent from this page whose server copy isn't in yet: its requests wait for the server's ID
   * (null: it never went in, and the request fails as a failed one does).
   */
  serverId?: () => Promise<string | null>;
  /**
   * Your feedback's Delete, confirmed, for a pin sent from this page whose server copy isn't in yet:
   * the lead undoes it while it's held for Undo, else deletes it once it's in, with nothing shown.
   * True when it took it (the lead closed the thread); false: deleted here as any other.
   */
  onDelete?: () => boolean;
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
  /** The site gives pintiv this person's email: their own feedback's thread has the updates bell. */
  updatesBell?: boolean;
  /** Pins on screen to load again: someone's feedback was reported or hidden, or that was undone. */
  onPins?: () => void;
  /** Your feedback was deleted (the lead closes the thread and drops the pin); else onClose. */
  onDeleted?: (feedbackId: string) => void;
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
  /** Whether someone is writing in it (a reply, its images, a send, an edit): a feature turned off waits. */
  busy?(): boolean;
}

export const ICON_SMILE: Icon = [14, 14, '0 0 24 24',
  ['circle', { cx: 12, cy: 12, r: 9.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }],
  ['path', { d: 'M8 14.5a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' }]];

/**
 * The thread's CSS (add it to the shadow root's stylesheet with CHIP_CSS from chip.ts and
 * IMAGES_CSS). 360 px beside the pin at most 92vw; the brand color is var(--pv-blue) throughout.
 * Each thread mark is where a run of the thread chunk's own rules goes (split.ts).
 */
export const THREAD_CSS = `
.pv-th{--pv-th-bg:#f5f6fb;--pv-th-chip:#f1f2f7;--pv-th-hover:#f7f7fb;--pv-th-hover2:#ecedf3;display:flex;flex-direction:column;width:360px;max-width:92vw;max-height:calc(100vh - 80px);border:1px solid var(--pv-line);border-radius:14px}
.pv-th.pv-sheet{width:auto;max-width:none;max-height:85vh;border-radius:24px 24px 0 0}
.pv-th p{margin:0}
.pv-th-top{position:relative;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--pv-line);flex:none}
.pv-th-title{font-size:13px;font-weight:600}
.pv-th-hmw{margin-left:auto}
.pv-th-x,.pv-th-more,.pv-th-clip{all:unset;box-sizing:border-box;width:24px;height:24px;border-radius:6px;display:grid;place-items:center;cursor:pointer;color:var(--pv-muted);flex:none}
.pv-th-x svg{width:11px;height:11px}
.pv-th-x:hover,.pv-th-more:hover,.pv-th-clip:hover{background:var(--pv-th-bg)}/*@thread*/
.pv-th-mi .pv-ic{display:grid;flex:none}/*@thread*/
.pv-th-red,.pv-th-operr{color:#c4231c}
/* Delete in the ⋯ menu is red, as drawn (.pv-layer button would otherwise give it the ink color). */
.pv-layer .pv-th-mi.pv-th-red{color:#d92d20}
.pv-th-scroll{overflow:auto;flex:1 1 auto;min-height:0;padding-bottom:4px}
.pv-th-msg{position:relative;display:grid;gap:4px;padding:12px 14px 10px}
.pv-th-msg:hover{background:var(--pv-th-hover)}
.pv-th-bd{display:grid;gap:8px;padding-left:32px;min-width:0}
.pv-th-line{display:flex;align-items:flex-start;gap:8px;min-width:0}
.pv-th-line .pv-th-body{flex:1;min-width:0}/*@thread*/
.pv-th-add.pv-th-ladd{opacity:0}
.pv-th-msg:hover .pv-th-ladd,.pv-th-ladd:focus-visible,.pv-th-ladd[aria-expanded=true]{opacity:1;background:var(--pv-th-hover2)}/*@thread*/
.pv-th-add[data-tip]:hover::after,.pv-th-add[data-tip]:focus-visible::after{content:attr(data-tip);position:absolute;top:calc(100% + 6px);right:0;z-index:4;background:#11142d;color:#fff;border-radius:6px;padding:4px 8px;font-size:12px;font-weight:500;line-height:15px;white-space:nowrap;pointer-events:none}
.pv-th-reacts .pv-th-add[data-tip]:hover::after,.pv-th-reacts .pv-th-add[data-tip]:focus-visible::after{left:0;right:auto}
.pv-th-mw .pv-th-add[aria-expanded=true]::after{display:none}
.pv-th-who{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:var(--pv-muted)}
.pv-th-who b{font-size:13px;font-weight:600;color:var(--pv-ink);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pv-th-who .pv-th-mw{margin-left:auto}
.pv-th-bell[aria-pressed=true]{color:var(--pv-link)}
.pv-th-msg .pv-th-who .pv-th-more{opacity:0}
.pv-th-msg:hover .pv-th-more,.pv-th-msg .pv-th-more:focus-visible,.pv-th-msg .pv-th-more[aria-expanded=true]{opacity:1}
@media (hover:none){.pv-th-msg .pv-th-who .pv-th-more{opacity:1}}
.pv-av{width:24px;height:24px;border-radius:50%;flex:none;display:grid;place-items:center;background:#e8eaf2;color:#7a7f9c;font-size:11px;font-weight:700}
.pv-av svg{width:11px;height:13px}
.pv-av-me,.pv-av-team{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-av-id{background:#fde2c8;color:#040838;font-size:12px;font-weight:600;overflow:hidden}
.pv-th-tag{background:var(--pv-tile);color:var(--pv-link);border-radius:10px;padding:3px 8px;font-size:12px;font-weight:500}
.pv-th-body{font-size:14px;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere}/*@thread*/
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
.pv-th-hasup>.pv-up{grid-column:2;grid-row:1 / span 2;align-self:start}/*@thread*/
.pv-th-replies{list-style:none;margin:0;padding:0}
.pv-th-replies[hidden]{display:none}/*@thread*/
.pv-th-operr{font-size:12px}/*@thread*/
.pv-th-foot .pv-img-row{padding:2px 4px 6px}/*@thread*/
.pv-th button:focus-visible,.pv-th a:focus-visible,.pv-th:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-th:focus-visible{outline-offset:-3px}
/* Touch (the phone sheet, a coarse pointer): every control is 32 px at least. */
.pv-th.pv-sheet .pv-th-re,.pv-th.pv-sheet .pv-th-add{min-width:32px;height:32px;border-radius:16px;justify-content:center}.pv-th.pv-sheet .pv-th-x,.pv-th.pv-sheet .pv-th-more,.pv-th.pv-sheet .pv-th-clip,.pv-th.pv-sheet .pv-th-send{width:32px;height:32px}
.pv-layer .pv-th-retry{color:#c2191f;font-size:14px;font-weight:500;line-height:20px}.pv-th.pv-sheet .pv-th-field{padding:8px 8px 8px 14px}.pv-th.pv-sheet .pv-th-text{font-size:16px}
.pv-th.pv-sheet .pv-th-top{border-bottom:0;padding:10px 18px 2px}.pv-th.pv-sheet .pv-th-title{font-size:18px;line-height:26px}.pv-th.pv-sheet .pv-th-msg{padding:10px 18px}.pv-th.pv-sheet .pv-th-who{font-size:14px;line-height:20px}.pv-th.pv-sheet .pv-th-who b{font-size:15px;line-height:22px}.pv-th.pv-sheet .pv-th-body{font-size:16px;line-height:23px}.pv-th.pv-sheet .pv-av{display:none}.pv-th.pv-sheet .pv-th-bd{padding-left:0}
@media (pointer:coarse){.pv-th .pv-th-re,.pv-th .pv-th-add{min-width:32px;height:32px;border-radius:16px;justify-content:center}.pv-th .pv-th-x,.pv-th .pv-th-more,.pv-th .pv-th-clip,.pv-th .pv-th-send{width:32px;height:32px}}
@media (prefers-color-scheme:dark){.pv-layer .pv-th-mi.pv-th-red{color:#ff8a80}.pv-th{--pv-th-bg:var(--pv-soft);--pv-th-chip:var(--pv-soft);--pv-th-hover:rgba(255,255,255,.04);--pv-th-hover2:var(--pv-soft)}.pv-th-red,.pv-th-operr,.pv-layer .pv-th-retry{color:#ff8a80}.pv-th-send[disabled]{background:var(--pv-line)}.pv-th-tag{background:#2a2456;color:#bdb4ff}}
@media (prefers-reduced-motion:reduce){.pv-th{animation:none}}
@keyframes pv-spin{to{transform:rotate(360deg)}}/*@moderation*/
`;
