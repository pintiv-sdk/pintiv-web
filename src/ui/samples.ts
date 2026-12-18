// The sandbox samples: the first time a team opens pin mode with a sandbox key (`pk_test_`, while
// the config's `sandboxSamples` says the app has no test report yet), pin mode shows three sample
// pins, each tagged Sample, with "Samples · sandbox key only" above the bar. A sample's thread
// opens as the outreach preview shows it: "Love this app!" with 🔥 3, "Could this screen have dark
// mode?" with its upvote box at 12, and "Where do I change my username?" with the team's reply.
// After the team's own first Send (a real test report, sent as any other), a 🔥 lands on it at
// about 1 s and "Thanks for the feedback! 🙌" from "{appName} team", labeled Sample reply, at about
// 2 s, with "Your users get this when you reply.".
//
// Everything about a sample is on screen only: no request, no storage, nothing in the report.
// Tapping a sample's reaction, ☺ or upvote changes the screen alone. Your feedback's own ☺ and
// chips are your report's reactions, which the lead sends as a real thread does. The lead (index.ts) counts what's shown
// (`sandboxSamplesShown`, `sandboxSampleOpened`, `sandboxSampleReplyShown`): counts only.
import type { SdkConfig } from '../shared/types.ts';
import type { Pin, Reaction } from './api.ts';
import { h, icon } from './dom.ts';
import { ICON_CLOSE, ICON_MARK } from './icons.ts';
import { reactedIn, setChip, withReaction } from './reactions.ts';
import { setUpvoteBox, upvoteBox } from './upvote.ts';
import { guard } from './diagnostics.ts';
import { ICON_SMILE, teamLabel, THREAD_TEXT } from './thread.ts';
import { openEmojiPicker, type PickerHandle, type PickFrom } from './emoji/load.ts';

export const SAMPLES_TEXT = {
  tag: 'Sample',
  label: 'Samples · sandbox key only',
  pin: (n: number): string => `Sample pin ${n}`,
  thread: (n: number): string => `Sample feedback ${n}`,
  yours: 'Your feedback',
  sampleReply: 'Sample reply',
  reply: 'Thanks for the feedback! 🙌',
  callout: 'Your users get this when you reply.',
  team: (app: string | null): string => (app ? `${app} team` : THREAD_TEXT.team),
  justNow: 'just now',
} as const;

/** After Send: the 🔥 lands at 1 s, the reply (and the callout) at 2 s, both timed from Send. */
export const SAMPLE_FIRE_MS = 1000;
export const SAMPLE_REPLY_MS = 2000;

/** A sample pin's ID: never a server ID (those are UUIDs), so nothing mistakes one for feedback. */
export const SAMPLE_ID = 'sample:';
export const isSampleId = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(SAMPLE_ID);
/** Which sample (1 to 3) an ID is, or 0. */
export const sampleOf = (id: string | null | undefined): 0 | 1 | 2 | 3 => {
  const n = isSampleId(id) ? Number((id as string).slice(SAMPLE_ID.length)) : 0;
  return n === 1 || n === 2 || n === 3 ? n : 0;
};

/**
 * Whether this pin mode shows the samples, and the names the team's replies are signed with: only
 * when the config's `sandboxSamples` is `true` and the key is a sandbox key (`pk_test_`); never
 * with a live key, whatever the config says. Null: no samples. `app` is the app's own name (sample
 * 3's reply, with the Team tag), `team` is "{app} team" (the sample reply on your feedback).
 */
export function sandboxOf(config: Pick<SdkConfig, 'enabled' | 'sandboxSamples' | 'appName'>, projectKey: unknown): { team: string; app: string } | null {
  if (config.enabled !== true || config.sandboxSamples !== true) return null;
  if (typeof projectKey !== 'string' || !projectKey.startsWith('pk_test_')) return null;
  const name = teamLabel(typeof config.appName === 'string' ? config.appName : null);
  return { team: SAMPLES_TEXT.team(name), app: name ?? THREAD_TEXT.team };
}

