// "Is this fixed for you?" on the web: when the config serves an ask (`fixAsk`: a fix to one of
// this person's own reports shipped, and they run that version), a card above the pintiv button asks
// once: "Yes, it works" or "Not yet" (no Not now button: its ✕, Esc and a tap outside count as Not
// now). Not yet turns the card into a short reply: optional text, and "Attach this
// screen" (on by default: the viewport, masked as every screenshot is, Hide in screenshots included),
// the screen shown under it before it's sent, with "Hide something" to cover parts of it
// (split/ask-preview.ts, its own chunk: the boxes are burned into the pixels before upload).
// Yes shows a thanks toast for 3 seconds.
//
// When: the card waits for the next moment it may show (checked every second, this page only):
// never in the first `rules.minSessionSeconds` (5) seconds of the page, never while feedback is open
// (pin mode included) or pintiv is off here (its button hidden), never on top of another pintiv
// screen, and only with the page in front. Shown, it tells the server (POST …/shown: only shown asks
// count), and the same ask never shows again on this page.
//
// It waits for the site too. While the site's `holdsPrompts` is true nothing looks at all (no
// timer): letting go starts the check, a second later. Without any code, once the rules above let it
// show, it also waits while the site shows something over its screen or the person is typing in it
// (siteBusy: an open modal <dialog>, a visible aria-modal="true" element, or the focus in a text
// field, pintiv's own left out), looked at only then, never on a change of the page. Once nothing
// holds it, it waits one more second and looks again, so it doesn't open between two screens. A
// held ask was never shown: the server didn't count it, and serves it again on a later page. A card
// already open stays open when a hold starts.
//
// Answers go through the outbox (ui/outbox.ts) like reports: kept first, then sent; with no
// connection they wait and go on a later page load, `online` or the tab coming back. They aren't
// reports: never in My feedback's "Waiting to send", the saved-report counts or the sent pill.
//
// Nothing here logs or counts the comment, the reply or the screenshot: the counts are
// reporterAskShown, reporterAskAnswered (`answer`) and reporterAskDismissed; the preview's are
// reporterAskPreviewShown, reporterAskHideOpened, reporterAskAreaHidden (`count`) and
// reporterAskPreviewFailed.
import type { AskLink } from '../shared/types.ts';
import { sheet } from '../shared/mark.ts';
import { call, parseMyFeedback } from './api.ts';
import { loadAskPreview } from './ask-preview-split.ts';
import type { Preview } from './split/ask-preview.ts';
import { brandingOf, forceTheme, schemed, schemeVars } from './brand.ts';
import { captureViewport, releaseCanvas, toJpeg } from './capture.ts';
import { guard, settle } from './diagnostics.ts';
import { h } from './dom.ts';
import { HARD_CAP_BYTES } from './images.ts';
import { pageVisible, pintivRoot, showPill } from './offline.ts';
import { ANSWER_KEY, itemSize, offlineResult, outbox, whoOf, type OutboxItem } from './outbox.ts';
import { IMAGE_CODES, idempotencyKey } from './submit.ts';
import { tokenSub } from './updates.ts';

/** The card's words (word for word; the web card names the version the fix shipped in, as the ask does). */
export const ASK_TEXT = {
  title: 'Your feedback',
  sent: (date: string): string => `You sent this ${date}`,
  question: (version: string): string => `The team changed this in ${version}. Does it work for you?`,
  yes: 'Yes, it works',
  /** The second answer, and the title of the reply it opens. */
  still: 'Not yet',
  close: 'Close',
  whatsWrong: 'What’s missing?',
  attach: (version: string): string => `Attach this screen (${version})`,
  send: 'Send to the team',
  footnote: 'Your reply goes to your feedback’s thread. The team can answer you there.',
  thanks: 'Thanks! The team will see that it works.',
} as const;

/** How long the thanks toast shows. */
export const TOAST_MS = 3000;
/** How often a waiting ask checks whether it may show. */
export const POLL_MS = 1000;
/** The reply's text, at most (the API's). */
export const MAX_TEXT = 1000;
/** The card's width (the web card's design), and its margin from the window's edges. */
const WIDTH = 360;
const EDGE = 16;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An ask as the card uses it. */
export interface FixAsk {
  id: string;
  reportId: string;
  /** The start of the person's own comment (at most 140 characters). */
  comment: string;
  /** The version the fix shipped in. */
  version: string;
  /** How long the page must have been open first (ms). */
  waitMs: number;
  /**
   * The report's own fields, as the ask carries them. Each is `undefined` when the
   * ask leaves it out (an older server) or sends a value that isn't one (read leniently: as absent),
   * and null when the server says there's nothing (shown as nothing, never looked up elsewhere).
   */
  /** When the report was sent (an ISO date). */
  reportedAt: string | null | undefined;
  /** The app version the report came from. */
  reportedVersion: string | null | undefined;
  /** The screen the report came from. */
  screenName: string | null | undefined;
  /** The report's screenshot, small: a signed link on the API's own host. */
  thumbnail: AskThumbnail | null | undefined;
}

/** The ask's thumbnail (the API's SdkFixAskThumbnail). */
export interface AskThumbnail {
  /** The signed link: `…/v1/sdk/fix-asks/{askId}/thumbnail?token=…`. Never logged. */
  url: string;
  /** The size it is served at (each side 1 to 160). */
  width: number;
  height: number;
  /**
   * When the link stops working (ms since the epoch, the server's clock). Read, but never checked
   * against this device's clock (which may be off by more than the link's 5 to 10 minutes): the link
   * loads once, never from or into a cache, and the API answers 404 once it has expired.
   */
  expiresAt: number;
}

