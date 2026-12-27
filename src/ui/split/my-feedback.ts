// My feedback (the chooser's option and its list; the mobile SDKs' MyFeedback*): the person's own
// feedback, newest first, with its status, when it was sent and its new replies. Opening an item
// marks it seen (POST .../seen) and hands it to the thread.
// Status chips are chip.ts's (CHIP_CSS). An error in a listener or an async path goes to
// diagnostics.ts (never the page), a failed request or read of this browser's storage just shows
// nothing new; at most 100 items; superseded loads are aborted.
//
// Offline: above them, "Waiting to send · N": the person's own reports saved in this browser
// (read from the outbox, IndexedDB), newest first, each with its masked screenshot's thumbnail,
// its age, its comment and Discard (which asks first). They update as the outbox sends or drops
// them; the server's list then goes under "Sent".
//
// Each item: its status chip (or "Fixed Dec 18" once it's fixed; "Released Dec 18" for an idea) and
// when it was sent ("2 days ago" under a week, then "Dec 12"); its words; then one more line at most:
// "1 new reply" / "3 new replies", else "Does it work for you?" on a fixed one, else the team's
// newest reply, quoted (servers that don't send it: no line). Every item opens its thread.
//
// Hidden people (the people this person hid) is the last row while someone is in it: GET
// hidden-people on open, and only then its chunk (split/moderation.ts) draws the row and its list.
//
// What the person archived before (archiving from the web has stopped) shows here again: the list
// loads GET .../me/feedback?archived=true beside the plain one (which leaves it out) and merges it
// in, newest first, at most 100.
//
// A chunk of its own (pintiv-my-feedback.js; split.ts), loaded the first time the chooser's My
// feedback option is clicked: it imports nothing at run time, and gets the UI's helpers from use().
import type { MyFeedbackItem, Result } from '../api.ts';
import type { Kit } from '../my-feedback-split.ts';
import type { MyFeedbackView, OpenArgs, WaitingCard } from '../my-feedback.ts';

export type { MyFeedbackView, OpenArgs, WaitingCard, WaitingSource } from '../my-feedback.ts';

let api: Kit['api'];
let shortDate: Kit['shortDate'];
let relativeAge: Kit['relativeAge'];
let statusChip: Kit['statusChip'];
let fail: Kit['fail'];
let guard: Kit['guard'];
let settle: Kit['settle'];
let h: Kit['h'];
let icon: Kit['icon'];
let trapFocus: Kit['trapFocus'];
let ICON_CHEVRON: Kit['ICON_CHEVRON'];
let ICON_CLOSE: Kit['ICON_CLOSE'];
let ICON_CLOUD_OFF: Kit['ICON_CLOUD_OFF'];
let OFFLINE_TEXT: Kit['OFFLINE_TEXT'];
let savedAge: Kit['savedAge'];
let MAX_ITEMS: Kit['MAX_ITEMS'];
let MY_FEEDBACK_TEXT: Kit['MY_FEEDBACK_TEXT'];
let sortNewestFirst: Kit['sortNewestFirst'];
let markSeenInOption: Kit['markSeenInOption'];
let request: Kit['request'];
let loadModeration: Kit['loadModeration'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ api, shortDate, relativeAge, statusChip, fail, guard, settle, h, icon, trapFocus, ICON_CHEVRON, ICON_CLOSE, ICON_CLOUD_OFF, OFFLINE_TEXT, savedAge, MAX_ITEMS, MY_FEEDBACK_TEXT, sortNewestFirst, markSeenInOption, request, loadModeration } = k);
}

/**
 * The rules of MY_FEEDBACK_CSS (my-feedback.ts) only this chunk's elements use, in the UI's
 * stylesheet once it has loaded (split.ts): the run after each of its marks goes at the matching
 * mark there, in order.
 */
