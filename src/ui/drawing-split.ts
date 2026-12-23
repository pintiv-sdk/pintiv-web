// The drawing surface's chunk (split/drawing.ts, pintiv-drawing.js): its loader, and its kit, what
// it uses from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The chunk
// imports nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js): the same
// diagnostics (guard), the same overlay and strings as before the split, and no shared chunk to load
// on open.
import { guard } from './diagnostics.ts';
import { h } from './dom.ts';
import { DRAW_STRINGS, drawOverlay, renderMarks } from './draw-ui.ts';
import { splitLoader } from './split.ts';
import type * as DrawingChunk from './split/drawing.ts';

export const kit = {
  guard,
  h,
  DRAW_STRINGS,
  drawOverlay,
  renderMarks,
};

export type Kit = typeof kit;

const load = splitLoader(() => import('./split/drawing.ts'), kit);
let loaded: typeof DrawingChunk | null = null;

/** The drawing surface (split/drawing.ts), loaded the first time a drawing tool is picked. Never rejects; null when it couldn't load. */
export function loadDrawing(): Promise<typeof DrawingChunk | null> {
  return load().then((m) => (loaded ??= m));
}

/** The chunk once it has loaded (a drawing tool then opens its surface at once, as before the split), else null. */
export const drawingLoaded = (): typeof DrawingChunk | null => loaded;