/**
 * Where the three samples sit, as fractions of the window (as on the preview's sample screen):
 * fixed to the window (no anchor), clear of the bar at the bottom.
 */
const SPOTS = [
  { x: 0.559, y: 0.2232 },
  { x: 0.18, y: 0.4357 },
  { x: 0.559, y: 0.6876 },
] as const;

/** The three sample pins, numbered 1 to 3. */
export function samplePins(): Pin[] {
  return SPOTS.map((s, i) => ({
    id: `${SAMPLE_ID}${i + 1}`,
    number: i + 1,
    x: s.x,
    y: s.y,
    statusId: null,
    type: null,
    version: null,
    upvotes: i === 1 ? 12 : 0,
    replies: i === 2 ? 1 : 0,
    mine: false,
    upvoted: false,
    preview: SAMPLES[i]?.text ?? '',
    anchor: null,
    createdAt: null,
    teamReplies: i === 2 ? 1 : 0,
    viewport: null,
    editedAt: null,
    reactions: i === 0 ? [{ emoji: '🔥', count: 3, reacted: false }] : [],
  }));
}

interface SampleMessage {
  initial: string;
  name: string;
  when: string;
  text: string;
}

/** The samples' words, as the preview writes them. */
const SAMPLES: readonly SampleMessage[] = [
  { initial: 'M', name: 'Maya L.', when: '2 days ago', text: 'Love this app!' },
  { initial: 'C', name: 'Chris D.', when: '5 days ago', text: 'Could this screen have dark mode?' },
  { initial: 'P', name: 'Priya S.', when: '1 week ago', text: 'Where do I change my username?' },
];
const SAMPLE_TEAM_REPLY = { when: '6 days ago', text: 'Thanks for asking! It’s in Settings, under Account.' };

/** A sample's box (or your feedback's): the parts the lead needs. */
export interface SampleHandle {
  el: HTMLElement;
  close(): void;
  focus(): void;
  /** Places it again beside its pin (a scroll, a resize): the card, and your feedback's callout under it. */
  place(): void;
}

export interface YoursHandle extends SampleHandle {
  /** The 🔥 lands (with its small bounce, unless reduced motion). */
  fire(): void;
  /** The team's sample reply and the callout show. */
  reply(): void;
  /** The reactions they gave themselves on their report (the lead's, sent as in a real thread). */
  setMine(list: readonly Reaction[]): void;
}

interface BoxOptions {
  layer: HTMLElement;
  phone: boolean;
  /**
   * Places the box beside its pin (called again as it grows or the page moves), leaving `reserve`
   * px free under it (your feedback's callout).
   */
  place: (box: HTMLElement, reserve: number) => void;
  onClose: () => void;
}

const firstLetter = (s: string): string => (Array.from(s.trim())[0] ?? '').toUpperCase() || 'T';

const who = (av: HTMLElement, name: string, ...rest: (Node | string | null | false)[]): HTMLElement =>
  h('div', { class: 'pv-th-who' }, av, h('b', {}, name), ...rest);

const teamAv = (team: string): HTMLElement => h('span', { class: 'pv-av pv-av-team', 'aria-hidden': 'true' }, firstLetter(team));

/** The listeners a box adds, removed with it; each guarded (never into the page). */
type On = (t: EventTarget, type: string, fn: (e: Event) => void) => void;

/**
 * The box, its header and its close: a card beside its pin on a computer and on a phone alike, so
 * the label above the bar stays in view under it.
 */
