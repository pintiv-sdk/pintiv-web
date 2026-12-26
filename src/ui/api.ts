// The SDK routes the web UI calls (as the API's contract defines them): pins, a thread, replies, upvotes,
// similar feedback and My feedback. Every call is bounded (one try, 15 s), never throws, and reads
// the answer leniently: anything malformed is dropped. `403 origin_not_allowed` tells the core to go
// quiet; `403 feature_off` comes back as `featureOff` so the caller falls back quietly.
import { halted, haltSignal } from './halt.ts';
import type { CoreContext } from '../shared/types.ts';
import { ONE_EMOJI } from '../shared/emoji.ts';
import { guard } from './diagnostics.ts';

const TIMEOUT_MS = 15_000;
/** A multipart upload (images) gets TIMEOUT_MS plus this per MB of body, at most UPLOAD_MAX_MS. */
export const UPLOAD_MS_PER_MB = 10_000;
export const UPLOAD_MAX_MS = 120_000;
/** The most bytes of JSON read from one answer (a pins list of 50 is about 20 KB). */
const MAX_BODY = 512 * 1024;

export type FeedbackType = 'idea' | 'problem' | null;
export type Author = 'tester' | 'you' | 'team';

/**
 * Who wrote it, as the SDK shows it to this caller (the API's SdkByline): the server works out the
 * name and its initial, and the SDK shows them as they are, with no naming rules of its own.
 * `identified`: someone the site identified (a name from its identity token); `tester`: anyone
 * else ("App user", "Another app user"); `you` and `team` as before. Absent from older servers.
 */
export interface Byline {
  kind: 'you' | 'identified' | 'tester' | 'team';
  /** The display name (1 to 160 code points). */
  name: string;
  /** The name's first character, for the avatar (1 to 16 code points). */
  initial: string;
}

export interface PinAnchor {
  target: string;
  offset: { x: number; y: number };
  scroll?: { container: string; offset: { x: number; y: number }; contentSize: { w: number; h: number } };
}

export interface Pin {
  id: string;
  number: number;
  x: number;
  y: number;
  statusId: string | null;
  type: FeedbackType;
  version: string | null;
  upvotes: number;
  replies: number;
  mine: boolean;
  upvoted: boolean;
  preview: string;
  anchor: PinAnchor | null;
  /** When it was sent (ISO 8601), or null when the server didn't say. */
  createdAt: string | null;
  /** How many of its replies are the team's, or null when the server didn't say. */
  teamReplies: number | null;
  /**
   * The sender's viewport within its screenshot, as 0–1 of the screenshot (a full-page web
   * screenshot); null for a viewport-only one, where x and y are already the viewport's.
   */
  viewport: FracRect | null;
  /** When its author last edited it (ISO 8601), or null when never (or the server didn't say). */
  editedAt: string | null;
  /** The feedback's reactions: each emoji's count and whether the caller gave it (👍 too, never the upvotes); empty when the server didn't say. */
  reactions: Reaction[];
  /** Who wrote it, as the server gives it; absent from older servers (or malformed). */
  byline?: Byline;
}

/** Deprecated: the five fixed reactions' old keys, still on those five emoji's entries. Read `emoji`. */
export const REACTION_KEYS = ['thumbs_up', 'eyes', 'heart', 'tada', 'joy'] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];

/** The most bytes (UTF-8) one reaction's emoji takes. */
export const MAX_REACTION_BYTES = 32;
/** The most entries one comment's reactions list: 20 different emoji (👍 among them; the upvotes aren't). */
export const MAX_REACTIONS_LISTED = 20;
/** Where a reaction was given, as the reaction routes take it (`from`, for analytics only). */
export type ReactionFrom = 'chip' | 'picker' | 'frequent' | 'search';
const REACTION_FROM: readonly string[] = ['chip', 'picker', 'frequent', 'search'];

/** One emoji on a comment (SdkReaction): how many gave it and whether the caller did. Never who. */
export interface Reaction {
  emoji: string;
  count: number;
  reacted: boolean;
  /** Deprecated: the old key, only on the five old emoji. */
  reaction?: ReactionKey;
}

/** An image on the caller's own comment or reply (SdkImage): a short-lived link. */
export interface ThreadImage {
  id: string;
  url: string;
  width: number;
  height: number;
}

