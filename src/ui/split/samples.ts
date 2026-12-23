// The sandbox samples' boxes (samples.ts): a sample's thread (openSample) and your feedback's
// (openYours), each a card beside its pin, on screen only. What the pins and the lead need
// without a box open (the sample pins, their IDs, the label, the words, the CSS, placeNear) stays
// in samples.ts.
//
// A chunk of its own (pintiv-samples.js; split.ts), loaded once the samples show (a box opens from
// it): it imports nothing at run time, and gets the UI's helpers from use().
import type { Reaction } from '../api.ts';
import type { PickerHandle, PickFrom } from '../emoji/load.ts';
import type { Kit } from '../samples-split.ts';
import type { BoxOptions, SampleHandle, SampleMessage, YoursHandle } from '../samples.ts';

export type { BoxOptions, SampleHandle, YoursHandle } from '../samples.ts';

let h: Kit['h'];
let icon: Kit['icon'];
let ICON_CLOSE: Kit['ICON_CLOSE'];
let ICON_MARK: Kit['ICON_MARK'];
let reactedIn: Kit['reactedIn'];
let setChip: Kit['setChip'];
let withReaction: Kit['withReaction'];
let setUpvoteBox: Kit['setUpvoteBox'];
let upvoteBox: Kit['upvoteBox'];
let guard: Kit['guard'];
let ICON_SMILE: Kit['ICON_SMILE'];
let THREAD_TEXT: Kit['THREAD_TEXT'];
let openEmojiPicker: Kit['openEmojiPicker'];
let SAMPLES: Kit['SAMPLES'];
let SAMPLES_TEXT: Kit['SAMPLES_TEXT'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ h, icon, ICON_CLOSE, ICON_MARK, reactedIn, setChip, withReaction, setUpvoteBox, upvoteBox, guard, ICON_SMILE, THREAD_TEXT, openEmojiPicker, SAMPLES, SAMPLES_TEXT } = k);
}

/** Sample 3's reply from the team, as the preview writes it. */
const SAMPLE_TEAM_REPLY = { when: '6 days ago', text: 'Thanks for asking! It’s in Settings, under Account.' };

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
