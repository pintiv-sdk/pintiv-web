// Report, hide a person and Hidden people. On someone else's feedback, or another app user's reply
// (never your own or the team's), the thread's ⋯ has "Report" and "Hide <name>" ("Hide this person"
// when the site gave no name). Report asks "What's wrong with it?" (four reasons, one at a time);
// Hide asks first. Both open inside the thread's card at its own width on a computer, and as a
// sheet on a phone. Once done, it's gone for this person at once (the lead closes the thread or
// takes the reply out, and loads the pins again), and the Undo notice (Send's) says so, with Undo.
// Hidden people is My feedback's last row while someone is in it: the list, each with Show again.
//
// Requests only on a click, one at a time per page; a failure says so in place, in plain words for
// the server's limits. Events carry fixed names and counts only, never a name or an ID. Every
// listener is guarded (pintiv's own errors go to diagnostics.ts); nothing here throws into the page.
//
// A chunk of its own (pintiv-moderation.js; split.ts): it imports nothing at run time, and gets the
// UI's helpers from use() (moderation-split.ts).
import type { CoreContext, PintivEvent, PintivEventProperties } from '../../shared/types.ts';
import type { Result } from '../api.ts';
import type { Kit, ModArgs } from '../moderation-split.ts';

let call: Kit['call'];
let guard: Kit['guard'];
let h: Kit['h'];
let icon: Kit['icon'];
let trapFocus: Kit['trapFocus'];
let sentToast: Kit['sentToast'];
let UNDO_MS: Kit['UNDO_MS'];
let shortDate: Kit['shortDate'];
let ICON_CLOSE: Kit['ICON_CLOSE'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ call, guard, h, icon, trapFocus, sentToast, UNDO_MS, shortDate, ICON_CLOSE } = k);
}

/** The reasons, as the API names them, in the order they show. */
export const REASONS = ['spam', 'abusive', 'private_information', 'something_else'] as const;
export type Reason = (typeof REASONS)[number];

/** The words, as drawn. */
export const MOD_TEXT = {
  report: 'Report',
  hide: (name: string): string => `Hide ${name}`,
  hideThis: 'Hide this person',
  why: 'What’s wrong with it?',
  reasons: { spam: 'It’s spam', abusive: 'It’s rude or abusive', private_information: 'It shows private information', something_else: 'Something else' } as Record<Reason, string>,
  hideTitle: (name: string | null): string => `Hide everything from ${name ?? 'this person'}?`,
  hideBody: (name: string | null): string =>
    name ? `You won’t see ${name}’s pins, comments or reactions in this app. ${name} isn’t told.` : 'You won’t see their pins, comments or reactions in this app. They aren’t told.',
  cancel: 'Cancel',
  reported: 'Reported. You won’t see it again.',
  hidden: 'Hidden. You won’t see them again.',
  undo: 'Undo',
  undoReport: 'Undo the report',
  undoHide: 'Undo hiding',
  hiddenPeople: 'Hidden people',
  hiddenBody: 'You don’t see their pins, comments or reactions in this app. They aren’t told.',
  hiddenOn: (date: string): string => (date ? `Hidden ${date}` : 'Hidden'),
  showAgain: 'Show again',
  close: 'Close',
  reportFailed: "Couldn't report. Try again.",
  hideFailed: "Couldn't hide. Try again.",
  undoFailed: "Couldn't undo. Try again.",
  showFailed: "Couldn't show again. Try again.",
  tooMany: 'Too many for now. Try again later.',
  stopped: 'You can’t post in this app.',
  own: 'This is your own.',
  limit: 'You’ve hidden as many people as you can. Show someone again first.',
} as const;

/** What a failed request says: the server's limits in plain words, else `fallback`. */
export function failText(r: { status: number; code?: string | undefined }, fallback: string): string {
  if (r.status === 429) return MOD_TEXT.tooMany;
  if (r.code === 'posting_stopped') return MOD_TEXT.stopped;
  if (r.code === 'own_feedback') return MOD_TEXT.own;
  if (r.code === 'hidden_people_limit') return MOD_TEXT.limit;
  return fallback;
}

