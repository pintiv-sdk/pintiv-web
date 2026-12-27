// The screen's preview in the release question's Not yet step, and its Hide drawing (split/ask-preview.ts,
// pintiv-ask-preview.js): its loader, and its kit, what it uses from the rest of the UI, handed to it
// once it's loaded (its `use`; split.ts). The chunk imports nothing at run time, so these stay one
// copy in the UI's own file (pintiv-ui.js), and the drawing surface itself is the drawing tools'
// chunk (pintiv-drawing.js), loaded through its own loader the first time Hide something is used.
import { toJpeg } from './capture.ts';
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { burnedCopy, DrawingModel } from './draw.ts';
import { DRAW_STRINGS, ICON_UNDO, TOOL_ICONS } from './draw-ui.ts';
import { loadDrawing } from './drawing-split.ts';
import { splitLoader } from './split.ts';
import type * as AskPreviewChunk from './split/ask-preview.ts';
import { TOOLS_CSS } from './tools.ts';

export const kit = {
  guard,
  h,
  icon,
  DRAW_STRINGS,
  toJpeg,
  burnedCopy,
  DrawingModel,
  ICON_UNDO,
  TOOL_ICONS,
  loadDrawing,
  TOOLS_CSS,
};

export type Kit = typeof kit;

/** The preview's chunk, loaded the first time a Not yet step opens. Never rejects; null when it couldn't load. */
export const loadAskPreview: () => Promise<typeof AskPreviewChunk | null> = splitLoader(() => import('./split/ask-preview.ts'), kit);
