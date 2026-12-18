// Images on a comment or a reply: up to 3, from the file picker, a paste or a
// drop. Each one is decoded and drawn again at 2,048 px a side at most, then re-encoded (WebP
// where the browser can, else JPEG): only pixels are re-encoded, so every metadata block of the
// original (EXIF and its GPS position, XMP, ICC, comments) is dropped before anything is sent.
// Decoding and encoding are async (createImageBitmap, convertToBlob/toBlob), one image at a time,
// and every bitmap and canvas is released after use. Nothing here throws or logs: a failure is a
// note ("Couldn't add that image.") and the image is left out. pintiv's own error in a handler goes
// to diagnostics.ts (never the page).
import type { Icon } from '../shared/svg.ts';
import { fail } from './diagnostics.ts';
import { h, icon } from './dom.ts';

/** At most this many images on one comment or reply (the API takes up to 3 image parts). */
export const MAX_IMAGES = 3;
/** The longest side sent, in px. */
export const MAX_SIDE = 2048;
/** The size aimed at (about 1 MB): quality steps down, then the side shrinks, until under it. */
export const TARGET_BYTES = 1_000_000;
/** The server's hard cap per image part: never sent above it. */
export const HARD_CAP_BYTES = 2_097_152;
/** Inputs refused before drawing: bigger files, sides or pixel counts than this. */
export const MAX_INPUT_BYTES = 40 * 1024 * 1024;
export const MAX_INPUT_SIDE = 16_384;
export const MAX_INPUT_PIXELS = 64_000_000;
/** How much of a file is read for its size before decoding (a JPEG's SOF can follow big APP blocks). */
export const HEADER_BYTES = 256 * 1024;
/** Attempts per image (4 qualities, then 4 shrinks of the side by 0.8) before giving up. */
export const MAX_TRIES = 8;

/** What createImageBitmap decodes everywhere (HEIC isn't: Safari alone, and not in a bitmap). */
const DECODABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif']);

export const IMAGE_TEXT = {
  tray: 'Attached images',
  add: 'Add an image',
  image: (n: number): string => `Image ${n}`,
  remove: (n: number): string => `Remove image ${n}`,
  adding: 'Adding image',
  limit: 'Up to 3 images.',
  failed: "Couldn't add that image.",
} as const;

export interface PreparedImage {
  blob: Blob;
  type: 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  /** An object URL of `blob`, for the thumbnail (revoke() frees it). */
  thumb: string;
}

/** w x h fitted inside max x max: aspect kept, never enlarged, whole px, at least 1. */
export function fitSide(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const W = Number.isFinite(w) && w > 0 ? w : 1;
  const H = Number.isFinite(h) && h > 0 ? h : 1;
  const s = Math.min(1, max / Math.max(W, H));
  return { w: Math.max(1, Math.round(W * s)), h: Math.max(1, Math.round(H * s)) };
}

/** How many of `incoming` fit beside `have` already attached, and how many are refused. */
export function acceptCount(have: number, incoming: number): { take: number; refused: number } {
  const n = Math.max(0, Math.floor(incoming) || 0);
  const take = Math.min(n, Math.max(0, MAX_IMAGES - Math.max(0, Math.floor(have) || 0)));
  return { take, refused: n - take };
}

type Listish = FileList | File[] | DataTransferItemList;

