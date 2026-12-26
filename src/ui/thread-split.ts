// A pin's thread's chunk (split/thread.ts, pintiv-thread.js): its loader, and its kit, what it uses
// from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The chunk imports
// nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js): the same
// diagnostics (guard, settle), the same API calls, the same emoji picker loader and the same events
// as before the split, and no shared chunk to load on open.
import type * as ThreadChunkModule from './split/thread.ts';
import { api, emojiKey } from './api.ts';
import { statusChip } from './chip.ts';
import { guard, settle } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { openEmojiPicker } from './emoji/load.ts';
import { CHIP_ICONS, growField, isSendKey } from './field.ts';
import { ICON_CLOSE, ICON_SEND } from './icons.ts';
import { imageTray, wireDropAndPaste } from './images.ts';
import { reactedIn, setChip, shownReactions, withReaction } from './reactions.ts';
import { splitLoader } from './split.ts';
import { showPill } from './offline.ts';
import { authorLabel, avatar, ICON_SMILE, keptReply, MAX_COMMENT, MAX_REPLIES, MAX_REPLY, relativeAge, teamLabel, THREAD_TEXT } from './thread-shared.ts';
import { setUpvoteBox, upvoteBox } from './upvote.ts';

export const kit = {
  api,
  emojiKey,
  statusChip,
  guard,
  settle,
  h,
  icon,
  trapFocus,
  openEmojiPicker,
  CHIP_ICONS,
  growField,
  isSendKey,
  ICON_CLOSE,
  ICON_SEND,
  imageTray,
  wireDropAndPaste,
  reactedIn,
  setChip,
  shownReactions,
  withReaction,
  authorLabel,
  avatar,
  ICON_SMILE,
  MAX_COMMENT,
  MAX_REPLIES,
  MAX_REPLY,
  relativeAge,
  teamLabel,
  THREAD_TEXT,
  setUpvoteBox,
  upvoteBox,
  keptReply,
  showPill,
};

export type Kit = typeof kit;

type ThreadChunk = typeof ThreadChunkModule;

/** The chunk once it's in (null until then): a thread opens at once from then on, as before the split. */
let loaded: ThreadChunk | null = null;
const load = splitLoader(() => import('./split/thread.ts'), kit);

/** A pin's thread (split/thread.ts), loaded the first time one opens. Never rejects; null when it couldn't load. */
export const loadThread = (): Promise<ThreadChunk | null> =>
  load().then((m) => {
    if (m) loaded = m;
    return m;
  });

/** The thread's chunk when it's already in, else null (the caller loads it with loadThread). */
export const threadLoaded = (): ThreadChunk | null => loaded;