function shell(o: BoxOptions, label: string, head: HTMLElement, data: string): { box: HTMLElement; scroll: HTMLElement; on: On; done: () => void; focus: () => void } {
  const closeBtn = h('button', { type: 'button', class: 'pv-th-x', 'aria-label': THREAD_TEXT.close }, icon(ICON_CLOSE));
  const top = h('div', { class: 'pv-th-top' }, head, h('span', { class: 'pv-th-hmw' }), closeBtn);
  const scroll = h('div', { class: 'pv-th-scroll' });
  const box = h('div', { class: 'pv-composer pv-th pv-sm', role: 'dialog', tabindex: -1, 'aria-label': label, 'data-pintiv': data }, top, scroll);
  const cleanups: (() => void)[] = [];
  const on: On = (t, type, fn) => {
    const g: EventListener = guard('thread', fn);
    t.addEventListener(type, g);
    cleanups.push(() => t.removeEventListener(type, g));
  };
  on(closeBtn, 'click', () => {
    try {
      o.onClose();
    } catch {
      // the lead's handler failed
    }
  });
  // Esc is the lead's (it closes the innermost first), as for a thread.
  o.layer.append(box);
  let gone = false;
  return {
    box,
    scroll,
    on,
    done: () => {
      if (gone) return;
      gone = true;
      for (const c of cleanups.splice(0)) c();
      box.remove();
    },
    focus: () => box.focus({ preventScroll: true }),
  };
}

/**
 * A reactions row: a chip per emoji (a button: a tap is `onChip`) and the ☺ after them, which
 * opens pintiv's emoji picker (its chunk loads on the first open; a pick is `onPick`). `land` gives
 * the chip of that emoji its small bounce once.
 */
