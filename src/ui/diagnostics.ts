// pintiv's own errors, kept inside pintiv. guard() wraps each of pintiv's listeners and callbacks:
// what one throws (or the promise it returns rejects with) never reaches the page; it goes to
// fail(), which the core set (src/core/pintiv.ts): everything pintiv shows closes, its button
// hides for this page load, and report() below tells pintiv's API, unless the site set
// `diagnostics: false`.
//
// A report (POST /v1/sdk/diagnostics) holds the SDK's version, the OS's name and version (from the
// browser's user agent), the error's type, the SDK part, pintiv's own stack frames (its own files
// only, at most 20; never the site's frames, URLs or paths) and how often it happened. No message
// (the web SDK can't tell its own text from the browser's), nothing about the page or the person,
// no install ID and no identity token: only the project's key. One report per fingerprint (type,
// part and top frame) per page load, at most MAX_REPORTS_PER_PAGE, sent SEND_AFTER_MS after the
// first time or when the page hides (keepalive), whichever is first; never retried, never stored.
import type { DiagnosticsPart } from '../shared/types.ts';
import { halted } from './halt.ts';

/** Fingerprints reported per page load, at most. */
export const MAX_REPORTS_PER_PAGE = 10;
/** A report waits this long for repeats (its `count`), or for the page to hide. */
export const SEND_AFTER_MS = 5000;
/** pintiv's frames per report, at most (the API's limit). */
export const MAX_FRAMES = 20;

/**
 * The script tag's files (beside each other): the UI's own, the emoji picker's, Where people get
 * stuck's and the change signal's (each catches its own errors and reports none, but their frames
 * count as pintiv's) and the
 * UI's split
 * chunks (split.ts), and the npm package's name for its frames.
 * pintiv's API takes exactly these.
 */
export const SCRIPT_FILES: readonly string[] = [
  'pintiv.js',
  'pintiv-ui.js',
  'pintiv-picker.js',
  'pintiv-stuck.js',
  'pintiv-live.js',
  'pintiv-my-feedback.js',
  'pintiv-samples.js',
  'pintiv-filters.js',
  'pintiv-drawing.js',
  'pintiv-thread.js',
  'pintiv-images.js',
  'pintiv-moderation.js',
  'pintiv-ask-preview.js',
];
const NPM_FILE = '@pintiv/web';

let onFail: ((where: DiagnosticsPart, err: unknown) => void) | undefined;

/** The core's fail (from CoreContext or FlushContext): set on every open and flush. */
export function setFail(fn: ((where: DiagnosticsPart, err: unknown) => void) | undefined): void {
  if (typeof fn === 'function') onFail = fn;
}

/** pintiv's own code threw: hand it to the core (closes, hides the button, reports). Never throws. */
export function fail(where: DiagnosticsPart, err: unknown): void {
  try {
    onFail?.(where, err);
  } catch {
    // nothing more to do
  }
}

/**
 * `fn`, wrapped for use as a listener or callback: what it throws, or the promise it returns
 * rejects with, goes to fail(where) instead of the page. Wrap where the function is made, so
 * addEventListener and removeEventListener get the same function.
 */
export function guard<A extends unknown[], R>(where: DiagnosticsPart, fn: (...args: A) => R): (...args: A) => R | undefined {
  return function (this: unknown, ...args: A): R | undefined {
    try {
      const out = fn.apply(this, args);
      if (out instanceof Promise) out.catch((err: unknown) => fail(where, err));
      return out;
    } catch (err) {
      fail(where, err);
      return undefined;
    }
  };
}

/** A promise pintiv started and doesn't await: a rejection is pintiv's own error (fail), never the page's. */
export function settle(where: DiagnosticsPart, promise: Promise<unknown> | undefined | null | void): void {
  try {
    promise?.catch((err: unknown) => fail(where, err));
  } catch {
    // not a promise
  }
}

export interface Frame {
  function?: string;
  file: string;
  line: number;
  column?: number;
}

