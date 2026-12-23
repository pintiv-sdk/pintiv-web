// An image's preparing (the tray is images.ts): decoded, drawn again at MAX_SIDE a side at most and
// re-encoded (WebP where the browser can, else JPEG), so no metadata of the original is sent. Its
// size is read from its header first, before decoding. Nothing here throws: a failure is null.
//
// A chunk of its own (pintiv-images.js; split.ts), loaded the first time an image is added: it
// imports nothing at run time, and gets the tray's limits from use().
import type { PreparedImage } from '../images.ts';
import type { Kit } from '../images-split.ts';

let HARD_CAP_BYTES: Kit['HARD_CAP_BYTES'];
let HEADER_BYTES: Kit['HEADER_BYTES'];
let MAX_INPUT_BYTES: Kit['MAX_INPUT_BYTES'];
let MAX_INPUT_PIXELS: Kit['MAX_INPUT_PIXELS'];
let MAX_INPUT_SIDE: Kit['MAX_INPUT_SIDE'];
let MAX_SIDE: Kit['MAX_SIDE'];
let MAX_TRIES: Kit['MAX_TRIES'];
let TARGET_BYTES: Kit['TARGET_BYTES'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ HARD_CAP_BYTES, HEADER_BYTES, MAX_INPUT_BYTES, MAX_INPUT_PIXELS, MAX_INPUT_SIDE, MAX_SIDE, MAX_TRIES, TARGET_BYTES } = k);
}

/** w x h fitted inside max x max: aspect kept, never enlarged, whole px, at least 1. */
export function fitSide(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const W = Number.isFinite(w) && w > 0 ? w : 1;
  const H = Number.isFinite(h) && h > 0 ? h : 1;
  const s = Math.min(1, max / Math.max(W, H));
  return { w: Math.max(1, Math.round(W * s)), h: Math.max(1, Math.round(H * s)) };
}

export interface EncodeStep {
  quality: number;
  /** Of the fitted side (1, then 0.8, 0.64, …). */
  scale: number;
}

const QUALITIES = [0.86, 0.76, 0.66, 0.56];

/**
 * Attempt `i` (from 0): qualities 0.86, 0.76, 0.66 and 0.56 at the fitted size, then 0.56 with the
 * side shrunk by 0.8 each time. Null after MAX_TRIES: the image is given up.
 */
export function encodeStep(i: number): EncodeStep | null {
  if (!(i >= 0) || i >= MAX_TRIES) return null;
  const q = QUALITIES[Math.min(i, QUALITIES.length - 1)] ?? 0.56;
  const shrinks = Math.max(0, i - (QUALITIES.length - 1));
  return { quality: q, scale: Math.round(0.8 ** shrinks * 1e4) / 1e4 };
}

/** Whether a source of w x h px is decoded but refused before drawing (too large to handle). */
export function tooLarge(w: number, h: number): boolean {
  return !(w > 0 && h > 0) || w > MAX_INPUT_SIDE || h > MAX_INPUT_SIDE || w * h > MAX_INPUT_PIXELS;
}

const be16 = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const le16 = (b: Uint8Array, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const le24 = (b: Uint8Array, i: number): number => le16(b, i) + (b[i + 2] ?? 0) * 0x10000;
const be32 = (b: Uint8Array, i: number): number => be16(b, i) * 0x10000 + be16(b, i + 2);
const le32 = (b: Uint8Array, i: number): number => le16(b, i) + le16(b, i + 2) * 0x10000;
const ascii = (b: Uint8Array, i: number, s: string): boolean => Array.from(s).every((c, k) => b[i + k] === c.charCodeAt(0));
const size = (w: number, h: number): { w: number; h: number } | null => (w > 0 && h > 0 ? { w, h } : null);

/** A JPEG's size from its first SOFn marker, walking the segments within `b` (null past it). */
function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1] ?? 0;
    // Fill bytes before a marker.
    if (m === 0xff) {
      i++;
      continue;
    }
    // Markers without a length: TEM, RST0-7 (SOI and EOI can't come before a frame).
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    // SOF0-15, but DHT (0xC4), JPG (0xC8) and DAC (0xCC) share the range.
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return size(be16(b, i + 7), be16(b, i + 5));
    // The scan started (SOS) or the image ended before a frame: no size.
    if (m === 0xda || m === 0xd9) return null;
    const len = be16(b, i + 2);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/**
 * The pixel size a file's header declares, read from its first bytes (PNG, JPEG, WebP, GIF, BMP), or
 * null when it can't be read (another format, a cut header). Never decodes anything.
 */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  try {
    if (!b || b.length < 10) return null;
    // PNG: the signature, then IHDR first.
    if (b[0] === 0x89 && ascii(b, 1, 'PNG\r\n\x1a\n') && ascii(b, 12, 'IHDR')) return size(be32(b, 16), be32(b, 20));
    if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
    if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return size(le16(b, 6), le16(b, 8));
    if (ascii(b, 0, 'BM') && b.length >= 26) {
      // BITMAPCOREHEADER (12 bytes) has 16-bit sides; the later ones 32-bit, the height negative top-down.
      if (le32(b, 14) === 12) return size(le16(b, 18), le16(b, 20));
      return size(Math.abs(le32(b, 18) | 0), Math.abs(le32(b, 22) | 0));
    }
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP') && b.length >= 30) {
      if (ascii(b, 12, 'VP8X')) return size(le24(b, 24) + 1, le24(b, 27) + 1);
      if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
        const bits = le32(b, 21);
        return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
      }
      if (ascii(b, 12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return size(le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff);
    }
    return null;
  } catch {
    return null;
  }
}

