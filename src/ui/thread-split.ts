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
import { moderate } from './moderation-split.ts';
import { reactedIn, setChip, shownReactions, withReaction } from './reactions.ts';
import { splitLoader } from './split.ts';
import { doneNotice, showPill } from './offline.ts';
import { UPDATES_TEXT, updatesHooks } from './updates.ts';
import { idempotencyKey } from './submit.ts';
import { type ThreadCtx, authorLabel, avatar, ICON_SMILE, keptReply, MAX_COMMENT, MAX_REPLIES, MAX_REPLY, relativeAge, replyEpoch, teamLabel, THREAD_TEXT } from './thread-shared.ts';
import { setUpvoteBox, upvoteBox } from './upvote.ts';

/**
 * The thread's bell: update emails on (`want`) or off for the caller's own feedback, its event, and
 * what's said in `note` (the thread's status line): on, off, or that it failed. Whether it went.
 */
async function bellSet(ctx: ThreadCtx, feedbackId: string, want: boolean, note: HTMLElement): Promise<boolean> {
  const r = await api.setUpdates(ctx, feedbackId, want);
  ctx.emit(r.ok ? 'updatesBellToggled' : 'updatesBellFailed', r.ok ? { on: want } : undefined);
  note.textContent = !r.ok ? UPDATES_TEXT.bellFailed : want ? UPDATES_TEXT.on : UPDATES_TEXT.off;
  if (r.ok && want) updatesHooks.on?.();
  return r.ok;
}

/** The thread's bell (its classes the thread's own), hidden until the thread says whether updates are on. */
const newBell = (cls: string): HTMLButtonElement =>
  h('button', { type: 'button', class: cls, 'aria-label': UPDATES_TEXT.bell, 'aria-pressed': 'false', hidden: true, 'data-pintiv': 'updates-bell' }, icon(CHIP_ICONS.updates));

export const kit = {
  bellSet,
  newBell,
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
  replyEpoch,
  idempotencyKey,
  showPill,
  doneNotice,
  moderate,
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