/** The decodable image files in a file input's list, a paste's clipboardData.items or a drop. */
export function imageFiles(list: Listish | null | undefined): File[] {
  const out: File[] = [];
  try {
    if (!list) return out;
    for (let i = 0; i < list.length; i++) {
      const it = (list as ArrayLike<File | DataTransferItem>)[i];
      if (!it) continue;
      if (typeof (it as DataTransferItem).getAsFile === 'function') {
        const item = it as DataTransferItem;
        if (item.kind !== 'file' || !DECODABLE.has(item.type)) continue;
        const f = item.getAsFile();
        if (f && DECODABLE.has(f.type)) out.push(f);
      } else if (DECODABLE.has((it as File).type)) out.push(it as File);
    }
  } catch {
    // A list that went away (a drop's items after the event): what was read is kept.
  }
  return out;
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

/** Frees the thumbnail's object URL. */
export function revoke(img: PreparedImage): void {
  try {
    URL.revokeObjectURL(img.thumb);
  } catch {
    // Already revoked.
  }
}

const line = (d: string, w: number): [string, Record<string, string | number>] => ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w, 'stroke-linecap': 'round' }];
const ICON_X: Icon = [11, 11, '0 0 11 11', line('M2.75 2.75l5.5 5.5M8.25 2.75l-5.5 5.5', 1.6)];
const ICON_PLUS: Icon = [18, 18, '0 0 18 18', line('M3.75 9h10.5M9 3.75v10.5', 1.5)];

export interface ImageTray {
  el: HTMLElement;
  images(): PreparedImage[];
  count(): number;
  /** Images being prepared now (Send waits for them: they'd be left out otherwise). */
  pending(): number;
  add(files: File[], source: 'picker' | 'paste' | 'drop'): Promise<void>;
  openPicker(): void;
  restore(images: PreparedImage[]): void;
  clear(revoke?: boolean): void;
  destroy(): void;
}

export interface ImageTrayOptions {
  emit: (event: string, props?: Record<string, unknown>) => void;
  /** The count changed, or the number still being prepared (pending()) did. */
  onChange: (count: number) => void;
  note: (text: string) => void;
  label?: string;
  /**
   * The tray emptied (its last image removed) while the focus was in it: the tray hides, so the
   * focus goes here. The comment field passes its textarea's focus, the thread its reply field's.
   * Without it, nothing is focused (the focus isn't moved).
   */
  onEmpty?: () => void;
}

/** Only one image decodes at a time, page-wide (bounded memory). */
let queue: Promise<unknown> = Promise.resolve();

/**
 * The row of thumbnails under a comment or reply field: each with a ✕, a spinner tile while
 * one is being prepared, and a dashed "+" tile while under MAX_IMAGES. Hidden while empty.
 */
