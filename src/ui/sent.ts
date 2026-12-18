// pintiv.on('sent', …): what the site's page gets for each report this page sent, to show "Your
// report arrived". It stays in the page: nothing here emits an event or makes a request, and what a
// listener throws (or a promise it returns rejects with) is the site's, never pintiv's error.
import type { PintivSentListener, PintivSentReport } from '../shared/types.ts';

/** The title's length in characters, as the server's task titles (backend taskTitle). */
export const TITLE_MAX = 120;
/** The thumbnail's largest width in px (a smaller screenshot keeps its own). */
export const THUMB_W = 320;
export const THUMB_QUALITY = 0.7;
/** The most listeners called for one report; more are ignored. */
export const MAX_LISTENERS = 50;

/** The comment's first non-empty line, trimmed, at most TITLE_MAX characters (cut with …); '' for none. */
export function reportTitle(comment: string): string {
  const first = String(comment)
    .split(/\r\n|\r|\n/)
    // eslint-disable-next-line no-control-regex
    .map((line) => line.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim())
    .find((line) => line !== '');
  if (first === undefined) return '';
  const points = Array.from(first);
  return points.length <= TITLE_MAX ? first : `${points.slice(0, TITLE_MAX - 1).join('').trimEnd()}…`;
}

/** The page's path from its URL (never the origin, the query or the hash); '' when it isn't one. */
export function pagePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/**
 * A small JPEG data URL of `canvas` (the screenshot as uploaded: masked, hides burned in), at most
 * THUMB_W px wide; null when it can't be made. One scaled draw and one encode.
 */
export function sentThumbnail(canvas: HTMLCanvasElement): string | null {
  let small: HTMLCanvasElement | null = null;
  try {
    const w = Math.min(THUMB_W, canvas.width);
    const h = Math.round((canvas.height * w) / canvas.width);
    if (!(w > 0 && h > 0)) return null;
    small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const g = small.getContext('2d');
    if (!g) return null;
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, 0, 0, w, h);
    const url = small.toDataURL('image/jpeg', THUMB_QUALITY);
    return url.startsWith('data:image/jpeg') ? url : null;
  } catch {
    return null;
  } finally {
    if (small) {
      small.width = 0;
      small.height = 0;
    }
  }
}

/**
 * Hands `report` to each listener, in a task of its own (never inside pintiv's send), unless
 * `stillOk` says no by then (a reset() since Send: the report is the previous person's). Each gets
 * its own copy; what one throws, or a promise it returns that rejects, is dropped.
 */
export function tellSent(
  listeners: ReadonlySet<PintivSentListener> | undefined,
  report: PintivSentReport,
  stillOk: () => boolean = () => true,
): void {
  if (!listeners?.size) return;
  // The first MAX_LISTENERS only (the core keeps what the site adds; pintiv's work stays bounded).
  const now = Array.from(listeners).slice(0, MAX_LISTENERS);
  setTimeout(() => {
    // Asked again in the task: a reset() since (another person) drops it.
    try {
      if (!stillOk()) return;
    } catch {
      return;
    }
    for (const fn of now) {
      try {
        const out = fn({ ...report, window: { ...report.window } }) as { then?: unknown } | null | undefined;
        if (out && typeof out.then === 'function') (out as PromiseLike<unknown>).then(undefined, () => undefined);
      } catch {
        // the site's listener: never pintiv's error
      }
    }
  }, 0);
}
