// The submission's `meta`, shaped and capped as the API contract's SubmissionMeta and
// SubmissionMetaWeb: what the server would refuse is never sent, what it would throw away is dropped
// here first (page errors past 20 a list or past 16 KB of `meta.web`, marks past 64 or 2,000 points).
import type { PageErrorEntry } from '../shared/types.ts';
import { screenshotHiding } from '../shared/hiding.ts';
import { isAnchorPath } from './anchor.ts';

export const CAPS = {
  comment: 5000,
  page: 2048,
  pinnedTo: 512,
  screenId: 200,
  errors: 20,
  message: 500,
  path: 2048,
  softwareName: 40,
  webBytes: 16 * 1024,
  anchorBytes: 1024,
} as const;

/** The most drawn marks, and points in all marks together, a submission may carry. */
export const MAX_MARKS = 64;
export const MAX_POINTS = 2000;
/** The longest side a screenshot may have, image px (the spec's capture.width/height maximum). */
export const MAX_CAPTURE_SIDE = 16_384;

/** A browser or an OS as the spec's WebSoftware: `{ name: 'Chrome', version: '131' }`. */
export interface WebSoftware {
  name: string;
  /** Digits and dots (at most 16), or null when unknown. */
  version: string | null;
}

export type DeviceModel = 'Desktop' | 'Mobile' | 'Tablet';

export interface Browser {
  /** Display string: 'Chrome 131' (or 'Browser' when unknown). */
  browser: string;
  /** Display string: 'macOS' (or 'Unknown'). */
  os: string;
  /** The OS's major version, or 'unknown'. */
  osVersion: string;
  /** For `meta.web.browser`; null when the browser isn't recognised. */
  browserInfo: WebSoftware | null;
  /** For `meta.web.os`; null when the OS isn't recognised. */
  osInfo: WebSoftware | null;
  deviceModel: DeviceModel;
}

const major = (s: string | undefined): string | null => {
  const m = /^\d{1,8}/.exec(s ?? '');
  return m ? String(Number(m[0])) : null;
};

// Windows NT versions to the release's major version ('10.0' covers 10 and 11: unknown).
const WINDOWS: Record<string, string> = { '6.1': '7', '6.2': '8', '6.3': '8' };

/** The browser, OS and device class from the user agent. Names and major versions only. */
export function parseUserAgent(ua: string, maxTouchPoints = 0): Browser {
  const agent = typeof ua === 'string' ? ua.slice(0, 1024) : '';
  const pick: [RegExp, string][] = [
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/EdgA?\/(\d+)|EdgiOS\/(\d+)/, 'Edge'],
    [/Firefox\/(\d+)|FxiOS\/(\d+)/, 'Firefox'],
    [/OPR\/(\d+)/, 'Opera'],
    [/CriOS\/(\d+)|Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari\//, 'Safari'],
  ];
  let browserInfo: WebSoftware | null = null;
  for (const [re, name] of pick) {
    const m = agent.match(re);
    if (m) {
      browserInfo = { name, version: major(m.slice(1).find(Boolean)) };
      break;
    }
  }
  let osInfo: WebSoftware | null = null;
  let m: RegExpMatchArray | null;
  const touchMac = maxTouchPoints > 1;
  if ((m = agent.match(/(iPhone|iPad|iPod).*? OS (\d+)/))) {
    osInfo = { name: m[1] === 'iPad' ? 'iPadOS' : 'iOS', version: major(m[2]) };
  } else if ((m = agent.match(/Android (\d+)/))) {
    osInfo = { name: 'Android', version: major(m[1]) };
  } else if ((m = agent.match(/Windows NT (\d+\.\d+)/))) {
    osInfo = { name: 'Windows', version: WINDOWS[m[1] ?? ''] ?? null };
  } else if (/CrOS/.test(agent)) {
    osInfo = { name: 'ChromeOS', version: null };
  } else if (/Mac OS X|Macintosh/.test(agent)) {
    // iPadOS asks for the desktop site: a "Mac" with a touch screen. The Mac's version is frozen
    // in the user agent (10.15.7), so it's unknown.
    osInfo = { name: touchMac ? 'iPadOS' : 'macOS', version: null };
  } else if (/Linux/.test(agent)) {
    osInfo = { name: 'Linux', version: null };
  }
  const tablet =
    /iPad|Tablet|PlayBook|Silk/.test(agent) ||
    (osInfo?.name === 'iPadOS') ||
    (osInfo?.name === 'Android' && !/Mobile/.test(agent));
  const mobile = !tablet && /iPhone|iPod|Mobi|Android/.test(agent);
  return {
    browser: browserInfo ? (browserInfo.version ? `${browserInfo.name} ${browserInfo.version}` : browserInfo.name) : 'Browser',
    os: osInfo?.name ?? 'Unknown',
    osVersion: osInfo?.version ?? 'unknown',
    browserInfo,
    osInfo,
    deviceModel: tablet ? 'Tablet' : mobile ? 'Mobile' : 'Desktop',
  };
}