/** A rect as 0–1 fractions of an image. */
export interface FracRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PinList {
  pins: Pin[];
  versions: string[];
}

export interface ThreadReply {
  id: string;
  author: Author;
  text: string;
  createdAt: string;
  /** When its author last edited it, or null. */
  editedAt: string | null;
  /** Its images, only on the caller's own reply (absent on anyone else's). */
  images?: ThreadImage[];
  /** Its reactions (👍 here is an ordinary reaction); empty when it has none or the server didn't say. */
  reactions: Reaction[];
  /** Who wrote it, as the server gives it; absent from older servers (or malformed). */
  byline?: Byline;
  /**
   * Only on the caller's own reply: whether they can still edit it (the team hasn't acted since it
   * was written). Absent from older servers (and on anyone else's): the SDK then decides as before.
   */
  editable?: boolean;
}

export interface Thread {
  id: string;
  author: 'tester' | 'you';
  comment: string;
  statusId: string | null;
  type: FeedbackType;
  version: string | null;
  createdAt: string;
  upvotes: number;
  upvoted: boolean;
  /** Each reaction's count and whether the caller reacted; empty when the server didn't say. */
  reactions: Reaction[];
  /** When its author last edited it, or null. */
  editedAt: string | null;
  /** The comment's images, only when it's the caller's own (absent otherwise). */
  images?: ThreadImage[];
  replies: ThreadReply[];
  /** Who wrote it, as the server gives it; absent from older servers (or malformed). */
  byline?: Byline;
  /**
   * Only on the caller's own feedback: whether they can still edit its comment (the team hasn't
   * replied or set a status). Absent from older servers: the SDK then decides as before.
   */
  editable?: boolean;
}

export interface UpvoteState {
  upvotes: number;
  upvoted: boolean;
}

export interface SimilarItem {
  id: string;
  preview: string;
  statusId: string | null;
  upvotes: number;
  upvoted: boolean;
  /** Who wrote it, as the server gives it; absent from older servers (or malformed). */
  byline?: Byline;
}

export interface MyFeedbackItem {
  id: string;
  preview: string;
  statusId: string | null;
  shippedVersion: string | null;
  teamReplies: number;
  hasNewReply: boolean;
  createdAt: string;
  /** Always "You" here (every item is the caller's own); absent from older servers. */
  byline?: Byline;
  /**
   * The link to the small JPEG of the masked screenshot (`thumbnailUrl`: signed, on the API's own
   * host, minutes long), as sent when it's a URL of at most 2,048 characters; absent otherwise.
   * Only "Is this fixed for you?" shows it (ui/fix-ask.ts, which checks it's on the API's host).
   */
  thumbnailUrl?: string;
}

/** An item of My feedback › Archived (`GET /v1/sdk/me/feedback?archived=true`): archived by the caller, hidden for them only. */
export interface ArchivedItem extends MyFeedbackItem {
  /** When it was archived. */
  archivedAt: string;
  /** The last day it stays on this list (the app's plan period after archivedAt); null when the server gave none. */
  listUntil: string | null;
}

/** Where an archive or a restore came from (the archive routes' `from`): the ⋯ menu, the toast's Undo, My feedback › Archived. */
export type ArchiveFrom = 'menu' | 'toast' | 'my_feedback';
const ARCHIVE_FROM: readonly string[] = ['menu', 'toast', 'my_feedback'];

/** My feedback › Archived: the items, newest archive first, and how many days an item stays on the list. */
export interface ArchivedList {
  items: ArchivedItem[];
  /** The plan's period in days (30 on Free, 90 on paid plans); null when it can't be told. */
  keptDays: number | null;
}

/**
 * An answer: the parsed value, or why there's none. `code` is the API's error code when it gave one
 * (`edit_closed`, `too_many_images`, `image_too_large`, `rate_limited`...), so a caller can say why;
 * absent otherwise (and on callers that never read it).
 */
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; featureOff: boolean; status: number; code?: string };

/** A reaction's answer on the feedback (SdkReactionState): every reaction now (👍 too), with the upvotes (the upvote route's alone). */
export interface ReactionState {
  reactions: Reaction[];
  upvotes: number;
  upvoted: boolean;
}