function reactionsRow(o: { box: HTMLElement; layer: HTMLElement; phone: boolean; on: On; onChip: (emoji: string) => void; onPick: (emoji: string, from: PickFrom) => void; isPicked: (emoji: string) => boolean; onPickerOpen?: () => void }): {
  el: HTMLElement;
  set: (list: readonly Reaction[], land?: string) => void;
  close: () => void;
} {
  const chips = h('span', { class: 'pv-sm-chips' });
  const add = h('button', { type: 'button', class: 'pv-th-add', 'aria-label': THREAD_TEXT.addReaction, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-pintiv': 'sample-add-reaction' }, icon(ICON_SMILE));
  const el = h('div', { class: 'pv-th-reacts' }, chips, add);
  let picker: PickerHandle | null = null;
  let opening = false;
  const closePicker = (): void => {
    try {
      picker?.close(false);
    } catch {
      // already gone
    }
    picker = null;
    add.setAttribute('aria-expanded', 'false');
  };
  o.on(add, 'click', () => {
    if (picker?.isOpen()) return closePicker();
    if (opening) return;
    opening = true;
    void openEmojiPicker({
      anchor: add,
      guard: (fn) => guard('sheet', fn),
      // A phone's picker sheet goes in pintiv's layer (as a thread's does).
      mount: o.phone ? o.layer : o.box,
      phone: o.phone,
      isPicked: (e) => {
        try {
          return o.isPicked(e);
        } catch {
          return false;
        }
      },
      onPick: (e, from) => {
        try {
          o.onPick(e, from);
        } catch {
          // never into the page
        }
      },
      onClose: () => {
        picker = null;
        add.setAttribute('aria-expanded', 'false');
      },
    }).then((hd) => {
      opening = false;
      if (!hd) return;
      if (!add.isConnected) return void hd.close(false);
      picker = hd;
      add.setAttribute('aria-expanded', 'true');
      // Counted once it's open, as a thread counts it (not when its chunk failed or the card closed).
      try {
        o.onPickerOpen?.();
      } catch {
        // the lead's handler failed
      }
    }, () => {
      opening = false;
    });
  });
  // One button per emoji, kept across updates: a tap never removes the button that has the focus.
  const buttons = new Map<string, HTMLElement>();
  const set = (list: readonly Reaction[], land?: string): void => {
    const shown = list.filter((r) => r.count >= 1);
    const keep = new Set(shown.map((r) => r.emoji));
    const root = el.getRootNode() as Document | ShadowRoot;
    let lostFocus = false;
    for (const [e, b] of buttons) {
      if (keep.has(e)) continue;
      // The chip taken back had the focus: it goes to the ☺ after the chips (as in a thread).
      if ('activeElement' in root && root.activeElement === b) lostFocus = true;
      b.remove();
      buttons.delete(e);
    }
    if (lostFocus) add.focus({ preventScroll: true });
    shown.forEach((r, i) => {
      let b = buttons.get(r.emoji);
      if (!b) {
        const emoji = r.emoji;
        b = h('button', { type: 'button', class: 'pv-th-re', 'data-emoji': emoji });
        o.on(b, 'click', () => o.onChip(emoji));
        buttons.set(emoji, b);
      }
      if (land === r.emoji) b.classList.add('pv-sm-land');
      setChip(b, r, false);
      // In the list's order; a button already in place isn't moved (moving it would drop its focus).
      const at = chips.children[i] ?? null;
      if (at !== b) chips.insertBefore(b, at);
    });
  };
  return { el, set, close: closePicker };
}

/**
 * One sample's thread, a card beside its pin: read-only words, and a reaction, a ☺ and an upvote
 * that change the screen only. Nothing in it reaches the network, the counts or storage (the
 * emoji picker keeps its own Frequently used row, as it does anywhere).
 */
export function openSample(o: BoxOptions & { n: 1 | 2 | 3; app: string }): SampleHandle {
  const sample = (SAMPLES[o.n - 1] ?? SAMPLES[0]) as SampleMessage;
  const head = h('span', { class: 'pv-sm-chip', 'data-pintiv': 'sample-chip' }, SAMPLES_TEXT.tag);
  const sh = shell(o, SAMPLES_TEXT.thread(o.n), head, 'sample-thread');
  const body = h('div', { class: 'pv-th-bd' }, h('div', { class: 'pv-th-line' }, h('p', { class: 'pv-th-body' }, sample.text)));
  const msg = h(
    'div',
    { class: 'pv-th-msg', 'data-sample': String(o.n) },
    who(h('span', { class: `pv-av pv-av-id pv-sm-av${o.n}`, 'aria-hidden': 'true' }, sample.initial), sample.name, h('span', { class: 'pv-th-age' }, sample.when)),
    body,
  );
  let row: ReturnType<typeof reactionsRow> | null = null;
  if (o.n === 1) {
    // 🔥 3, someone else's; a tap (or a pick) adds yours on screen, a second takes it back.
    let list: Reaction[] = [{ emoji: '🔥', count: 3, reacted: false }];
    const toggle = (e: string): void => {
      list = withReaction(list, e, !reactedIn(list, e));
      row?.set(list);
    };
    row = reactionsRow({ box: sh.box, layer: o.layer, phone: o.phone, on: sh.on, onChip: toggle, onPick: (e) => toggle(e), isPicked: (e) => reactedIn(list, e) });
    row.set(list);
    row.el.dataset.pintiv = 'sample-reactions';
    body.append(row.el);
  }
  if (o.n === 2) {
    // The upvote box at 12; a tap upvotes on screen (13), a second takes it back.
    let up = { count: 12, on: false };
    const box = upvoteBox({ count: up.count, upvoted: false, interactive: true });
    box.classList.add('pv-th-up');
    msg.classList.add('pv-th-hasup');
    msg.append(box);
    sh.on(box, 'click', () => {
      up = { count: up.count + (up.on ? -1 : 1), on: !up.on };
      setUpvoteBox(box, up.count, up.on);
    });
  }
  sh.scroll.append(msg);
  if (o.n === 3) {
    // The app's own name and the Team tag, as the preview signs it.
    sh.scroll.append(
      h(
        'ul',
        { class: 'pv-th-replies', 'aria-label': THREAD_TEXT.replies },
        h(
          'li',
          { class: 'pv-th-msg pv-th-reply', 'data-pintiv': 'sample-team-reply' },
          who(teamAv(o.app), o.app, h('span', { class: 'pv-th-tag' }, THREAD_TEXT.teamTag), h('span', { class: 'pv-th-age' }, SAMPLE_TEAM_REPLY.when)),
          h('div', { class: 'pv-th-bd' }, h('p', { class: 'pv-th-body' }, SAMPLE_TEAM_REPLY.text)),
        ),
      ),
    );
  }
  const place = (): void => {
    try {
      o.place(sh.box, 0);
    } catch {
      // stays where it was
    }
  };
  place();
  sh.focus();
  return {
    el: sh.box,
    close: () => {
      row?.close();
      sh.done();
    },
    focus: sh.focus,
    place,
  };
}

/** Shows `extra` (the sample 🔥: one more, not theirs) on top of the reactions they gave. */
function withSample(mine: readonly Reaction[], extra: string | null): Reaction[] {
  const out = mine.map((r) => ({ ...r }));
  if (!extra) return out;
  const r = out.find((x) => x.emoji === extra);
  if (r) r.count += 1;
  else out.unshift({ emoji: extra, count: 1, reacted: false });
  return out;
}

/**
 * Your feedback just sent, a card beside your pin: your comment as you wrote it, then (on the
 * lead's timers) the 🔥 that lands on it and the team's sample reply, with the callout as its own
 * pill just under the card. Its ☺ and chips are your report's own reactions, handed to the lead
 * (`onPick`, `onChip`), which sends them as a real thread does. It never takes the focus from the
 * "Sent" toast: `focus` is the lead's to call.
 */
export function openYours(o: BoxOptions & {
  comment: string;
  team: string;
  fire: boolean;
  reply: boolean;
  mine: readonly Reaction[];
  onPick: (emoji: string, from: PickFrom) => void;
  onChip: (emoji: string) => void;
  onPickerOpen?: () => void;
}): YoursHandle {
  const head = h('p', { class: 'pv-th-title' }, SAMPLES_TEXT.yours);
  const sh = shell(o, SAMPLES_TEXT.yours, head, 'sample-yours');
  sh.box.classList.add('pv-sm-yours');
  let mine: Reaction[] = o.mine.map((r) => ({ ...r }));
  let fired = false;
  let replied = false;
  const row = reactionsRow({
    box: sh.box,
    layer: o.layer,
    phone: o.phone,
    on: sh.on,
    onChip: o.onChip,
    onPick: o.onPick,
    isPicked: (e) => reactedIn(mine, e),
    onPickerOpen: o.onPickerOpen,
  });
  row.el.dataset.pintiv = 'sample-fire';
  const lines = Array.from(o.comment).slice(0, 500).join('');
  sh.scroll.append(
    h(
      'div',
      { class: 'pv-th-msg' },
      who(h('span', { class: 'pv-av pv-av-me', 'aria-hidden': 'true', 'data-mark': '' }, icon(ICON_MARK(11, 13))), THREAD_TEXT.you, h('span', { class: 'pv-th-age' }, SAMPLES_TEXT.justNow)),
      h('div', { class: 'pv-th-bd' }, lines ? h('div', { class: 'pv-th-line' }, h('p', { class: 'pv-th-body' }, lines)) : null, row.el),
    ),
  );
  const replies = h('ul', { class: 'pv-th-replies', 'aria-label': THREAD_TEXT.replies, hidden: true });
  sh.scroll.append(replies);
  // The callout: its own pill under the card, in pintiv's layer (the card clips what overflows it).
  const callout = h('p', { class: 'pv-sm-callout', role: 'status', hidden: true, 'data-pintiv': 'sample-callout' }, SAMPLES_TEXT.callout);
  o.layer.append(callout);
  const place = (): void => {
    try {
      o.place(sh.box, callout.hidden ? 0 : (callout.offsetHeight || 40) + 12);
      if (callout.hidden) return;
      const r = sh.box.getBoundingClientRect();
      const w = callout.offsetWidth || 260;
      const vw = innerWidth || r.right + 8;
      callout.style.left = `${Math.round(Math.min(Math.max(8, r.left + (r.width - w) / 2), Math.max(8, vw - w - 8)))}px`;
      callout.style.top = `${Math.round(r.bottom + 12)}px`;
    } catch {
      // stays where it was
    }
  };
  const render = (land?: string): void => row.set(withSample(mine, fired ? '🔥' : null), land);
  const fire = (land: boolean): void => {
    if (fired) return;
    fired = true;
    render(land ? '🔥' : undefined);
    place();
  };
  const reply = (): void => {
    if (replied) return;
    replied = true;
    replies.append(
      h(
        'li',
        { class: 'pv-th-msg pv-th-reply', 'data-pintiv': 'sample-reply' },
        who(teamAv(o.team), o.team, h('span', { class: 'pv-sm-chip' }, SAMPLES_TEXT.sampleReply)),
        h('div', { class: 'pv-th-bd' }, h('p', { class: 'pv-th-body' }, SAMPLES_TEXT.reply)),
      ),
    );
    replies.hidden = false;
    callout.hidden = false;
    place();
  };
  render();
  // Opened again after they came: as they ended, without the bounce.
  if (o.fire) fire(false);
  if (o.reply) reply();
  place();
  return {
    el: sh.box,
    close: () => {
      row.close();
      callout.remove();
      sh.done();
    },
    focus: sh.focus,
    place,
    fire: () => fire(true),
    reply,
    setMine: (list) => {
      mine = list.map((r) => ({ ...r }));
      render();
      // A new chip can wrap the row: the card grows, the callout moves down with it.
      place();
    },
  };
}

/**
 * Places a sample's box (or yours) beside its pin at `pt` (window coordinates): to its right, else
 * its left; on a phone, across the window below the pin (above it when there's no room below), as
 * the frames draw it. `bottom` is the lowest the box may reach (the window's foot, less what must
 * stay in view under it: your feedback's callout, and on a phone the label above the bar).
 */
export function placeNear(box: HTMLElement, pt: { x: number; y: number } | null, phone: boolean, vw: number, bottom: number): void {
  const w = box.offsetWidth || 352;
  const ht = box.offsetHeight || 200;
  const clampN = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), Math.max(lo, hi));
  if (!pt) {
    box.style.left = `${Math.max(8, Math.round((vw - w) / 2))}px`;
    box.style.top = `${clampN(Math.round((bottom - ht) / 2), 8, bottom - ht)}px`;
    return;
  }
  if (phone) {
    box.style.left = `${clampN(Math.round((vw - w) / 2), 8, vw - w - 8)}px`;
    const below = pt.y + 20;
    const top = below + ht <= bottom ? below : pt.y - 20 - ht;
    box.style.top = `${clampN(top, 8, bottom - ht)}px`;
    return;
  }
  let left = pt.x + 26;
  if (left + w > vw - 8) left = pt.x - 26 - w;
  box.style.left = `${clampN(left, 8, vw - w - 8)}px`;
  box.style.top = `${clampN(pt.y - 24, 8, bottom - ht)}px`;
}

