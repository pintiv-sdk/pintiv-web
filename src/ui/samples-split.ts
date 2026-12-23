// The sandbox samples' boxes' chunk (split/samples.ts, pintiv-samples.js): its loader, and its kit,
// what it uses from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The
// chunk imports nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js):
// the same diagnostics (guard), the same emoji picker loader and the same words as before the
// split, and no shared chunk to load on open.
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import { openEmojiPicker } from './emoji/load.ts';
import { ICON_CLOSE, ICON_MARK } from './icons.ts';
import { reactedIn, setChip, withReaction } from './reactions.ts';
import { SAMPLES, SAMPLES_TEXT } from './samples.ts';
import { splitLoader } from './split.ts';
import type * as SamplesModule from './split/samples.ts';
import { ICON_SMILE, THREAD_TEXT } from './thread-shared.ts';
import { setUpvoteBox, upvoteBox } from './upvote.ts';

export const kit = {
  h,
  icon,
  ICON_CLOSE,
  ICON_MARK,
  reactedIn,
  setChip,
  withReaction,
  setUpvoteBox,
  upvoteBox,
  guard,
  ICON_SMILE,
  THREAD_TEXT,
  openEmojiPicker,
  SAMPLES,
  SAMPLES_TEXT,
};

export type Kit = typeof kit;

/** The chunk's module, once loaded. */
export type SamplesChunk = typeof SamplesModule;

const load = splitLoader(() => import('./split/samples.ts'), kit);
let loaded: SamplesChunk | null = null;

/**
 * The samples' boxes (split/samples.ts), loaded the first time they're asked for (the lead asks
 * once the samples show, so a box opens at once). Null: it couldn't load (the next call tries
 * again). Never rejects.
 */
export function loadSamples(): Promise<SamplesChunk | null> {
  return load().then((m) => (loaded = m ?? loaded));
}

/** The chunk once it's in (a box then opens at once, as before the split), else null. */
export function samplesLoaded(): SamplesChunk | null {
  return loaded;
}