/** A reaction's answer on a reply (SdkReplyReactionState): the reply's reactions now. */
export interface ReplyReactionState {
  reactions: Reaction[];
}

/** The caller's feedback after an edit (SdkFeedbackEdited). */
export interface FeedbackEdited {
  id: string;
  comment: string;
  editedAt: string | null;
}

/**
 * A new reply (SdkThreadReply). `imagesRefused` only when it came with images the server
 * didn't keep (the organization's storage is full): the text is in, the images aren't.
 */
export type ReplyCreated = ThreadReply & { imagesRefused?: true };

/** The most images on a comment or a reply (the spec's `image` parts). */
export const MAX_IMAGES = 3;

export interface PinQuery {
  screen: string;
  scope: 'mine' | 'all';
  /** App versions (at most 20); empty: all. */
  versions: string[];
  /** ISO 8601, or null for all time. */
  since: string | null;
  /** Status IDs (at most 12); empty: all. */
  statuses: string[];
  /** Kinds; empty or both: all. */
  types: ('idea' | 'problem')[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const frac = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= 1 ? v : null);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 ? Array.from(v).slice(0, max).join('') : null);
const optText = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const kind = (v: unknown): FeedbackType => (v === 'idea' || v === 'problem' ? v : null);
const date = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const statusId = (v: unknown): string | null => (uuid(v) ? v.toLowerCase() : null);
const BYLINE_KINDS: readonly unknown[] = ['you', 'identified', 'tester', 'team'];
/** A string of 1 to `max` code points, as the server sent it (never trimmed or cut); else null. */
const exact = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && Array.from(v).length <= max ? v : null);

/** A byline (SdkByline) as the server sent it, or null when it's absent or malformed (then the SDK shows what it showed before). */
export function parseByline(v: unknown): Byline | null {
  if (!isObj(v) || !BYLINE_KINDS.includes(v.kind)) return null;
  const name = exact(v.name, 160);
  const initial = exact(v.initial, 16);
  return name && initial && name.trim() && initial.trim() ? { kind: v.kind as Byline['kind'], name, initial } : null;
}

/** `{ byline }` when the answer has a valid one, else nothing (absent stays absent). */
const withByline = (v: Obj): { byline?: Byline } => {
  const b = parseByline(v.byline);
  return b ? { byline: b } : {};
};

const isReactionKey = (v: unknown): v is ReactionKey => typeof v === 'string' && (REACTION_KEYS as readonly string[]).includes(v);

/** UTF-8 bytes of a string (no encoder needed: surrogate pairs are 4, the rest by code unit range). */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * Whether `v` is one emoji (a string of 1 to 32 UTF-8 bytes): any emoji the picker offers, never
 * text or several emoji in a row. The server decides which emoji are valid.
 */
export function isEmoji(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_REACTION_BYTES && utf8Bytes(v) <= MAX_REACTION_BYTES && ONE_EMOJI.test(v);
}

/** The same emoji either way: compared without U+FE0F (the server takes ❤ as ❤️). */
export const emojiKey = (e: string): string => e.replace(/\uFE0F/g, '');

/** A route's `from`, only when it's one the spec names (anything else is left out). */
const fromQuery = (from: string | undefined): string => (from !== undefined && REACTION_FROM.includes(from) ? `?from=${from}` : '');

/**
 * A comment's reactions, read leniently: any one emoji (at most 32 bytes) given at least once, each
 * once (the first kept), in the server's order; at most 20.
 */
export function parseReactions(v: unknown): Reaction[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: Reaction[] = [];
  for (const r of v.slice(0, 64)) {
    if (out.length >= MAX_REACTIONS_LISTED) break;
    if (!isObj(r) || !isEmoji(r.emoji)) continue;
    const key = emojiKey(r.emoji);
    const n = count(r.count);
    if (seen.has(key) || n < 1) continue;
    seen.add(key);
    const item: Reaction = { emoji: r.emoji, count: n, reacted: r.reacted === true };
    if (isReactionKey(r.reaction)) item.reaction = r.reaction;
    out.push(item);
  }
  return out;
}

