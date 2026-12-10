// The emoji picker: a search field, Frequently used, then every emoji by category; the hovered (or
// focused) emoji with its :shortcode: at the bottom and the skin tone at the right. On a computer
// it's a popover beside the ☺ it opens from, kept inside the window; on a phone, a bottom sheet.
// It's its own chunk (with its data), loaded by load.ts on the first open, and imports nothing at
// run time from the rest of the UI. It draws its own CSS through a constructable stylesheet on the
// mount's root (no <style>, for strict CSPs). It never throws into the page: every listener is
// guarded. What's typed in its search stays on the device; only a count of results is reported.
import type { PickFrom, PickerHandle, PickerOpenOptions } from './load.ts';
import { allEmoji, categories, lookup, searchEmoji, shortcodeOf, toned, TONE_COUNT, TONE_NAMES, type EmojiEntry } from './catalog.ts';
import { readFrequent, readTone, recordFrequent, writeTone } from './store.ts';

export const PICKER_TEXT = {
  dialog: 'Emoji picker',
  search: 'Search emoji',
  frequent: 'Frequently used',
  results: 'Search results',
  none: 'No emoji found',
  tone: 'Skin tone',
} as const;

/** Columns of the grid (9 cells of 32 px with 2 px gaps on a computer). */
export const COLUMNS = 9;
/** How long a search waits unchanged before its count is reported. */
export const SEARCH_SETTLE_MS = 500;
/** Search results drawn at once (15 rows), then per task. */
const RESULTS_FIRST = COLUMNS * 15;
const RESULTS_LATER = 360;
/** Category cells drawn at once on open (more than fill the first view), then per task. */
const CATS_FIRST = COLUMNS * 12;
const CATS_LATER = 270;
const WIDTH = 328;
const HEIGHT = 346;
const MARGIN = 8;
const GAP = 6;

/** The round swatch of each tone (0, the default, is the yellow of the emoji). */
const SWATCHES = ['#ffc83d', '#f7dece', '#f3d2a2', '#d5ab88', '#af7e57', '#7c533e'] as const;

export const PICKER_CSS = `
.pv-emo{position:fixed;z-index:2147483647;box-sizing:border-box;display:flex;flex-direction:column;width:${WIDTH}px;max-width:calc(100vw - 16px);background:var(--pv-surface,#fff);color:var(--pv-ink,#11142d);border:1px solid var(--pv-line,#e3e5ee);border-radius:12px;box-shadow:0 16px 40px rgba(5,8,56,.2);pointer-events:auto;font:400 13px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left;overflow:hidden}
.pv-emo-sheet{left:0;right:0;bottom:0;top:auto;width:auto;max-width:none;border-radius:16px 16px 0 0;border-bottom:0;box-shadow:0 -8px 32px rgba(5,8,56,.22);padding-bottom:env(safe-area-inset-bottom,0px);max-height:calc(100vh - 48px);max-height:calc(100dvh - 48px)}
.pv-emo-top{flex:none;padding:10px 10px 6px}
.pv-emo .pv-emo-q{all:unset;box-sizing:border-box;display:block;width:100%;height:35px;padding:8px 10px 8px 30px;border:1px solid transparent;border-radius:8px;background:var(--pv-th-field,#f4f5f9);color:inherit;font:400 13px/17px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.pv-emo .pv-emo-top{position:relative}
.pv-emo .pv-emo-lens{position:absolute;left:20px;top:calc(50% + 2px);width:13px;height:13px;margin-top:-6.5px;pointer-events:none;color:#6b7090}
.pv-emo .pv-emo-q::placeholder{color:#9a9fb5;opacity:1}
.pv-emo .pv-emo-q:focus{border-color:var(--pv-blue,#2504fd)}
.pv-emo-scroll{flex:1 1 auto;min-height:0;height:256px;overflow-y:auto;overscroll-behavior:contain;padding:0 10px 8px;scrollbar-width:thin}
.pv-emo-sheet .pv-emo-scroll{height:min(320px,45vh)}
.pv-emo-h{margin:0;padding:6px 0 6px;font:600 12px/15px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--pv-muted,#6b7090)}
.pv-emo-g{display:grid;grid-template-columns:repeat(${COLUMNS},32px);gap:2px}
.pv-emo-sheet .pv-emo-g{grid-template-columns:repeat(${COLUMNS},minmax(32px,1fr))}
.pv-emo .pv-emo-e{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;height:32px;border-radius:6px;cursor:pointer;font:400 20px/1 "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;border:1.5px solid transparent}
.pv-emo .pv-emo-e:hover,.pv-emo .pv-emo-e:focus-visible{background:var(--pv-soft,#ece9ff)}
.pv-emo .pv-emo-e:focus-visible{border-color:var(--pv-blue,#2504fd)}
.pv-emo .pv-emo-e[aria-pressed=true]{border-color:var(--pv-blue,#2504fd)}
.pv-emo-none{margin:12px 0;color:var(--pv-muted,#6b7090)}
.pv-emo [hidden]{display:none!important}
.pv-emo-foot{flex:none;display:flex;align-items:center;gap:8px;height:36px;box-sizing:border-box;padding:8px 12px;border-top:1px solid var(--pv-line,#e3e5ee)}
.pv-emo-big{flex:none;font:400 20px/1 "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
.pv-emo-code{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:500;color:var(--pv-muted,#6b7090)}
.pv-emo .pv-emo-sw{all:unset;box-sizing:border-box;flex:none;width:18px;height:18px;border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}
.pv-emo .pv-emo-sw:focus-visible{outline:2px solid var(--pv-blue,#2504fd);outline-offset:2px}
.pv-emo .pv-emo-sw[aria-checked=true]{outline:2px solid var(--pv-blue,#2504fd);outline-offset:2px}
.pv-emo-tones{display:flex;gap:10px;margin-left:auto}
@media (pointer:coarse){.pv-emo .pv-emo-e{height:40px}.pv-emo .pv-emo-q{font-size:16px}}
`;