export const CSS = `/*@my-feedback*/
.pv-mf-head{align-items:center;justify-content:flex-start;margin-bottom:12px}
.pv-mf-title{font-size:20px;font-weight:600;line-height:29px}
.pv-mf-back,.pv-mf-x{background:none;height:29px;color:var(--pv-muted)}
.pv-mf-back{color:var(--pv-ink);margin:0 -12px}
.pv-mf-x{margin-right:-10px}
.pv-mf-x svg{width:12px;height:12px}
.pv-mf-pop{width:392px;padding:22px 20px;border:1px solid var(--pv-line)}
.pv-mf-sheet{padding:10px 18px calc(30px + env(safe-area-inset-bottom))}
.pv-mf-grab{height:5px;border-radius:9px;margin:0 auto 12px}/*@my-feedback*/
.pv-mf-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.pv-mf-rows{gap:12px}/*@my-feedback*/
.pv-mf-top{display:flex;align-items:center;gap:8px}
.pv-mf-chip{font-size:13px;line-height:18px;border-radius:7px}
.pv-mf-fix{--pv-chip-bg:var(--pv-soft);--pv-chip-fg:var(--pv-link);--pv-chip-bgd:var(--pv-soft);--pv-chip-fgd:var(--pv-link)}
.pv-mf-date{color:var(--pv-muted);font-size:14px;line-height:20px}
.pv-mf-text{font-size:16px;font-weight:500;line-height:22px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.pv-mf-none{color:var(--pv-muted)}
.pv-mf-more{color:var(--pv-link);font-size:14px;font-weight:600;line-height:20px}
.pv-mf-quote{color:var(--pv-muted);word-break:break-word}
.pv-mf-msg{text-align:center;color:var(--pv-muted);padding:24px 12px}
.pv-mf-msg b{display:block;color:var(--pv-ink);font-weight:600}
.pv-mf-waiting[hidden],.pv-mf-waiting[data-away],.pv-mf-server[hidden]{display:none}
.pv-mf-sec{margin:4px 0 10px;font-size:14px;font-weight:500;color:var(--pv-muted)}
.pv-mf-sec:focus{outline:none}.pv-mf-sec:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-waiting .pv-mf-sec:last-child{margin-top:16px}
.pv-mf-wait{display:flex;gap:12px;padding:12px;border-radius:14px;background:var(--pv-soft)}
.pv-mf-thumb{flex:none;width:44px;height:64px;border-radius:6px;border:1px solid var(--pv-line);background:var(--pv-surface);overflow:hidden}
.pv-mf-thumb img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.pv-mf-wbody{flex:1;min-width:0;display:grid;gap:6px}
.pv-mf-wchip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:8px;background:var(--pv-line);color:var(--pv-muted);font-size:12.5px;font-weight:500}
.pv-mf-age{color:var(--pv-muted);font-size:12.5px}
.pv-mf-wfoot{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--pv-muted);font-size:13px}
.pv-mf-wfoot[hidden],.pv-mf-confirm[hidden]{display:none}
.pv-mf-discard{font-size:14px;font-weight:500}
.pv-mf-confirm{display:grid;gap:4px;font-size:13px;color:var(--pv-muted)}
.pv-mf-confirm b{color:var(--pv-ink);font-weight:600}
.pv-mf-cbtns{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.pv-mf-cbtn{all:unset;box-sizing:border-box;height:32px;padding:0 12px;border-radius:8px;font-size:14px;font-weight:500;cursor:pointer;color:var(--pv-ink);background:var(--pv-surface);border:1px solid var(--pv-line);line-height:30px}
.pv-mf-cyes{background:#c4231c;border-color:#c4231c;color:#fff}
.pv-mf-cbtn:focus-visible,.pv-mf-discard:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mf-cbtn[disabled]{opacity:.6;cursor:default}
.pv-mf-msg p{margin:6px 0 10px}`;

/** The list's own words. */
export const ROW_TEXT = {
  /** The chip in place of the status once it's fixed: "Fixed Dec 18". */
  fixed: (date: string): string => `Fixed ${date}`,
  /** The same for an idea (ideas are released, never fixed): "Released Dec 18". */
  released: (date: string): string => `Released ${date}`,
  /** A fixed one's last line (it opens the thread). */
  doesItWork: 'Does it work for you?',
} as const;

const WEEK_MS = 7 * 86_400_000;

/** "1 new reply", "3 new replies"; '' for none. */
export function newRepliesText(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return n === 0 ? '' : n === 1 ? '1 new reply' : `${n} new replies`;
}

/** When it was sent: "just now" to "6 days ago" under a week, then "Dec 12"; '' for a date that isn't one. */
export function sentWhen(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return now - t < WEEK_MS ? (relativeAge(iso, now) ?? '') : shortDate(iso);
}

/**
 * An item's last line: its new replies ("1 new reply", with newReplyCount when the server sends it),
 * else "Does it work for you?" once it's fixed, else none ('').
 */