/** The label above the bar: "Samples · sandbox key only". Decorative (the pins say Sample). */
export function samplesLabel(): HTMLElement {
  return h('div', { class: 'pv-sm-label', 'data-pintiv': 'samples-label' }, SAMPLES_TEXT.label);
}

/**
 * The samples' CSS (with THREAD_CSS and PINS_CSS), as the approved frames draw them: the Sample tag
 * beside a pin, the label above the bar (above the tip, on the bar's side; centred on a phone, and
 * up with the tip when "↓ n below" shows), the cards (352 px, radius 16), the Sample chips, the
 * samples' avatars, the 🔥 chips and the ☺, the callout pill under your feedback's card and the
 * 🔥's landing. Light as drawn; the dark theme keeps pintiv's own dark surfaces.
 */
export const SAMPLES_CSS = `
.pv-pn-tag{position:absolute;left:calc(100% + 4px);top:50%;transform:translateY(-50%);height:20px;box-sizing:border-box;padding:2px 7px;border-radius:999px;background:#fff;border:1px solid #e4e7ef;color:#5a6079;font-size:10.5px;line-height:14px;font-weight:500;white-space:nowrap;pointer-events:none}
.pv-pn[data-sample]{overflow:visible}
.pv-sm-label{position:fixed;right:var(--pv-tb-right,206px);bottom:calc(var(--pv-tb-top,88px) + 40px);display:flex;align-items:center;height:26px;box-sizing:border-box;padding:4px 10px;border-radius:999px;background:#fff7e6;border:1px solid #f2d28b;color:#6b4500;font-size:11.5px;line-height:16px;font-weight:600;white-space:nowrap;pointer-events:none;z-index:4}
.pv-tools-left~.pv-sm-label{right:auto;left:var(--pv-tb-left,206px)}
.pv-layer.pv-tools-high .pv-sm-label{top:calc(var(--pv-tb-below) + 40px);bottom:auto!important}
.pv-tools-phone~.pv-sm-label{right:0;left:0;margin:0 auto;width:max-content}
.pv-layer:has(.pv-mk-b:not([hidden])) .pv-tools-phone~.pv-sm-label{bottom:calc(var(--pv-tb-top,88px) + 83px)}
.pv-layer:has(.pv-dock:not([hidden]),.pv-sheet) .pv-tools-phone~.pv-sm-label{display:none}
.pv-th.pv-sm{width:352px;max-width:calc(100vw - 16px);border:1px solid #e4e7ef;border-radius:16px}
.pv-sm .pv-th-top{padding:9px 14px;gap:6px;border-bottom-color:#eceef4}
.pv-sm .pv-th-msg{padding:12px 14px;gap:6px}
.pv-sm .pv-th-replies .pv-th-msg{border-top:1px solid #eceef4}
.pv-sm .pv-th-msg:hover{background:none}
.pv-sm .pv-th-who{gap:7px}
.pv-sm .pv-th-age{font-size:12px;line-height:16px;color:#8a90a6}
.pv-sm .pv-th-bd{padding-left:0;gap:6px}
.pv-sm .pv-th-body{font-size:14px;line-height:20px}
.pv-sm .pv-th-scroll{padding-bottom:0}
.pv-sm-chip{display:inline-flex;align-items:center;height:22px;box-sizing:border-box;padding:2px 8px;border-radius:999px;background:#f6f7fb;border:1px solid #e4e7ef;color:#5a6079;font-size:11.5px;line-height:16px;font-weight:500;white-space:nowrap}
.pv-sm .pv-th-top>.pv-sm-chip{margin-right:auto}
.pv-sm-av1{background:#fde7d8;color:#9a4a12}.pv-sm-av2{background:#e0f2fe;color:#075985}.pv-sm-av3{background:#fce7f3;color:#9d174d}
.pv-sm-chips{display:contents}
.pv-sm .pv-th-re{height:24px;padding:0 8px;border-radius:10px;border:1px solid var(--pv-blue);background:var(--pv-tile);color:var(--pv-link);font-size:12px;line-height:15.6px}
.pv-sm .pv-th-re[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-sm .pv-th-add{width:26px;height:20px;border-radius:10px;background:#f6f7fb;color:#5a6079}
.pv-sm .pv-th-add svg{width:14px;height:14px}
.pv-sm-callout{position:fixed;z-index:5;margin:0;box-sizing:border-box;padding:10px 14px;border-radius:12px;background:#eeebff;color:#1c00d6;font-size:14px;line-height:20px;font-weight:600;white-space:nowrap;pointer-events:none;box-shadow:0 4px 12px rgba(5,8,56,.08)}
.pv-sm-callout[hidden]{display:none}
.pv-sm-land{animation:pv-land .42s cubic-bezier(.2,1.4,.4,1)}
@keyframes pv-land{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
@media (prefers-color-scheme:dark){.pv-th.pv-sm{border-color:var(--pv-line)}.pv-sm .pv-th-top,.pv-sm .pv-th-replies .pv-th-msg{border-color:var(--pv-line)}.pv-sm-chip,.pv-sm .pv-th-add{background:var(--pv-soft);border-color:var(--pv-line);color:var(--pv-muted)}.pv-sm .pv-th-age{color:var(--pv-muted)}}
`;