/** imageSize() of a file's first HEADER_BYTES (one bounded read), or null. */
export async function headerSize(file: Blob): Promise<{ w: number; h: number } | null> {
  try {
    if (typeof file?.slice !== 'function') return null;
    const part = file.slice(0, HEADER_BYTES);
    if (typeof part.arrayBuffer !== 'function') return null;
    return imageSize(new Uint8Array(await part.arrayBuffer()));
  } catch {
    return null;
  }
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx2d = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Learned once per page: Safari's encoder may answer image/png when asked for WebP. */
let webpOk: boolean | undefined;

function newCanvas(): Canvas {
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
}

async function toBlob(c: Canvas, type: string, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((res) => c.toBlob(res, type, quality));
}

/** Draws the bitmap at w x h and encodes it once; JPEG gets a white ground (it has no alpha). */
async function encodeOnce(c: Canvas, bmp: ImageBitmap, w: number, h: number, type: 'image/jpeg' | 'image/webp', quality: number): Promise<Blob | null> {
  c.width = w;
  c.height = h;
  const ctx: Ctx2d | null = c.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  return toBlob(c, type, quality);
}

/** Encodes as WebP when the browser can (checked on the blob it gives back), else as JPEG. */
async function encode(c: Canvas, bmp: ImageBitmap, w: number, h: number, quality: number): Promise<Blob | null> {
  if (webpOk !== false) {
    const b = await encodeOnce(c, bmp, w, h, 'image/webp', quality);
    if (b && b.type === 'image/webp') return (webpOk = true), b;
    webpOk = false;
  }
  const b = await encodeOnce(c, bmp, w, h, 'image/jpeg', quality);
  return b && b.type === 'image/jpeg' ? b : null;
}

/**
 * Decodes `file` (EXIF rotation applied), draws it at fitSide() and re-encodes it at about 1 MB,
 * never above HARD_CAP_BYTES. Null when it can't be decoded, is too large, or doesn't fit.
 */
export async function prepareImage(file: Blob): Promise<PreparedImage | null> {
  let bmp: ImageBitmap | undefined;
  let c: Canvas | undefined;
  try {
    if (!file || !(file.size > 0) || file.size > MAX_INPUT_BYTES || typeof createImageBitmap !== 'function') return null;
    // A small file can declare a huge image (30,000 px a side decodes to GBs): refused from its
    // header, before decoding. An unreadable header is checked after decoding, as before.
    const declared = await headerSize(file);
    if (declared && tooLarge(declared.w, declared.h)) return null;
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    if (tooLarge(bmp.width, bmp.height)) return null;
    const fit = fitSide(bmp.width, bmp.height);
    c = newCanvas();
    let best: { blob: Blob; w: number; h: number } | null = null;
    for (let i = 0; ; i++) {
      const step = encodeStep(i);
      if (!step) break;
      const w = Math.max(1, Math.round(fit.w * step.scale));
      const h = Math.max(1, Math.round(fit.h * step.scale));
      const blob = await encode(c, bmp, w, h, step.quality);
      if (!blob) return null;
      // Only the smallest acceptable result is held (bounded memory).
      if (blob.size <= HARD_CAP_BYTES && (!best || blob.size < best.blob.size)) best = { blob, w, h };
      if (blob.size <= TARGET_BYTES) break;
    }
    if (!best) return null;
    const type = best.blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    return { blob: best.blob, type, width: best.w, height: best.h, thumb: URL.createObjectURL(best.blob) };
  } catch {
    return null;
  } finally {
    try {
      bmp?.close();
      if (c) c.width = c.height = 0;
    } catch {
      // Already released.
    }
  }
}