/** A person in Hidden people, as the list shows them. */
export interface HiddenPerson {
  id: string;
  name: string;
  initial: string;
  hiddenAt: string;
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** GET hidden-people's `people`, each checked (a malformed one is left out); at most 500. */
export function parsePeople(v: unknown): HiddenPerson[] {
  const list = (v as { people?: unknown } | null)?.people;
  if (!Array.isArray(list)) return [];
  const out: HiddenPerson[] = [];
  for (const p of list.slice(0, 500)) {
    const o = p as { id?: unknown; byline?: { name?: unknown; initial?: unknown }; hiddenAt?: unknown } | null;
    const id = str(o?.id, 64);
    const name = str(o?.byline?.name, 640);
    if (!id || !name) continue;
    out.push({ id, name, initial: str(o?.byline?.initial, 64) ?? Array.from(name)[0] ?? '', hiddenAt: str(o?.hiddenAt, 64) ?? '' });
  }
  return out;
}

/**
 * The rules only this chunk's elements use, in the UI's stylesheet once it has loaded (split.ts):
 * at the mark at the end of the thread's CSS. The sizes are the design's; nothing has a fixed
 * height, so larger text grows each part.
 */
export const CSS = `/*@moderation*/
.pv-mod-mi.pv-mod-mi{all:unset;box-sizing:border-box;min-width:166px;display:flex;align-items:center;padding:8px 12px;font-size:13px;line-height:17px;cursor:pointer}
.pv-mod-mi:hover,.pv-mod-mi:focus-visible{background:var(--pv-th-bg)}
.pv-mod-sep{height:1px;margin:4px 0;background:var(--pv-line)}
:has(>[data-pintiv=mod-toast]) [data-pintiv=tip]{opacity:0}
[data-page=card]>:not(.pv-mod):not(:first-child),[data-page=list]>:not(.pv-mod):not([aria-hidden]){display:none}
[data-page=card] [aria-haspopup=menu]{visibility:hidden}
.pv-mod{display:grid;gap:10px;color:var(--pv-ink);overflow:auto}
[data-page=card]>.pv-mod{padding:18px 20px 20px}
.pv-mod-sheet{z-index:7;padding:10px 20px calc(36px + env(safe-area-inset-bottom));border-radius:24px 24px 0 0;max-height:85vh}
.pv-mod-dim{z-index:6}
.pv-mod-grab{margin:0 auto 9px}
.pv-mod h2{margin:0 0 9px;font-size:20px;line-height:27px;font-weight:600}
.pv-mod p{margin:0}
.pv-mod-body{margin:-10px 0 8px!important;font-size:16px;line-height:24px;color:var(--pv-muted)}
.pv-mod-opts{display:grid;gap:10px;margin:0 0 10px}
.pv-mod-opt{position:relative;display:block;box-sizing:border-box;min-height:50px;padding:14px 16px;border:1px solid var(--pv-line);border-radius:12px;background:var(--pv-surface);font-size:16px;line-height:20.8px;font-weight:500;cursor:pointer}
.pv-mod-opt input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.pv-mod-opt:has(:checked){background:var(--pv-soft);border-color:var(--pv-blue);box-shadow:inset 0 0 0 .5px var(--pv-blue)}
.pv-mod-opt:has(:focus-visible),.pv-mod-btn:focus-visible,.pv-mf-hp:focus-visible,.pv-mod-x:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-mod .pv-mod-btn{all:unset;box-sizing:border-box;min-height:50px;padding:14px 16px;border-radius:12px;border:1px solid var(--pv-line);background:var(--pv-surface);color:var(--pv-ink);font-size:16px;line-height:20.8px;font-weight:600;text-align:center;cursor:pointer}
.pv-mod .pv-mod-go.pv-mod-go{background:var(--pv-blue);border-color:transparent;color:var(--pv-on,#fff)}
.pv-mod .pv-mod-btn[disabled]{opacity:.5;cursor:default}
.pv-mod .pv-mod-go+.pv-mod-btn{margin-top:-2px}
.pv-mod-err{font-size:13px;color:#c4231c}
.pv-mod-err:empty{display:none}
.pv-mf-hp.pv-mf-hp{all:unset;box-sizing:border-box;display:flex;gap:8px;margin-top:10px;padding:8px 2px;font-size:15px;line-height:22px;font-weight:600;color:var(--pv-link);cursor:pointer}
[data-page=list]>.pv-mod{gap:14px}
.pv-mod-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
[data-page=list] h2{margin:0;font-size:22px;line-height:32px}
.pv-mod-x.pv-mod-x{all:unset;box-sizing:border-box;display:grid;place-items:center;width:32px;height:32px;margin-right:-9px;border-radius:8px;color:var(--pv-muted);cursor:pointer}
.pv-mod-x svg{width:14px;height:14px}
[data-page=list] .pv-mod-body{margin:0!important;font-size:15px;line-height:22px}
.pv-mod-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.pv-mod-row{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:#f5f6fb}
.pv-mod-av{flex:none;min-width:30px;box-sizing:border-box;padding:6px 10px;border-radius:99px;background:var(--pv-blue);color:var(--pv-on,#fff);font-size:14px;line-height:20px;font-weight:600;text-align:center}
.pv-mod-who{flex:1;min-width:0;display:grid}
.pv-mod-who b{font-size:16px;line-height:23px;font-weight:600;overflow-wrap:anywhere}
.pv-mod-who span{font-size:14px;line-height:20px;color:var(--pv-muted)}
.pv-mod-row .pv-mod-btn.pv-mod-btn{flex:none;min-height:40px;padding:8px 16px;line-height:22px;border-color:#e4e5f0}
@media (prefers-color-scheme:dark){.pv-mod-row{background:var(--pv-soft)}.pv-mod-row .pv-mod-btn.pv-mod-btn{border-color:var(--pv-line)}.pv-mod-err{color:#ff8a80}}`;

type Ctx = Pick<CoreContext, 'apiBase' | 'headers' | 'originRefused' | 'emit'>;

const emitOf =
  (ctx: Ctx) =>
  (event: PintivEvent, props?: PintivEventProperties): void => {
    try {
      ctx.emit(event, props);
    } catch {
      // the host's analytics failed
    }
  };

let pageN = 0;
/** The one Undo notice showing (a new one takes its place). */
let notice: { close(): void } | null = null;
/** The pages open now, and the person they're for (forget() starts a new one). */
const pages = new Set<{ close(): void }>();
let gen = 0;

/**
 * Another person signed in (identify(), reset()): the previous person's pages (the reasons, the hide
 * question, Hidden people's list with their names) and Undo notice go, and nothing they left redraws.
 */
export function forget(): void {
  gen++;
  notice?.close();
  notice = null;
  for (const p of [...pages]) p.close();
}

/**
 * A page: inside `host` (the card, or My feedback's popover), its other parts hidden while it shows,
 * or on a phone (`sheet`) a sheet of its own over the page. Esc and the sheet's outside tap go back.
 * Its close() takes it away and calls `onBack`.
 */
function page(host: HTMLElement, kind: 'card' | 'list', sheet: { layer: HTMLElement } | null, title: string, onBack: () => void, head?: (h2: HTMLElement) => HTMLElement): { el: HTMLElement; close(): void } {
  const id = `pv-mod-t${++pageN}`;
  const h2 = h('h2', { id }, title);
  const el = h(
    'div',
    sheet
      ? { class: 'pv-pop pv-sheet pv-mod pv-mod-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id, tabindex: -1, 'data-pintiv': 'moderation' }
      : { class: 'pv-mod', role: 'group', 'aria-labelledby': id, tabindex: -1, 'data-pintiv': 'moderation' },
    sheet && h('div', { class: 'pv-grab pv-mod-grab', 'aria-hidden': 'true' }),
    head ? head(h2) : h2,
  );
  const scrim = sheet ? h('div', { class: 'pv-scrim pv-dim pv-mod-dim', 'data-pintiv': 'moderation-scrim' }) : null;
  let untrap: (() => void) | null = null;
  let done = false;
  // A phone's sheet lives with its card: the card gone another way (a pin reload, the thread closed), it goes.
  const watch = sheet ? setInterval(guard('sheet', () => void (host.isConnected || close())), 500) : 0;
  const close = (): void => {
    if (done) return;
    done = true;
    clearInterval(watch);
    pages.delete(handle);
    try {
      untrap?.();
    } catch {
      // already gone
    }
    el.remove();
    scrim?.remove();
    delete host.dataset.page;
    onBack();
  };
  el.addEventListener(
    'keydown',
    guard('sheet', (e: KeyboardEvent) => {
      // The thread's ← → step to another pin: not from here.
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation();
      if (e.key !== 'Escape' || e.isComposing) return;
      // Back one step only: the card or My feedback stays open.
      e.preventDefault();
      e.stopPropagation();
      close();
    }),
  );
  if (sheet && scrim) {
    scrim.addEventListener('click', guard('sheet', close));
    sheet.layer.append(scrim, el);
    untrap = trapFocus(el);
  } else {
    host.dataset.page = kind;
    host.append(el);
  }
  const handle = { close: (): void => close() };
  pages.add(handle);
  return { el, close };
}

/** A button of the design's: `go`, the brand's. */
const btn = (label: string, go: boolean, data: string): HTMLButtonElement =>
  h('button', { type: 'button', class: go ? 'pv-mod-btn pv-mod-go' : 'pv-mod-btn', 'data-pintiv': data }, label);

/** The Undo notice (Send's): `text` with Undo for UNDO_MS, or a note with ✕ when there's nothing to undo. */
function showNotice(layer: HTMLElement, text: string, undoLabel?: string, onUndo?: () => void): void {
  notice?.close();
  const t = sentToast({ layer, text, onDismiss: () => undefined, flow: true, data: 'mod-toast', ...(onUndo ? { onUndo, undoLabel } : {}) });
  t.el.setAttribute('aria-live', 'polite');
  // The words go into the live region once it's on the page, so screen readers say them.
  const words = t.el.querySelector('.pv-sent-t');
  if (words) {
    words.textContent = '';
    setTimeout(guard('sheet', () => void (words.textContent = text)), 50);
  }
  notice = t;
  setTimeout(guard('sheet', () => t.close()), UNDO_MS);
}

/** Fills the thread's open ⋯ menu for someone else's message: Report, a line, then Hide. */
export function menu(a: ModArgs): void {
  if (!a.menu.isConnected) return;
  const emit = emitOf(a.ctx);
  const on = a.rid ? 'reply' : 'feedback';
  const item = (label: string, kind: string, fn: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'pv-mod-mi', role: 'menuitem', 'data-kind': kind }, label);
    b.addEventListener(
      'click',
      guard('thread', () => {
        a.close(false);
        fn();
      }),
    );
    return b;
  };
  const report = item(MOD_TEXT.report, 'report', () => {
    emit('reportStarted', { on });
    openReport(a);
  });
  const hide = item(a.name ? MOD_TEXT.hide(a.name) : MOD_TEXT.hideThis, 'hide', () => {
    emit('hidePersonStarted');
    openHide(a);
  });
  a.menu.replaceChildren(report, h('div', { class: 'pv-mod-sep', role: 'separator' }), hide);
  report.focus({ preventScroll: true });
}