/** The images on the caller's own reply: https links (http on a local host) with a size; at most three. */
function parseImages(v: unknown): ThreadImage[] {
  if (!Array.isArray(v)) return [];
  const out: ThreadImage[] = [];
  for (const i of v.slice(0, 3)) {
    if (!isObj(i) || !uuid(i.id) || typeof i.url !== 'string' || i.url.length > 4096) continue;
    let url: URL;
    try {
      url = new URL(i.url);
    } catch {
      continue;
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) continue;
    const width = typeof i.width === 'number' && Number.isInteger(i.width) && i.width > 0 ? i.width : null;
    const height = typeof i.height === 'number' && Number.isInteger(i.height) && i.height > 0 ? i.height : null;
    if (width === null || height === null) continue;
    out.push({ id: i.id.toLowerCase(), url: i.url, width, height });
  }
  return out;
}

function point(v: unknown): { x: number; y: number } | null {
  if (!isObj(v)) return null;
  const x = typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : null;
  const y = typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : null;
  return x === null || y === null ? null : { x, y };
}

export function parseAnchor(v: unknown): PinAnchor | null {
  if (!isObj(v) || typeof v.target !== 'string' || v.target.length === 0 || v.target.length > 1024) return null;
  const offset = point(v.offset);
  if (!offset || offset.x < 0 || offset.x > 1 || offset.y < 0 || offset.y > 1) return null;
  const a: PinAnchor = { target: v.target, offset };
  const s = v.scroll;
  if (isObj(s) && typeof s.container === 'string' && s.container.length > 0 && s.container.length <= 1024) {
    const so = point(s.offset);
    const cs = isObj(s.contentSize) ? s.contentSize : null;
    const w = cs && typeof cs.w === 'number' && cs.w > 0 ? cs.w : null;
    const h = cs && typeof cs.h === 'number' && cs.h > 0 ? cs.h : null;
    if (so && w !== null && h !== null) a.scroll = { container: s.container, offset: so, contentSize: { w, h } };
  }
  return a;
}

export function parsePin(v: unknown): Pin | null {
  if (!isObj(v) || !uuid(v.id)) return null;
  const x = frac(v.x);
  const y = frac(v.y);
  const n = v.number;
  if (x === null || y === null || typeof n !== 'number' || !Number.isInteger(n) || n < 1) return null;
  return {
    id: v.id.toLowerCase(),
    number: n,
    x,
    y,
    statusId: statusId(v.statusId),
    type: kind(v.type),
    version: optText(v.version, 64),
    upvotes: count(v.upvotes),
    replies: count(v.replies),
    mine: v.mine === true,
    upvoted: v.upvoted === true,
    preview: text(v.preview, 140) ?? '',
    anchor: parseAnchor(v.anchor),
    createdAt: date(v.createdAt),
    teamReplies: typeof v.teamReplies === 'number' && Number.isFinite(v.teamReplies) && v.teamReplies >= 0 ? Math.floor(v.teamReplies) : null,
    viewport: parseFracRect(v.viewport),
    editedAt: date(v.editedAt),
    reactions: parseReactions(v.reactions),
    ...withByline(v),
  };
}

/** A 0–1 rect inside the image, with a positive size; anything else is null. */
export function parseFracRect(v: unknown): FracRect | null {
  if (!isObj(v)) return null;
  const x = frac(v.x);
  const y = frac(v.y);
  const w = frac(v.w);
  const h = frac(v.h);
  if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) return null;
  return { x, y, w, h };
}

export function parsePinList(v: unknown): PinList | null {
  if (!isObj(v) || !Array.isArray(v.pins)) return null;
  const pins = v.pins.slice(0, 50).map(parsePin).filter((p): p is Pin => p !== null);
  const versions = Array.isArray(v.versions)
    ? v.versions.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 64).slice(0, 50)
    : [];
  return { pins, versions };
}

function parseReply(v: unknown): ThreadReply | null {
  if (!isObj(v) || !uuid(v.id)) return null;
  const author = v.author === 'tester' || v.author === 'you' || v.author === 'team' ? v.author : null;
  const t = text(v.text, 5000);
  const at = date(v.createdAt);
  if (!author || !t || !at) return null;
  const reply: ThreadReply = { id: v.id.toLowerCase(), author, text: t, createdAt: at, editedAt: date(v.editedAt), reactions: parseReactions(v.reactions), ...withByline(v) };
  // Images come only on the caller's own reply; absent stays absent.
  if (author === 'you' && Array.isArray(v.images)) reply.images = parseImages(v.images);
  // Whether it can still be edited: only on the caller's own, only a boolean; absent stays absent.
  if (author === 'you' && typeof v.editable === 'boolean') reply.editable = v.editable;
  return reply;
}

