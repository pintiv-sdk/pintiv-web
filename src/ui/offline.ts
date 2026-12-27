// Offline (as on iOS): the composer's note while the browser is offline, the "Saved" pill after
// a Send that couldn't go, the cloud-off mark on such a pin, My feedback's "Waiting to send"
// cards (my-feedback.ts) and the "2 pieces of saved feedback sent" pill once they went. The words and the
// marks are here; nothing here throws into the page.
import type { Icon } from '../shared/svg.ts';
import { sheet } from '../shared/mark.ts';
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';

/** How long the Saved and Sent pills show. */
export const PILL_MS = 4000;

export const OFFLINE_TEXT = {
  note: "You're offline. Send saves this and sends it when you're back online.",
  saved: "Saved on your device. We'll send it when you're back online.",
  /** A send whose sign-in ran out (a 401): kept, for when the site signs the person in again. */
  signedOut: "Saved on your device. We'll send it once you're signed in again.",
  /** A reply whose sign-in ran out: kept in its thread's box, to send again once signed in. */
  replyKept: "Your reply wasn't sent: you're signed out. It's kept in its thread for when you're signed in again.",
  /** A reply that couldn't go after its thread closed: kept in its thread's box. */
  replyFailed: "Your reply wasn't sent. It's kept in its thread to send again.",
  /** The notice's button that opens the thread with the kept reply, and its close. */
  open: 'Open',
  close: 'Close',
  /** A reply that couldn't go and couldn't be kept either. */
  replyNotSent: "Your reply wasn't sent.",
  /** "2 pieces of saved feedback sent", "Saved feedback sent". */
  sent: (n: number): string => (n === 1 ? 'Saved feedback sent' : `${n} pieces of saved feedback sent`),
  /** A saved pin's card and its name for screen readers. */
  pinSaved: "Saved on your device. We'll send it when you're back online.",
  pinLabel: ", saved on your device. We'll send it when you're back online",
  // My feedback's waiting reports.
  waitingHeader: (n: number): string => `Waiting to send · ${n}`,
  waitingLabel: (n: number): string => (n === 1 ? '1 piece of feedback waiting to send' : `${n} pieces of feedback waiting to send`),
  sentHeader: 'Sent',
  waiting: 'Waiting to send',
  sendsWhenOnline: "We'll send it when you're back online",
  discard: 'Discard',
  discardLabel: 'Discard this saved feedback',
  confirmTitle: 'Discard this feedback?',
  confirmBody: "It hasn't been sent.",
  keep: 'Keep',
  justNow: 'Just now',
} as const;