export function imageTray(o: ImageTrayOptions): ImageTray {
  let items: PreparedImage[] = [];
  let pending = 0;
  // Bumped by clear/restore/destroy: an image still being prepared for an older state is dropped.
  let gen = 0;
  let dead = false;
  const safe = (f: () => void): void => {
    try {
      f();
    } catch (err) {
      // pintiv's own error (the tray's or its owner's): to diagnostics, never the page.
      fail('sheet', err);
    }
  };
  const changed = (): void => safe(() => o.onChange(items.length));

  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, tabindex: -1, 'aria-hidden': 'true' });
  const row = h('div', { class: 'pv-img-row' });
  const el = h('div', { class: 'pv-img-tray', role: 'group', 'aria-label': o.label ?? IMAGE_TEXT.tray, hidden: true }, row, input);

  const render = (focus?: number): void => {
    if (dead) return;
    const kids: HTMLElement[] = items.map((img, i) => {
      const x = h('button', { type: 'button', class: 'pv-img-x', 'aria-label': IMAGE_TEXT.remove(i + 1) }, icon(ICON_X));
      x.addEventListener('click', () => safe(() => remove(i)));
      return h('div', { class: 'pv-img' }, h('img', { src: img.thumb, alt: IMAGE_TEXT.image(i + 1), draggable: 'false' }), x);
    });
    for (let i = 0; i < pending; i++) {
      kids.push(h('div', { class: 'pv-img pv-img-wait', role: 'status', 'aria-label': IMAGE_TEXT.adding }, h('span', { class: 'pv-img-spin', 'aria-hidden': 'true' })));
    }
    const root = el.getRootNode() as Document | ShadowRoot;
    const hadFocus = focus !== undefined && el.contains(root.activeElement ?? null);
    let addBtn: HTMLButtonElement | null = null;
    if (items.length + pending < MAX_IMAGES) {
      addBtn = h('button', { type: 'button', class: 'pv-img-add', 'aria-label': IMAGE_TEXT.add }, icon(ICON_PLUS));
      addBtn.addEventListener('click', () => safe(openPicker));
      kids.push(addBtn);
    }
    row.replaceChildren(...kids);
    el.hidden = items.length + pending === 0;
    // After a removal, focus stays in the row: on the next ✕, else the "+" tile. Emptied, the tray
    // hides: the focus goes where the owner says (onEmpty).
    if (el.hidden) {
      if (hadFocus && o.onEmpty) safe(() => o.onEmpty?.());
    } else if (focus !== undefined) {
      const xs = row.querySelectorAll<HTMLButtonElement>('.pv-img-x');
      (xs[Math.min(focus, xs.length - 1)] ?? addBtn)?.focus();
    }
  };

  function remove(i: number): void {
    const img = items[i];
    if (!img) return;
    items = items.filter((_, j) => j !== i);
    revoke(img);
    safe(() => o.emit('imageRemoved'));
    changed();
    render(i);
  }

  function openPicker(): void {
    if (dead) return;
    if (items.length + pending >= MAX_IMAGES) {
      safe(() => o.note(IMAGE_TEXT.limit));
      safe(() => o.emit('imageLimitReached'));
      return;
    }
    input.click();
  }

  async function add(files: File[], source: 'picker' | 'paste' | 'drop'): Promise<void> {
    try {
      if (dead || !files?.length) return;
      const { take, refused } = acceptCount(items.length + pending, files.length);
      if (refused > 0) {
        safe(() => o.note(IMAGE_TEXT.limit));
        safe(() => o.emit('imageLimitReached'));
      }
      if (!take) return;
      const mine = gen;
      pending += take;
      changed();
      render();
      for (const f of files.slice(0, take)) {
        const run = queue.then(() => (mine === gen && !dead ? prepareImage(f) : null));
        queue = run.catch(() => null);
        const img = await run.catch(() => null);
        if (mine !== gen || dead) {
          if (img) revoke(img);
          continue;
        }
        pending--;
        if (img && items.length < MAX_IMAGES) {
          items = [...items, img];
          safe(() => o.emit('imageAttached', { source, count: items.length }));
        } else {
          if (img) revoke(img);
          safe(() => o.note(IMAGE_TEXT.failed));
        }
        changed();
        render();
      }
    } catch (err) {
      // pintiv's own error (a failed image is a note above, not this): to diagnostics.
      fail('sheet', err);
    }
  }

  const onInput = (): void => {
    safe(() => {
      const all = input.files;
      const files = imageFiles(all);
      if (all && files.length < all.length) o.note(IMAGE_TEXT.failed);
      // A new FileList each time: the same file can be picked again after its removal.
      input.value = '';
      void add(files, 'picker');
    });
  };
  input.addEventListener('change', onInput);

  function clear(rv = true): void {
    gen++;
    if (rv) items.forEach(revoke);
    const had = items.length + pending;
    items = [];
    pending = 0;
    if (had) changed();
    render();
  }

  render();
  return {
    el,
    images: () => items.slice(),
    count: () => items.length,
    pending: () => pending,
    add,
    openPicker,
    restore(images) {
      safe(() => {
        gen++;
        const keep = (images ?? []).slice(0, MAX_IMAGES);
        for (const img of items) if (!keep.includes(img)) revoke(img);
        for (const img of (images ?? []).slice(MAX_IMAGES)) revoke(img);
        items = keep;
        pending = 0;
        changed();
        render();
      });
    },
    clear: (rv) => safe(() => clear(rv)),
    destroy() {
      safe(() => {
        clear(true);
        dead = true;
        input.removeEventListener('change', onInput);
        el.remove();
      });
    },
  };
}

/** Whether a clipboard or drag carries plain text (a paste of text goes on as normal). */
const hasText = (dt: DataTransfer | null | undefined): boolean => Array.from(dt?.types ?? []).includes('text/plain');
const hasFiles = (dt: DataTransfer | null | undefined): boolean => Array.from(dt?.types ?? []).includes('Files');