/** A field that is absent (undefined) or null as sent, else the value `read` makes of it (undefined: malformed, as absent). */
function nullable<T>(a: Record<string, unknown>, key: string, read: (v: unknown) => T | undefined): T | null | undefined {
  if (!Object.hasOwn(a, key)) return undefined;
  const v = a[key];
  return v === null ? null : read(v);
}

/** A line of text, trimmed, at most `max` characters (the API's), with no control characters; else undefined. */
const textOf =
  (max: number) =>
  (v: unknown): string | undefined => {
    if (typeof v !== 'string') return undefined;
    // eslint-disable-next-line no-control-regex
    const t = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    return t && Array.from(t).length <= max ? t : undefined;
  };

/** An ISO date-time the browser reads, else undefined. */
function dateOf(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length > 64 || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return undefined;
  return Number.isNaN(Date.parse(v)) ? undefined : v;
}

const side = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 160 ? v : undefined);

/** The thumbnail as sent: an http(s) link to this ask's own thumbnail route, its size and its expiry; else undefined. */
function thumbnailOf(askId: string): (v: unknown) => AskThumbnail | undefined {
  return (v) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
    const t = v as Record<string, unknown>;
    const width = side(t.width);
    const height = side(t.height);
    const at = dateOf(t.expiresAt);
    if (typeof t.url !== 'string' || t.url.length > 2048 || width === undefined || height === undefined || at === undefined) return undefined;
    let url: URL;
    try {
      url = new URL(t.url);
    } catch {
      return undefined;
    }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return undefined;
    // Only this ask's own thumbnail route (the API's own host is checked where it loads: thumbnailLink).
    if (!url.pathname.toLowerCase().endsWith(`/v1/sdk/fix-asks/${askId}/thumbnail`)) return undefined;
    return { url: t.url, width, height, expiresAt: Date.parse(at) };
  };
}

/** The config's `fixAsk`, read leniently (the API's SdkFixAsk): null when it isn't one. */
export function askOf(v: unknown): FixAsk | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const a = v as Record<string, unknown>;
  if (typeof a.id !== 'string' || !UUID.test(a.id) || typeof a.reportId !== 'string' || !UUID.test(a.reportId)) return null;
  const version = typeof a.shippedInVersion === 'string' ? a.shippedInVersion.trim().slice(0, 64) : '';
  if (!version) return null;
  const rules = typeof a.rules === 'object' && a.rules !== null ? (a.rules as Record<string, unknown>) : {};
  const secs = typeof rules.minSessionSeconds === 'number' && Number.isFinite(rules.minSessionSeconds) ? rules.minSessionSeconds : 5;
  const id = a.id.toLowerCase();
  return {
    id,
    reportId: a.reportId.toLowerCase(),
    comment: typeof a.comment === 'string' ? a.comment.slice(0, 140) : '',
    version,
    // Never less than the 5 seconds the design sets, nor more than a minute.
    waitMs: Math.min(60, Math.max(5, secs)) * 1000,
    reportedAt: nullable(a, 'reportedAt', dateOf),
    reportedVersion: nullable(a, 'reportedVersion', textOf(64)),
    screenName: nullable(a, 'screenName', textOf(200)),
    thumbnail: nullable(a, 'thumbnail', thumbnailOf(id)),
  };
}

/**
 * The ask the newest config carries, when it's this person's: the config was asked for with the
 * identity token the page holds now (or one of the same person, `sub`), as `updates` is
 * (ui/updates.ts), and pintiv is on here. Else null: an ask asked for before identify() changed
 * the person (or before reset()) is never shown to the next one.
 */
export function currentAsk(link: Pick<AskLink, 'cfg' | 'auth'>): FixAsk | null {
  const cfg = link.cfg();
  if (!cfg?.enabled) return null;
  const bearer = /^Bearer (.+)$/.exec(link.auth().Authorization ?? '')?.[1] ?? null;
  const asked = cfg.updatesFor ?? null;
  if (asked !== bearer && (bearer === null || asked === null || tokenSub(bearer) === null || tokenSub(bearer) !== tokenSub(asked))) return null;
  return askOf(cfg.fixAsk);
}

/** What decides whether an ask may show now. */
export interface Moment {
  /** How long the page has been open (ms). */
  sinceLoad: number;
  waitMs: number;
  /** The page is in front. */
  visible: boolean;
  /** pintiv's button is drawn and shown (pintiv is on here). */
  buttonShown: boolean;
  /** Feedback is open (the button's "on" look, pin mode included, or the UI's session). */
  feedbackOpen: boolean;
  /** Another pintiv screen is up (the UI's layer, a toast or pill). */
  otherScreen: boolean;
}

/** Whether the card may show now: never in the page's first seconds, in pin mode, over another pintiv screen or out of sight. */
export const mayShow = (m: Moment): boolean =>
  m.sinceLoad >= m.waitMs && m.visible && m.buttonShown && !m.feedbackOpen && !m.otherScreen;

/** Input types that aren't typed into (a focused one isn't typing). */
const NOT_TYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;