export function lastLine(item: Pick<MyFeedbackItem, 'hasNewReply' | 'newReplyCount' | 'fixedAt'>): string {
  if (item.hasNewReply) return newRepliesText(Math.max(1, item.newReplyCount));
  return item.fixedAt ? ROW_TEXT.doesItWork : '';
}

/** The team's newest reply, quoted ("“Machines do this themselves.”"), when the server sent it; '' otherwise. */
export function quoteLine(item: Pick<MyFeedbackItem, 'lastTeamReply'>): string {
  return item.lastTeamReply ? `“${item.lastTeamReply}”` : '';
}

/** Two lists in one: each id once (the first list's copy), newest first, at most 100. */
export function mergeItems(a: readonly MyFeedbackItem[], b: readonly MyFeedbackItem[]): MyFeedbackItem[] {
  const seen = new Set<string>();
  return sortNewestFirst([...a, ...b].filter((i) => !seen.has(i.id) && !!seen.add(i.id)));
}

export function openMyFeedback(args: OpenArgs): MyFeedbackView {
  const { ctx, layer, phone } = args;
  // pintiv's own error in a step (never the page's): to diagnostics, and the rest goes on.
  const call = (fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      fail('sheet', err);
    }
  };
  let items: MyFeedbackItem[] = [];
  let ctrl: AbortController | null = null;
  let closed = false;
  const cleanups: (() => void)[] = [];
  const seenSent = new Set<string>();

  const waitBox = h('div', { class: 'pv-mf-waiting', 'data-pintiv': 'waiting', hidden: true });
  const serverBox = h('div', { class: 'pv-mf-server' });
  const hiddenBox = h('div', { class: 'pv-mf-hidden' });
  const body = h('div', { class: 'pv-mf-body' }, waitBox, serverBox, hiddenBox);
  const titleEl = h('h2', { class: 'pv-title pv-mf-title', id: 'pv-mf-title' }, MY_FEEDBACK_TEXT.title);
  const back = h('button', { type: 'button', class: 'pv-x pv-mf-back', 'aria-label': MY_FEEDBACK_TEXT.back }, icon(ICON_CHEVRON));
  back.addEventListener('click', () => call(args.onBack));
  // ✕ at the top right, on a phone's sheet too (no Close link under the list).
  const closeBtn = h('button', { type: 'button', class: 'pv-x pv-mf-x', 'aria-label': MY_FEEDBACK_TEXT.close }, icon(ICON_CLOSE));
  closeBtn.addEventListener('click', () => call(args.onClose));
  const pop = h(
    'div',
    {
      class: phone ? 'pv-pop pv-sheet pv-mf pv-mf-sheet' : 'pv-pop pv-mf pv-mf-pop',
      role: 'dialog',
      tabindex: -1,
      'aria-modal': 'true',
      'aria-labelledby': 'pv-mf-title',
      'data-pintiv': 'my-feedback',
    },
    phone && h('div', { class: 'pv-grab pv-mf-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'pv-head pv-mf-head' }, back, titleEl, closeBtn),
    body,
  );
  pop.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    call(args.onClose);
  }));
  const scrim = h('div', { class: phone ? 'pv-scrim pv-dim' : 'pv-scrim' });
  scrim.addEventListener('click', () => call(args.onClose));

  const message = (title: string | null, text: string, retry: boolean): void => {
    const tryAgain = retry ? h('button', { type: 'button', class: 'pv-linkbtn' }, MY_FEEDBACK_TEXT.tryAgain) : null;
    tryAgain?.addEventListener('click', () => call(load));
    serverBox.replaceChildren(
      h('div', { class: 'pv-mf-msg', role: 'status' }, title && h('b', {}, title), h('p', {}, text), tryAgain),
    );
  };

  const row = (item: MyFeedbackItem): HTMLLIElement => {
    let chip: HTMLElement | null = null;
    const fixedOn = item.fixedAt ? shortDate(item.fixedAt) : '';
    if (fixedOn) chip = h('span', { class: 'pv-chip pv-mf-fix' }, (item.type === 'idea' ? ROW_TEXT.released : ROW_TEXT.fixed)(fixedOn));
    else {
      try {
        chip = statusChip(ctx.config.statuses, item.statusId);
      } catch {
        // no chip
      }
    }
    chip?.classList.add('pv-mf-chip');
    const when = sentWhen(item.createdAt);
    const more = lastLine(item);
    // At most one line under the words: the quote only when there's nothing above it to say.
    const quote = more ? '' : quoteLine(item);
    const btn = h(
      'button',
      { type: 'button', class: 'pv-mf-item', 'data-id': item.id },
      (chip || when) && h('span', { class: 'pv-mf-top' }, chip, when && h('span', { class: 'pv-mf-date' }, when)),
      h('span', { class: item.preview ? 'pv-mf-text' : 'pv-mf-text pv-mf-none' }, item.preview || MY_FEEDBACK_TEXT.noText),
      more && h('span', { class: 'pv-mf-more' }, more),
      quote && h('span', { class: 'pv-mf-more pv-mf-quote' }, quote),
    );
    btn.addEventListener('click', () => call(() => openItem(item.id)));
    btn.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // The browser's own click on Enter is skipped, so the item opens once.
      e.preventDefault();
      call(() => openItem(item.id));
    }));
    return h('li', {}, btn);
  };

  const render = (): void => {
    if (items.length === 0) {
      message(MY_FEEDBACK_TEXT.emptyTitle, MY_FEEDBACK_TEXT.emptyMessage, false);
      return;
    }
    // The focus stays on the item it was on, as a merge draws the list again.
    const root = pop.getRootNode() as Document | ShadowRoot;
    const focused = root.activeElement instanceof HTMLElement && serverBox.contains(root.activeElement) ? root.activeElement.dataset.id : undefined;
    serverBox.replaceChildren(h('ul', { class: 'pv-mf-list pv-mf-rows' }, ...items.map(row)));
    if (focused) Array.from(serverBox.querySelectorAll<HTMLElement>('.pv-mf-item')).find((b) => b.dataset.id === focused)?.focus();
  };

  // The waiting reports, one card per key, kept across re-renders (its thumbnail is decoded
  // once, an open question keeps its focus). A card's object URL goes with it, and all on close.
  const cards = new Map<string, { li: HTMLLIElement; url: string | null; age: HTMLElement }>();
  const dropCard = (key: string): void => {
    const c = cards.get(key);
    if (!c) return;
    cards.delete(key);
    c.li.remove();
    if (c.url) call(() => URL.revokeObjectURL(c.url ?? ''));
  };
  const freeUrls = (): void => {
    for (const k of [...cards.keys()]) dropCard(k);
  };
  let waitGen = 0;
  let waitList: HTMLUListElement | null = null;
  let waitHead: HTMLElement | null = null;
  const cardFor = (w: WaitingCard, now: number): { li: HTMLLIElement; url: string | null; age: HTMLElement } => {
    let img: HTMLElement | null = null;
    let url: string | null = null;
    if (w.shot) {
      try {
        url = URL.createObjectURL(w.shot);
        img = h('img', { src: url, alt: '', decoding: 'async', loading: 'lazy' });
      } catch {
        // no thumbnail
      }
    }
    const age = h('span', { class: 'pv-mf-age' }, savedAge(w.created, now));
    const discard = h('button', { type: 'button', class: 'pv-linkbtn pv-mf-discard', 'aria-label': OFFLINE_TEXT.discardLabel, 'data-pintiv': 'waiting-discard' }, OFFLINE_TEXT.discard);
    const keep = h('button', { type: 'button', class: 'pv-mf-cbtn', 'data-pintiv': 'waiting-keep' }, OFFLINE_TEXT.keep);
    const yes = h('button', { type: 'button', class: 'pv-mf-cbtn pv-mf-cyes', 'data-pintiv': 'waiting-confirm' }, OFFLINE_TEXT.discard);
    const confirm = h(
      'div',
      { class: 'pv-mf-confirm', role: 'alertdialog', 'aria-label': OFFLINE_TEXT.confirmTitle, hidden: true, 'data-pintiv': 'waiting-confirm-box' },
      h('b', {}, OFFLINE_TEXT.confirmTitle),
      h('span', {}, OFFLINE_TEXT.confirmBody),
      h('span', { class: 'pv-mf-cbtns' }, keep, yes),
    );
    const foot = h('span', { class: 'pv-mf-wfoot' }, h('span', {}, OFFLINE_TEXT.sendsWhenOnline), discard);
    const ask = (open: boolean): void => {
      confirm.hidden = !open;
      foot.hidden = open;
      (open ? keep : discard).focus();
    };
    discard.addEventListener('click', () => call(() => ask(true)));
    keep.addEventListener('click', () => call(() => ask(false)));
    confirm.addEventListener('keydown', guard('sheet', (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      // Esc closes the question only, not My feedback.
      e.preventDefault();
      e.stopPropagation();
      call(() => ask(false));
    }));
    yes.addEventListener('click', () =>
      call(() => {
        yes.disabled = true;
        const src = args.waiting;
        if (!src) return;
        // A failed discard (this browser's storage) just reloads the list.
        settle(
          'sheet',
          src
            .discard(w.key)
            .catch(() => false)
            .then(() => {
              if (closed) return;
              // Focus stays in the list: the header once its card is gone.
              loadWaiting(true);
            }),
        );
      }),
    );
    const li = h(
      'li',
      { class: 'pv-mf-wait', 'data-key': w.key },
      h('span', { class: 'pv-mf-thumb', 'aria-hidden': 'true' }, img),
      h(
        'span',
        { class: 'pv-mf-wbody' },
        h('span', { class: 'pv-mf-top' }, h('span', { class: 'pv-mf-wchip' }, icon(ICON_CLOUD_OFF), OFFLINE_TEXT.waiting), age),
        h('span', { class: w.comment ? 'pv-mf-text' : 'pv-mf-text pv-mf-none' }, w.comment || MY_FEEDBACK_TEXT.noText),
        foot,
        confirm,
      ),
    );
    return { li, url, age };
  };
  const renderWaiting = (all: WaitingCard[], focusHead: boolean): void => {
    const list = all.slice(0, 10);
    const keep = new Set(list.map((w) => w.key));
    for (const k of [...cards.keys()]) if (!keep.has(k)) dropCard(k);
    if (!list.length) {
      waitBox.hidden = true;
      waitBox.replaceChildren();
      waitList = null;
      waitHead = null;
      if (focusHead) back.focus();
      return;
    }
    const now = args.waiting?.now?.() ?? Date.now();
    if (!waitList || !waitHead) {
      waitHead = h('h3', { class: 'pv-mf-sec', tabindex: -1 });
      waitList = h('ul', { class: 'pv-mf-list' });
      waitBox.replaceChildren(waitHead, waitList, h('h3', { class: 'pv-mf-sec' }, OFFLINE_TEXT.sentHeader));
    }
    waitHead.textContent = OFFLINE_TEXT.waitingHeader(list.length);
    waitHead.setAttribute('aria-label', OFFLINE_TEXT.waitingLabel(list.length));
    // In order, newest first; a card already in its place isn't moved (its focus stays).
    let prev: Element | null = null;
    for (const w of list) {
      let c = cards.get(w.key);
      if (c) c.age.textContent = savedAge(w.created, now);
      else {
        c = cardFor(w, now);
        cards.set(w.key, c);
      }
      const want: ChildNode | null = prev ? prev.nextSibling : waitList.firstChild;
      if (want !== c.li) waitList.insertBefore(c.li, want);
      prev = c.li;
    }
    waitBox.hidden = false;
    if (focusHead) waitHead.focus();
  };
  function loadWaiting(focusHead = false): void {
    const src = args.waiting;
    if (!src || closed) return;
    const gen = ++waitGen;
    src
      .load()
      .then((list) => {
        if (closed || gen !== waitGen) return;
        renderWaiting(Array.isArray(list) ? list : [], focusHead);
      })
      .catch(() => undefined);
  }

  // What the person archived before: listed with the rest (the plain list is null until it's in).
  let base: MyFeedbackItem[] | null = null;
  let archived: MyFeedbackItem[] = [];
  let archCtrl: AbortController | null = null;
  const merged = (): void => {
    if (!base) return;
    items = mergeItems(base, archived);
    render();
  };

  function loadArchived(): void {
    if (closed) return;
    archCtrl?.abort();
    const c = (archCtrl = new AbortController());
    api
      .archivedFeedback(ctx, c.signal)
      .then((r) => {
        if (c.signal.aborted || closed) return;
        archCtrl = null;
        // A failure (or an older server) just adds nothing.
        archived = r.ok ? r.value : [];
        merged();
      })
      .catch((err: unknown) => fail('sheet', err));
  }

  // Hidden people's row: drawn by its chunk once someone is in it (a failure, or nobody: no row).
  let hiddenGen = 0;
  function loadHidden(): void {
    const gen = ++hiddenGen;
    hiddenBox.replaceChildren();
    request(ctx, 'GET', '/v1/sdk/hidden-people', (j) => (Array.isArray((j as { people?: unknown } | null)?.people) ? j : null))
      .then((r) => (r.ok && (r.value as { people: unknown[] }).people.length ? loadModeration().then((m) => [m, r.value] as const) : null))
      .then((got) => {
        if (got?.[0] && !closed && gen === hiddenGen) got[0].hiddenRow({ ctx, mount: hiddenBox, pop, people: got[1] });
      })
      .catch((err: unknown) => fail('sheet', err));
  }

  const openItem = (id: string): void => {
    const item = items.find((i) => i.id === id);
    if (!item || closed) return;
    ctx.emit('myFeedbackItemOpened');
    if (item.hasNewReply && !seenSent.has(id) && seenSent.size < MAX_ITEMS) {
      seenSent.add(id);
      // Fire and forget: the marker clears once the server took it (and stays on a failure).
      api
        .seen(ctx, id)
        .then((r: Result<boolean>) => {
          if (!r.ok) {
            seenSent.delete(id);
            return;
          }
          const unseen = (l: MyFeedbackItem[]): MyFeedbackItem[] => l.map((i) => (i.id === id ? { ...i, hasNewReply: false, newReplyCount: 0 } : i));
          items = unseen(items);
          if (base) base = unseen(base);
          archived = unseen(archived);
          markSeenInOption(id);
          if (closed) return;
          const old = Array.from(body.querySelectorAll<HTMLElement>('.pv-mf-item')).find((b) => b.dataset.id === id);
          const fresh = items.find((i) => i.id === id);
          if (old && fresh) {
            const focused = (pop.getRootNode() as Document | ShadowRoot).activeElement === old;
            const li = row(fresh);
            old.parentElement?.replaceWith(li);
            if (focused) li.querySelector('button')?.focus();
          }
        })
        .catch((err: unknown) => fail('sheet', err));
    }
    args.onOpenItem(item);
  };

  const apply = (r: Result<MyFeedbackItem[]>): void => {
    base = r.ok ? r.value : null;
    if (r.ok) merged();
    else message(null, r.featureOff ? MY_FEEDBACK_TEXT.off : MY_FEEDBACK_TEXT.failed, !r.featureOff);
  };

  function load(): void {
    if (closed) return;
    ctrl?.abort();
    const c = (ctrl = new AbortController());
    serverBox.replaceChildren(h('div', { class: 'pv-mf-msg', role: 'status' }, h('p', {}, MY_FEEDBACK_TEXT.loading)));
    serverBox.setAttribute('aria-busy', 'true');
    api
      .myFeedback(ctx, c.signal)
      .then((r) => {
        if (c.signal.aborted || closed) return;
        ctrl = null;
        serverBox.removeAttribute('aria-busy');
        apply(r);
      })
      .catch((err: unknown) => fail('sheet', err));
  }

  layer.append(scrim, pop);
  cleanups.push(trapFocus(pop));
  if (args.initial) apply({ ok: true, value: args.initial });
  else load();
  loadArchived();
  loadHidden();
  if (args.waiting) {
    loadWaiting();
    let sentSince = false;
    const off = args.waiting.watch((sent) =>
      call(() => {
        if (closed) return;
        loadWaiting();
        // One went: the server's list has it now (once per burst of sends).
        if (sent && !sentSince) {
          sentSince = true;
          setTimeout(
            guard('sheet', () => {
              sentSince = false;
              call(load);
            }),
            500,
          );
        }
      }),
    );
    cleanups.push(off, freeUrls);
  }
  ctx.emit('myFeedbackOpened');
  back.focus();

  return {
    el: pop,
    close: () => {
      if (closed) return;
      closed = true;
      ctrl?.abort();
      ctrl = null;
      archCtrl?.abort();
      archCtrl = null;
      for (const c of cleanups.splice(0)) call(c);
      scrim.remove();
      pop.remove();
    },
    refresh: () =>
      call(() => {
        load();
        loadArchived();
      }),
    whoChanged: () =>
      call(() => {
        if (closed) return;
        const active = (pop.getRootNode() as Document | ShadowRoot).activeElement;
        const hadFocus = !!active && body.contains(active);
        // A load still on its way is the previous person's: dropped with their cards.
        waitGen++;
        renderWaiting([], false);
        items = [];
        base = null;
        archived = [];
        load();
        loadArchived();
        loadWaiting();
        loadHidden();
        if (hadFocus) back.focus();
      }),
  };
}