export function parseThread(v: unknown): Thread | null {
  if (!isObj(v) || !uuid(v.id)) return null;
  const comment = text(v.comment, 5000);
  const at = date(v.createdAt);
  if (!comment || !at) return null;
  const thread: Thread = {
    id: v.id.toLowerCase(),
    author: v.author === 'you' ? 'you' : 'tester',
    comment,
    statusId: statusId(v.statusId),
    type: kind(v.type),
    version: optText(v.version, 64),
    createdAt: at,
    upvotes: count(v.upvotes),
    upvoted: v.upvoted === true,
    reactions: parseReactions(v.reactions),
    editedAt: date(v.editedAt),
    replies: Array.isArray(v.replies) ? v.replies.slice(-200).map(parseReply).filter((r): r is ThreadReply => r !== null) : [],
    ...withByline(v),
  };
  // Images come only on the caller's own comment; absent stays absent.
  if (thread.author === 'you' && Array.isArray(v.images)) thread.images = parseImages(v.images);
  if (thread.author === 'you' && typeof v.editable === 'boolean') thread.editable = v.editable;
  return thread;
}

export function parseReplyCreated(v: unknown): ReplyCreated | null {
  const reply: ReplyCreated | null = parseReply(v);
  if (reply && isObj(v) && isObj(v.imagesRefused)) reply.imagesRefused = true;
  return reply;
}

export function parseReactionState(v: unknown): ReactionState | null {
  return isObj(v) && Array.isArray(v.reactions) && typeof v.upvoted === 'boolean'
    ? { reactions: parseReactions(v.reactions), upvotes: count(v.upvotes), upvoted: v.upvoted }
    : null;
}

export function parseReplyReactionState(v: unknown): ReplyReactionState | null {
  return isObj(v) && Array.isArray(v.reactions) ? { reactions: parseReactions(v.reactions) } : null;
}

export function parseFeedbackEdited(v: unknown): FeedbackEdited | null {
  if (!isObj(v) || !uuid(v.id)) return null;
  const comment = text(v.comment, 5000);
  return comment ? { id: v.id.toLowerCase(), comment, editedAt: date(v.editedAt) } : null;
}

/** A pin's spot, as PATCH /v1/sdk/feedback/{id}/pin takes it and answers it (SdkPinMove, SdkPinSpot). */
export interface PinSpot {
  annotation: { type: 'pin'; x: number; y: number };
  anchor: PinAnchor | null;
  offScreenshot: boolean;
  pinnedTo: string | null;
}

/** The move's answer we read: the spot it moved from (Undo sends it back). */
export interface PinMoved {
  previous: PinSpot;
}

/** The move's answer: the spot it moved from, as Undo sends it back (the server checks it again). */
export function parsePinMoved(v: unknown): PinMoved | null {
  return isObj(v) && isObj(v.previous) && isObj(v.previous.annotation) ? { previous: v.previous as unknown as PinSpot } : null;
}

/** An image part's file name by its type (the server reads the signature, never the name). */
export function imageName(blob: Blob, n: number): string {
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  return `image-${n}.${ext}`;
}

/**
 * Appends up to MAX_IMAGES `image` parts, in order (the idempotency check covers them in order, so a
 * retry must send the same ones the same way).
 */
export function appendImages(form: FormData, images: readonly Blob[] | undefined): void {
  (images ?? []).slice(0, MAX_IMAGES).forEach((b, i) => form.append('image', b, imageName(b, i + 1)));
}

/** POST .../replies' body: today's JSON `{ text }`, or with images one `text` part and the `image` parts. */
export function replyBody(replyText: string, images?: readonly Blob[]): { text: string } | FormData {
  const t = Array.from(replyText).slice(0, 2000).join('');
  if (!images?.length) return { text: t };
  const form = new FormData();
  form.append('text', t);
  appendImages(form, images);
  return form;
}