/** The page: http(s) origin and path, the query only with keepQuery, never the fragment or user info. '' otherwise. */
export function pageUrl(href: string, keepQuery: boolean): string {
  try {
    const u = new URL(href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    const page = u.origin + u.pathname + (keepQuery ? u.search : '');
    return page.slice(0, CAPS.page);
  } catch {
    return '';
  }
}

/** Well-formed (lone surrogates replaced) and without NUL, which the server refuses. */
const clean = (s: string): string =>
  s.replace(/\0/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');

/** At most `n` code points. */
const cut = (s: string, n: number): string => {
  const cps = Array.from(s);
  return cps.length > n ? cps.slice(0, n).join('') : s;
};

const DAY_MS = 86_400_000;
const int = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
const noQuery = (s: string): string => s.split(/[?#]/)[0] ?? '';

export interface WebConsoleError {
  message: string;
  source: string | null;
  line: number | null;
  msBefore: number;
}

export interface WebFailedRequest {
  method: string;
  path: string;
  status: number;
  ms: number;
  msBefore: number;
}

/** `meta.web.errors`: each list oldest first. */
export interface WebErrors {
  console: WebConsoleError[];
  requests: WebFailedRequest[];
}

/** A console entry may also say where it came from (source URL and line), when the core knows. */
type ErrorEntry = PageErrorEntry & { source?: unknown; line?: unknown };

/**
 * The newest 20 console errors and 20 failed requests, oldest first, shaped as the spec's
 * WebConsoleError / WebFailedRequest, with how long before `now` each happened. Items older than
 * 24 hours, or that the server would refuse (no message, a method that isn't letters), are dropped.
 */
export function capErrors(entries: readonly PageErrorEntry[], now: number): WebErrors {
  const out: WebErrors = { console: [], requests: [] };
  try {
    const sorted = [...entries].sort((a, b) => a.at - b.at);
    for (const e of sorted as ErrorEntry[]) {
      const ago = now - e.at;
      if (!Number.isFinite(ago) || ago > DAY_MS) continue;
      const msBefore = int(ago, 0, DAY_MS);
      if (e.kind === 'console') {
        const message = cut(clean(String(e.message)), CAPS.message);
        if (!message) continue;
        const src = typeof e.source === 'string' ? cut(clean(noQuery(e.source)), CAPS.path) : '';
        const line = typeof e.line === 'number' && Number.isFinite(e.line) && e.line >= 0 ? int(e.line, 0, 2_147_483_647) : null;
        out.console.push({ message, source: src || null, line, msBefore });
      } else {
        const method = String(e.method).toUpperCase();
        if (!/^[A-Z]{1,16}$/.test(method)) continue;
        const status = Number.isFinite(e.status) ? int(e.status, 0, 599) : 0;
        const ms = Number.isFinite(e.durationMs) ? int(e.durationMs, 0, DAY_MS) : 0;
        out.requests.push({ method, path: cut(clean(noQuery(String(e.path))), CAPS.path) || '/', status, ms, msBefore });
      }
    }
  } catch {
    // whatever was read so far
  }
  out.console = out.console.slice(-CAPS.errors);
  out.requests = out.requests.slice(-CAPS.errors);
  return out;
}

export type MarkKind = 'arrow' | 'box' | 'pen' | 'highlight';
/** A named color, or any other as `#rrggbb` (the spec's AnnotationMark.color). */
export type MarkColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'black' | 'white' | `#${string}`;

/** A drawn mark (the spec's AnnotationMark): points are [x, y] fractions of the screenshot, 0..1. */
export interface AnnotationMark {
  kind: MarkKind;
  color: MarkColor;
  points: [number, number][];
}

const KINDS = new Set<unknown>(['arrow', 'box', 'pen', 'highlight']);
const COLORS = new Set<unknown>(['red', 'orange', 'yellow', 'green', 'blue', 'black', 'white']);
const HEX = /^#[0-9a-f]{6}$/;
const isColor = (c: unknown): boolean => COLORS.has(c) || (typeof c === 'string' && HEX.test(c));
const r4 = (n: number): number => Math.round(Math.min(1, Math.max(0, n)) * 10_000) / 10_000;

/**
 * The marks as the server takes them, in drawing order: points rounded to 4 places and clamped to
 * 0..1 (non-numbers dropped); arrows and boxes with exactly 2 points, pens and highlights with 2 or
 * more; any other kind or color (`hide` included) dropped. Then at most 64 marks and 2,000 points in
 * all: the newest marks that don't fit are dropped, except a pen or highlight that still keeps 2
 * points or more when cut to what's left. Never throws.
 */
export function capMarks(marks: readonly AnnotationMark[]): AnnotationMark[] {
  const out: AnnotationMark[] = [];
  let used = 0;
  try {
    if (!Array.isArray(marks)) return out;
    for (const m of marks as unknown[]) {
      if (out.length >= MAX_MARKS || used > MAX_POINTS - 2) break;
      if (typeof m !== 'object' || m === null) continue;
      const { kind, color, points } = m as Partial<AnnotationMark>;
      if (!KINDS.has(kind) || !isColor(color) || !Array.isArray(points)) continue;
      const stroke = kind === 'pen' || kind === 'highlight';
      // At least 2 points are left here: a stroke is cut to what's left, an arrow or a box fits.
      const limit = stroke ? MAX_POINTS - used : 3;
      const pts: [number, number][] = [];
      for (const p of points as unknown[]) {
        if (pts.length >= limit) break;
        if (!Array.isArray(p) || p.length !== 2) continue;
        const [x, y] = p as unknown[];
        if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        pts.push([r4(x), r4(y)]);
      }
      if (stroke ? pts.length < 2 : pts.length !== 2) continue;
      out.push({ kind: kind as MarkKind, color: color as MarkColor, points: pts });
      used += pts.length;
    }
  } catch {
    // the marks kept so far
  }
  return out;
}

export interface MetaInput {
  /** The comment (1 to 5,000 code points once trimmed; the caller checks it isn't empty). */
  comment: string;
  screenId: string | null;
  sdkVersion: string;
  locale: string;
  ua: Browser;
  /** The site's release (`ctx.options.appVersion`); null or absent: 'web'. */
  appVersion?: string | null;
  /** The kind the visitor picked; absent: null. */
  type?: 'idea' | 'problem' | null;
  /** The page (normalised again here: http(s) only, no fragment, the query only with keepQuery). */
  page: string;
  /** The site chose to keep the page's query: sent as `web.keepQuery: true`. */
  keepQuery?: boolean;
  window: { w: number; h: number; dpr: number };
  pinnedTo: string | null;
  /** From capErrors, only when page errors are on for this visitor; else null. */
  errors: WebErrors | null;
  /** Drawn marks (sent only with a screenshot, after the dragged box). */
  marks?: readonly AnnotationMark[];
  /** The field's Updates switch (`meta.updates`); absent or null: the server's default. */
  updates?: boolean | null;
  /** With a screenshot only: the pin, the box mark, the anchor and the capture. */
  shot: {
    pin: { x: number; y: number };
    box: [[number, number], [number, number]] | null;
    anchor: unknown;
    width: number;
    height: number;
    scale: number;
    /** The sender's viewport within the screenshot, image px (a full-page capture); absent: viewport-only. */
    viewport?: { x: number; y: number; w: number; h: number } | null;
    /** The hiding level the screenshot was masked at (`meta.screenshotHiding`); absent or unknown: `standard`. */
    hiding?: unknown;
  } | null;
}

const LOCALE = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{1,8})*$/;
const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? cut(clean(v), max).trim() : '');

function software(s: WebSoftware | null | undefined): WebSoftware | null {
  if (!s || typeof s.name !== 'string') return null;
  const name = text(s.name, CAPS.softwareName);
  if (!name) return null;
  const v = typeof s.version === 'string' && /^[0-9.]{1,16}$/.test(s.version) ? s.version : null;
  return { name, version: v };
}

/** Whether `a` is a PinAnchor the server takes: AnchorPath target and container, at most 1 KB. */
function validAnchor(a: unknown): boolean {
  if (typeof a !== 'object' || a === null) return false;
  const { target, scroll } = a as { target?: unknown; scroll?: { container?: unknown } };
  if (!isAnchorPath(target)) return false;
  if (scroll !== undefined && !isAnchorPath(scroll?.container)) return false;
  return bytes(a) <= CAPS.anchorBytes;
}

/**
 * `capture.viewport` as the server takes it: whole image px, x and y >= 0, w and h >= 1, inside the
 * `width` x `height` image. Null (not sent) when any of that doesn't hold.
 */
export function validCaptureViewport(v: unknown, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  if (typeof v !== 'object' || v === null) return null;
  const { x, y, w, h } = v as Record<string, unknown>;
  const n = [x, y, w, h];
  if (!n.every((k) => typeof k === 'number' && Number.isFinite(k))) return null;
  const [rx, ry, rw, rh] = (n as number[]).map((k) => Math.round(k)) as [number, number, number, number];
  if (rx < 0 || ry < 0 || rw < 1 || rh < 1 || rx + rw > width || ry + rh > height) return null;
  return { x: rx, y: ry, w: rw, h: rh };
}

function webErrors(e: WebErrors): Record<string, unknown> | null {
  const consoles = Array.isArray(e.console) ? e.console.slice(-CAPS.errors) : [];
  const requests = Array.isArray(e.requests) ? e.requests.slice(-CAPS.errors) : [];
  if (!consoles.length && !requests.length) return null;
  return { ...(consoles.length ? { console: consoles } : {}), ...(requests.length ? { requests } : {}) };
}

/** `meta.web` kept to 16 KB as the server does: error items dropped from the end, requests first, then console. */
function fitWeb(web: Record<string, unknown>): void {
  const errors = web.errors as { console?: unknown[]; requests?: unknown[] } | undefined;
  if (!errors) return;
  while (bytes(web) > CAPS.webBytes) {
    const list = errors.requests?.length ? errors.requests : errors.console;
    if (!list?.length) break;
    list.pop();
  }
  if (!errors.requests?.length) delete errors.requests;
  if (!errors.console?.length) delete errors.console;
  if (!errors.requests && !errors.console) delete web.errors;
}

/** The `meta` JSON object, matching SubmissionMeta (with `web`, SubmissionMetaWeb). */
export function buildMeta(i: MetaInput): Record<string, unknown> {
  const web: Record<string, unknown> = {};
  const page = pageUrl(String(i.page), i.keepQuery === true);
  if (page) web.page = page;
  if (i.keepQuery === true) web.keepQuery = true;
  const browser = software(i.ua.browserInfo);
  if (browser) web.browser = browser;
  const os = software(i.ua.osInfo);
  if (os) web.os = os;
  const { w, h, dpr } = i.window;
  if (Number.isFinite(w) && Number.isFinite(h)) {
    web.window = {
      w: int(w, 1, 100_000),
      h: int(h, 1, 100_000),
      dpr: Number.isFinite(dpr) ? Math.min(10, Math.max(0.1, Math.round(dpr * 100) / 100)) : 1,
    };
  }
  const pinnedTo = text(i.pinnedTo, CAPS.pinnedTo);
  if (pinnedTo) web.pinnedTo = pinnedTo;
  const errors = i.errors ? webErrors(i.errors) : null;
  if (errors) web.errors = errors;
  fitWeb(web);

  const screenId = text(i.screenId, CAPS.screenId);
  const appVersion = text(i.appVersion, 64);
  const locale = typeof i.locale === 'string' ? i.locale : '';
  const meta: Record<string, unknown> = {
    comment: cut(clean(i.comment), CAPS.comment),
    type: i.type === 'idea' || i.type === 'problem' ? i.type : null,
    screenId: screenId || null,
    appVersion: appVersion || 'web',
    build: 'web',
    platform: 'web',
    osVersion: text(i.ua.osVersion, 64) || 'unknown',
    deviceModel: i.ua.deviceModel === 'Mobile' || i.ua.deviceModel === 'Tablet' ? i.ua.deviceModel : 'Desktop',
    sdkVersion: text(i.sdkVersion, 64) || 'unknown',
    locale: LOCALE.test(locale) && locale.length <= 35 ? locale : 'en',
    web,
  };
  if (typeof i.updates === 'boolean') meta.updates = i.updates;
  if (i.shot) {
    meta.annotation = { type: 'pin', x: r4(i.shot.pin.x), y: r4(i.shot.pin.y) };
    const drawn: AnnotationMark[] = [];
    if (i.shot.box) drawn.push({ kind: 'box', color: 'blue', points: i.shot.box.map(([x, y]) => [x, y]) });
    if (Array.isArray(i.marks)) drawn.push(...(i.marks as readonly AnnotationMark[]));
    const marks = capMarks(drawn);
    if (marks.length) meta.annotations = marks;
    if (i.shot.anchor && validAnchor(i.shot.anchor)) meta.anchor = i.shot.anchor;
    const width = int(i.shot.width, 1, MAX_CAPTURE_SIDE);
    const height = int(i.shot.height, 1, MAX_CAPTURE_SIDE);
    const scale = i.shot.scale;
    meta.capture = {
      width,
      height,
      orientation: width > height ? 'landscape' : 'portrait',
      scale: Number.isFinite(scale) && scale > 0 ? Math.min(10, scale) : 1,
      safeArea: { top: 0, bottom: 0 },
      keyboardVisible: false,
    };
    const viewport = validCaptureViewport(i.shot.viewport, width, height);
    if (viewport) (meta.capture as Record<string, unknown>).viewport = viewport;
    // The level this screenshot was masked at (not the config's now: it may have changed since).
    // Without a screenshot, nothing was masked, so none is sent.
    meta.screenshotHiding = screenshotHiding(i.shot.hiding);
  }
  return meta;
}
