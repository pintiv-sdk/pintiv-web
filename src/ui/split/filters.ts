// The filters (the bar's filter button opens them): a popover under the button on a computer, a
// bottom sheet with a Show row first on a phone browser. No events here: the caller emits them.
//
// A chunk of its own (pintiv-filters.js; split.ts), loaded the first time the filter button is
// clicked: it imports nothing at run time, and gets the UI's helpers from use(). The bar's toggle
// and button, the options' type and the CSS stay in filters-ui.ts, on open, but for the rules only
// this chunk's elements use (CSS below).
import type { Icon } from '../../shared/svg.ts';
import type { PinKind, PinWhen } from '../filters.ts';
import type { Kit } from '../filters-split.ts';
import type { OpenFiltersOptions } from '../filters-ui.ts';

export type { OpenFiltersOptions } from '../filters-ui.ts';

let fail: Kit['fail'];
let guard: Kit['guard'];
let h: Kit['h'];
let icon: Kit['icon'];
let trapFocus: Kit['trapFocus'];
let clone: Kit['clone'];
let MAX_STATUSES: Kit['MAX_STATUSES'];
let reset: Kit['reset'];
let toggleVersion: Kit['toggleVersion'];
let validVersion: Kit['validVersion'];
let barHigh: Kit['barHigh'];
let segmented: Kit['segmented'];

/** Wires the UI's helpers in (split.ts calls it once the chunk has loaded, before anything else). */
export function use(k: Kit): void {
  ({ fail, guard, h, icon, trapFocus, clone, MAX_STATUSES, reset, toggleVersion, validVersion, barHigh, segmented } = k);
}

/**
 * The rules of FILTERS_CSS (filters-ui.ts) only this chunk's elements use, in the UI's
 * stylesheet once it has loaded (split.ts): the run after each of its marks goes at the matching
 * mark there, in order.
 */
export const CSS = `/*@filters*/
.pv-f-scrim{z-index:6}
.pv-f{z-index:7}
.pv-f-pop{position:fixed;width:340px;max-width:calc(100vw - 16px);overflow:auto;background:var(--pv-surface);border-radius:18px;box-shadow:var(--pv-shadow);padding:14px 18px 16px;pointer-events:auto;animation:pv-pop .14s ease-out}
.pv-f-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pv-f h2{font-size:20px;font-weight:600;margin:0}/*@filters*/
.pv-f-sec{margin-top:14px}
.pv-f-lab{display:block;color:var(--pv-muted);font-size:13px;font-weight:500;margin-bottom:6px}
.pv-f-chips{display:flex;flex-wrap:wrap;gap:8px}/*@filters*/
.pv-f-chip[aria-pressed=true]::before{content:"✓";font-size:13px}
.pv-f-dot{width:9px;height:9px;border-radius:50%;flex:none}/*@filters*/
.pv-f-list{margin-top:6px;padding:4px 0;border:1px solid var(--pv-line);border-radius:12px;max-height:220px;overflow:auto}/*@filters*/
.pv-f-row:hover{background:var(--pv-soft)}
.pv-f-row small{margin-left:auto;color:var(--pv-muted);font-size:12px}
.pv-f-all{font-weight:600;border-bottom:1px solid var(--pv-line)}
.pv-f-cbx{width:18px;height:18px;border-radius:5px;border:1.5px solid var(--pv-muted);display:grid;place-items:center;flex:none;color:var(--pv-on,#fff);font-size:12px;font-weight:700;line-height:1}
.pv-f-row[aria-checked=true] .pv-f-cbx{background:var(--pv-blue);border-color:var(--pv-blue)}
.pv-f-row[aria-checked=true] .pv-f-cbx::after{content:"✓"}`;