/**
 * Image files pasted into, or dropped onto, `target` go to the tray (source 'paste' or 'drop').
 * Anything else (text above all) is left to the browser. While `blocked()` is true, image files are
 * refused (not added). Returns the remover.
 */
export function wireDropAndPaste(target: HTMLElement, tray: ImageTray, blocked?: () => boolean): () => void {
  /** While `blocked` says so (a reply sending), image files are taken from the browser but not added. */
  const isBlocked = (): boolean => {
    try {
      return blocked?.() === true;
    } catch (err) {
      fail('sheet', err);
      return false;
    }
  };
  const onPaste = (e: ClipboardEvent): void => {
    try {
      const dt = e.clipboardData;
      // Text copied from a document can come with a picture of itself: the text wins.
      if (!dt || hasText(dt)) return;
      const files = imageFiles(dt.items?.length ? dt.items : dt.files);
      if (!files.length) return;
      e.preventDefault();
      if (!isBlocked()) void tray.add(files, 'paste');
    } catch (err) {
      // The paste goes on as the browser does it; pintiv's error goes to diagnostics.
      fail('sheet', err);
    }
  };
  const over = (on: boolean): void => {
    target.classList.toggle('pv-img-over', on);
  };
  const onDragOver = (e: DragEvent): void => {
    try {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      over(true);
    } catch (err) {
      // Not a drop target this time.
      fail('sheet', err);
    }
  };
  const onDragLeave = (): void => {
    try {
      over(false);
    } catch (err) {
      fail('sheet', err);
    }
  };
  const onDrop = (e: DragEvent): void => {
    try {
      over(false);
      if (!hasFiles(e.dataTransfer)) return;
      // Always taken once it's files: the browser would otherwise open the file over the host page.
      e.preventDefault();
      const files = imageFiles(e.dataTransfer?.files);
      if (files.length && !isBlocked()) void tray.add(files, 'drop');
    } catch (err) {
      fail('sheet', err);
    }
  };
  target.addEventListener('paste', onPaste);
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('dragleave', onDragLeave);
  target.addEventListener('drop', onDrop);
  return () => {
    target.removeEventListener('paste', onPaste);
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('dragleave', onDragLeave);
    target.removeEventListener('drop', onDrop);
    try {
      over(false);
    } catch {
      // Gone.
    }
  };
}

/** The tray's CSS: 56 px thumbnails with 8 px corners, an 18 px dark ✕ 4 px in. */
export const IMAGES_CSS = `
.pv-img-tray[hidden]{display:none}
.pv-img-row{display:flex;flex-wrap:wrap;gap:8px;padding:2px 16px 6px}
.pv-img{position:relative;width:56px;height:56px;border-radius:8px;flex:none}
.pv-img img{display:block;width:100%;height:100%;object-fit:cover;border-radius:8px;background:var(--pv-tile)}
.pv-img-x{all:unset;box-sizing:border-box;position:absolute;top:4px;right:4px;width:18px;height:18px;border-radius:50%;background:#040838;color:#fff;display:grid;place-items:center;cursor:pointer}
.pv-img-x::before{content:"";position:absolute;inset:-6px}
.pv-img-wait{display:grid;place-items:center;background:var(--pv-tile)}
.pv-img-spin{width:18px;height:18px;border-radius:50%;border:2px solid var(--pv-line);border-top-color:var(--pv-blue);animation:pv-spin .8s linear infinite}
.pv-img-add{all:unset;box-sizing:border-box;width:56px;height:56px;border-radius:8px;border:1px dashed var(--pv-line);background:#f6f7fb;color:var(--pv-muted);display:grid;place-items:center;cursor:pointer;flex:none}
.pv-img-add:hover{border-color:var(--pv-muted)}
.pv-img-x:focus-visible,.pv-img-add:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-img-over{outline:2px dashed var(--pv-blue);outline-offset:-2px}
@media (prefers-color-scheme:dark){.pv-img-add{background:var(--pv-soft)}}
@media (prefers-reduced-motion:reduce){.pv-img-spin{animation:none}}
@keyframes pv-spin{to{transform:rotate(360deg)}}
`;
