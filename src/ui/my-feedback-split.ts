// My feedback's chunk (split/my-feedback.ts, pintiv-my-feedback.js): its loader, and its kit, what
// it uses from the rest of the UI, handed to it once it's loaded (its `use`; split.ts). The chunk
// imports nothing at run time, so these stay one copy in the UI's own file (pintiv-ui.js): the same
// diagnostics (fail, guard), the same API calls and the same events as before the split, and no
// shared chunk to load on open.
import { api, call } from './api.ts';
import { statusChip } from './chip.ts';
import { fail, guard, settle } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { shortDate } from './fix-ask.ts';
import { ICON_CHEVRON, ICON_CLOSE } from './icons.ts';
import { loadModeration } from './moderation-split.ts';
import { markSeenInOption, MAX_ITEMS, MY_FEEDBACK_TEXT, sortNewestFirst } from './my-feedback.ts';
import { ICON_CLOUD_OFF, OFFLINE_TEXT, savedAge } from './offline.ts';
import { splitLoader } from './split.ts';
import { relativeAge } from './thread-shared.ts';

export const kit = {
  api,
  shortDate,
  relativeAge,
  statusChip,
  fail,
  guard,
  settle,
  h,
  icon,
  trapFocus,
  ICON_CHEVRON,
  ICON_CLOSE,
  ICON_CLOUD_OFF,
  OFFLINE_TEXT,
  savedAge,
  MAX_ITEMS,
  MY_FEEDBACK_TEXT,
  sortNewestFirst,
  markSeenInOption,
  request: call,
  loadModeration,
};

export type Kit = typeof kit;

/** My feedback's list (split/my-feedback.ts), loaded the first time it opens. */
export const loadMyFeedback = splitLoader(() => import('./split/my-feedback.ts'), kit);
