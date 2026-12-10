import { svg, type Icon } from '../shared/svg.ts';
import { guard } from './diagnostics.ts';

// Small DOM helpers for the UI (no framework: the whole UI chunk has a 120 KB budget).

type Attrs = Record<string, string | number | boolean | null | undefined>;

/** An element with attributes (false/null/undefined skipped) and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | false | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** An icon (constant data, built without an HTML sink) in a span. */
export function icon(data: Icon, cls = 'pv-ic'): HTMLElement {
  const span = document.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.append(svg(data));
  return span;
}

const FOCUSABLE = 'button:not([disabled]),textarea:not([disabled]),input:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';

/**
 * Keeps Tab and Shift+Tab inside `box` (a dialog or popover), and `extra` elements outside it (the
 * pintiv button while comments are on), after the box's own. Returns the remover.
 */
export function trapFocus(box: HTMLElement, extra: () => HTMLElement[] = () => []): () => void {
  const outside = (): HTMLElement[] => {
    try {
      return extra().filter((el) => el.isConnected && !el.hidden && el.getClientRects().length > 0);
    } catch {
      return [];
    }
  };
  const onKey = guard('sheet', (e: KeyboardEvent): void => {
    if (e.key !== 'Tab') return;
    // The innermost trap decides; an outer one (pin mode's) must not move focus again.
    e.stopPropagation();
    // getClientRects, not offsetParent: fixed-position items (the stage) have no offsetParent.
    const own = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hidden && el.getClientRects().length > 0);
    const items = [...own, ...outside()];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = (box.getRootNode() as ShadowRoot).activeElement;
    const i = items.indexOf(active as HTMLElement);
    const inside = box.contains(active) || i >= own.length;
    if (i >= own.length) {
      // On an outside element: the browser's own order would leave pintiv.
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    } else if (e.shiftKey && (active === first || !inside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !inside || (active === own[own.length - 1] && items.length > own.length))) {
      e.preventDefault();
      (active === last || !inside ? first : items[own.length])?.focus();
    }
  });
  box.addEventListener('keydown', onKey);
  const outs = outside();
  for (const el of outs) el.addEventListener('keydown', onKey);
  return () => {
    box.removeEventListener('keydown', onKey);
    for (const el of outs) el.removeEventListener('keydown', onKey);
  };
}

/** A phone browser: a touch screen 600 px wide or less (sheets instead of popovers). */
export const isPhone = (): boolean =>
  innerWidth <= 600 && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