let sheet: CSSStyleSheet | null = null;

function adoptCss(root: Node): void {
  try {
    const r = root as ShadowRoot | Document;
    if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in r)) return;
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(PICKER_CSS);
    }
    if (!r.adoptedStyleSheets.includes(sheet)) r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet];
  } catch {
    // no constructable stylesheets: the picker still works, unstyled
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Where a popover of `w` × `h` goes against the anchor `r`: below it, else above, kept in the window. */
export function placePopover(r: { top: number; bottom: number; left: number }, w: number, h: number, vw: number, vh: number): { top: number; left: number; maxHeight: number } {
  const below = vh - MARGIN - (r.bottom + GAP);
  const above = r.top - GAP - MARGIN;
  const left = Math.max(MARGIN, Math.min(r.left, vw - w - MARGIN));
  if (h <= below) return { top: r.bottom + GAP, left, maxHeight: h };
  if (h <= above) return { top: r.top - GAP - h, left, maxHeight: h };
  // Fits neither way: on the roomier side, shortened.
  const room = Math.max(below, above, 160);
  const ht = Math.min(h, room);
  const top = below >= above ? Math.max(MARGIN, Math.min(r.bottom + GAP, vh - MARGIN - ht)) : Math.max(MARGIN, r.top - GAP - ht);
  return { top, left, maxHeight: ht };
}

export function mountPicker(o: PickerOpenOptions): PickerHandle {
  const all = allEmoji();
  const indexOf = new Map<EmojiEntry, number>(all.map((e, i) => [e, i]));
  let tone = readTone();
  let open = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const cleanups: (() => void)[] = [];

  const root = el('div', { class: 'pv-emo', role: 'dialog', 'aria-label': PICKER_TEXT.dialog, 'data-pintiv': 'emoji-picker', tabindex: '-1' });
  if (o.phone) root.classList.add('pv-emo-sheet');
  const top = el('div', { class: 'pv-emo-top' });
  const input = el('input', { class: 'pv-emo-q', type: 'search', placeholder: PICKER_TEXT.search, 'aria-label': PICKER_TEXT.search, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  // The lens: inline SVG (a data: URL in the CSS would need img-src data: under a strict CSP).
  const NS = 'http://www.w3.org/2000/svg';
  const lens = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ class: 'pv-emo-lens', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'aria-hidden': 'true' })) lens.setAttribute(k, v);
  const circle = document.createElementNS(NS, 'circle');
  circle.setAttribute('cx', '6.5');
  circle.setAttribute('cy', '6.5');
  circle.setAttribute('r', '4.5');
  const handle = document.createElementNS(NS, 'path');
  handle.setAttribute('d', 'M10 10l4 4');
  lens.append(circle, handle);
  top.append(lens, input);
  const scroll = el('div', { class: 'pv-emo-scroll' });
  const browse = el('div', {});
  const results = el('div', { hidden: '' });
  scroll.append(browse, results);
  const foot = el('div', { class: 'pv-emo-foot' });
  const big = el('span', { class: 'pv-emo-big', 'aria-hidden': 'true' });
  const code = el('span', { class: 'pv-emo-code', 'aria-hidden': 'true' });
  const swatch = el('button', { type: 'button', class: 'pv-emo-sw', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'data-pintiv': 'emoji-tone' });
  const tones = el('div', { class: 'pv-emo-tones', role: 'radiogroup', 'aria-label': PICKER_TEXT.tone, hidden: '' });
  foot.append(big, code, swatch, tones);
  root.append(top, scroll, foot);

  /** Which grid a button is in: its section's `from`. */
  const fromOf = new WeakMap<HTMLElement, PickFrom>();
  let active: HTMLButtonElement | null = null;

  const picked = (emoji: string): boolean => {
    try {
      return !!o.isPicked?.(emoji);
    } catch {
      return false;
    }
  };

  function cell(emoji: string, name: string, entry: EmojiEntry | null): HTMLButtonElement {
    const b = el('button', { type: 'button', class: 'pv-emo-e', tabindex: '-1', 'aria-label': name, 'data-e': emoji }, emoji);
    if (entry?.tone) b.setAttribute('data-i', String(indexOf.get(entry) ?? -1));
    if (o.isPicked) b.setAttribute('aria-pressed', picked(emoji) ? 'true' : 'false');
    return b;
  }

  function section(title: string, from: PickFrom, kind: string): { wrap: HTMLElement; grid: HTMLElement } {
    const wrap = el('div', { 'data-pintiv': `emoji-${kind}` });
    const id = `pv-emo-h-${kind}-${Math.random().toString(36).slice(2, 8)}`;
    const h = el('div', { class: 'pv-emo-h', id }, title);
    const grid = el('div', { class: 'pv-emo-g', role: 'group', 'aria-labelledby': id });
    fromOf.set(grid, from);
    wrap.append(h, grid);
    return { wrap, grid };
  }

  function setActive(b: HTMLButtonElement | null, focus: boolean): void {
    if (active && active !== b) active.tabIndex = -1;
    active = b;
    if (!b) return;
    b.tabIndex = 0;
    preview(b);
    if (focus) b.focus();
  }

  function preview(b: HTMLElement): void {
    const emoji = b.getAttribute('data-e') ?? '';
    big.textContent = emoji;
    code.textContent = shortcodeOf(emoji);
  }

  // Frequently used, then the categories: what fills the first view now, the rest a batch per task
  // (about 1,900 buttons at once would hold the page up for a moment on a slow device).
  const frequent = section(PICKER_TEXT.frequent, 'frequent', 'frequent');
  for (const e of readFrequent()) frequent.grid.append(cell(e, lookup(e)?.entry.name ?? e, null));
  browse.append(frequent.wrap);
  const cats = categories();
  let catAt = 0;
  let entryAt = 0;
  let catGrid: HTMLElement | null = null;
  /** Draws up to `n` more category cells; true while some are left. */
  const drawCats = (n: number): boolean => {
    let left = n;
    while (left > 0 && catAt < cats.length && open) {
      const c = cats[catAt];
      if (!c) break;
      if (!catGrid) {
        const s = section(c.name, 'picker', `cat-${catAt}`);
        browse.append(s.wrap);
        catGrid = s.grid;
      }
      const end = Math.min(c.entries.length, entryAt + left);
      const batch = document.createDocumentFragment();
      for (; entryAt < end; entryAt++, left--) {
        const e = c.entries[entryAt];
        if (e) batch.append(cell(toned(e, tone), e.name, e));
      }
      catGrid.append(batch);
      if (entryAt >= c.entries.length) {
        catAt++;
        entryAt = 0;
        catGrid = null;
      }
    }
    return catAt < cats.length;
  };
  drawCats(CATS_FIRST);
  const later = (fn: () => void): void => {
    const t = setTimeout(() => {
      timers.delete(t);
      try {
        fn();
      } catch {
        // a render that fails leaves the categories drawn so far
      }
    }, 0);
    timers.add(t);
  };
  const renderRest = (): void => {
    if (open && drawCats(CATS_LATER)) later(renderRest);
  };
  later(renderRest);
  setActive(frequent.grid.firstElementChild as HTMLButtonElement | null, false);

  // The skin tone: the swatch, and the six choices it opens.
  function drawSwatch(): void {
    swatch.style.background = SWATCHES[tone] ?? SWATCHES[0];
    swatch.setAttribute('aria-label', `${PICKER_TEXT.tone}: ${TONE_NAMES[tone] ?? TONE_NAMES[0]}`);
  }
  drawSwatch();
  for (let t = 0; t < TONE_COUNT; t++) {
    const b = el('button', { type: 'button', class: 'pv-emo-sw', role: 'radio', 'aria-label': TONE_NAMES[t] ?? '', 'data-tone': String(t), tabindex: '-1' });
    b.style.background = SWATCHES[t] ?? '';
    tones.append(b);
  }
  const toneButtons = (): HTMLButtonElement[] => Array.from(tones.querySelectorAll<HTMLButtonElement>('button'));
  function showTones(show: boolean, focus: boolean): void {
    tones.hidden = !show;
    big.hidden = show;
    code.hidden = show;
    swatch.hidden = show;
    swatch.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) {
      for (const b of toneButtons()) {
        const on = Number(b.dataset.tone) === tone;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      }
    } else if (focus) swatch.focus();
  }
  function chooseTone(t: number): void {
    tone = t;
    writeTone(t);
    drawSwatch();
    for (const b of Array.from(scroll.querySelectorAll<HTMLButtonElement>('.pv-emo-e[data-i]'))) {
      const e = all[Number(b.getAttribute('data-i'))];
      if (!e) continue;
      const s = toned(e, t);
      b.textContent = s;
      b.setAttribute('data-e', s);
      if (o.isPicked) b.setAttribute('aria-pressed', picked(s) ? 'true' : 'false');
    }
    if (active) preview(active);
    showTones(false, true);
  }

  // Search: results replace the categories; the count (never the text) is reported once it settles.
  let settle: ReturnType<typeof setTimeout> | null = null;
  /** Counts searches, so a newer one stops drawing an older one's results. */
  let searches = 0;
  let pendingCount: number | null = null;
  function flushSearched(): void {
    if (settle) clearTimeout(settle);
    settle = null;
    const n = pendingCount;
    pendingCount = null;
    if (n === null || !o.emitSearched) return;
    try {
      o.emitSearched(n);
    } catch {
      // the caller's analytics failing doesn't stop the picker
    }
  }
  function runSearch(): void {
    const q = input.value.trim();
    searches++;
    results.replaceChildren();
    if (settle) clearTimeout(settle);
    settle = null;
    if (!q) {
      pendingCount = null;
      results.hidden = true;
      browse.hidden = false;
      setActive(frequent.grid.firstElementChild as HTMLButtonElement | null, false);
      return;
    }
    const found = searchEmoji(q);
    const s = section(PICKER_TEXT.results, 'search', 'results');
    const gen = ++searches;
    // The first rows now, the rest a task at a time (a short query can match most emoji).
    const draw = (from: number): void => {
      if (gen !== searches || !open) return;
      const part = found.slice(from, from + (from ? RESULTS_LATER : RESULTS_FIRST));
      for (const e of part) s.grid.append(cell(toned(e, tone), e.name, e));
      if (from + part.length < found.length) later(() => draw(from + part.length));
    };
    if (found.length) draw(0);
    else s.wrap.append(el('p', { class: 'pv-emo-none', role: 'status' }, PICKER_TEXT.none));
    results.append(s.wrap);
    results.hidden = false;
    browse.hidden = true;
    scroll.scrollTop = 0;
    setActive(s.grid.firstElementChild as HTMLButtonElement | null, false);
    pendingCount = found.length;
    settle = setTimeout(() => {
      try {
        flushSearched();
      } catch {
        // never into the page
      }
    }, SEARCH_SETTLE_MS);
  }

  // Keyboard: the grids in view, in order, and moving through them.
  const grids = (): HTMLElement[] => Array.from((browse.hidden ? results : browse).querySelectorAll<HTMLElement>('.pv-emo-g')).filter((g) => g.childElementCount > 0);
  function move(from: HTMLButtonElement, key: string): HTMLButtonElement | 'search' | null {
    const gs = grids();
    const grid = from.parentElement;
    const gi = grid ? gs.indexOf(grid) : -1;
    if (!grid || gi < 0) return null;
    const items = Array.from(grid.children) as HTMLButtonElement[];
    const i = items.indexOf(from);
    const col = i % COLUMNS;
    const prev = gs[gi - 1];
    const next = gs[gi + 1];
    const at = (g: HTMLElement | undefined, n: number): HTMLButtonElement | null => (g ? ((g.children[Math.max(0, Math.min(n, g.childElementCount - 1))] as HTMLButtonElement | undefined) ?? null) : null);
    switch (key) {
      case 'ArrowRight':
        return i + 1 < items.length ? (items[i + 1] ?? null) : at(next, 0);
      case 'ArrowLeft':
        return i > 0 ? (items[i - 1] ?? null) : prev ? at(prev, prev.childElementCount - 1) : null;
      case 'ArrowDown': {
        if (i + COLUMNS < items.length) return items[i + COLUMNS] ?? null;
        const lastRow = Math.floor((items.length - 1) / COLUMNS);
        if (Math.floor(i / COLUMNS) < lastRow) return items[items.length - 1] ?? null;
        return at(next, col);
      }
      case 'ArrowUp': {
        if (i - COLUMNS >= 0) return items[i - COLUMNS] ?? null;
        if (!prev) return 'search';
        const start = Math.floor((prev.childElementCount - 1) / COLUMNS) * COLUMNS;
        return at(prev, start + col);
      }
      case 'Home':
        return at(gs[0], 0);
      case 'End': {
        const last = gs[gs.length - 1];
        return last ? at(last, last.childElementCount - 1) : null;
      }
      default:
        return null;
    }
  }

  function pick(b: HTMLButtonElement): void {
    const emoji = b.getAttribute('data-e');
    if (!emoji) return;
    const from = (b.parentElement && fromOf.get(b.parentElement)) ?? 'picker';
    recordFrequent(emoji);
    close(true);
    try {
      o.onPick(emoji, from);
    } catch {
      // the caller's failure stays out of the page
    }
  }

  const guard =
    <E extends Event>(fn: (e: E) => void) =>
    (e: E): void => {
      try {
        fn(e);
      } catch {
        // never into the page
      }
    };
  const on = <E extends Event>(target: EventTarget, type: string, fn: (e: E) => void, opts?: AddEventListenerOptions | boolean): void => {
    const g = guard(fn) as EventListener;
    target.addEventListener(type, g, opts);
    cleanups.push(() => target.removeEventListener(type, g, opts));
  };
  const cellOf = (t: EventTarget | null): HTMLButtonElement | null => (t instanceof HTMLElement ? t.closest<HTMLButtonElement>('.pv-emo-e') : null);

  on<MouseEvent>(scroll, 'click', (e) => {
    const b = cellOf(e.target);
    if (b) pick(b);
  });
  on<PointerEvent>(scroll, 'pointerover', (e) => {
    const b = cellOf(e.target);
    if (b) preview(b);
  });
  on<FocusEvent>(scroll, 'focusin', (e) => {
    const b = cellOf(e.target);
    if (b) setActive(b, false);
  });
  on(input, 'input', () => runSearch());
  on<MouseEvent>(swatch, 'click', () => showTones(true, true));
  on<MouseEvent>(tones, 'click', (e) => {
    const b = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-tone]') : null;
    if (b) chooseTone(Number(b.dataset.tone));
  });
  on<KeyboardEvent>(root, 'keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const t = e.target;
    const handled = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === 'Escape') {
      handled();
      if (!tones.hidden) showTones(false, true);
      else close(true);
      return;
    }
    if (t instanceof HTMLElement && tones.contains(t)) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        handled();
        const bs = toneButtons();
        const i = bs.indexOf(t as HTMLButtonElement);
        const n = bs[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length];
        if (n) {
          for (const b of bs) b.tabIndex = b === n ? 0 : -1;
          n.focus();
        }
      }
      return;
    }
    if (t === input) {
      if (e.key === 'ArrowDown') {
        handled();
        const first = grids()[0]?.firstElementChild as HTMLButtonElement | null | undefined;
        if (first) setActive(first, true);
      } else if (e.key === 'Enter') {
        handled();
        // Enter in the search picks the first result.
        const first = !results.hidden ? (results.querySelector<HTMLButtonElement>('.pv-emo-e') ?? null) : null;
        if (first) pick(first);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // the caret moves in the text: not pintiv's arrows
        e.stopPropagation();
      }
      return;
    }
    const b = cellOf(t);
    if (!b) return;
    if (e.key === 'Enter' || e.key === ' ') {
      handled();
      pick(b);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const to = move(b, e.key);
    if (to === null) {
      if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') handled();
      return;
    }
    handled();
    if (to === 'search') input.focus();
    else setActive(to, true);
  });

  // A press outside (not on the ☺, whose own click toggles the picker) closes it, focus back on ☺.
  on<PointerEvent>(
    document,
    'pointerdown',
    (e) => {
      const path = e.composedPath();
      if (!path.includes(root) && !path.includes(o.anchor)) close(true);
    },
    true,
  );

  function place(): void {
    if (o.phone) return;
    const r = o.anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const w = Math.min(WIDTH, vw - 2 * MARGIN);
    const h = root.offsetHeight || HEIGHT;
    const p = placePopover(r, w, Math.max(h, HEIGHT), vw, vh);
    root.style.top = `${Math.round(p.top)}px`;
    root.style.left = `${Math.round(p.left)}px`;
    root.style.maxHeight = `${Math.round(p.maxHeight)}px`;
  }
  let frame = 0;
  const replace = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      try {
        if (open) place();
      } catch {
        // stays where it was
      }
    });
  };
  on(window, 'resize', replace);
  // Any scroll may move the ☺ (the page's, or the thread's inside pintiv's shadow root, which the
  // window doesn't see); the picker's own grid scrolling doesn't.
  const onScroll = (e: Event): void => {
    const t = e.composedPath()[0];
    if (!(t instanceof Node && root.contains(t))) replace();
  };
  on<Event>(window, 'scroll', onScroll, { capture: true, passive: true });
  const mountRoot = o.mount.getRootNode();
  if (mountRoot !== document) on<Event>(mountRoot, 'scroll', onScroll, { capture: true, passive: true });
  cleanups.push(() => {
    if (frame) cancelAnimationFrame(frame);
  });

  function close(focusBack: boolean): void {
    if (!open) return;
    open = false;
    try {
      flushSearched();
    } catch {
      // never into the page
    }
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const c of cleanups.splice(0)) {
      try {
        c();
      } catch {
        // already gone
      }
    }
    root.remove();
    if (focusBack) {
      try {
        o.anchor.focus({ preventScroll: true });
      } catch {
        // the anchor is gone
      }
    }
    try {
      o.onClose?.();
    } catch {
      // the caller's failure stays out of the page
    }
  }

  try {
    adoptCss(o.mount.getRootNode());
    o.mount.append(root);
    place();
  } catch (error) {
    // Couldn't open: nothing stays behind (load.ts turns this into null).
    open = false;
    for (const c of cleanups.splice(0)) c();
    for (const t of timers) clearTimeout(t);
    root.remove();
    throw error;
  }
  // The search is focused on a computer; on a phone the sheet is (the keyboard would cover it).
  try {
    if (o.phone) root.focus({ preventScroll: true });
    else input.focus({ preventScroll: true });
  } catch {
    // focus refused: the picker still opens
  }

  return { el: root, close: (focusBack: boolean) => close(focusBack), isOpen: () => open };
}
