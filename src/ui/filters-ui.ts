// The pins' scope toggle (Mine | All), the filter button with its badge, and the filters: a
// popover under the button on a computer, a bottom sheet with a Show row first on a phone
// browser. No events here: the caller emits them.
//
// The filters themselves (openFilters) are a chunk of their own (split/filters.ts,
// pintiv-filters.js; split.ts), loaded the first time the filter button is clicked; the bar's
// toggle and button, the filters' options and their CSS stay here, on open, but for the rules only
// the filters' own elements use (the chunk's CSS: split.ts).
import type { Icon } from '../shared/svg.ts';
import type { SdkStatus } from '../shared/types.ts';
import { guard } from './diagnostics.ts';
import { h, icon } from './dom.ts';
import type { PinFilters, PinScope } from './filters.ts';

const ICON_FILTER: Icon = [18, 18, '0 0 24 24', ['path', { d: 'M3 6h18M6.5 12h11M10 18h4', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round' }]];

/** A row of toggle buttons, one pressed: the bar's Mine | All, and the filters' Show row on a phone. */
export function segmented(labels: [PinScope, string][], value: PinScope, onPick: (s: PinScope) => void, cls: string, label: string): {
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

/** What the filters (split/filters.ts's openFilters) open with. */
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

/** The bar's toggle and button's CSS, and the filters'; each filters mark is where a run of the chunk's own rules goes (split.ts). */
export const FILTERS_CSS = `
.pv-f-scope{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:var(--pv-surface);border:1px solid var(--pv-line);box-shadow:0 1px 4px rgba(4,8,56,.12)}
.pv-layer .pv-f-scope button{all:unset;cursor:pointer;padding:5px 14px;border-radius:999px;font-weight:600;color:var(--pv-ink)}
.pv-layer .pv-f-scope button[aria-pressed=true]{background:var(--pv-blue);color:var(--pv-on,#fff)}
.pv-layer .pv-f-btn{all:unset;box-sizing:border-box;position:relative;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:var(--pv-ink);background:var(--pv-surface);border:1px solid var(--pv-line);box-shadow:0 1px 4px rgba(4,8,56,.12)}
.pv-f-badge{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--pv-blue);color:var(--pv-on,#fff);font-size:11px;font-weight:700;line-height:18px;text-align:center;box-shadow:0 0 0 2px var(--pv-surface)}
.pv-f-badge[hidden],.pv-f-list[hidden]{display:none}
.pv-f-scope button:focus-visible,.pv-f-btn:focus-visible,.pv-f button:focus-visible{outline:3px solid var(--pv-ring,#9d8cff);outline-offset:2px}/*@filters*/
.pv-layer .pv-f-reset{all:unset;cursor:pointer;color:var(--pv-link);font-weight:600;padding:10px 4px}/*@filters*/
.pv-layer .pv-f-chip{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:6px 12px;border-radius:8px;border:1px solid var(--pv-line);font-size:14px;font-weight:500;color:var(--pv-ink)}
.pv-layer .pv-f-chip[aria-pressed=true]{background:var(--pv-soft);border-color:var(--pv-blue)}/*@filters*/
.pv-layer .pv-f-field{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:10px 14px;border-radius:10px;border:1px solid var(--pv-line);cursor:pointer;color:var(--pv-ink)}
.pv-layer .pv-f-field[aria-expanded=true]{border:2px solid var(--pv-blue);padding:9px 13px}
.pv-f-field[aria-expanded=true] .pv-ic{transform:rotate(180deg)}/*@filters*/
.pv-layer .pv-f-row{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;gap:12px;padding:10px 14px;cursor:pointer;color:var(--pv-ink)}/*@filters*/
.pv-layer .pv-f-go{all:unset;box-sizing:border-box;display:block;width:100%;margin-top:18px;padding:12px;border-radius:999px;background:var(--pv-blue);color:var(--pv-on,#fff);text-align:center;font-weight:600;cursor:pointer}
`;
