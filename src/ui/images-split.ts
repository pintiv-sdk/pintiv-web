// The image preparing's chunk (split/images.ts, pintiv-images.js): its loader, and its kit, what it
// uses from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The chunk
// imports nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js): the same
// limits as the tray's, and no shared chunk to load on open.
//
// images.ts (the tray) loads the chunk from here and the kit is its limits, so the two import each
// other: the kit is made on the first load, never while the modules are still being evaluated.
import type * as ImagesChunk from './split/images.ts';
import { HARD_CAP_BYTES, HEADER_BYTES, MAX_INPUT_BYTES, MAX_INPUT_PIXELS, MAX_INPUT_SIDE, MAX_SIDE, MAX_TRIES, TARGET_BYTES } from './images.ts';
import { splitLoader } from './split.ts';

export const kitOf = () => ({
  HARD_CAP_BYTES,
  HEADER_BYTES,
  MAX_INPUT_BYTES,
  MAX_INPUT_PIXELS,
  MAX_INPUT_SIDE,
  MAX_SIDE,
  MAX_TRIES,
  TARGET_BYTES,
});

export type Kit = ReturnType<typeof kitOf>;

let load: (() => Promise<typeof ImagesChunk | null>) | null = null;

/** The image preparing (split/images.ts), loaded the first time an image is added. Never rejects; null when it couldn't load (the next call tries again). */
export const loadImages = (): Promise<typeof ImagesChunk | null> => (load ??= splitLoader(() => import('./split/images.ts'), kitOf()))();