export function parseUpvote(v: unknown): UpvoteState | null {
  return isObj(v) && typeof v.upvoted === 'boolean' ? { upvotes: count(v.upvotes), upvoted: v.upvoted } : null;
}

export function parseSimilar(v: unknown): SimilarItem[] | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  return v.items
    .slice(0, 3)
    .map((i): SimilarItem | null =>
      isObj(i) && uuid(i.id)
        ? { id: i.id.toLowerCase(), preview: text(i.preview, 140) ?? '', statusId: statusId(i.statusId), upvotes: count(i.upvotes), upvoted: i.upvoted === true, ...withByline(i) }
        : null,
    )
    .filter((i): i is SimilarItem => i !== null);
}

function myFeedbackItem(i: unknown): MyFeedbackItem | null {
  if (!isObj(i) || !uuid(i.id)) return null;
  const at = date(i.createdAt);
  if (!at) return null;
  return {
    id: i.id.toLowerCase(),
    preview: text(i.preview, 140) ?? '',
    statusId: statusId(i.statusId),
    shippedVersion: optText(i.shippedVersion, 64),
    teamReplies: count(i.teamReplies),
    hasNewReply: i.hasNewReply === true,
    createdAt: at,
    ...withByline(i),
    ...(typeof i.thumbnailUrl === 'string' && i.thumbnailUrl.length <= 2048 && /^https?:\/\//.test(i.thumbnailUrl) ? { thumbnailUrl: i.thumbnailUrl } : {}),
  };
}

/** My feedback's list. An item marked archived (`archivedAt`) is left out: it belongs to My feedback › Archived. */
export function parseMyFeedback(v: unknown): MyFeedbackItem[] | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  return v.items
    .slice(0, 100)
    .map((i): MyFeedbackItem | null => (isObj(i) && date(i.archivedAt) ? null : myFeedbackItem(i)))
    .filter((i): i is MyFeedbackItem => i !== null)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const DAY_MS = 86_400_000;
/** The longest plan period the list believes (10 years); anything longer is malformed. */
export const MAX_KEPT_DAYS = 3650;
const keptDaysOf = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_KEPT_DAYS ? v : null;

/**
 * My feedback › Archived (`GET /v1/sdk/me/feedback?archived=true`): each item with its `archivedAt`
 * (an item without one is left out) and `listUntil`, newest archive first, at most 100. `keptDays`
 * is the answer's own, else the first item's listUntil less its archivedAt, in whole days.
 */
export function parseArchivedList(v: unknown): ArchivedList | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items = v.items
    .slice(0, 100)
    .map((i): ArchivedItem | null => {
      const base = myFeedbackItem(i);
      const archivedAt = isObj(i) ? date(i.archivedAt) : null;
      if (!base || !archivedAt || !isObj(i)) return null;
      return { ...base, archivedAt, listUntil: date(i.listUntil) };
    })
    .filter((i): i is ArchivedItem => i !== null)
    .sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));
  let keptDays = keptDaysOf(v.keptDays);
  const first = items.find((i) => i.listUntil !== null);
  if (keptDays === null && first?.listUntil) keptDays = keptDaysOf(Math.round((Date.parse(first.listUntil) - Date.parse(first.archivedAt)) / DAY_MS));
  return { items, keptDays };
}

/**
 * The body as text, or '' past `max` bytes: a declared Content-Length over it isn't read at all,
 * and a streamed body is cancelled as soon as it passes it (never buffered whole).
 */
export async function readCapped(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get('Content-Length') ?? NaN);
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined);
    return '';
  }
  const body = res.body;
  if (!body || typeof body.getReader !== 'function') {
    const t = await res.text();
    return t.length <= max ? t : '';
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
      return '';
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** The API's error code (the spec's Error: `{ error: { code, message } }`), or undefined. */
export function errorCode(json: unknown): string | undefined {
  const e = isObj(json) ? json.error : undefined;
  return isObj(e) && typeof e.code === 'string' ? e.code : undefined;
}