/** The page, in the card or as a sheet; back to the thread on close (focus on its ⋯). */
const threadPage = (a: ModArgs, title: string): { el: HTMLElement; close(): void } => {
  const p = page(a.box, 'card', a.phone ? { layer: a.layer } : null, title, () => {
    a.place();
    if (a.btn.isConnected) a.btn.focus({ preventScroll: true });
  });
  return p;
};

/** "What's wrong with it?": the four reasons (a radio group, one at a time) and Report. */
export function openReport(a: ModArgs): void {
  const emit = emitOf(a.ctx);
  const on = a.rid ? 'reply' : 'feedback';
  const p = threadPage(a, MOD_TEXT.why);
  const name = `pv-mod-r${pageN}`;
  let reason: Reason | null = null;
  let busy = false;
  const go = btn(MOD_TEXT.report, true, 'report-send');
  go.disabled = true;
  const err = h('p', { class: 'pv-mod-err', role: 'alert' });
  const group = h(
    'div',
    { class: 'pv-mod-opts', role: 'radiogroup', 'aria-labelledby': p.el.querySelector('h2')?.id ?? '' },
    ...REASONS.map((r) => {
      const input = h('input', { type: 'radio', name, value: r });
      input.addEventListener(
        'change',
        guard('thread', () => {
          if (!input.checked) return;
          reason = r;
          go.disabled = busy;
          err.textContent = '';
        }),
      );
      return h('label', { class: 'pv-mod-opt', 'data-reason': r }, input, h('span', {}, MOD_TEXT.reasons[r]));
    }),
  );
  p.el.append(group, go, err);
  go.addEventListener(
    'click',
    guard('thread', () => {
      const why = reason;
      if (!why || busy) return;
      busy = true;
      go.disabled = true;
      go.setAttribute('aria-busy', 'true');
      err.textContent = '';
      void a
        .fid()
        .catch(() => null)
        .then(async (fid): Promise<void> => {
          const path = fid && reportPath(fid, a.rid);
          const r: Result<unknown> = path ? await call(a.ctx, 'PUT', path, (j) => j ?? true, { reason: why }) : { ok: false, status: 0, featureOff: false };
          busy = false;
          go.removeAttribute('aria-busy');
          if (!r.ok || !path) {
            go.disabled = false;
            err.textContent = failText(r.ok ? { status: 0 } : r, MOD_TEXT.reportFailed);
            emit('reportFailed', { on });
            return;
          }
          emit('feedbackReported', { on, reason: why });
          p.close();
          a.gone(a.rid ? 0 : 1);
          showNotice(a.layer, MOD_TEXT.reported, MOD_TEXT.undoReport, () => {
            void call(a.ctx, 'DELETE', path, () => true)
              .then((u) => {
                if (u.ok) {
                  emit('reportUndone', { on });
                  a.back();
                } else {
                  emit('reportFailed', { on });
                  showNotice(a.layer, failText(u, MOD_TEXT.undoFailed));
                }
              })
              .catch(() => undefined);
          });
        })
        .catch(() => {
          busy = false;
        });
    }),
  );
  a.place();
  (group.querySelector('input') ?? p.el).focus({ preventScroll: true });
}

