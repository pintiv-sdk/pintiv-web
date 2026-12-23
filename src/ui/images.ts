// Images on a comment or a reply: up to 3, from the file picker, a paste or a
// drop. Each one is decoded and drawn again at 2,048 px a side at most, then re-encoded (WebP
// where the browser can, else JPEG): only pixels are re-encoded, so every metadata block of the
// original (EXIF and its GPS position, XMP, ICC, comments) is dropped before anything is sent.
// Decoding and encoding are async (createImageBitmap, convertToBlob/toBlob), one image at a time,
// and every bitmap and canvas is released after use. Nothing here throws or logs: a failure is a
// note ("Couldn't add that image.") and the image is left out. pintiv's own error in a handler goes
// to diagnostics.ts (never the page).
//
// The preparing itself (decoding, the header's size, resizing, encoding) is a chunk of its own
// (split/images.ts, pintiv-images.js; split.ts), loaded the first time an image is added: the tray,
// its limits, the drop and paste wiring and the CSS stay here, on open. A chunk that can't load is
// the same note as an image that can't be prepared, and the next image tries it again.
import type { Icon } from '../shared/svg.ts';
import { fail } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { loadImages } from './images-split.ts';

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
        // The chunk first (once; split/images.ts): null when it couldn't load, the same note as an
        // image that couldn't be prepared.
        const run = queue.then(() => (mine === gen && !dead ? loadImages().then((m) => (m && mine === gen && !dead ? m.prepareImage(f) : null)) : null));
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