/** The query string for GET /v1/sdk/pins, within the spec's caps. */
export function pinsQuery(q: PinQuery): string {
  const p = new URLSearchParams();
  p.set('screen', Array.from(q.screen).slice(0, 200).join(''));
  p.set('scope', q.scope);
  const versions = q.versions.filter((v) => v.length > 0 && v.length <= 64 && !v.includes(',')).slice(0, 20);
  if (versions.length) p.set('versions', versions.join(','));
  if (q.since) p.set('since', q.since);
  const statuses = q.statuses.filter(uuid).slice(0, 12);
  if (statuses.length) p.set('status', statuses.join(','));
  const types = [...new Set(q.types)].filter((t) => t === 'idea' || t === 'problem');
  if (types.length === 1) p.set('type', types[0] ?? '');
  return p.toString();
}

/** A FormData's size in bytes (its files' sizes and its text parts' lengths); 0 when it can't be read. */
export function formBytes(form: FormData): number {
  let n = 0;
  try {
    form.forEach((v) => {
      n += typeof v === 'string' ? v.length : Number(v?.size) || 0;
    });
  } catch {
    // counted what it could
  }
  return n;
}

/** The time a call has: 15 s, and for a multipart upload 10 s more per MB of body, up to 120 s. */
export function timeoutFor(uploadBytes: number): number {
  const mb = Number.isFinite(uploadBytes) && uploadBytes > 0 ? uploadBytes / 1_048_576 : 0;
  return Math.min(UPLOAD_MAX_MS, Math.round(TIMEOUT_MS + UPLOAD_MS_PER_MB * mb));
}

/**
 * One call: JSON (or a FormData's multipart) in, JSON out, one try, 15 s (a multipart upload gets
 * longer: timeoutFor its size), `credentials: 'omit'`.
 * Never throws. An empty answer (204) parses as null. A `403 origin_not_allowed` tells the core (no
 * button from now on, one console warning).
 */
export async function call<T>(
  ctx: Pick<CoreContext, 'apiBase' | 'headers' | 'originRefused'>,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  parse: (json: unknown) => T | null,
  body?: unknown,
  signal?: AbortSignal,
): Promise<Result<T>> {
  // Turned off (isEnabled = false): nothing goes, as with no connection.
  if (halted()) return { ok: false, featureOff: false, status: 0 };
  const ctrl = new AbortController();
  // A FormData goes as is, without a Content-Type: the browser sets it, with the boundary.
  const form = typeof FormData !== 'undefined' && body instanceof FormData;
  const timer = setTimeout(guard('network', () => ctrl.abort()), form ? timeoutFor(formBytes(body)) : TIMEOUT_MS);
  const onAbort = guard('network', (): void => ctrl.abort());
  signal?.addEventListener('abort', onAbort);
  haltSignal().addEventListener('abort', onAbort);
  try {
    const headers: Record<string, string> = { ...ctx.headers() };
    if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${ctx.apiBase}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: form ? body : JSON.stringify(body) } : {}),
      credentials: 'omit',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const raw = await readCapped(res, MAX_BODY);
    let json: unknown = null;
    if (raw.length > 0 && raw.length <= MAX_BODY) {
      try {
        json = JSON.parse(raw);
      } catch {
        json = null;
      }
    }
    if (!res.ok) {
      const code = errorCode(json);
      if (res.status === 403 && code === 'origin_not_allowed') ctx.originRefused();
      const fail = { ok: false as const, featureOff: res.status === 403 && code === 'feature_off', status: res.status };
      return code !== undefined && code.length <= 64 ? { ...fail, code } : fail;
    }
    const value = parse(json);
    return value === null ? { ok: false, featureOff: false, status: res.status } : { ok: true, value };
  } catch {
    return { ok: false, featureOff: false, status: 0 };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    haltSignal().removeEventListener('abort', onAbort);
  }
}

type Ctx = Pick<CoreContext, 'apiBase' | 'headers' | 'originRefused'>;
const id = (s: string): string => encodeURIComponent(s);