/** PUT/DELETE …/report: the feedback's, or one of its replies'. */
export const reportPath = (fid: string, rid: string | null): string =>
  `/v1/sdk/feedback/${encodeURIComponent(fid)}${rid ? `/replies/${encodeURIComponent(rid)}` : ''}/report`;

/** "Hide everything from <name>?": Hide <name> and Cancel. */
export function openHide(a: ModArgs): void {
  const emit = emitOf(a.ctx);
  const p = threadPage(a, MOD_TEXT.hideTitle(a.name));
  const go = btn(a.name ? MOD_TEXT.hide(a.name) : MOD_TEXT.hideThis, true, 'hide-send');
  const cancel = btn(MOD_TEXT.cancel, false, 'hide-cancel');
  const err = h('p', { class: 'pv-mod-err', role: 'alert' });
  p.el.append(h('p', { class: 'pv-mod-body' }, MOD_TEXT.hideBody(a.name)), go, cancel, err);
  cancel.addEventListener('click', guard('thread', () => p.close()));
  let busy = false;
  go.addEventListener(
    'click',
    guard('thread', () => {
      if (busy) return;
      busy = true;
      go.disabled = true;
      go.setAttribute('aria-busy', 'true');
      err.textContent = '';
      void a
        .fid()
        .catch(() => null)
        .then(async (fid): Promise<void> => {
          const r: Result<string> = fid
            ? await call(a.ctx, 'POST', '/v1/sdk/hidden-people', (j) => str((j as { id?: unknown } | null)?.id, 64), a.rid ? { feedbackId: fid, replyId: a.rid } : { feedbackId: fid })
            : { ok: false, status: 0, featureOff: false };
          busy = false;
          go.disabled = false;
          go.removeAttribute('aria-busy');
          if (!r.ok) {
            err.textContent = failText(r, MOD_TEXT.hideFailed);
            emit('personHideFailed');
            return;
          }
          const hid = r.value;
          emit('personHidden');
          p.close();
          a.gone(a.rid ? 2 : 1);
          showNotice(a.layer, MOD_TEXT.hidden, MOD_TEXT.undoHide, () => {
            void call(a.ctx, 'DELETE', `/v1/sdk/hidden-people/${encodeURIComponent(hid)}`, () => true)
              .then((u) => {
                if (u.ok) {
                  emit('personHideUndone');
                  a.back();
                } else {
                  emit('personHideFailed');
                  showNotice(a.layer, failText(u, MOD_TEXT.undoFailed));
                }
              })
              .catch(() => undefined);
          });
        })
        .catch(() => {
          busy = false;
        });
    }),
  );
  a.place();
  cancel.focus({ preventScroll: true });
}

