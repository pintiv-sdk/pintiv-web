// The pins' scope toggle (Mine | All), the filter button with its badge, and the filters: a
// popover under the button on a computer, a bottom sheet with a Show row first on a phone
// browser. No events here: the caller emits them.
import type { Icon } from '../shared/svg.ts';
import type { SdkStatus } from '../shared/types.ts';
import { fail, guard } from './diagnostics.ts';
import { h, icon, trapFocus } from './dom.ts';
import { clone, MAX_STATUSES, reset, toggleVersion, validVersion, type PinFilters, type PinKind, type PinScope, type PinWhen } from './filters.ts';
import { barHigh } from './tools.ts';

const ICON_FILTER: Icon = [18, 18, '0 0 24 24', ['path', { d: 'M3 6h18M6.5 12h11M10 18h4', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round' }]];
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

function segmented(labels: [PinScope, string][], value: PinScope, onPick: (s: PinScope) => void, cls: string, label: string): {
  el: HTMLElement;
  set: (v: PinScope) => void;
} {
  const el = h('div', { class: cls, role: 'group', 'aria-label': label });
  const btns = labels.map(([v, text]) => {
    const b = h('button', { type: 'button', 'data-scope': v }, text);
    b.addEventListener('click', guard('pins', () => onPick(v)));
    el.append(b);
    return b;
  });
  const set = (v: PinScope): void => {
    for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.scope === v));
  };
  set(value);
  return { el, set };
}

/** The bar's Mine | All toggle (computers only). onChange gets the new scope, only when it changes. */
export function scopeToggle(o: { value: PinScope; onChange: (scope: PinScope) => void }): HTMLElement {
  let value = o.value;
  const seg = segmented(
    [['mine', 'Mine'], ['all', 'All']],
    value,
    (v) => {
      if (v === value) return;
      value = v;
      seg.set(v);
      o.onChange(v);
    },
    'pv-f-scope',
    'Pins to show',
  );
  return seg.el;
}

/** The bar's filter button: an icon with a badge counting the filters that are on. */
export function filterButton(o: { count: number; onClick: () => void }): { el: HTMLButtonElement; setCount: (n: number) => void } {
  const badge = h('span', { class: 'pv-f-badge', 'aria-hidden': 'true' });
  const el = h('button', { type: 'button', class: 'pv-f-btn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon(ICON_FILTER), badge);
  el.addEventListener('click', guard('pins', () => o.onClick()));
  const setCount = (n: number): void => {
    const c = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    badge.textContent = c ? String(c) : '';
    badge.hidden = !c;
    el.setAttribute('aria-label', c ? `Filters, ${c} on` : 'Filters');
  };
  setCount(o.count);
  return { el, setCount };
}

export interface OpenFiltersOptions {
  /** The filter button: the popover sits under it (above `above`), and focus goes back to it. */
  anchor: HTMLElement;
  /**
   * Opens upward instead, over this box (pin mode's tools at the bottom): right-aligned with it,
   * 12 px above it.
   */
  above?: () => DOMRect | null;
  /** Where to append (pintiv's layer). */
  layer: HTMLElement;
  phone: boolean;
  state: PinFilters;
  defaults: PinFilters;
  /** Every version seen (GET /v1/sdk/pins 'versions'), newest first. */
  versions: string[];
  statuses: SdkStatus[];
  /** How many pins the draft would show (null: unknown). `signal` aborts when superseded or closed. */
  countFor: (draft: PinFilters, signal: AbortSignal) => Promise<number | null>;
  /** "Show N pins": the new filters (the popover then closes). */
  onApply: (state: PinFilters) => void;
  /** Called once when the filters close, whatever closed them (after onApply when applied). */
  onClose: () => void;
}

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

export const FILTERS_CSS = `
.pv-f-scope{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:var(--pv-surface);border:1px solid var(--pv-line);box-shadow:0 1px 4px rgba(4,8,56,.12)}
.pv-layer .pv-f-scope button{all:unset;cursor:pointer;padding:5px 14px;border-radius:999px;font-weight:600;color:var(--pv-ink)}
.pv-layer .pv-f-scope button[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-layer .pv-f-btn{all:unset;box-sizing:border-box;position:relative;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:var(--pv-ink);background:var(--pv-surface);border:1px solid var(--pv-line);box-shadow:0 1px 4px rgba(4,8,56,.12)}
.pv-f-badge{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--pv-blue);color:var(--pv-on,#fff);font-size:11px;font-weight:700;line-height:18px;text-align:center;box-shadow:0 0 0 2px var(--pv-surface)}
.pv-f-badge[hidden],.pv-f-list[hidden]{display:none}
.pv-f-scope button:focus-visible,.pv-f-btn:focus-visible,.pv-f button:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}
.pv-f-scrim{z-index:6}
.pv-f{z-index:7}
.pv-f-pop{position:fixed;width:340px;max-width:calc(100vw - 16px);overflow:auto;background:var(--pv-surface);border-radius:18px;box-shadow:var(--pv-shadow);padding:14px 18px 16px;pointer-events:auto;animation:pv-pop .14s ease-out}
.pv-f-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pv-f h2{font-size:20px;font-weight:600;margin:0}
.pv-layer .pv-f-reset{all:unset;cursor:pointer;color:var(--pv-link);font-weight:600;padding:10px 4px}
.pv-f-sec{margin-top:14px}
.pv-f-lab{display:block;color:var(--pv-muted);font-size:13px;font-weight:500;margin-bottom:6px}
.pv-f-chips{display:flex;flex-wrap:wrap;gap:8px}
.pv-layer .pv-f-chip{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:6px 12px;border-radius:8px;border:1px solid var(--pv-line);font-size:14px;font-weight:500;color:var(--pv-ink)}
.pv-layer .pv-f-chip[aria-pressed=true]{background:var(--pv-soft);border-color:var(--pv-blue)}
.pv-f-chip[aria-pressed=true]::before{content:"✓";font-size:13px}
.pv-f-dot{width:9px;height:9px;border-radius:50%;flex:none}
.pv-layer .pv-f-field{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:10px 14px;border-radius:10px;border:1px solid var(--pv-line);cursor:pointer;color:var(--pv-ink)}
.pv-layer .pv-f-field[aria-expanded=true]{border:2px solid var(--pv-blue);padding:9px 13px}
.pv-f-field[aria-expanded=true] .pv-ic{transform:rotate(180deg)}
.pv-f-list{margin-top:6px;padding:4px 0;border:1px solid var(--pv-line);border-radius:12px;max-height:220px;overflow:auto}
.pv-layer .pv-f-row{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;gap:12px;padding:10px 14px;cursor:pointer;color:var(--pv-ink)}
.pv-f-row:hover{background:var(--pv-soft)}
.pv-f-row small{margin-left:auto;color:var(--pv-muted);font-size:12px}
.pv-f-all{font-weight:600;border-bottom:1px solid var(--pv-line)}
.pv-f-cbx{width:18px;height:18px;border-radius:5px;border:1.5px solid var(--pv-muted);display:grid;place-items:center;flex:none;color:var(--pv-on,#fff);font-size:12px;font-weight:700;line-height:1}
.pv-f-row[aria-checked=true] .pv-f-cbx{background:var(--pv-blue);border-color:var(--pv-blue)}
.pv-f-row[aria-checked=true] .pv-f-cbx::after{content:"✓"}
.pv-layer .pv-f-go{all:unset;box-sizing:border-box;display:block;width:100%;margin-top:18px;padding:12px;border-radius:999px;background:var(--pv-blue);color:var(--pv-on,#fff);text-align:center;font-weight:600;cursor:pointer}
`;