export const api = {
  pins: (ctx: Ctx, q: PinQuery, signal?: AbortSignal) => call(ctx, 'GET', `/v1/sdk/pins?${pinsQuery(q)}`, parsePinList, undefined, signal),
  thread: (ctx: Ctx, feedbackId: string, signal?: AbortSignal) => call(ctx, 'GET', `/v1/sdk/feedback/${id(feedbackId)}/thread`, parseThread, undefined, signal),
  /** With images (up to 3; more are left out): multipart, one `text` part and the `image` parts. */
  reply: (ctx: Ctx, feedbackId: string, replyText: string, images?: readonly Blob[]) =>
    call(ctx, 'POST', `/v1/sdk/feedback/${id(feedbackId)}/replies`, parseReplyCreated, replyBody(replyText, images)),
  /** The only way to upvote (the box, or the similar-feedback line); it sends no `from`. */
  upvote: (ctx: Ctx, feedbackId: string, on: boolean) => call(ctx, on ? 'PUT' : 'DELETE', `/v1/sdk/feedback/${id(feedbackId)}/upvote`, parseUpvote),
  /** A reaction on the feedback: any one emoji, percent-encoded (👍 too: a reaction, never the upvote). A refusal carries its code (`reaction_limit`, `reaction_invalid`). */
  react: (ctx: Ctx, feedbackId: string, emoji: string, on: boolean, from?: ReactionFrom) =>
    call(ctx, on ? 'PUT' : 'DELETE', `/v1/sdk/feedback/${id(feedbackId)}/reactions/${id(emoji)}${fromQuery(from)}`, parseReactionState),
  /** A reaction on a reply (anyone's, the team's too). */
  reactReply: (ctx: Ctx, feedbackId: string, replyId: string, emoji: string, on: boolean, from?: ReactionFrom) =>
    call(ctx, on ? 'PUT' : 'DELETE', `/v1/sdk/feedback/${id(feedbackId)}/replies/${id(replyId)}/reactions/${id(emoji)}${fromQuery(from)}`, parseReplyReactionState),
  editFeedback: (ctx: Ctx, feedbackId: string, newText: string) =>
    call(ctx, 'PATCH', `/v1/sdk/feedback/${id(feedbackId)}`, parseFeedbackEdited, { text: Array.from(newText).slice(0, 5000).join('') }),
  /** Moves the caller's own pin (the server answers anyone else's as missing, 404). */
  movePin: (ctx: Ctx, feedbackId: string, spot: PinSpot) =>
    call(ctx, 'PATCH', `/v1/sdk/feedback/${id(feedbackId)}/pin`, parsePinMoved, spot),
  deleteFeedback: (ctx: Ctx, feedbackId: string) => call(ctx, 'DELETE', `/v1/sdk/feedback/${id(feedbackId)}`, () => true),
  editReply: (ctx: Ctx, feedbackId: string, replyId: string, newText: string) =>
    call(ctx, 'PATCH', `/v1/sdk/feedback/${id(feedbackId)}/replies/${id(replyId)}`, parseReply, { text: Array.from(newText).slice(0, 2000).join('') }),
  deleteReply: (ctx: Ctx, feedbackId: string, replyId: string) => call(ctx, 'DELETE', `/v1/sdk/feedback/${id(feedbackId)}/replies/${id(replyId)}`, () => true),
  similar: (ctx: Ctx, screen: string, draft: string, signal?: AbortSignal) =>
    call(ctx, 'POST', '/v1/sdk/similar', parseSimilar, { screen: Array.from(screen).slice(0, 200).join(''), text: Array.from(draft).slice(0, 5000).join('') }, signal),
  myFeedback: (ctx: Ctx, signal?: AbortSignal) => call(ctx, 'GET', '/v1/sdk/me/feedback', parseMyFeedback, undefined, signal),
  seen: (ctx: Ctx, feedbackId: string) => call(ctx, 'POST', `/v1/sdk/me/feedback/${id(feedbackId)}/seen`, () => true),
  /** My feedback › Archived: the caller's archived feedback. */
  archivedFeedback: (ctx: Ctx, signal?: AbortSignal) => call(ctx, 'GET', '/v1/sdk/me/feedback?archived=true', parseArchivedList, undefined, signal),
  /**
   * Archive (`on`: POST) or restore (DELETE: Undo and Restore) the caller's own feedback, for the
   * caller only. Any 2xx is done (the server answers 204). `from`, for pintiv's counts only: the ⋯
   * menu, the toast's Undo or My feedback › Archived.
   */
  archive: (ctx: Ctx, feedbackId: string, on: boolean, from: ArchiveFrom) =>
    call(ctx, on ? 'POST' : 'DELETE', `/v1/sdk/me/feedback/${id(feedbackId)}/archive?from=${ARCHIVE_FROM.includes(from) ? from : 'menu'}`, () => true),
};