/** Whether `el` is a field the person types into: a textarea, a text-like input or editable content, neither read-only nor disabled. */
export function isTypingField(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return !NOT_TYPED.test(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLElement && el.isContentEditable;
}

/** Whether `el` shows: laid out and not `visibility: hidden` (one fading in at opacity 0 counts as shown). */
function showing(el: Element): boolean {
  try {
    if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  } catch {
    // as below
  }
  return el.getClientRects().length > 0;
}

/** Whether an open <dialog> is modal (showModal()); where the browser can't tell, whether it shows. */
function modal(d: Element): boolean {
  try {
    return d.matches(':modal');
  } catch {
    return showing(d);
  }
}

/**
 * Whether the site shows something over its screen, or the person is typing in it: an open modal
 * <dialog>, a visible element with aria-modal="true", or the focus in a text field (into open shadow
 * roots too) or in a frame (its fields can't be seen). Inside `own` (pintiv's element) never counts. Looked at only when an ask may show.
 */
export function siteBusy(doc: Document, own: Element | null): boolean {
  for (const el of doc.querySelectorAll('dialog[open],[aria-modal="true"]')) {
    if (own?.contains(el)) continue;
    if (el.localName === 'dialog' && el.getAttribute('aria-modal') !== 'true' ? modal(el) : showing(el)) return true;
  }
  let a: Element | null = doc.activeElement;
  // At most 32 shadow roots down.
  for (let i = 0; a && a !== own && i < 32 && a.shadowRoot?.activeElement; i++) a = a.shadowRoot.activeElement;
  if (!a || a === own || own?.contains(a)) return false;
  // The focus in a frame (an embedded card field, say): what's typed there can't be seen, so it counts.
  return isTypingField(a) || a.localName === 'iframe' || a.localName === 'frame';
}

/** The answers the API takes. */
export type Answer = 'fixed' | 'still_happening' | 'not_now';

/**
 * The answer as kept and sent: `{ answer, text? }` (the text trimmed, at most MAX_TEXT, only with
 * still_happening), the outbox item's `meta`.
 */
export function answerMeta(answer: Answer, text?: string | null): Record<string, unknown> {
  const t = answer === 'still_happening' && typeof text === 'string' ? Array.from(text.trim()).slice(0, MAX_TEXT).join('').trim() : '';
  return t ? { answer, text: t } : { answer };
}

/** Where the card goes: above the pintiv button, on its side of the page, inside the window. */
export function placeCard(
  button: { left: number; right: number; top: number },
  view: { width: number; height: number },
  side: 'left' | 'right',
): { width: number; bottom: number; left?: number; right?: number; maxHeight: number } {
  const width = Math.max(0, Math.min(WIDTH, view.width - 2 * EDGE));
  const bottom = Math.max(EDGE, Math.round(view.height - button.top + 12));
  const room = Math.max(EDGE, view.width - EDGE - width);
  const maxHeight = Math.max(120, view.height - bottom - EDGE);
  return side === 'left'
    ? { width, bottom, left: Math.min(room, Math.max(EDGE, Math.round(button.left))), maxHeight }
    : { width, bottom, right: Math.min(room, Math.max(EDGE, Math.round(view.width - button.right))), maxHeight };
}

/**
 * The report line under the comment (the ask's design, word for word): "You sent this Dec 14", then the version and
 * the screen when there are ones, " · " between ("You sent this Dec 14 · 3.2.1 · Checkout"). With no date,
 * the version and the screen alone; '' with none of them.
 */
export function reportLine(at: string | null | undefined, version: string | null | undefined, screen: string | null | undefined): string {
  const date = at ? shortDate(at) : '';
  return [date ? ASK_TEXT.sent(date) : '', version ?? '', screen ?? ''].filter(Boolean).join(' · ');
}

/**
 * The thumbnail's slot, as the ask's design draws it: 48 × 64. The picture shows whole in it, at the size given
 * scaled to fit (its aspect ratio kept, never enlarged past the size given), centred.
 */
export const SHOT = { width: 48, height: 64 } as const;
export function shotSize(t: Pick<AskThumbnail, 'width' | 'height'>): { width: number; height: number } {
  const k = Math.min(SHOT.width / t.width, SHOT.height / t.height, 1);
  return { width: Math.max(1, Math.round(t.width * k)), height: Math.max(1, Math.round(t.height * k)) };
}

/** The thumbnail's bytes, at most (the API's are a JPEG of at most 160 px a side: a few KB). */
export const THUMB_MAX_BYTES = 256 * 1024;
/** How long its load may take. */
export const THUMB_TIMEOUT_MS = 15_000;

/** Whether `url` is this ask's thumbnail link on the API's own host (`base`), as the API makes it. */
export function thumbnailLink(url: string, base: string, askId: string): boolean {
  return url.startsWith(`${base}/v1/sdk/fix-asks/${askId}/thumbnail?`);
}

/** The response's body as bytes, or null past `max` (read no further). */
async function bytesCapped(res: Response, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(res.headers.get('Content-Length') ?? NaN);
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const body = res.body;
  if (!body || typeof body.getReader !== 'function') {
    const b = new Uint8Array(await res.arrayBuffer());
    return b.byteLength <= max ? b : null;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

/**
 * The ask's thumbnail, loaded once (the card calls it once per ask shown): no credentials (no
 * cookies), never from or into the HTTP cache, no referrer, no redirect. The project key and the
 * platform go with it only so the API's web gate answers the browser's CORS check (the link itself
 * needs no headers); never the identity token. Null, and never tried again, for anything but a 200
 * with a JPEG, PNG or WebP of at most THUMB_MAX_BYTES: a 404 (expired, answered, ended or gone), a
 * 503 (the image workers busy), a timeout or no connection. Nothing is logged: never the link.
 */
export async function fetchThumbnail(t: Pick<AskThumbnail, 'url'>, projectKey: string, signal: AbortSignal): Promise<Blob | null> {
  if (signal.aborted) return null;
  try {
    const res = await fetch(t.url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: projectKey ? { 'X-Project-Key': projectKey, 'X-Pintiv-Platform': 'web' } : {},
      signal,
    });
    const type = (res.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (res.status !== 200 || !/^image\/(jpeg|png|webp)$/.test(type)) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await bytesCapped(res, THUMB_MAX_BYTES);
    return bytes && bytes.byteLength > 0 && !signal.aborted ? new Blob([bytes], { type }) : null;
  } catch {
    return null;
  }
}

/** "Dec 14" (English, as the rest of the card), or '' for a date that isn't one. */
export function shortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/**
 * Keeps the answer in the outbox, then sends it (sendAnswer's tries). `sent`: the server has it;
 * `saved`: no connection, it waits for a later page load; `failed`: refused (dropped) or cancelled.
 */
export async function keepAndSend(link: AskLink, ask: FixAsk, meta: Record<string, unknown>, image: Blob | null): Promise<'sent' | 'saved' | 'failed'> {
  const headers = link.auth();
  const projectKey = headers['X-Project-Key'] ?? '';
  const o = outbox();
  const epoch = o.epoch();
  const item: OutboxItem = {
    projectKey,
    apiBase: link.base(),
    installId: headers['X-Install-Id'] ?? '',
    key: ANSWER_KEY + ask.id,
    created: Date.now(),
    meta,
    blob: image,
    size: itemSize(meta, image),
    who: await whoOf(projectKey, headers),
    ask: ask.id,
    // A new key for each answer (one without the screen is another answer): the same on every try of it.
    answerKey: idempotencyKey(),
  };
  // Leased first (as a report's send is), so another tab's flush doesn't take it between keep and send.
  if (!o.lease(item.key)) return 'failed';
  await o.keep(item, epoch);
  const r = await o.deliver(item, headers, epoch);
  if (r.ok) return 'sent';
  // Another tab is sending it: it goes from there.
  if (!r.leased) return 'failed';
  // The screen refused (too large, its format): the answer goes without it rather than not at all.
  if (image && !r.cancelled && (r.status === 413 || r.status === 415 || IMAGE_CODES.has(r.code ?? ''))) return keepAndSend(link, ask, meta, null);
  if (!r.cancelled && offlineResult(r) && (await o.markSaved(item, epoch))) return 'saved';
  return 'failed';
}

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';

/** The card and the thanks toast: their own sheet (no session's), light and dark. */
export const ASK_CSS = `
.pv-ask,.pv-ask-toast{--pv-blue:#2504fd;--pv-on:#fff;--pv-ink:#040838;--pv-muted:#5a6079;--pv-surface:#fff;--pv-line:#e3e5ee;--pv-quote:#f6f7fb;--pv-ph:#e9ecf5;font:400 14px/1.4 ${FONT};letter-spacing:normal;text-align:left;-webkit-font-smoothing:antialiased}
.pv-ask{position:fixed;z-index:2147483647;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;overflow:auto;padding:16px 18px 18px;border-radius:20px;background:var(--pv-surface);color:var(--pv-ink);border:1px solid var(--pv-line);box-shadow:0 8px 24px rgba(4,8,56,.14);animation:pv-ask-in .2s ease-out}
.pv-ask *{box-sizing:border-box}
.pv-ask-h{display:flex;align-items:center;gap:8px;margin:0;font-size:14px;font-weight:600;line-height:20px}
.pv-ask-dot{flex:none;width:22px;height:22px;border-radius:50%;background:var(--pv-blue);display:grid;place-items:center}
.pv-ask-dot::after{content:"";width:8px;height:8px;border-radius:50%;background:var(--pv-on)}
.pv-ask-h span:nth-child(2){flex:1}
.pv-ask-x{all:unset;box-sizing:border-box;flex:none;width:28px;height:28px;margin:-4px -6px -4px 0;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:var(--pv-muted);font-size:15px;line-height:1}
.pv-ask-x:hover{background:var(--pv-quote)}
.pv-ask-q{display:flex;gap:12px;align-items:flex-start;padding:12px;border-radius:14px;background:var(--pv-quote)}
.pv-ask-shot{flex:none;display:grid;place-items:center;width:48px;height:64px;border-radius:8px;background:var(--pv-ph);border:1px solid var(--pv-line);overflow:hidden}
.pv-ask-shot[hidden]{display:none}
.pv-ask-shot img{display:block;width:100%;height:100%;object-fit:cover}
.pv-ask-shot img.pv-ask-fit{object-fit:contain}
.pv-ask-c{margin:0;font-size:14px;font-weight:500;line-height:20px;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}
.pv-ask-m{margin:2px 0 0;color:var(--pv-muted);font-size:12px;line-height:17px}
.pv-ask-m:empty{display:none}
.pv-ask-ask{margin:0;font-size:18px;font-weight:600;line-height:25px}
.pv-ask-row{display:flex;flex-direction:column;gap:8px}
.pv-ask-b{all:unset;box-sizing:border-box;min-height:47px;padding:13px 12px;white-space:nowrap;border-radius:12px;text-align:center;cursor:pointer;font-size:15px;font-weight:600;line-height:21px}
.pv-ask-yes{background:var(--pv-blue);color:var(--pv-on)}
.pv-ask-yes:hover{background:var(--pv-hover,#1d03c9);color:var(--pv-onh,var(--pv-on))}
.pv-ask-still{background:var(--pv-surface);color:var(--pv-ink);border:1px solid var(--pv-line)}
.pv-ask-still:hover{background:var(--pv-quote)}
.pv-ask-b[disabled]{opacity:.6;cursor:default}
.pv-ask-b:focus-visible,.pv-ask-x:focus-visible,.pv-ask-a input:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-ask-l{margin:0;font-size:14px;font-weight:600;line-height:20px}
.pv-ask-text{display:block;width:100%;min-height:48px;max-height:140px;resize:vertical;margin:0;padding:12px 14px;border-radius:14px;border:1.5px solid var(--pv-line);background:var(--pv-surface);color:var(--pv-ink);caret-color:currentColor;font:400 15px/21px ${FONT}}
.pv-ask-text:focus{outline:none;border-color:var(--pv-blue)}
.pv-ask-a{display:flex;align-items:center;gap:10px;font-size:14px;line-height:20px;cursor:pointer}
.pv-ask-a input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--pv-blue);cursor:pointer}
.pv-ask-f{margin:0;color:var(--pv-muted);font-size:12px;line-height:17px}
.pv-ask-toast{position:fixed;z-index:2147483647;left:50%;bottom:96px;transform:translateX(-50%);box-sizing:border-box;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 32px);padding:12px 16px 12px 14px;border-radius:16px;background:#040838;color:#fff;font-weight:500;line-height:20px;box-shadow:0 8px 24px rgba(4,8,56,.24);animation:pv-ask-in .2s ease-out}
.pv-ask-toast .pv-ask-dot{--pv-on:#fff}
@keyframes pv-ask-in{from{opacity:0;transform:translateY(8px)}}
.pv-ask-toast{animation-name:pv-ask-tin}
@keyframes pv-ask-tin{from{opacity:0;transform:translate(-50%,8px)}}
@media (prefers-reduced-motion:reduce){.pv-ask,.pv-ask-toast{animation:none}}
@media (prefers-color-scheme:dark){.pv-ask,.pv-ask-toast{--pv-ink:#f2f1ff;--pv-muted:#a9a8c3;--pv-surface:#1d1b2b;--pv-line:#34324a;--pv-quote:#26243a;--pv-ph:#34324a}.pv-ask{box-shadow:0 8px 24px rgba(0,0,0,.5)}.pv-ask-toast{border:1px solid #34324a}}
`;

/** The sheet for the site's Branding (its accent, its theme), made again when the branding changes. */
let askSheet: { css: string; sheet: CSSStyleSheet } | null = null;

function adopt(root: ShadowRoot, branding: unknown): void {
  const b = brandingOf(branding);
  const css = forceTheme(ASK_CSS, b.theme) + schemed('.pv-ask,.pv-ask-toast', b.theme, schemeVars(b.light, 'light'), schemeVars(b.dark, 'dark'));
  if (askSheet?.css !== css) {
    const old = askSheet?.sheet;
    askSheet = { css, sheet: sheet(css) };
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== old);
  }
  if (!root.adoptedStyleSheets.includes(askSheet.sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, askSheet.sheet];
}

/** pintiv's button (its wrapper, which `position` places), or null before it's drawn. */
const launchOf = (root: ShadowRoot): HTMLElement | null => root.querySelector<HTMLElement>('.pv-launch');

interface Waiting {
  ask: FixAsk;
  link: AskLink;
  sessionOpen: () => boolean;
}

/** The ask waiting for its moment, and its timer. */
let waiting: Waiting | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
/** The last check found the site busy (siteBusy): the next free one waits one POLL_MS more. */
let settling = false;
/** The card on screen (one at a time). */
let current: Card | null = null;
/** The asks this page showed (or answered): never shown again here. At most 20 kept. */
const seen = new Set<string>();
let toast: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;

/** Nothing waits any more: the check stops. */
function stopTimer(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

/** What the page shows now (Moment), from pintiv's layer. */
function momentOf(root: ShadowRoot | null, ask: FixAsk, sessionOpen: () => boolean): Moment {
  const launch = root ? launchOf(root) : null;
  return {
    sinceLoad: performance.now(),
    waitMs: ask.waitMs,
    visible: pageVisible(),
    buttonShown: !!launch && !launch.hidden && launch.isConnected,
    feedbackOpen: sessionOpen() || !!launch?.querySelector('[data-on]') || !!launch?.hasAttribute('data-tools'),
    otherScreen: !!root?.querySelector('.pv-layer,.pv-opill,.pv-ask-toast'),
  };
}

/** Looks every POLL_MS (the first time POLL_MS from now). */
const startTimer = (): void => void (timer ??= setInterval(guard('sheet', check), POLL_MS));

/**
 * A config served `fixAsk`, or the site's `holdsPrompts` changed (UiModule.ask): it waits for its
 * moment, checked now and every POLL_MS while it waits. Another ask (or the same one again) while one
 * waits or shows changes nothing. While the site holds prompts nothing is checked (no timer); let go,
 * the waiting ask is checked POLL_MS later.
 */
export function startAsk(link: AskLink, sessionOpen: () => boolean): void {
  const held = link.held?.() === true;
  if (held) stopTimer();
  const ask = currentAsk(link);
  if (!ask || seen.has(ask.id) || current) return;
  if (waiting?.ask.id === ask.id) {
    if (!held) startTimer();
    return;
  }
  waiting = { ask, link, sessionOpen };
  settling = false;
  if (held) return;
  startTimer();
  check();
}

/** Shows the waiting ask once it may (mayShow); drops it when the config no longer has it (reset(), another person). */
function check(): void {
  const w = waiting;
  if (!w || current) return stopTimer();
  if (currentAsk(w.link)?.id !== w.ask.id) {
    waiting = null;
    return stopTimer();
  }
  // The site holds prompts: nothing looks until it lets go (startAsk).
  if (w.link.held?.() === true) return stopTimer();
  const root = pintivRoot();
  if (!root || !mayShow(momentOf(root, w.ask, w.sessionOpen))) return;
  // The site shows something over its screen, or the person types in it: looked at only now.
  if (siteBusy(document, root.host)) return void (settling = true);
  // Free again: one more POLL_MS first (not between two screens).
  if (settling) return void (settling = false);
  waiting = null;
  stopTimer();
  current = new Card(root, w);
}

/** Feedback opened (UiModule.open): a card on screen counts as Not now, as a tap outside it does. */
export function askPutOff(): void {
  current?.answer('not_now');
}

/** identify() or reset(): the ask was the previous person's. Gone, unanswered. */
export function askForget(): void {
  waiting = null;
  stopTimer();
  current?.remove();
}

/** The thanks toast, for TOAST_MS. A status for screen readers. */
function showToast(root: ShadowRoot): void {
  if (toast) {
    clearTimeout(toast.timer);
    toast.el.remove();
  }
  const el = h('div', { class: 'pv-ask-toast', role: 'status', 'data-pintiv': 'ask-thanks' }, h('span', { class: 'pv-ask-dot', 'aria-hidden': 'true' }), h('span', {}, ASK_TEXT.thanks));
  root.append(el);
  toast = {
    el,
    timer: setTimeout(
      guard('sheet', () => {
        el.remove();
        if (toast?.el === el) toast = null;
      }),
      TOAST_MS,
    ),
  };
}

class Card {
  readonly el: HTMLElement;
  private readonly root: ShadowRoot;
  private readonly ask: FixAsk;
  private readonly link: AskLink;
  private readonly sessionOpen: () => boolean;
  private readonly body: HTMLElement;
  private readonly title: HTMLElement;
  private readonly quote: HTMLElement;
  /** What had focus on the page before focus came into the card: it gets it back when the card goes. */
  private before: HTMLElement | null = null;
  private done = false;
  private readonly offs: (() => void)[] = [];
  private poll: ReturnType<typeof setInterval> | null = null;
  /** Stops the card's loads (My feedback, the thumbnail) when it goes. */
  private readonly ctrl = new AbortController();
  /** The Not yet step's screen preview, once its chunk is in. */
  private preview: Preview | null = null;

  constructor(root: ShadowRoot, w: Waiting) {
    this.root = root;
    this.ask = w.ask;
    this.link = w.link;
    this.sessionOpen = w.sessionOpen;
    seen.add(w.ask.id);
    for (const id of seen) if (seen.size > 20) seen.delete(id);
    adopt(root, w.link.cfg()?.branding);
    this.title = h('span', { id: 'pv-ask-title' }, ASK_TEXT.title);
    // No thumbnail until there's one to load (in the design, the card without one has no slot for it).
    const shot = h('span', { class: 'pv-ask-shot', 'aria-hidden': 'true', hidden: true });
    const meta = h('p', { class: 'pv-ask-m' });
    this.quote = h('div', { class: 'pv-ask-q' }, shot, h('div', {}, h('p', { class: 'pv-ask-c' }, `“${this.ask.comment}”`), meta));
    this.body = h('div', { style: 'display:contents' });
    this.el = h(
      'div',
      { class: 'pv-ask', role: 'dialog', 'aria-labelledby': 'pv-ask-title', 'data-pintiv': 'fix-ask' },
      h('p', { class: 'pv-ask-h' }, h('span', { class: 'pv-ask-dot', 'aria-hidden': 'true' }), this.title, this.closeButton()),
      this.quote,
      this.body,
    );
    this.askView();
    const launch = launchOf(root);
    // Before the button: Tab reaches the card first, then the button.
    root.insertBefore(this.el, launch && launch.parentNode === root ? launch : null);
    this.place();
    this.listen();
    // Shown: the server counts it (only shown asks count). Its answer changes nothing here.
    void call(this.api(), 'POST', `/v1/sdk/fix-asks/${this.ask.id}/shown`, () => true);
    this.link.emit('reporterAskShown');
    settle('sheet', this.loadQuote(shot, meta));
  }

  /** The API as api.call() takes it: this person's headers (with the identity token). */
  private api(): { apiBase: string; headers: () => Record<string, string>; originRefused: () => void } {
    const link = this.link;
    return { apiBase: link.base(), headers: () => link.auth(), originRefused: () => link.originRefused() };
  }

  private closeButton(): HTMLElement {
    const x = h('button', { type: 'button', class: 'pv-ask-x', 'aria-label': ASK_TEXT.close, 'data-pintiv': 'ask-close' }, '✕');
    x.addEventListener('click', guard('sheet', () => this.answer('not_now')));
    return x;
  }

  /** The ask: the question and its two answers, one above the other (Not now is the ✕, Esc or a tap outside). */
  private askView(): void {
    const yes = h('button', { type: 'button', class: 'pv-ask-b pv-ask-yes', 'data-pintiv': 'ask-yes' }, ASK_TEXT.yes);
    const still = h('button', { type: 'button', class: 'pv-ask-b pv-ask-still', 'data-pintiv': 'ask-still' }, ASK_TEXT.still);
    yes.addEventListener('click', guard('sheet', () => this.answer('fixed')));
    still.addEventListener('click', guard('sheet', () => this.stillView()));
    this.body.replaceChildren(h('p', { class: 'pv-ask-ask', id: 'pv-ask-q' }, ASK_TEXT.question(this.ask.version)), h('div', { class: 'pv-ask-row' }, yes, still));
    this.el.setAttribute('aria-describedby', 'pv-ask-q');
  }

  /** The short reply, the screen attached by default. */
  private stillView(): void {
    this.title.textContent = ASK_TEXT.still;
    const text = h('textarea', { id: 'pv-ask-text', class: 'pv-ask-text', maxlength: MAX_TEXT, rows: 2, 'data-pintiv': 'ask-text' });
    const box = h('input', { type: 'checkbox', checked: true, 'data-pintiv': 'ask-attach' });
    const send = h('button', { type: 'button', class: 'pv-ask-b pv-ask-yes', 'data-pintiv': 'ask-send' }, ASK_TEXT.send);
    // The screen's preview under the checkbox, once its chunk is in.
    const ready = loadAskPreview().then((m) => {
      if (this.done) return;
      if (!m) return this.link.emit('reporterAskPreviewFailed');
      this.preview = m.preview({ root: this.root, card: this.el, box, link: this.link, capture: () => this.capture() });
    });
    settle('sheet', ready);
    send.addEventListener(
      'click',
      guard('sheet', () => {
        if (this.done || send.disabled) return;
        send.disabled = true;
        void (async () => {
          // The screen as previewed, its boxes burned in (null: it can't be made, the reply goes
          // without it); with no preview (its chunk didn't load, no screen taken), one taken now.
          await ready;
          const shown = box.checked ? await this.preview?.image(this.max()) : null;
          this.answer('still_happening', text.value, shown === undefined ? await this.screen() : shown);
        })().catch(() => this.answer('still_happening', text.value));
      }),
    );
    this.body.replaceChildren(
      h('label', { class: 'pv-ask-l', for: 'pv-ask-text' }, ASK_TEXT.whatsWrong),
      text,
      h('label', { class: 'pv-ask-a' }, box, h('span', {}, ASK_TEXT.attach(this.link.appVersion() ?? this.ask.version))),
      send,
      h('p', { class: 'pv-ask-f' }, ASK_TEXT.footnote),
    );
    this.el.removeAttribute('aria-describedby');
    this.place();
    text.focus();
  }

  /** The viewport as it is (pintiv's own layer left out), masked as every capture is (the site's `mask`, Hide in screenshots, the config's level). */
  private capture(): ReturnType<typeof captureViewport> {
    return captureViewport({ exclude: this.root.host, mask: this.link.mask() ?? [], hiding: this.link.cfg()?.screenshotHiding });
  }

  /** The answer route takes one image of at most 2 MB (a reply's limit, HARD_CAP_BYTES). */
  private max(): number {
    const max = Number(this.link.cfg()?.maxUploadBytes);
    return max > 0 ? Math.min(max, HARD_CAP_BYTES) : HARD_CAP_BYTES;
  }

  /**
   * The current screen for Not yet (capture()), as a JPEG within max(). Null when it can't be
   * taken: the answer goes without it.
   */
  private async screen(): Promise<Blob | null> {
    const cap = await this.capture();
    if (!cap) return null;
    try {
      return await toJpeg(cap.canvas, this.max());
    } finally {
      releaseCanvas(cap.canvas);
    }
  }

  /**
   * The report line and the thumbnail, from the ask itself. My feedback's list (this
   * person's own item) is asked only for what the ask leaves out (an older server): the date and the
   * thumbnail, the only two it has. A null field shows nothing and is never looked up.
   */
  private async loadQuote(shot: HTMLElement, meta: HTMLElement): Promise<void> {
    const ask = this.ask;
    const base = this.link.base();
    let at = ask.reportedAt;
    // A thumbnail anywhere but on the API's own host counts as malformed: as absent.
    const thumb = ask.thumbnail && !thumbnailLink(ask.thumbnail.url, base, ask.id) ? undefined : ask.thumbnail;
    meta.textContent = reportLine(at, ask.reportedVersion, ask.screenName);
    if (thumb) settle('sheet', this.loadThumbnail(shot, thumb));
    if (at !== undefined && thumb !== undefined) return;
    const r = await call(this.api(), 'GET', '/v1/sdk/me/feedback', parseMyFeedback, undefined, this.ctrl.signal);
    if (this.done || !r.ok) return;
    const item = r.value.find((i) => i.id === ask.reportId);
    if (!item) return;
    if (at === undefined) {
      at = item.createdAt;
      meta.textContent = reportLine(at, ask.reportedVersion, ask.screenName);
    }
    if (thumb !== undefined) return;
    // Only the API's own signed link to this item's thumbnail.
    const url = item.thumbnailUrl;
    if (!url || !url.startsWith(`${base}/v1/sdk/me/feedback/${ask.reportId}/thumbnail?`)) return;
    const img = h('img', { alt: '', referrerpolicy: 'no-referrer', decoding: 'async', draggable: 'false' });
    img.addEventListener('error', guard('sheet', () => shot.remove()));
    img.src = url;
    shot.append(img);
    shot.hidden = false;
  }

  /**
   * The ask's thumbnail (fetchThumbnail: once, no credentials), shown whole in its slot at the size
   * given (shotSize). The link's bytes are let go once the picture is drawn (nothing kept to outlive
   * `expiresAt`), and the load stops after THUMB_TIMEOUT_MS or when the card goes. Anything but a
   * picture: the card without one.
   */
  private async loadThumbnail(shot: HTMLElement, t: AskThumbnail): Promise<void> {
    shot.hidden = false;
    // Its own stop: at the timeout, or when the card goes.
    const ctrl = new AbortController();
    const off = (): void => ctrl.abort();
    this.ctrl.signal.addEventListener('abort', off);
    const stop = setTimeout(off, THUMB_TIMEOUT_MS);
    let blob: Blob | null;
    try {
      blob = await fetchThumbnail(t, this.link.auth()['X-Project-Key'] ?? '', ctrl.signal);
    } finally {
      clearTimeout(stop);
      this.ctrl.signal.removeEventListener('abort', off);
    }
    if (this.done) return;
    if (!blob) return void shot.remove();
    const src = URL.createObjectURL(blob);
    const size = shotSize(t);
    const img = h('img', { alt: '', width: t.width, height: t.height, decoding: 'async', draggable: 'false', class: 'pv-ask-fit' });
    // Through the CSSOM (a site's CSP may refuse style attributes).
    img.style.width = `${size.width}px`;
    img.style.height = `${size.height}px`;
    const release = (): void => URL.revokeObjectURL(src);
    img.addEventListener('load', guard('sheet', release));
    img.addEventListener(
      'error',
      guard('sheet', () => {
        release();
        shot.remove();
      }),
    );
    img.src = src;
    shot.append(img);
  }

  /** Above the button, on its side; again when the window changes. */
  private place(): void {
    const launch = launchOf(this.root);
    const btn = launch?.querySelector('.pv-btn') ?? launch;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const side = launch?.getAttribute('data-corner') === 'bottom-left' ? 'left' : 'right';
    const p = placeCard(r, { width: innerWidth, height: innerHeight }, side);
    const s = this.el.style;
    s.width = `${p.width}px`;
    s.bottom = `${p.bottom}px`;
    s.maxHeight = `${p.maxHeight}px`;
    s.left = p.left === undefined ? 'auto' : `${p.left}px`;
    s.right = p.right === undefined ? 'auto' : `${p.right}px`;
  }

  private listen(): void {
    const on = <E extends Event>(target: EventTarget, type: string, fn: (e: E) => void, capture = false): void => {
      const g = guard('sheet', fn as (e: Event) => void);
      target.addEventListener(type, g, capture);
      this.offs.push(() => target.removeEventListener(type, g, capture));
    };
    // A tap or click outside the card (the pintiv button too): Not now; never while it has stepped aside for Hide something.
    on<PointerEvent>(document, 'pointerdown', (e) => {
      if (!this.el.hidden && !e.composedPath().includes(this.el)) this.answer('not_now');
    }, true);
    on<KeyboardEvent>(this.el, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.answer('not_now');
    });
    // Focus coming in from the page: where it goes back to.
    on<FocusEvent>(this.el, 'focusin', (e) => {
      const from = e.relatedTarget;
      if (from instanceof HTMLElement && !this.el.contains(from) && from !== this.root.host) this.before = from;
    });
    on(window, 'resize', () => this.place());
    // Feedback opened meanwhile (the shortcut), or pintiv turned off here: the card doesn't stay over it.
    this.poll = setInterval(
      guard('sheet', () => {
        const m = momentOf(this.root, this.ask, this.sessionOpen);
        if (m.feedbackOpen) this.answer('not_now');
        else if (!m.buttonShown) this.remove();
      }),
      POLL_MS,
    );
  }

  /** The person answered (✕, Esc and a tap outside are `not_now`): the card goes, and the answer is kept and sent. */
  answer(answer: Answer, text?: string, image: Blob | null = null): void {
    if (this.done) return;
    const link = this.link;
    const ask = this.ask;
    this.remove();
    if (answer === 'not_now') link.emit('reporterAskDismissed');
    else link.emit('reporterAskAnswered', { answer });
    if (answer === 'fixed') showToast(this.root);
    void keepAndSend(link, ask, answerMeta(answer, text), image)
      .then((r) => {
        // Not yet with no connection: the reply waits on this device, as a report does.
        if (r === 'saved' && answer === 'still_happening') showPill('saved', 0, this.root);
      })
      .catch(() => undefined);
  }

  /** Takes the card away; focus inside it goes back to the page. */
  remove(): void {
    if (this.done) return;
    this.done = true;
    this.ctrl.abort();
    this.preview?.stop();
    if (current === this) current = null;
    if (this.poll !== null) clearInterval(this.poll);
    for (const off of this.offs.splice(0)) off();
    const focused = this.root.activeElement instanceof Node && this.el.contains(this.root.activeElement);
    this.el.remove();
    if (!focused) return;
    const back = this.before;
    if (back?.isConnected) back.focus({ preventScroll: true });
    else (this.root.host as HTMLElement).blur();
  }
}
