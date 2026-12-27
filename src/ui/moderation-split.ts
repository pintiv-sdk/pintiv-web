// Report, hide a person and Hidden people's chunk (split/moderation.ts, pintiv-moderation.js): its
// loader, and its kit, what it uses from the rest of the UI, handed to it once it's loaded (its
// `use`; split.ts). It loads the first time ⋯ opens on someone else's message, or My feedback finds
// someone in Hidden people. The chunk imports nothing at run time, so these stay one copy in the
// UI's own file (pintiv-ui.js): the same requests, diagnostics and Undo notice as the rest.
import { call } from './api.ts';
import { guard, settle } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { sentToast, UNDO_MS } from './field.ts';
import { shortDate } from './fix-ask.ts';
import { ICON_CLOSE } from './icons.ts';
import { SPLIT_TEXT, splitLoader } from './split.ts';
import type { ThreadCtx } from './thread-shared.ts';

export const kit = { call, guard, h, icon, trapFocus, sentToast, UNDO_MS, shortDate, ICON_CLOSE };

export type Kit = typeof kit;

/** What the thread hands over when ⋯ opens on someone else's message (the feedback, or an app user's reply). */
export interface ModArgs {
  ctx: ThreadCtx;
  /** The thread's ⋯ menu, open and empty: Report and Hide go in it. */
  menu: HTMLElement;
  /** The ⋯ it opened from (the focus goes back to it). */
  btn: HTMLElement;
  /** The thread's card: on a computer, the reasons and the question open inside it. */
  box: HTMLElement;
  /** pintiv's layer: on a phone, they open as a sheet in it; the Undo notice goes there too. */
  layer: HTMLElement;
  phone: boolean;
  /** The feedback's ID for requests (null: it never reached the server). */
  fid: () => Promise<string | null>;
  /** The reply's ID; null for the feedback itself. */
  rid: string | null;
  /** The author's name when the site identified them, else null ("this person"). */
  name: string | null;
  /** Closes the menu (the focus back on ⋯ when asked). */
  close: (focusBack: boolean) => void;
  /** Places the card again (its height changed). */
  place: () => void;
  /**
   * It's gone for this person: 1, the whole feedback (the thread closes and its pin goes); 2, a
   * person's replies (the thread loads again); 0, this reply (it leaves the thread).
   */
  gone: (how: 0 | 1 | 2) => void;
  /** Undo brought it back: the pins (and the thread, while open) load again. */
  back: () => void;
}

const loader = splitLoader(() => import('./split/moderation.ts'), kit);
/** The chunk once loaded (forgetModeration needs it only then). */
let ready: { forget(): void } | null = null;
const load: typeof loader = () => loader().then((m) => (ready = m ?? ready, m));

/** Another person signed in: the chunk's pages and Undo notice for the previous one go (nothing to do before it loaded). */
export const forgetModeration = (): void => ready?.forget();

/** The chunk (split/moderation.ts), loaded the first time it's needed. Never rejects; null when it couldn't load. */
export const loadModeration = load;

/** Fills the thread's ⋯ menu for someone else's message: the chunk loads the first time (a failure says so in the menu). */
export const moderate = (a: ModArgs): void =>
  settle(
    'thread',
    load().then((m) => (m ? m.menu(a) : a.menu.replaceChildren(h('p', { class: 'pv-th-operr', role: 'alert' }, SPLIT_TEXT.failed)))),
  );