/** What My feedback hands over once it found someone in Hidden people. */
export interface HiddenRowArgs {
  ctx: Ctx;
  /** Where the row goes (the list's end). */
  mount: HTMLElement;
  /** My feedback's popover or sheet: the list opens inside it. */
  pop: HTMLElement;
  /** GET hidden-people's answer. */
  people: unknown;
}

/**
 * My feedback's last row, "Hidden people" and how many, while someone is in it; it opens the list
 * inside My feedback, each person with Show again (which takes them out of the list at once).
 */
export function hiddenRow(o: HiddenRowArgs): void {
  const emit = emitOf(o.ctx);
  let people = parsePeople(o.people);
  const mine = gen;
  const draw = (): void => {
    // Someone else signed in since: this person's row never comes back.
    if (mine !== gen) return;
    o.mount.replaceChildren();
    if (!people.length) return;
    const row = h('button', { type: 'button', class: 'pv-mf-hp', 'data-pintiv': 'hidden-people' }, MOD_TEXT.hiddenPeople, ' ', h('span', {}, String(people.length)));
    row.addEventListener(
      'click',
      guard('sheet', () => {
        emit('hiddenPeopleOpened', { count: people.length });
        openList();
      }),
    );
    o.mount.append(row);
  };
  const openList = (): void => {
    const x = h('button', { type: 'button', class: 'pv-mod-x', 'aria-label': MOD_TEXT.close }, icon(ICON_CLOSE));
    const p = page(o.pop, 'list', null, MOD_TEXT.hiddenPeople, () => {
      draw();
      (o.mount.querySelector('button') ?? o.pop).focus({ preventScroll: true });
    }, (h2) => h('div', { class: 'pv-mod-head' }, h2, x));
    x.addEventListener('click', guard('sheet', () => p.close()));
    const list = h('ul', { class: 'pv-mod-list' });
    const err = h('p', { class: 'pv-mod-err', role: 'alert' });
    for (const person of people) {
      const again = btn(MOD_TEXT.showAgain, false, 'show-again');
      again.setAttribute('aria-label', `${MOD_TEXT.showAgain}: ${person.name}`);
      const li = h(
        'li',
        { class: 'pv-mod-row' },
        h('span', { class: 'pv-mod-av', 'aria-hidden': 'true' }, person.initial),
        h('span', { class: 'pv-mod-who' }, h('b', {}, person.name), h('span', {}, MOD_TEXT.hiddenOn(shortDate(person.hiddenAt)))),
        again,
      );
      again.addEventListener(
        'click',
        guard('sheet', () => {
          if (again.disabled) return;
          again.disabled = true;
          err.textContent = '';
          void call(o.ctx, 'DELETE', `/v1/sdk/hidden-people/${encodeURIComponent(person.id)}`, () => true)
            .then((r) => {
              again.disabled = false;
              if (!r.ok) {
                err.textContent = failText(r, MOD_TEXT.showFailed);
                emit('personShowAgainFailed');
                return;
              }
              emit('personShownAgain');
              people = people.filter((q) => q !== person);
              const next = (li.nextElementSibling ?? li.previousElementSibling)?.querySelector<HTMLElement>('button');
              li.remove();
              // Nobody left: back to My feedback, with no row.
              if (!people.length) p.close();
              else next?.focus({ preventScroll: true });
            })
            .catch(() => undefined);
        }),
      );
      list.append(li);
    }
    p.el.append(h('p', { class: 'pv-mod-body' }, MOD_TEXT.hiddenBody), list, err);
    (list.querySelector('button') ?? x).focus({ preventScroll: true });
  };
  draw();
  if (people.length) emit('hiddenPeopleShown', { count: people.length });
}