const ICON_DOWN: Icon = [12, 8, '0 0 12 8', ['path', { d: 'M1 1.5l5 5 5-5', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]];

export const DEBOUNCE_MS = 250;
/** The version list's rows after All versions. */
const MAX_ROWS = 50;
const HEX = /^#[0-9a-f]{6}$/i;

const WHEN: [PinWhen, string][] = [['week', 'Last 7 days'], ['month', 'Last 30 days'], ['all', 'All time']];
const KINDS: [PinKind, string][] = [['idea', 'Idea'], ['problem', 'Something’s wrong']];

/** "Show 5 pins", or "Show pins" while the count is unknown. */
export const showText = (n: number | null): string => (n === null ? 'Show pins' : n === 1 ? 'Show 1 pin' : `Show ${Math.max(0, n)} pins`);

/** The version field: "All versions", "2.4.1", "2.4.1, 2.4.0" or "3 versions". */
export const versionSummary = (v: 'all' | string[]): string =>
  v === 'all' || v.length === 0 ? 'All versions' : v.length <= 2 ? v.join(', ') : `${v.length} versions`;

/** Opens the filters: a popover (computer) or a bottom sheet (phone browser). */
export function openFilters(o: OpenFiltersOptions): { close: () => void } {
  const { phone, defaults: d } = o;
  const known = o.statuses.slice(0, MAX_STATUSES);
  const knownIds = new Set(known.map((s) => s.id.toLowerCase()));
  let draft = clone(o.state);
  draft.statuses = draft.statuses.filter((s) => knownIds.has(s));
  const running = d.versions === 'all' ? null : (d.versions[0] ?? null);
  let closed = false;
  let timer = 0;
  let ctrl: AbortController | null = null;
  let token = 0;
  const syncs: (() => void)[] = [];

  const sec = (label: string, id: string, ...body: HTMLElement[]): HTMLElement =>
    h('div', { class: 'pv-f-sec', role: 'group', 'aria-labelledby': id }, h('span', { class: 'pv-f-lab', id }, label), ...body);

  const chip = (text: string, on: () => boolean, pick: () => void, color?: string): HTMLButtonElement => {
    const dot = color ? h('span', { class: 'pv-f-dot', 'aria-hidden': 'true' }) : null;
    if (dot && color) dot.style.background = color;
    const b = h('button', { type: 'button', class: 'pv-f-chip' }, dot, text);
    b.addEventListener('click', guard('pins', () => {
      pick();
      changed();
    }));
    syncs.push(() => b.setAttribute('aria-pressed', String(on())));
    return b;
  };
  const chips = (...b: HTMLElement[]): HTMLElement => h('div', { class: 'pv-f-chips' }, ...b);

  // Show (phone browsers only): All | Mine.
  const show = phone
    ? segmented([['all', 'All'], ['mine', 'Mine']], draft.scope, (v) => {
        draft.scope = v;
        changed();
      }, 'pv-f-scope pv-f-show', 'Show')
    : null;
  if (show) syncs.push(() => show.set(draft.scope));

  // App version: a field that opens a checkbox list.
  const sumText = h('span', {});
  const field = h('button', { type: 'button', class: 'pv-f-field', 'aria-expanded': 'false', 'aria-controls': 'pv-f-vlist' }, sumText, icon(ICON_DOWN));
  const list = h('div', { class: 'pv-f-list', id: 'pv-f-vlist', hidden: true });
  field.addEventListener('click', guard('pins', () => {
    list.hidden = !list.hidden;
    field.setAttribute('aria-expanded', String(!list.hidden));
  }));
  syncs.push(() => {
    sumText.textContent = versionSummary(draft.versions);
    field.setAttribute('aria-label', `App version: ${versionSummary(draft.versions)}`);
  });
  const row = (text: string, tag: string | null, on: () => boolean, pick: () => void, cls = 'pv-f-row'): HTMLButtonElement => {
    const b = h('button', { type: 'button', role: 'checkbox', class: cls }, h('span', { class: 'pv-f-cbx', 'aria-hidden': 'true' }), h('span', {}, text), tag && h('small', {}, tag));
    if (tag) b.setAttribute('aria-label', `${text}, ${tag}`);
    b.addEventListener('click', guard('pins', () => {
      pick();
      changed();
    }));
    syncs.push(() => b.setAttribute('aria-checked', String(on())));
    return b;
  };
  list.append(row('All versions', null, () => draft.versions === 'all', () => void (draft.versions = 'all'), 'pv-f-row pv-f-all'));
  const rows: string[] = [];
  // The versions seen, newest first; the running one on top when they don't list it; then any picked one they don't.
  const seen = o.versions.filter(validVersion);
  for (const v of [...(running && !seen.includes(running) ? [running] : []), ...seen, ...(draft.versions === 'all' ? [] : draft.versions)]) {
    if (v && validVersion(v) && !rows.includes(v) && rows.length < MAX_ROWS) rows.push(v);
  }
  for (const v of rows) {
    list.append(row(v, v === running ? 'This version' : null, () => draft.versions !== 'all' && draft.versions.includes(v), () => void (draft = toggleVersion(draft, v))));
  }

  const toggle = <T>(arr: T[], v: T): T[] => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const showBtn = h('button', { type: 'button', class: 'pv-f-go' }, showText(null));
  showBtn.addEventListener('click', guard('pins', () => {
    if (closed) return;
    const s = clone(draft);
    finish();
    o.onApply(s);
    o.onClose();
  }));
  const resetBtn = h('button', { type: 'button', class: 'pv-f-reset' }, 'Reset');
  resetBtn.addEventListener('click', guard('pins', () => {
    draft = reset(d, draft, phone);
    changed();
  }));

  const box = h(
    'div',
    {
      class: phone ? 'pv-pop pv-sheet pv-f' : 'pv-f pv-f-pop',
      role: 'dialog',
      tabindex: -1,
      'aria-modal': 'true',
      'aria-labelledby': 'pv-f-title',
      'data-pintiv': 'filters',
    },
    phone && h('div', { class: 'pv-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'pv-f-head' }, h('h2', { id: 'pv-f-title' }, 'Filters'), resetBtn),
    show && sec('Show', 'pv-f-l-show', show.el),
    sec('App version', 'pv-f-l-ver', field, list),
    sec('When', 'pv-f-l-when', chips(...WHEN.map(([w, t]) => chip(t, () => draft.when === w, () => void (draft.when = w))))),
    known.length > 0 &&
      sec('Status', 'pv-f-l-status', chips(...known.map((s) => chip(s.name, () => draft.statuses.includes(s.id.toLowerCase()), () => void (draft.statuses = toggle(draft.statuses, s.id.toLowerCase())), HEX.test(s.color) ? s.color : undefined)))),
    sec('Type', 'pv-f-l-type', chips(...KINDS.map(([k, t]) => chip(t, () => draft.types.includes(k), () => void (draft.types = toggle(draft.types, k)))))),
    showBtn,
  );
  const scrim = h('div', { class: phone ? 'pv-scrim pv-dim pv-f-scrim' : 'pv-scrim pv-f-scrim', 'data-pintiv': 'filters-scrim' });

  // Under the filter button, right-aligned with it; or upward from the bar, right-aligned with it.
  const place = guard('pins', (): void => {
    if (phone) return;
    try {
      const bar = o.above?.() ?? null;
      if (bar && barHigh(bar)) {
        // A bar in the window's top half (the button moved up there): downward from it.
        box.classList.remove('pv-f-up');
        box.style.bottom = '';
        box.style.top = `${Math.round(bar.bottom + 12)}px`;
        box.style.right = `${Math.max(8, Math.round(innerWidth - bar.right))}px`;
        box.style.maxHeight = `${Math.max(160, Math.round(innerHeight - bar.bottom - 24))}px`;
        return;
      }
      if (bar) {
        box.classList.add('pv-f-up');
        box.style.top = '';
        box.style.bottom = `${Math.round(innerHeight - bar.top + 12)}px`;
        box.style.right = `${Math.max(8, Math.round(innerWidth - bar.right))}px`;
        box.style.maxHeight = `${Math.max(160, Math.round(bar.top - 24))}px`;
        return;
      }
      const r = o.anchor.getBoundingClientRect();
      box.style.top = `${Math.round(r.bottom + 8)}px`;
      box.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`;
      box.style.maxHeight = `${Math.max(160, Math.round(innerHeight - r.bottom - 24))}px`;
    } catch {
      // stays where the CSS puts it
    }
  });

  const count = (): void => {
    ctrl?.abort();
    const mine = ++token;
    const c = new AbortController();
    ctrl = c;
    showBtn.textContent = showText(null);
    let p: Promise<number | null>;
    try {
      p = o.countFor(clone(draft), c.signal);
    } catch {
      return;
    }
    Promise.resolve(p)
      .then((n) => {
        if (closed || mine !== token || c.signal.aborted) return;
        showBtn.textContent = showText(typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : null);
      })
      .catch(() => undefined);
  };

  function sync(): void {
    for (const s of syncs) s();
  }
  function changed(): void {
    if (closed) return;
    sync();
    ctrl?.abort();
    ctrl = null;
    token++;
    showBtn.textContent = showText(null);
    clearTimeout(timer);
    timer = window.setTimeout(guard('pins', count), DEBOUNCE_MS);
  }

  const onKey = guard('pins', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
    // Esc closes the filters only, not pin mode.
    e.preventDefault();
    e.stopPropagation();
    dismiss();
  });
  const untrap = trapFocus(box);
  box.addEventListener('keydown', onKey);
  scrim.addEventListener('click', guard('pins', () => dismiss()));
  addEventListener('resize', place);

  function finish(): void {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    ctrl?.abort();
    ctrl = null;
    untrap();
    box.removeEventListener('keydown', onKey);
    removeEventListener('resize', place);
    scrim.remove();
    box.remove();
    o.anchor.setAttribute('aria-expanded', 'false');
    try {
      if (o.anchor.isConnected) o.anchor.focus({ preventScroll: true });
    } catch {
      // not focusable
    }
  }
  function dismiss(): void {
    if (closed) return;
    finish();
    o.onClose();
  }

  sync();
  place();
  o.layer.append(scrim, box);
  o.anchor.setAttribute('aria-expanded', 'true');
  count();
  try {
    (show?.el.querySelector('button') ?? field).focus({ preventScroll: true });
  } catch {
    // not focusable
  }
  return {
    close: (): void => {
      try {
        dismiss();
      } catch (err) {
        fail('pins', err);
      }
    },
  };
}