/** A cloud with a line through it (the design's cloud-off), drawn for pintiv. */
export const ICON_CLOUD_OFF: Icon = [16, 16, '0 0 24 24',
  ['path', { d: 'M2.5 2.5l19 19', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' }],
  ['path', { d: 'M6.2 6.6A7 7 0 0 0 9.5 19.5h8.6a4.4 4.4 0 0 0 1.4-.2', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
  ['path', { d: 'M21.4 16.7A4.5 4.5 0 0 0 17.6 10h-1.4A7 7 0 0 0 9.6 5.1', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
];

/** The sent pill's green check in a circle. */
const ICON_CHECK_CIRCLE: Icon = [20, 20, '0 0 24 24',
  ['circle', { cx: 12, cy: 12, r: 11, fill: '#1fa04f' }],
  ['path', { d: 'M7 12.5l3.2 3.2L17 9', fill: 'none', stroke: '#fff', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
];

/**
 * A saved report's age on its card (the iOS words): "Just now", "5 min ago", "3 hr ago",
 * "1 day ago", "2 days ago".
 */
export function savedAge(created: number, now: number): string {
  const s = Number.isFinite(created) && Number.isFinite(now) ? Math.max(0, Math.floor((now - created) / 1000)) : 0;
  const m = Math.floor(s / 60);
  if (m < 1) return OFFLINE_TEXT.justNow;
  if (m < 60) return `${m} min ago`;
  const hr = Math.floor(m / 60);
  if (hr < 24) return `${hr} hr ago`;
  const d = Math.floor(hr / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

/** The offline note above Send while the browser is offline (hidden while it's online). */
export function offlineNote(): HTMLElement {
  return h('p', { class: 'pv-offnote', role: 'status', 'data-pintiv': 'offline-note', hidden: true }, icon(ICON_CLOUD_OFF), h('span', {}, OFFLINE_TEXT.note));
}

/** Shows or hides an offline note as the browser is offline or not. */
export function syncOfflineNote(note: HTMLElement | null | undefined, offline: boolean): void {
  if (note) note.hidden = !offline;
}

/** The cloud-off mark on a saved pin, as a CSS mask (no extra element per pin). */
const MARK_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 2.5l19 19M6.2 6.6A7 7 0 0 0 9.5 19.5h8.6a4.4 4.4 0 0 0 1.4-.2M21.4 16.7A4.5 4.5 0 0 0 17.6 10h-1.4A7 7 0 0 0 9.6 5.1'/%3E%3C/svg%3E\")";

/** In the UI's sheet: the offline note and a saved pin's mark (the failed pin's red "!" stays for refusals). */
export const OFFLINE_CSS = `
.pv-offnote{display:flex;align-items:flex-start;gap:8px;margin:10px 12px 0;padding:8px 12px;border-radius:12px;background:var(--pv-soft);color:var(--pv-muted);font-size:13px;line-height:1.35}
.pv-offnote[hidden]{display:none}
.pv-offnote .pv-ic{flex:none;margin-top:1px}
.pv-pn[data-state=saved]::after{content:"";position:absolute;top:-7px;right:-7px;width:16px;height:16px;border-radius:50%;background:#5a6079;border:2px solid #fff}
.pv-pn[data-state=saved]::before{content:"";position:absolute;top:-4px;right:-4px;width:14px;height:14px;z-index:1;background:#fff;-webkit-mask:${MARK_SVG} center/10px no-repeat;mask:${MARK_SVG} center/10px no-repeat}
.pv-card-foot[data-state=saved]{color:#c9cde0}
`;

/** The Saved and sent pills: its own sheet, so it shows with pintiv open or not. */
export const PILL_CSS = `
.pv-opill{position:fixed;left:0;right:0;bottom:64px;margin:0 auto;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:10px 18px;border-radius:999px;background:#040838;color:#fff;font:500 15px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(4,8,56,.25);pointer-events:none;z-index:7;animation:pv-opill .16s ease-out}
.pv-opill .pv-ic{flex:none;display:block}
@keyframes pv-opill{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.pv-opill{animation:none}}
.pv-onote{position:fixed;display:flex;align-items:center;gap:16px;box-sizing:border-box;max-width:calc(100vw - 16px);padding:12px 14px;border-radius:14px;background:#07093a;color:#fff;font:500 15px/22px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;pointer-events:auto;z-index:7;animation:pv-opill .16s ease-out}
.pv-onote button{all:unset;box-sizing:border-box;cursor:pointer;color:#fff;flex:none}
.pv-onote .pv-onote-open{min-height:34px;padding:7px 14px;border-radius:9px;background:#2b2e63;font-weight:600;font-size:14px;line-height:1.43;text-align:center}
.pv-onote .pv-onote-x{width:24px;height:24px;display:grid;place-items:center;border-radius:6px;margin:0 -6px 0 -4px}
.pv-onote button:focus-visible{outline:3px solid #9d8cff;outline-offset:2px}
@media (prefers-reduced-motion:reduce){.pv-onote{animation:none}}
`;
let pillSheet: CSSStyleSheet | null = null;
let shown: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
let notice: { el: HTMLElement; id: string } | null = null;

/**
 * Opens a thread by its feedback's ID, with pintiv open or not (index.ts sets it). The notice for a
 * reply that failed after its thread closed calls it from Open.
 */
export const noticeHooks: { open: ((feedbackId: string, serverId: string) => void) | null } = { open: null };

/** The ✕'s 12 px cross. */
const ICON_X12: Icon = [12, 12, '0 0 12 12', ['path', { d: 'M1.5 1.5l9 9m0-9l-9 9', fill: 'none', stroke: '#c9cbe6', 'stroke-width': 2, 'stroke-linecap': 'round' }]];

/**
 * A reply that couldn't go after its thread closed: a dark notice above the pintiv button (on its
 * side), "Your reply wasn't sent. It's kept in its thread to send again." with Open (that thread)
 * and ✕. It stays until one is pressed (a newer one replaces it). Counts only: shown, opened, closed.
 */
function replyNotice(root: ShadowRoot, feedbackId: string, serverId: string, emit: (e: 'replyNoticeShown' | 'replyNoticeOpened' | 'replyNoticeClosed') => void): HTMLElement {
  hideNotice();
  const open = h('button', { type: 'button', class: 'pv-onote-open', 'data-pintiv': 'reply-notice-open' }, OFFLINE_TEXT.open);
  const x = h('button', { type: 'button', class: 'pv-onote-x', 'aria-label': OFFLINE_TEXT.close, 'data-pintiv': 'reply-notice-close' }, icon(ICON_X12));
  // The words go into the live region once it's on the page, so screen readers announce them.
  const words = h('span', { role: 'status' });
  const el = h('div', { class: 'pv-onote', role: 'group', 'aria-label': OFFLINE_TEXT.replyFailed, 'data-pintiv': 'reply-notice' }, words, open, x);
  // Above the pintiv button, 20 px over it, its outer edge on the button's (its corner's side); in
  // pin mode above its tools and tip too.
  const b = root.querySelector('[data-pintiv=button]')?.getBoundingClientRect();
  const vw = document.documentElement.clientWidth || innerWidth;
  const left = b ? b.left + b.width / 2 < vw / 2 : false;
  let top = b ? b.top : innerHeight - 80;
  for (const s of root.querySelectorAll<HTMLElement>('[data-pintiv=bar],[data-pintiv=tip]')) {
    const r = s.getBoundingClientRect();
    if (r.height > 0 && r.top < top) top = r.top;
  }
  el.style[left ? 'left' : 'right'] = `${Math.max(8, Math.round(b ? (left ? b.left : vw - b.right) : 24))}px`;
  el.style.bottom = `${Math.max(8, Math.round(innerHeight - top + 20))}px`;
  open.addEventListener('click', guard('sheet', () => {
    hideNotice();
    emit('replyNoticeOpened');
    noticeHooks.open?.(feedbackId, serverId);
  }));
  x.addEventListener('click', guard('sheet', () => {
    hideNotice();
    emit('replyNoticeClosed');
  }));
  root.append(el);
  notice = { el, id: feedbackId };
  setTimeout(guard('sheet', () => void (words.textContent = OFFLINE_TEXT.replyFailed)), 50);
  emit('replyNoticeShown');
  return el;
}

/** Takes the reply notice away (Open, ✕, pintiv turned off, another person, reset()). */
export function hideNotice(): void {
  notice?.el.remove();
  notice = null;
}

/** The kept reply for `feedbackId` was sent after all (its thread opened another way): its notice goes. */
export function doneNotice(feedbackId: string): void {
  if (notice?.id === feedbackId) hideNotice();
}

/** pintiv's shadow root on this page (open mode: the core's host), or null before it's drawn. */
export function pintivRoot(): ShadowRoot | null {
  try {
    return document.querySelector('pintiv-sdk')?.shadowRoot ?? null;
  } catch {
    return null;
  }
}

/**
 * The Saved pill ('saved'; 'signedOut' when the sign-in ran out, 'replyKept' for a reply that
 * couldn't go for that, 'replyFailed' for one that couldn't go after its thread closed) or the sent pill ('sent', with how many) for PILL_MS, at the bottom centre; a
 * newer pill replaces the one showing. A status for screen readers. Null when there's nowhere to draw it.
 * 'replyFailed' with its thread (`thread`: the feedback's ID and the thread's emit) is the notice
 * with Open and ✕ instead, which stays until one is pressed.
 */
export function showPill(
  kind: 'saved' | 'signedOut' | 'replyKept' | 'replyFailed' | 'replyNotSent' | 'sent',
  count = 0,
  root: ShadowRoot | null = pintivRoot(),
  thread?: { id: string; serverId?: string | null; emit: (e: 'replyNoticeShown' | 'replyNoticeOpened' | 'replyNoticeClosed') => void },
): HTMLElement | null {
  try {
    if (!root) return null;
    pillSheet ??= sheet(PILL_CSS);
    if (!root.adoptedStyleSheets.includes(pillSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, pillSheet];
    hidePill();
    if (kind === 'replyFailed' && thread) return replyNotice(root, thread.id, thread.serverId ?? thread.id, thread.emit);
    const el = h(
      'div',
      { class: 'pv-opill', role: 'status', 'data-pintiv': kind === 'sent' ? 'sent-pill' : kind === 'saved' ? 'saved-pill' : 'signed-out-pill' },
      kind === 'sent' ? icon(ICON_CHECK_CIRCLE) : icon(ICON_CLOUD_OFF),
      h('span', {}, kind === 'sent' ? OFFLINE_TEXT.sent(Math.max(1, Math.floor(count))) : OFFLINE_TEXT[kind]),
    );
    root.append(el);
    shown = { el, timer: setTimeout(guard('outbox', hidePill), PILL_MS) };
    return el;
  } catch {
    return null;
  }
}

/** Takes the pill away (its time is up, a newer one, the session's end). */
export function hidePill(): void {
  const s = shown;
  shown = null;
  if (!s) return;
  clearTimeout(s.timer);
  s.el.remove();
}

/** Whether the page is in front (the sent pill shows only then). */
export function pageVisible(): boolean {
  try {
    return document.visibilityState !== 'hidden';
  } catch {
    return false;
  }
}