/** A frame's function as the API allows it: a symbol, never a path, URL or text. */
const FUNCTION = /^[A-Za-z0-9_$.<>()[\]#:, -]{1,200}$/;
/** The error's type as the API allows it. */
const KIND = /^[A-Za-z_][A-Za-z0-9_.$]{0,99}$/;
/** Chrome's `at fn (url:1:2)` / `at url:1:2`, and Firefox's and Safari's `fn@url:1:2`. */
const V8_LINE = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
const AT_LINE = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

/** Where this chunk was loaded from (the script tag's folder), or null for the npm package. */
function scriptFolder(): string | null {
  try {
    const own = String(import.meta.url).replace(/[?#].*$/, '');
    return /\/pintiv-ui\.js$/.test(own) ? own.slice(0, own.lastIndexOf('/') + 1) : null;
  } catch {
    return null;
  }
}

/** The frame's file when it is pintiv's own (a script tag file in this chunk's folder, or the npm package), else null. */
export function ownFile(url: string, folder: string | null = scriptFolder()): string | null {
  const bare = url.replace(/[?#].*$/, '');
  if (folder !== null) {
    if (!bare.startsWith(folder)) return null;
    const name = bare.slice(folder.length);
    return SCRIPT_FILES.includes(name) ? name : null;
  }
  // The npm package, as a dev server or bundler names it (`node_modules/@pintiv/web/…`, Vite's `@pintiv_web.js`).
  return /[/\\]@pintiv[/\\_]web\b/.test(bare) ? NPM_FILE : null;
}

/** pintiv's own frames from an error's stack, from the top, at most MAX_FRAMES; the site's are left out. */
export function framesOf(err: unknown, folder: string | null = scriptFolder()): Frame[] {
  const out: Frame[] = [];
  try {
    const stack = err !== null && typeof err === 'object' ? (err as { stack?: unknown }).stack : undefined;
    if (typeof stack !== 'string') return out;
    for (const line of stack.slice(0, 20_000).split('\n')) {
      if (out.length >= MAX_FRAMES) break;
      const m = V8_LINE.exec(line) ?? AT_LINE.exec(line);
      if (!m) continue;
      const file = ownFile(m[2] ?? '', folder);
      if (file === null) continue;
      const frame: Frame = { file, line: Math.min(Number(m[3]), 10_000_000), column: Math.min(Number(m[4]), 10_000_000) };
      const fn = (m[1] ?? '').replace(/^async\*?|^new /, '').trim();
      if (FUNCTION.test(fn)) frame.function = fn;
      out.push(frame);
    }
  } catch {
    // no frames
  }
  return out;
}

/** The error's type (`TypeError`), `Error` for one the API wouldn't take, `NonError` for a thrown non-object. */
export function kindOf(err: unknown): string {
  try {
    if (err === null || typeof err !== 'object') return 'NonError';
    const name = (err as { name?: unknown }).name;
    return typeof name === 'string' && KIND.test(name) ? name : 'Error';
  } catch {
    return 'Error';
  }
}

/** The OS's name and version, from the user agent (coarse: Windows and macOS freeze theirs). */
export function osOf(ua: string): { osName: string; osVersion: string } {
  let m = /(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(ua);
  if (m) return { osName: 'iOS', osVersion: `${m[1]}.${m[2]}` };
  m = /Android (\d+(?:\.\d+)?)/.exec(ua);
  if (m) return { osName: 'Android', osVersion: m[1] ?? 'unknown' };
  if (/CrOS/.test(ua)) return { osName: 'ChromeOS', osVersion: 'unknown' };
  m = /Windows NT (\d+\.\d+)/.exec(ua);
  if (m) return { osName: 'Windows', osVersion: m[1] ?? 'unknown' };
  m = /Mac OS X (\d+)[_.](\d+)/.exec(ua);
  if (m) return { osName: 'macOS', osVersion: `${m[1]}.${m[2]}` };
  if (/Linux/.test(ua)) return { osName: 'Linux', osVersion: 'unknown' };
  return { osName: 'other', osVersion: 'unknown' };
}

interface Pending {
  count: number;
  sent: boolean;
}

/** This page load's fingerprints (bounded by MAX_REPORTS_PER_PAGE). */
const seen = new Map<string, Pending>();

/** Tests only: forgets this page load's reports. */
export function resetReportsForTests(): void {
  seen.clear();
}

/**
 * Reports pintiv's own error: once per fingerprint (type, part, top frame) per page load. The
 * first time is sent after SEND_AFTER_MS, or when the page hides, with the repeats so far.
 * Never throws; a report that can't be sent is dropped.
 */
export function report(apiBase: string, projectKey: string, where: DiagnosticsPart, err: unknown): void {
  try {
    // Turned off (isEnabled = false): nothing is reported.
    if (halted() || typeof apiBase !== 'string' || typeof projectKey !== 'string' || !apiBase || !projectKey) return;
    const kind = kindOf(err);
    const stack = framesOf(err);
    const top = stack[0];
    const fingerprint = `${kind}\n${where}\n${top ? `${top.function ?? ''}\n${top.file}:${top.line}:${top.column ?? ''}` : ''}`;
    const known = seen.get(fingerprint);
    if (known) {
      if (!known.sent) known.count = Math.min(known.count + 1, 1_000_000);
      return;
    }
    if (seen.size >= MAX_REPORTS_PER_PAGE) return;
    const pending: Pending = { count: 1, sent: false };
    seen.set(fingerprint, pending);
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') send();
    };
    const send = (): void => {
      try {
        if (pending.sent) return;
        pending.sent = true;
        clearTimeout(timer);
        removeEventListener('pagehide', send);
        document.removeEventListener('visibilitychange', onHide);
        // Turned off since it was queued: dropped unsent.
        if (halted()) return;
        const body = JSON.stringify({
          platform: 'web',
          sdkVersion: __PINTIV_VERSION__,
          ...osOf(typeof navigator === 'object' ? String(navigator.userAgent ?? '') : ''),
          kind,
          where,
          ...(stack.length ? { stack } : {}),
          count: pending.count,
        });
        // keepalive: the report still leaves when the page is closing. Only the key: no install ID, no identity.
        const sent = fetch(`${apiBase}/v1/sdk/diagnostics`, {
          method: 'POST',
          keepalive: true,
          credentials: 'omit',
          cache: 'no-store',
          // Not even the page's origin and path in a Referer: the report says nothing about the page.
          referrerPolicy: 'no-referrer',
          headers: { 'Content-Type': 'application/json', 'X-Project-Key': projectKey },
          body,
        });
        void Promise.resolve(sent).catch(() => undefined);
      } catch {
        // dropped
      }
    };
    const timer = setTimeout(send, SEND_AFTER_MS);
    addEventListener('pagehide', send);
    document.addEventListener('visibilitychange', onHide);
  } catch {
    // never throws
  }
}
