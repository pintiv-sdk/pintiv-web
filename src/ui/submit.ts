// POST /v1/submissions, as the mobile SDKs send it: `meta` as JSON, the masked JPEG and up
// to 3 `image` parts after it, as multipart/form-data, with one Idempotency-Key for the submission
// and all its retries (the same parts, in the same order, on each).
// Bounded: 3 tries at most, 30 s each. The result says how it ended, so a send the server refused
// (a 4xx other than 408 or 429: it would refuse it again) is told apart from one that may still go.
import { appendImages } from './api.ts';
import { guard } from './diagnostics.ts';
import { halted, haltSignal } from './halt.ts';

export const MAX_TRIES = 3;
const TIMEOUT_MS = 30_000;

export function idempotencyKey(): string {
  const c = globalThis.crypto;
  return typeof c.randomUUID === 'function'
    ? c.randomUUID()
    : Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(guard('upload', r), ms));

/** Whether a status is worth another try with the same key. */
export const retryable = (status: number): boolean => status === 0 || status === 408 || status === 429 || status >= 500;

/** Whether the server refused it for good (a 4xx other than 408 and 429): never kept, never retried. */
export const refusedStatus = (status: number): boolean => status >= 400 && status < 500 && !retryable(status);

/** How a send ended: `status` is the last answer's (0: no answer); `id` the submission's on success. */
export interface SendResult {
  ok: boolean;
  status: number;
  /** The submission's ID (SubmissionCreated.id), when the answer had one. */
  id: string | null;
  /** The API's error code (`{ error: { code } }`) of a refused send, when it gave one. */
  code: string | null;
}

/** The API's codes that refuse the person's own images: the viewport version would be refused too. */
export const IMAGE_CODES: ReadonlySet<string> = new Set(['image_too_large', 'too_many_images', 'unsupported_media_type']);

/**
 * The reason in "Couldn't send: <reason>." (short, never the server's own message). `hasImages`:
 * the send had the person's images (a 415 may be one of them, not the screenshot).
 */
export function refusedReason(status: number, code: string | null = null, hasImages = false): string {
  if (code === 'image_too_large') return 'an image is too large';
  if (code === 'too_many_images') return 'it has too many images';
  if (status === 413 || code === 'payload_too_large') return 'the screenshot is too large';
  if (status === 415 || code === 'unsupported_media_type') return hasImages ? "a file's format isn't supported" : "the screenshot's format isn't supported";
  if (status === 401 || status === 403) return "this site isn't allowed to send feedback";
  if (status === 409) return 'it changed while it was being sent';
  if (status === 400) return "the feedback wasn't accepted";
  return `the server refused it (${status})`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const v: unknown = await res.json();
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function sendSubmission(
  apiBase: string,
  headers: Record<string, string>,
  meta: Record<string, unknown>,
  screenshot: Blob | null,
  key: string = idempotencyKey(),
  backoff: (attempt: number) => number = (a) => 1000 * 3 ** a,
  /** True once the send must not go on (reset() ran): no further try. */
  stop: () => boolean = () => false,
  /** The person's own images, sent after the screenshot, in order; past 3 left out. */
  images?: readonly Blob[],
): Promise<SendResult> {
  return post(
    `${apiBase}/v1/submissions`,
    { ...headers, 'Idempotency-Key': key },
    () => {
      const body = new FormData();
      body.append('meta', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      if (screenshot) body.append('screenshot', screenshot, 'screenshot.jpg');
      appendImages(body, images);
      return body;
    },
    backoff,
    stop,
  );
}

/**
 * The answer to "Is this fixed for you?" (POST /v1/sdk/fix-asks/{askId}/answer; ui/fix-ask.ts), with
 * sendSubmission's tries: `meta` is `{ answer, text? }`, sent as JSON, or as a multipart body (the
 * parts `answer`, `text` and `image`) with the attached screen. Idempotent per ask on the server, so
 * a try again is safe; `key`, its Idempotency-Key (the same on each try of the same answer), makes a
 * retry the server already has its replay, never a second reply. A malformed ask ID is never sent
 * (404, as the server would answer).
 */
export function sendAnswer(
  apiBase: string,
  headers: Record<string, string>,
  askId: string,
  meta: Record<string, unknown>,
  image: Blob | null,
  backoff: (attempt: number) => number = (a) => 1000 * 3 ** a,
  stop: () => boolean = () => false,
  key?: string,
): Promise<SendResult> {
  if (!UUID.test(askId)) return Promise.resolve({ ok: false, status: 404, id: null, code: 'not_found' });
  const answer = meta.answer;
  const text = typeof meta.text === 'string' && meta.text ? meta.text : undefined;
  // A key as the API takes it (a stored one could be anything): else none, as before keys.
  const keyed = typeof key === 'string' && /^[\w.-]{1,128}$/.test(key) ? { ...headers, 'Idempotency-Key': key } : headers;
  return post(
    `${apiBase}/v1/sdk/fix-asks/${askId.toLowerCase()}/answer`,
    image ? keyed : { ...keyed, 'Content-Type': 'application/json' },
    () => {
      if (!image) return JSON.stringify({ answer, ...(text ? { text } : {}) });
      const body = new FormData();
      body.append('answer', String(answer));
      if (text) body.append('text', text);
      body.append('image', image, 'screenshot.jpg');
      return body;
    },
    backoff,
    stop,
  );
}

/** One POST with up to MAX_TRIES tries (a retryable answer waits `backoff`, then tries again). Never throws. */
async function post(
  url: string,
  headers: Record<string, string>,
  body: () => BodyInit,
  backoff: (attempt: number) => number,
  stop: () => boolean,
): Promise<SendResult> {
  let status = 0;
  let code: string | null = null;
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    // Turned off (isEnabled = false): no try, and one under way is aborted (no answer: it stays saved).
    if (stop() || halted()) break;
    const ctrl = new AbortController();
    const timer = setTimeout(guard('upload', () => ctrl.abort()), TIMEOUT_MS);
    const onHalt = (): void => ctrl.abort();
    haltSignal().addEventListener('abort', onHalt);
    code = null;
    try {
      const res = await fetch(url, { method: 'POST', headers, body: body(), credentials: 'omit', signal: ctrl.signal });
      status = res.status;
      if (res.ok) {
        const json = await readJson(res);
        const id = json && typeof json.id === 'string' && UUID.test(json.id) ? json.id.toLowerCase() : null;
        return { ok: true, status, id, code: null };
      }
      if (refusedStatus(status)) {
        const err = (await readJson(res))?.error;
        const c = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
        code = typeof c === 'string' && c.length <= 64 ? c : null;
      }
    } catch {
      status = 0;
    } finally {
      clearTimeout(timer);
      haltSignal().removeEventListener('abort', onHalt);
    }
    if (!retryable(status) || attempt === MAX_TRIES - 1 || halted()) break;
    await wait(backoff(attempt));
  }
  return { ok: false, status, id: null, code };
}
